import { createApp } from 'vue'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png'
import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'

import App from './App.vue'
import './style.css'

// En Vite las imágenes de Leaflet se importan como URLs; así se evita el error
// clásico de iconos de marcadores rotos al empaquetar el proyecto.
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow
})

createApp(App).mount('#app')
