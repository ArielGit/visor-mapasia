import { wmsRequestUrl } from './wms.js'

// Convierte el endpoint WMS del visor al endpoint WFS equivalente de GeoServer.
export function wfsEndpointFromWms(endpoint) {
  const url = new URL(endpoint)
  const geoserverMatch = url.pathname.match(/^(.*\/geoserver)(?:\/.*)?$/i)

  if (geoserverMatch) {
    url.pathname = `${geoserverMatch[1]}/wfs`
  } else if (/\/wms\/?$/i.test(url.pathname)) {
    url.pathname = url.pathname.replace(/\/wms\/?$/i, '/wfs')
  } else {
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/wfs`
  }

  return url.toString().replace(/\/+$/, '')
}

// Obtiene los nombres y tipos reales de atributos de una capa mediante DescribeFeatureType.
export async function describeFeatureType(endpoint, typeName) {
  const url = wmsRequestUrl(endpoint, {
    service: 'WFS',
    version: '1.1.0',
    request: 'DescribeFeatureType',
    typeName,
    outputFormat: 'application/json'
  })

  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`DescribeFeatureType respondió con estado ${response.status}.`)
  }

  const data = await response.json()
  const properties = data?.featureTypes?.[0]?.properties

  if (!Array.isArray(properties)) {
    throw new Error('El servicio WFS no devolvió un esquema válido.')
  }

  return properties.map((property) => ({
    name: property.name,
    type: property.type || '',
    nillable: Boolean(property.nillable)
  }))
}

function decodeXmlEntities(value) {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

// Extrae el mensaje de un ExceptionReport OGC devuelto como XML por GeoServer.
function extractOgcExceptionMessage(text) {
  const patterns = [
    /<ows:ExceptionText[^>]*>([\s\S]*?)<\/ows:ExceptionText>/i,
    /<ExceptionText[^>]*>([\s\S]*?)<\/ExceptionText>/i,
    /<ServiceException[^>]*>([\s\S]*?)<\/ServiceException>/i
  ]

  for (const pattern of patterns) {
    const match = text.match(pattern)
    if (match?.[1]) {
      const message = decodeXmlEntities(match[1])
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
      if (message) return message.slice(0, 300)
    }
  }

  return ''
}

// Consulta features WFS en GeoJSON. Si se indica bbox, limita la búsqueda espacial.
export async function fetchWfsFeatures({
  endpoint,
  typeName,
  cqlFilter = '',
  maxFeatures = 500,
  bbox = null
}) {
  const params = {
    service: 'WFS',
    version: '1.1.0',
    request: 'GetFeature',
    typeName,
    outputFormat: 'application/json',
    srsName: 'EPSG:4326',
    maxFeatures: String(maxFeatures)
  }

  if (cqlFilter) {
    params.cql_filter = cqlFilter
  }

  if (bbox) {
    params.bbox = bbox
  }

  const url = wmsRequestUrl(endpoint, params)
  const response = await fetch(url)
  const text = await response.text()
  const exceptionMessage = extractOgcExceptionMessage(text)

  if (!response.ok) {
    const suffix = exceptionMessage ? ` ${exceptionMessage}` : ''
    throw new Error(`GetFeature respondió con estado ${response.status}.${suffix}`)
  }

  const contentType = response.headers.get('content-type') || ''

  if (!contentType.toLowerCase().includes('json') && !text.trim().startsWith('{')) {
    if (exceptionMessage) {
      throw new Error(`WFS: ${exceptionMessage}`)
    }
    throw new Error('El servicio WFS no devolvió GeoJSON. Revisá el filtro o el endpoint.')
  }

  const data = JSON.parse(text)

  if (!Array.isArray(data?.features)) {
    throw new Error('La respuesta WFS no contiene una colección de features válida.')
  }

  return data
}
