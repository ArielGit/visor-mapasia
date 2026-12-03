<script setup>
import { computed, ref } from 'vue'
import { legendGraphicUrl, normalizeWmsEndpoint } from '../utils/wms.js'

const props = defineProps({
  wmsUrl: {
    type: String,
    required: true
  },
  catalogEndpoint: {
    type: String,
    default: ''
  },
  catalogLayers: {
    type: Array,
    default: () => []
  },
  activeLayers: {
    type: Array,
    default: () => []
  },
  catalogLoading: {
    type: Boolean,
    default: false
  },
  catalogError: {
    type: String,
    default: ''
  }
})

const emit = defineEmits([
  'url-change',
  'connect',
  'add-catalog-layer',
  'add-manual-layer',
  'remove-layer',
  'toggle-layer',
  'update-opacity'
])

const search = ref('')
const manualLayerName = ref('')
const openLegendId = ref(null)
const legendErrors = ref([])

const currentEndpoint = computed(() => {
  const endpoint = props.catalogEndpoint || props.wmsUrl
  try {
    return normalizeWmsEndpoint(endpoint)
  } catch {
    return endpoint
  }
})

const filteredCatalogLayers = computed(() => {
  const term = search.value.trim().toLowerCase()

  if (!term) {
    return props.catalogLayers
  }

  return props.catalogLayers.filter((layer) =>
    `${layer.title} ${layer.name}`.toLowerCase().includes(term)
  )
})

function isLayerActive(layer) {
  return props.activeLayers.some(
    (active) => active.name === layer.name && active.endpoint === currentEndpoint.value
  )
}

function addManualLayer() {
  const name = manualLayerName.value.trim()
  if (!name) return

  emit('add-manual-layer', name)
  manualLayerName.value = ''
}

function toggleLegend(layer) {
  openLegendId.value = openLegendId.value === layer.id ? null : layer.id
}

function handleLegendError(layer) {
  if (!legendErrors.value.includes(layer.id)) {
    legendErrors.value.push(layer.id)
  }
}
</script>

<template>
  <div class="sidebar">
    <section>
      <h2>Servicio de Datos IDEJUY</h2>
      <div class="field">
        <label for="wms-url">URL del servicio</label>
        <input
          id="wms-url"
          class="text-input"
          type="url"
          :value="wmsUrl"
          placeholder="https://servidor/geoserver/wms"
          @input="emit('url-change', $event.target.value)"
        />
      </div>
      <div class="button-row" style="margin-top: 10px">
        <button class="button" :disabled="catalogLoading" @click="emit('connect')">
          {{ catalogLoading ? 'Conectando...' : 'Conectar / Cargar Catálogo' }}
        </button>
      </div>
      <p v-if="catalogError" class="alert" style="margin-top: 10px">
        {{ catalogError }}
      </p>
    </section>

    <section>
      <div class="catalog-section">

      <h2>Capas del catálogo de datos</h2>
      <input
        v-model="search"
        class="search-input"
        type="search"
        placeholder="Buscar por título o nombre"
      />
      <p class="catalog-summary">
        {{ filteredCatalogLayers.length }} de {{ catalogLayers.length }} capas
      </p>

      <div v-if="filteredCatalogLayers.length" class="catalog-list">
        <article v-for="layer in filteredCatalogLayers" :key="layer.name" class="catalog-item">
          <div class="catalog-title">{{ layer.title }}</div>
<!--           <div class="catalog-name">{{ layer.name }}</div> -->
          <button
            class="button small"
            :disabled="isLayerActive(layer)"
            @click="emit('add-catalog-layer', layer)"
          >
            {{ isLayerActive(layer) ? 'En el mapa' : 'Agregar' }}
          </button>
        </article>
      </div>

      <p v-else-if="!catalogLoading" class="status">
        {{ catalogLayers.length ? 'No hay capas que coincidan con la búsqueda.' : 'Conectate para cargar el catálogo de capas.' }}
      </p>
     </div> 
    </section>

    <!-- <section>
      <h2 class="section-title">Agregar manualmente</h2>
      <div class="field">
        <label for="manual-layer-name">Nombre de capa</label>
        <input
          id="manual-layer-name"
          v-model="manualLayerName"
          class="text-input"
          type="text"
          placeholder="geonode:nombre_capa"
          @keyup.enter="addManualLayer"
        />
      </div>
      <button
        class="button secondary"
        style="margin-top: 8px"
        :disabled="!manualLayerName.trim()"
        @click="addManualLayer"
      >
        Agregar capa manual
      </button>
    </section>
    -->

    <section>
      <h2>Capas activas</h2>
      <p v-if="!activeLayers.length" class="status">No hay capas agregadas al mapa.</p>

      <div v-else class="active-list">
        <article v-for="layer in activeLayers" :key="layer.id" class="active-card">
          <header>
            <div>
              <div class="active-title">{{ layer.title }}</div>
            <!--      <div class="active-name">{{ layer.name }}</div> -->
            </div>
            <button class="button danger small" @click="emit('remove-layer', layer.id)">
              Quitar
            </button>
          </header>

          <div class="control-row">
            <input
              type="checkbox"
              :checked="layer.visible"
              @change="emit('toggle-layer', { id: layer.id, visible: $event.target.checked })"
            />
            <label>Visible</label>
            <span>{{ Math.round((layer.opacity ?? 0.8) * 100) }}%</span>
          </div>

          <div class="control-row">
            <label :for="`opacity-${layer.id}`">Opacidad</label>
            <input
              :id="`opacity-${layer.id}`"
              class="range-input"
              type="range"
              min="0"
              max="100"
              step="1"
              :value="Math.round((layer.opacity ?? 0.8) * 100)"
              @input="emit('update-opacity', { id: layer.id, opacity: Number($event.target.value) / 100 })"
            />
          </div>

          <button class="button secondary small legend-button" @click="toggleLegend(layer)">
            {{ openLegendId === layer.id ? 'Ocultar leyenda' : 'Ver leyenda' }}
          </button>

          <div v-if="openLegendId === layer.id" class="legend-box">
            <img
              v-if="!legendErrors.includes(layer.id)"
              :src="legendGraphicUrl(layer.endpoint, layer.name)"
              :alt="`Leyenda de ${layer.title}`"
              @error="handleLegendError(layer)"
            />
            <p v-else class="legend-error">No se pudo cargar la leyenda.</p>
          </div>
        </article>
      </div>
    </section>
  </div>
</template>
