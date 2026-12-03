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

## 5. Asistente IA (Gemini + WFS)
- El chat vive en `src/components/AiChatWidget.vue`; la llamada REST a Gemini está en `src/utils/gemini.js` y usa `VITE_GEMINI_API_KEY` / `VITE_GEMINI_MODEL`.
- El plan del asistente devuelve `operacion`: `mostrar_capas`, `filtrar_relacion` o `responder`.
- `mostrar_capas` permite varias capas destino en `capas[]`; `filtrar_relacion` usa una capa objetivo (`capa`) o varios targets (`targets[]`, p. ej. salud genérica) + `capa_referencia`.
- Relaciones soportadas: `dentro_de` e `interseca` requieren referencia `Polygon`/`MultiPolygon`; `cerca_de` acepta cualquier geometría y usa `buffer_metros` con distancia aproximada en metros Web Mercator.
- Los filtros CQL se validan contra `DescribeFeatureType` real y se rechazan operadores espaciales/SQL dentro de `filtro_cql`.
- Utilidades relevantes: `src/utils/wfs.js` (`DescribeFeatureType`/`GetFeature` GeoJSON) y `src/utils/spatial.js` (bbox, point-in-polygon, intersección y distancia en metros).
- `src/data/queryCatalog.js` es la fuente machine-readable de aliases/capas de referencia; `src/utils/entityResolver.js` detecta entidades y `src/utils/queryPlanner.js` arma planes determinísticos de alta confianza antes de llamar a Gemini. Guía humana: `docs/consultas-idejuy.md`.
- Resultados multi-capa se emiten como `payload.results[]`; el mapa dibuja cada GeoJSON y `AiResultPanel.vue` muestra una tabla por capa.

