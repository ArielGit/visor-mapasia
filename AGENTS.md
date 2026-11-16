# Reglas y Convenciones del Proyecto (AGENTS.md)

## 1. Idioma y Comunicación
- Responde siempre en **español**.
- Todos los textos visibles de la interfaz de usuario (botones, etiquetas, mensajes de error) deben estar en español.
- Agrega comentarios breves y claros en español explicando la lógica principal, pensando en un desarrollador con conocimientos básicos de JavaScript.

## 2. Stack Tecnológico Obligatorio
- **Framework:** Vue 3 utilizando Composition API con `<script setup>`.
- **Lenguaje:** JavaScript estándar (`.js` y `.vue`). **No uses TypeScript** a menos que se pida explícitamente.
- **Empaquetador:** Vite.
- **Librería GIS:** Leaflet (`leaflet`).

## 3. Reglas Específicas de Mapas y Servicios OGC
- **Redimensionamiento:** Cada vez que se colapse, expanda o cambie el tamaño de un contenedor lateral o panel sobre el mapa, ejecuta siempre `map.invalidateSize()` tras finalizar la transición CSS.
- **Iconos de Leaflet:** Al usar Vite, asegura siempre la correcta importación de las imágenes de marcadores por defecto de Leaflet para evitar iconos rotos.
- **Sistemas de Coordenadas:** Mantén por defecto la proyección web estándar (`EPSG:3857`) para mapas base y consulta servicios WMS (`GetCapabilities`, `GetMap`, `GetFeatureInfo`, `GetLegendGraphic`) respetando la versión `1.1.1` o `1.3.0` según corresponda.
- **Mapas Base:** Prioriza el uso de **IGN Argenmap** (TMS) como capa base principal y **Google Satellite** (XYZ) como capa alternativa.

## 4. Arquitectura y Buenas Prácticas
- **Modularidad:** Divide la interfaz en componentes pequeños y reutilizables dentro de `src/components/` (por ejemplo: `MapViewer.vue`, `LayerSidebar.vue`, `FeaturePanel.vue`).
- **Manejo de Errores:** Envuelve todas las peticiones `fetch` a servidores externos (como GeoServer / IDEJuy) en bloques `try/catch` y muestra alertas amigables si ocurre un fallo de red o bloqueo CORS.
- **Verificación:** Antes de dar por terminada una tarea, verifica que la aplicación compile sin errores ejecutando el servidor de desarrollo.

