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

// Extrae el bounding box geográfico de una capa WMS en EPSG:4326 [minX,minY,maxX,maxY].
function layerBoundingBox(layer) {
  const children = Array.from(layer.children)

  const latLon = children.find((el) => el.localName === 'LatLonBoundingBox')
  if (latLon) {
    const bbox = ['minx', 'miny', 'maxx', 'maxy'].map((attr) => parseFloat(latLon.getAttribute(attr)))
    if (bbox.every(Number.isFinite)) return bbox
  }

  const ex = children.find((el) => el.localName === 'EX_GeographicBoundingBox')
  if (ex) {
    const west = parseFloat(ex.getElementsByTagName('westBoundLongitude')[0]?.textContent)
    const east = parseFloat(ex.getElementsByTagName('eastBoundLongitude')[0]?.textContent)
    const south = parseFloat(ex.getElementsByTagName('southBoundLatitude')[0]?.textContent)
    const north = parseFloat(ex.getElementsByTagName('northBoundLatitude')[0]?.textContent)
    if ([west, east, south, north].every(Number.isFinite)) return [west, south, east, north]
  }

  // En WMS 1.3.0 CRS:84 mantiene orden lon/lat; EPSG:4326 puede venir en orden lat/lon.
  for (const el of children.filter((child) => child.localName === 'BoundingBox')) {
    const crs = (el.getAttribute('CRS') || '').toUpperCase()
    if (crs !== 'CRS:84') continue
    const bbox = ['minx', 'miny', 'maxx', 'maxy'].map((attr) => parseFloat(el.getAttribute(attr)))
    if (bbox.every(Number.isFinite)) return bbox
  }

  return null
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
    const bbox = layerBoundingBox(layer)

    if (name) {
      layers.push({ name, title, ...(bbox ? { bbox } : {}) })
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
