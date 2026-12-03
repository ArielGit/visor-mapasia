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
const geoJsonLayers = new Map()

const ARGENMAP_URL =
  'https://wms.ign.gob.ar/geoserver/gwc/service/tms/1.0.0/capabaseargenmap@EPSG%3A3857@png/{z}/{x}/{-y}.png'
const ARGENMAP_DARK_URL =
  'https://wms.ign.gob.ar/geoserver/gwc/service/tms/1.0.0/argenmap_oscuro@EPSG%3A3857@png/{z}/{x}/{-y}.png'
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

// Ajusta la vista para mostrar completo el bounding box EPSG:4326 de una capa.
function fitBoundsToBbox(bbox) {
  if (!map || !Array.isArray(bbox) || bbox.length !== 4) return

  const [minX, minY, maxX, maxY] = bbox.map(Number)
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) return

  const bounds = L.latLngBounds([minY, minX], [maxY, maxX])
  if (bounds.isValid()) {
    map.fitBounds(bounds.pad(0.05))
  }
}

function clearGeoJsonResults() {
  for (const layer of geoJsonLayers.values()) {
    map?.removeLayer(layer)
  }
  geoJsonLayers.clear()
}

// Dibuja resultados WFS/GeoJSON del asistente IA con estilo semitransparente.
function showGeoJsonResults(results = []) {
  clearGeoJsonResults()
  if (!map) return

  let combinedBounds = null

  results.forEach((result, index) => {
    if (!result?.geojson?.features?.length) return

    const color = result.reference ? '#64748b' : '#0f6cbd'
    const layer = L.geoJSON(result.geojson, {
      style: {
        color,
        weight: 2,
        fillColor: color,
        fillOpacity: result.reference ? 0.08 : 0.22
      },
      pointToLayer: (feature, latlng) =>
        L.circleMarker(latlng, {
          radius: result.reference ? 4 : 6,
          weight: 1,
          color: '#ffffff',
          fillColor: color,
          fillOpacity: result.reference ? 0.3 : 0.55
        })
    })

    map.addLayer(layer)
    geoJsonLayers.set(`${result.title || 'resultado'}-${index}`, layer)

    const bounds = layer.getBounds()
    if (bounds.isValid()) {
      combinedBounds = combinedBounds ? combinedBounds.extend(bounds) : bounds
    }
  })

  if (combinedBounds) {
    map.fitBounds(combinedBounds.pad(0.1))
  }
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

  const argenmapDark = L.tileLayer(ARGENMAP_DARK_URL, {
    attribution: 'Instituto Geográfico Nacional (IGN) - Argenmap Oscuro',
    minZoom: 3,
    maxZoom: 18
  })

  const googleSatellite = L.tileLayer(GOOGLE_SATELLITE_URL, {
    subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
    maxZoom: 20,
    attribution: 'Google Satellite'
  })

  L.control.layers(
    {
      'IGN Argenmap': argenmap,
      'IGN Argenmap Oscuro': argenmapDark,
      'Google Satellite': googleSatellite
    },
    null,
    { position: 'topright' }
  ).addTo(map)

  map.on('click', handleMapClick)
  syncWmsLayers()
})

watch(() => props.activeLayers, syncWmsLayers, { deep: true })

defineExpose({ invalidateSize, fitBoundsToBbox, showGeoJsonResults, clearGeoJsonResults })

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
