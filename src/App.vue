<script setup>
import { onMounted, ref } from 'vue'
import MapViewer from './components/MapViewer.vue'
import LayerSidebar from './components/LayerSidebar.vue'
import FeaturePanel from './components/FeaturePanel.vue'
import AiChatWidget from './components/AiChatWidget.vue'
import AiResultPanel from './components/AiResultPanel.vue'
import { DEFAULT_WMS_URL, fetchWmsCapabilities, normalizeWmsEndpoint } from './utils/wms.js'
import { fetchLayerFeatureInfo } from './utils/featureInfo.js'

const wmsUrl = ref(DEFAULT_WMS_URL)
const catalogEndpoint = ref('')
const catalogLayers = ref([])
const activeLayers = ref([])
const catalogLoading = ref(false)
const catalogError = ref('')

const featureResults = ref([])
const featureLoading = ref(false)
const featureMessage = ref('Hacé clic en el mapa para consultar atributos.')
const lastPoint = ref(null)
const aiResult = ref(null)

const leftCollapsed = ref(false)
const rightCollapsed = ref(false)
const mapViewer = ref(null)
let featureQueryId = 0

async function connectCatalog() {
  catalogLoading.value = true
  catalogError.value = ''

  try {
    const endpoint = normalizeWmsEndpoint(wmsUrl.value)
    wmsUrl.value = endpoint
    catalogLayers.value = await fetchWmsCapabilities(endpoint)
    catalogEndpoint.value = endpoint
  } catch (error) {
    catalogLayers.value = []
    catalogEndpoint.value = ''
    catalogError.value = error.message || 'No se pudo cargar el catálogo WMS.'
  } finally {
    catalogLoading.value = false
  }
}

function addLayer({ name, title, endpoint: endpointOverride, bbox }) {
  try {
    const endpoint = endpointOverride || normalizeWmsEndpoint(wmsUrl.value)
    const alreadyAdded = activeLayers.value.some(
      (layer) => layer.name === name && layer.endpoint === endpoint
    )

    if (!name || alreadyAdded) return null

    const id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${name}`

    const layer = {
      id,
      name,
      title: title || name,
      endpoint,
      visible: true,
      opacity: 0.8,
      ...(bbox ? { bbox } : {})
    }

    activeLayers.value.push(layer)
    return layer
  } catch (error) {
    catalogError.value = error.message || 'Ingresá una URL WMS válida.'
    return null
  }
}

function addCatalogLayer(layer) {
  const added = addLayer({
    name: layer.name,
    title: layer.title,
    endpoint: catalogEndpoint.value || undefined,
    bbox: layer.bbox
  })

  if (added?.bbox) {
    mapViewer.value?.fitBoundsToBbox?.(added.bbox)
  }
}

function addManualLayer(name) {
  addLayer({ name, title: name })
}

function removeLayer(id) {
  activeLayers.value = activeLayers.value.filter((layer) => layer.id !== id)
}

function setLayerVisible({ id, visible }) {
  const layer = activeLayers.value.find((item) => item.id === id)
  if (layer) {
    layer.visible = visible
  }
}

function setLayerOpacity({ id, opacity }) {
  const layer = activeLayers.value.find((item) => item.id === id)
  if (layer) {
    layer.opacity = opacity
  }
}

function handleAiResults(payload) {
  aiResult.value = payload
  rightCollapsed.value = false
  scheduleInvalidateFallback()

  const mapResults = []
  for (const result of payload?.results || []) {
    if (result?.geojson?.features?.length) {
      mapResults.push({ title: result.title, geojson: result.geojson })
    }
    if (result?.referenceGeojson?.features?.length) {
      mapResults.push({
        title: `Referencia: ${result.title}`,
        geojson: result.referenceGeojson,
        reference: true
      })
    }
  }
  mapViewer.value?.showGeoJsonResults(mapResults)
}

function clearAiResults() {
  aiResult.value = null
  mapViewer.value?.clearGeoJsonResults()
}

function scheduleInvalidateFallback() {
  // Respaldo por si el navegador no dispara transitionend.
  setTimeout(() => mapViewer.value?.invalidateSize(), 360)
}

function handlePanelTransition(event) {
  if (event.propertyName !== 'width' || event.target !== event.currentTarget) return
  mapViewer.value?.invalidateSize()
}

function toggleLeftPanel() {
  leftCollapsed.value = !leftCollapsed.value
  scheduleInvalidateFallback()
}

function toggleRightPanel() {
  rightCollapsed.value = !rightCollapsed.value
  scheduleInvalidateFallback()
}

async function handleMapClick(view) {
  const queryId = ++featureQueryId

  lastPoint.value = view.latlng
  rightCollapsed.value = false
  scheduleInvalidateFallback()

  featureLoading.value = true
  featureResults.value = []
  featureMessage.value = ''

  const layersToQuery = activeLayers.value.filter((layer) => layer.visible)

  if (!layersToQuery.length) {
    featureMessage.value = 'No hay capas WMS visibles para consultar.'
    featureLoading.value = false
    return
  }

  try {
    const settled = await Promise.allSettled(
      layersToQuery.map((layer) =>
        fetchLayerFeatureInfo({
          endpoint: layer.endpoint,
          layerName: layer.name,
          view
        })
      )
    )

    if (queryId !== featureQueryId) return

    featureResults.value = settled.map((result, index) => {
      const layer = layersToQuery[index]
      const base = {
        layerName: layer.name,
        layerTitle: layer.title
      }

      if (result.status === 'fulfilled') {
        const value = result.value

        if (value.format === 'json') {
          return {
            ...base,
            status: value.empty ? 'empty' : 'ok',
            features: value.features
          }
        }

        return {
          ...base,
          status: 'html',
          html: value.html
        }
      }

      return {
        ...base,
        status: 'error',
        error: result.reason?.message || 'No se pudieron consultar los atributos de esta capa.'
      }
    })
  } catch (error) {
    if (queryId === featureQueryId) {
      featureMessage.value = error.message || 'No se pudieron consultar los atributos.'
    }
  } finally {
    if (queryId === featureQueryId) {
      featureLoading.value = false
    }
  }
}

onMounted(() => {
  connectCatalog()
})
</script>

<template>
  <div class="app">
    <header class="navbar">
      <h1>Visor Geográfico - Corredor Bioceanico Capricornio CBC</h1>
      <span class="subtitle">Servicios OGC / WMS</span>
    </header>

    <main class="app-main">
      <aside
        class="side-panel left"
        :class="{ collapsed: leftCollapsed }"
        @transitionend="handlePanelTransition"
      >
        <button
          class="panel-tab"
          :title="leftCollapsed ? 'Expandir panel de capas' : 'Contraer panel de capas'"
          :aria-label="leftCollapsed ? 'Expandir panel de capas' : 'Contraer panel de capas'"
          @click="toggleLeftPanel"
        >
          {{ leftCollapsed ? '»' : '«' }}
        </button>

        <div class="panel-body left-body">
          <LayerSidebar
            :wms-url="wmsUrl"
            :catalog-endpoint="catalogEndpoint"
            :catalog-layers="catalogLayers"
            :active-layers="activeLayers"
            :catalog-loading="catalogLoading"
            :catalog-error="catalogError"
            @url-change="wmsUrl = $event"
            @connect="connectCatalog"
            @add-catalog-layer="addCatalogLayer"
            @add-manual-layer="addManualLayer"
            @remove-layer="removeLayer"
            @toggle-layer="setLayerVisible"
            @update-opacity="setLayerOpacity"
          />
        </div>
      </aside>

      <section class="map-area">
        <MapViewer ref="mapViewer" :active-layers="activeLayers" @map-click="handleMapClick" />
        <AiChatWidget
          :catalog-layers="catalogLayers"
          :active-layers="activeLayers"
          :catalog-endpoint="catalogEndpoint"
          :wms-url="wmsUrl"
          @ai-results="handleAiResults"
          @clear-results="clearAiResults"
        />
      </section>

      <aside
        class="side-panel right"
        :class="{ collapsed: rightCollapsed }"
        @transitionend="handlePanelTransition"
      >
        <button
          class="panel-tab"
          :title="rightCollapsed ? 'Expandir panel de datos' : 'Contraer panel de datos'"
          :aria-label="rightCollapsed ? 'Expandir panel de datos' : 'Contraer panel de datos'"
          @click="toggleRightPanel"
        >
          {{ rightCollapsed ? '«' : '»' }}
        </button>

        <div class="panel-body right-body">
          <FeaturePanel
            :results="featureResults"
            :loading="featureLoading"
            :message="featureMessage"
            :point="lastPoint"
          />
          <AiResultPanel :result="aiResult" />
        </div>
      </aside>
    </main>
  </div>
</template>
