import { wmsRequestUrl } from './wms.js'

// Realiza una petición WMS GetFeatureInfo para una sola capa.
async function requestFeatureInfo({ endpoint, layerName, view, infoFormat }) {
  const params = {
    SERVICE: 'WMS',
    VERSION: '1.1.1',
    REQUEST: 'GetFeatureInfo',
    LAYERS: layerName,
    QUERY_LAYERS: layerName,
    SRS: 'EPSG:3857',
    BBOX: view.bounds,
    WIDTH: String(Math.round(view.width)),
    HEIGHT: String(Math.round(view.height)),
    X: String(Math.round(view.x)),
    Y: String(Math.round(view.y)),
    INFO_FORMAT: infoFormat,
    FEATURE_COUNT: '20'
  }

  const url = wmsRequestUrl(endpoint, params)
  const response = await fetch(url)

  if (!response.ok) {
    throw new Error(`El servicio respondió con estado ${response.status}.`)
  }

  return {
    text: await response.text(),
    contentType: response.headers.get('content-type') || ''
  }
}

// Quita la geometría para que la tabla de atributos sea liviana y legible.
function simplifyFeature(feature) {
  return {
    id: feature.id ?? null,
    properties:
      feature.properties && typeof feature.properties === 'object'
        ? feature.properties
        : {}
  }
}

// Primero intenta JSON; si el servidor no lo soporta, cae a text/html.
export async function fetchLayerFeatureInfo({ endpoint, layerName, view }) {
  try {
    const jsonResponse = await requestFeatureInfo({
      endpoint,
      layerName,
      view,
      infoFormat: 'application/json'
    })

    const text = jsonResponse.text.trim()
    const looksLikeJson =
      jsonResponse.contentType.toLowerCase().includes('json') ||
      text.startsWith('{') ||
      text.startsWith('[')

    if (looksLikeJson) {
      const parsed = JSON.parse(text)

      if (parsed?.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
        return {
          format: 'json',
          empty: parsed.features.length === 0,
          features: parsed.features.map(simplifyFeature)
        }
      }
    }
  } catch {
    // Si JSON falla o no es compatible, se intenta con text/html.
  }

  const htmlResponse = await requestFeatureInfo({
    endpoint,
    layerName,
    view,
    infoFormat: 'text/html'
  })

  const html = htmlResponse.text

  if (html.includes('ServiceException') || html.includes('<?xml')) {
    throw new Error('El servicio WMS devolvió una excepción al consultar atributos.')
  }

  return { format: 'html', html, empty: false }
}
