export const DEFAULT_WMS_URL = 'https://geo.idejuy.jujuy.gob.ar/geoserver/wms'

// Normaliza la URL ingresada por el usuario para usarla como endpoint WMS base.
// Se eliminan query strings y barras finales porque los parámetros OGC se agregan después.
export function normalizeWmsEndpoint(input) {
  const value = (input || '').trim()
  if (!value) {
    throw new Error('Ingresá una URL válida del servicio WMS.')
  }

  const withProtocol = /^https?:\/\//i.test(value) ? value : `https://${value}`
  const url = new URL(withProtocol)
  url.search = ''
  url.hash = ''

  return url.toString().replace(/\/+$/, '')
}

// Construye una petición OGC agregando parámetros sin perder los que ya tenga la URL.
export function wmsRequestUrl(endpoint, params = {}) {
  const url = new URL(endpoint)

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value)
  }

  return url.toString()
}

export function legendGraphicUrl(endpoint, layerName) {
  return wmsRequestUrl(endpoint, {
    SERVICE: 'WMS',
    VERSION: '1.1.1',
    REQUEST: 'GetLegendGraphic',
    LAYER: layerName,
    FORMAT: 'image/png',
    WIDTH: '20',
    HEIGHT: '20',
    SRS: 'EPSG:4326',
    TRANSPARENT: 'true'
  })
}

// Extrae solo las capas consultables del XML de GetCapabilities.
// Una capa WMS consultable tiene <Name> y no contiene otras <Layer> anidadas.
export function parseWmsCapabilities(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, 'text/xml')

  if (doc.querySelector('parsererror')) {
    throw new Error('El servidor no devolvió un XML válido de capacidades WMS.')
  }

  const layers = []

  for (const layer of Array.from(doc.getElementsByTagName('Layer'))) {
    const children = Array.from(layer.children)
    const nameElement = children.find((el) => el.localName === 'Name')
    const hasNestedLayer = children.some((el) => el.localName === 'Layer')

    if (!nameElement || hasNestedLayer) {
      continue
    }

    const titleElement = children.find((el) => el.localName === 'Title')
    const name = nameElement.textContent.trim()
    const title = titleElement?.textContent.trim() || name

    if (name) {
      layers.push({ name, title })
    }
  }

  return layers.sort((a, b) => a.title.localeCompare(b.title, 'es'))
}

export async function fetchWmsCapabilities(endpoint) {
  const normalizedEndpoint = normalizeWmsEndpoint(endpoint)
  const url = wmsRequestUrl(normalizedEndpoint, {
    SERVICE: 'WMS',
    REQUEST: 'GetCapabilities'
  })

  let response
  try {
    response = await fetch(url, {
      headers: { Accept: 'text/xml, application/xml, */*' }
    })
  } catch {
    throw new Error('No se pudo conectar con el servicio WMS. Revisá la URL y la configuración CORS.')
  }

  if (!response.ok) {
    throw new Error(`El servicio WMS respondió con estado ${response.status}.`)
  }

  const xmlText = await response.text()
  return parseWmsCapabilities(xmlText)
}
