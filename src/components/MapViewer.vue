<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import L from 'leaflet'

const props = defineProps({
  activeLayers: {
    type: Array,
    default: () => []
  }
})

const emit = defineEmits(['map-click'])

const mapElement = ref(null)
let map = null
const wmsTileLayers = new Map()

const ARGENMAP_URL =
  'https://wms.ign.gob.ar/geoserver/gwc/service/tms/1.0.0/capabaseargenmap@EPSG%3A3857@png/{z}/{x}/{-y}.png'
const GOOGLE_SATELLITE_URL = 'https://{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}'

// Crea o actualiza las capas WMS activas sin recrear las que no cambiaron.
function syncWmsLayers() {
  if (!map) return

  const activeIds = new Set()

  for (const layer of props.activeLayers) {
    activeIds.add(layer.id)
    const signature = `${layer.endpoint}|${layer.name}`

    let tileLayer = wmsTileLayers.get(layer.id)

    if (tileLayer && tileLayer._visorSignature !== signature) {
      map.removeLayer(tileLayer)
      wmsTileLayers.delete(layer.id)
      tileLayer = null
    }

    if (!tileLayer) {
      tileLayer = L.tileLayer.wms(layer.endpoint, {
        layers: layer.name,
        format: 'image/png',
        transparent: true,
        version: '1.1.1',
        opacity: layer.opacity ?? 0.8,
        // Las capas de datos deben quedar por encima de los mapas base,
        // porque L.control.layers les asigna z-index automático.
        zIndex: 1000
      })
      tileLayer._visorSignature = signature
      wmsTileLayers.set(layer.id, tileLayer)
    }

    tileLayer.setOpacity(layer.opacity ?? 0.8)

    if (layer.visible) {
      if (!map.hasLayer(tileLayer)) {
        map.addLayer(tileLayer)
      }
    } else if (map.hasLayer(tileLayer)) {
      map.removeLayer(tileLayer)
    }
  }

  // Elimina del mapa las capas que ya no están activas.
  for (const [id, tileLayer] of wmsTileLayers) {
    if (!activeIds.has(id)) {
      if (map.hasLayer(tileLayer)) {
        map.removeLayer(tileLayer)
      }
      wmsTileLayers.delete(id)
    }
  }
}

function handleMapClick(event) {
  const size = map.getSize()
  const bounds = map.getBounds()

  // WMS 1.1.1 con SRS=EPSG:3857 espera el BBOX en metros, no en grados.
  const southWest = map.options.crs.project(bounds.getSouthWest())
  const northEast = map.options.crs.project(bounds.getNorthEast())
  const projectedBounds = `${southWest.x},${southWest.y},${northEast.x},${northEast.y}`

  emit('map-click', {
    latlng: {
      lat: event.latlng.lat,
      lng: event.latlng.lng
    },
    x: Math.round(event.containerPoint.x),
    y: Math.round(event.containerPoint.y),
    bounds: projectedBounds,
    width: size.x,
    height: size.y
  })
}

function invalidateSize() {
  map?.invalidateSize()
}

onMounted(() => {
  map = L.map(mapElement.value, {
    zoomControl: true
  })

  map.setView([-23.4858, -65.6695], 9)
  L.control.scale({ position: 'bottomleft', imperial: false }).addTo(map)

  const argenmap = L.tileLayer(ARGENMAP_URL, {
    attribution: 'Instituto Geográfico Nacional (IGN) - Argenmap',
    minZoom: 3,
    maxZoom: 18
  }).addTo(map)

  const googleSatellite = L.tileLayer(GOOGLE_SATELLITE_URL, {
    subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
    maxZoom: 20,
    attribution: 'Google Satellite'
  })

  L.control.layers(
    {
      'IGN Argenmap': argenmap,
      'Google Satellite': googleSatellite
    },
    null,
    { position: 'topright' }
  ).addTo(map)

  map.on('click', handleMapClick)
  syncWmsLayers()
})

watch(() => props.activeLayers, syncWmsLayers, { deep: true })

defineExpose({ invalidateSize })

onBeforeUnmount(() => {
  if (!map) return

  map.off('click', handleMapClick)

  for (const tileLayer of wmsTileLayers.values()) {
    map.removeLayer(tileLayer)
  }
  wmsTileLayers.clear()
  map.remove()
  map = null
})
</script>

<template>
  <div ref="mapElement" class="map-container"></div>
</template>
