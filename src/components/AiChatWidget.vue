<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { askGemini, hasGeminiApiKey } from '../utils/gemini.js'
import { describeFeatureType, fetchWfsFeatures, wfsEndpointFromWms } from '../utils/wfs.js'
import {
  expandBboxDegrees,
  featuresToGeoJson,
  filterFeaturesByDistance,
  filterFeaturesByReference,
  flattenReferencePolygons,
  getGeoJsonBbox
} from '../utils/spatial.js'
import { normalizeWmsEndpoint } from '../utils/wms.js'
import { detectQueryEntities } from '../utils/entityResolver.js'
import { buildDeterministicPlan } from '../utils/queryPlanner.js'
import { queryCatalog } from '../data/queryCatalog.js'

const props = defineProps({
  catalogLayers: {
    type: Array,
    default: () => []
  },
  activeLayers: {
    type: Array,
    default: () => []
  },
  catalogEndpoint: {
    type: String,
    default: ''
  },
  wmsUrl: {
    type: String,
    required: true
  }
})

const emit = defineEmits(['ai-results', 'clear-results'])

const isOpen = ref(true)
const input = ref('')
const loading = ref(false)
const messages = ref([
  {
    role: 'assistant',
    text: 'Hola, soy el asistente IDEJuy. Puedo traducir tu pregunta a consultas WFS y mostrar los resultados en el mapa y en la tabla.'
  }
])
const messagesElement = ref(null)
const missingApiKey = computed(() => !hasGeminiApiKey())
const schemaCache = new Map()

const exampleQuestions = [
  '¿Qué establecimientos educativos están dentro del departamento Humahuaca?',
  'Mostrame la traza de fibra óptica y las localidades censales',
  '¿Qué establecimientos educativos están cerca de la traza de fibra óptica?',
  'Mostrame los centros de salud cercanos al corredor bioceanico'
]

const validOperations = ['mostrar_capas', 'filtrar_relacion', 'responder']

const DEFAULT_NEAR_BUFFER_METERS = queryCatalog.defaults?.nearBufferMeters || 2000

// Resumen compacto del catálogo semántico para guiar a Gemini sin inflar demasiado el prompt.
const catalogPromptSummary = JSON.stringify({
  bufferDefaultMetros: DEFAULT_NEAR_BUFFER_METERS,
  referencias: queryCatalog.referenceEntities.map(({ id, layer, defaultRelation, bufferMeters }) => ({
    id,
    layer,
    relacion: defaultRelation,
    buffer: bufferMeters || null
  })),
  ejemplos: queryCatalog.examples
})

const geminiResponseSchema = {
  type: 'OBJECT',
  properties: {
    operacion: { type: 'STRING' },
    explicacion: { type: 'STRING' },
    capas: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          capa: { type: 'STRING' },
          filtro_cql: { type: 'STRING' },
          max_features: { type: 'INTEGER' }
        },
        required: ['capa']
      }
    },
    capa: { type: 'STRING' },
    filtro_cql: { type: 'STRING' },
    capa_referencia: { type: 'STRING' },
    filtro_referencia: { type: 'STRING' },
    relacion_espacial: { type: 'STRING' },
    buffer_metros: { type: 'INTEGER' }
  },
  required: ['operacion', 'explicacion']
}

function scrollToBottom() {
  nextTick(() => {
    if (messagesElement.value) {
      messagesElement.value.scrollTop = messagesElement.value.scrollHeight
    }
  })
}

watch([messages, loading], scrollToBottom, { deep: true, flush: 'post' })

function sanitizeCql(value) {
  const cql = (value || '').trim()
  if (cql.length > 1500) {
    throw new Error('El filtro CQL generado es demasiado largo.')
  }
  if (/[;]|--|\/\*|\*\//.test(cql)) {
    throw new Error('El filtro CQL generado contiene caracteres no permitidos.')
  }
  if (/\b(EXISTS|INTERSECTS|DWITHIN|BEYOND|WITHIN|TOUCHES|CROSSES|OVERLAPS|DISJOINT|RELATE|BBOX|ENVELOPE|POINT|LINESTRING|POLYGON|MULTIPOINT|MULTILINESTRING|MULTIPOLYGON)\b/i.test(cql)) {
    throw new Error(
      'El filtro CQL contiene operadores espaciales no permitidos. Para relaciones espaciales usá capa_referencia y relacion_espacial, no EXISTS ni geometrías en filtro_cql.'
    )
  }
  return cql
}

const cqlKeywords = new Set([
  'and', 'or', 'not', 'in', 'like', 'ilike', 'is', 'null', 'true', 'false', 'between'
])

// Extrae posibles atributos usados antes de operadores CQL para validarlos contra el esquema real.
function extractCqlAttributeCandidates(cql) {
  const withoutStrings = (cql || '').replace(/'([^'\\]|\\.)*'/g, "''")
  const matches = withoutStrings.matchAll(
    /([A-Za-z_][A-Za-z0-9_]*)\s*(?:=|<>|!=|<=|>=|<|>|LIKE|ILIKE|IN|IS|BETWEEN)\b/gi
  )
  return [...matches].map((match) => match[1])
}

function validateCqlAttributes(cql, allowedAttributes, layerTitle) {
  if (!allowedAttributes?.length || !cql) return

  const allowed = new Set(allowedAttributes.map((name) => name.toLowerCase()))
  const invalid = [
    ...new Set(
      extractCqlAttributeCandidates(cql).filter(
        (name) => !allowed.has(name.toLowerCase()) && !cqlKeywords.has(name.toLowerCase())
      )
    )
  ]

  if (invalid.length) {
    const available = allowedAttributes.slice(0, 30).join(', ')
    const suffix = allowedAttributes.length > 30 ? '...' : ''
    throw new Error(
      `El filtro CQL usa atributos no disponibles en "${layerTitle}": ${invalid.join(', ')}. ` +
        `Atributos disponibles: ${available}${suffix}`
    )
  }
}

function resolveBaseEndpoint() {
  return normalizeWmsEndpoint(props.catalogEndpoint || props.wmsUrl)
}

function resolveLayer(requestedName) {
  const wanted = (requestedName || '').trim()
  if (!wanted) return null

  const active = props.activeLayers.find(
    (layer) => layer.name === wanted || layer.title.toLowerCase() === wanted.toLowerCase()
  )
  if (active) {
    return { name: active.name, title: active.title, endpoint: active.endpoint }
  }

  const catalog = props.catalogLayers.find(
    (layer) =>
      layer.name === wanted ||
      layer.name.toLowerCase() === wanted.toLowerCase() ||
      layer.title.toLowerCase() === wanted.toLowerCase()
  )

  if (catalog) {
    return { name: catalog.name, title: catalog.title, endpoint: resolveBaseEndpoint() }
  }

  return null
}

const HEALTH_LAYER_PATTERN = /efectores_de_salud/

function planTargetName(plan) {
  if (plan?.capa) return plan.capa
  const first = Array.isArray(plan?.capas)
    ? plan.capas.find((item) => item?.capa || typeof item === 'string')
    : null
  return typeof first === 'string' ? first : first?.capa
}

function planTargetLayer(plan) {
  const name = planTargetName(plan)
  return name ? resolveLayer(name) : null
}

// Usa la capa/grupo de salud detectado solo como fallback si el plan no tiene objetivo válido.
function applyHealthTargetFallback(plan, health) {
  if (!health) return
  const healthLayerNames = health.layers?.length ? health.layers : health.name ? [health.name] : []
  const healthLayers = healthLayerNames.map((name) => resolveLayer(name)).filter(Boolean)
  if (!healthLayers.length) return

  if (plan.operacion === 'mostrar_capas') {
    const items = Array.isArray(plan.capas) ? plan.capas : plan.capa ? [{ capa: plan.capa }] : []
    const hasValidTarget = items.some((item) => {
      const name = typeof item === 'string' ? item : item?.capa
      return name && resolveLayer(name)
    })
    if (!hasValidTarget) {
      plan.capas = healthLayers.map((layer) => ({
        capa: layer.name,
        filtro_cql: '',
        max_features: plan.max_features || 500
      }))
      plan.capa = undefined
    }
    return
  }

  if (plan.operacion !== 'filtrar_relacion') return

  const targetName = planTargetName(plan)
  const targetLayer = targetName ? resolveLayer(targetName) : null
  if (targetLayer) return

  if (healthLayers.length === 1) {
    plan.capa = healthLayers[0].name
    plan.filtro_cql = plan.filtro_cql || ''
    plan.max_features = plan.max_features || 500
    if (Array.isArray(plan.capas)) {
      plan.capas = plan.capas.filter((item) => {
        const name = typeof item === 'string' ? item : item?.capa
        return name && name !== targetName
      })
    }
    return
  }

  plan.targets = healthLayers.map((layer) => ({
    capa: layer.name,
    filtro_cql: '',
    max_features: 500
  }))
  plan.capa = undefined
  if (Array.isArray(plan.capas)) {
    plan.capas = []
  }
}

// Convierte mostrar_capas en filtrar_relacion cuando la pregunta pide una relación espacial.
function ensureFiltrarRelacion(plan, relation) {
  if (plan.operacion === 'mostrar_capas') {
    const items = Array.isArray(plan.capas)
      ? plan.capas
      : plan.capa
        ? [{ capa: plan.capa, filtro_cql: plan.filtro_cql, max_features: plan.max_features }]
        : []

    if (items.length > 1) {
      plan.targets = items
        .map((item) => {
          const spec = typeof item === 'string' ? { capa: item } : item
          return spec?.capa
            ? { capa: spec.capa, filtro_cql: spec.filtro_cql || '', max_features: spec.max_features || plan.max_features }
            : null
        })
        .filter(Boolean)
      plan.capa = undefined
      plan.capas = []
      plan.operacion = 'filtrar_relacion'
    } else {
      const target = items[0]
      if (!target) return
      const targetSpec = typeof target === 'string' ? { capa: target } : target
      plan.capa = targetSpec.capa
      plan.filtro_cql = targetSpec.filtro_cql || plan.filtro_cql || ''
      plan.max_features = targetSpec.max_features || plan.max_features
      plan.capas = []
      plan.operacion = 'filtrar_relacion'
    }
  }

  if (relation) {
    plan.relacion_espacial = relation
  }
}

// Aplica reglas determinísticas de entidades nombradas sobre el plan de Gemini.
function applyEntityRules(plan, question) {
  if (!plan || plan.operacion === 'responder') return plan

  const entities = detectQueryEntities(question)
  applyHealthTargetFallback(plan, entities.health)

  const targetLayer = planTargetLayer(plan)

  if (entities.departamento) {
    const referenceLayer = resolveLayer('geonode:_38_jujuy_departamentos')
    if (referenceLayer && targetLayer?.name !== referenceLayer.name) {
      plan.capa_referencia = referenceLayer.name
      plan.filtro_referencia = `fna ILIKE '%${entities.departamento}%'`
      const relation = entities.relationHint === 'cerca_de' || entities.relationHint === 'interseca'
        ? entities.relationHint
        : 'dentro_de'
      ensureFiltrarRelacion(plan, relation)
    }
  }

  if (entities.corredorBioceanico) {
    const referenceLayer = resolveLayer(entities.corredorBioceanico.layer)
    const hasRelationIntent = Boolean(entities.relationHint) || plan.operacion === 'filtrar_relacion'
    if (referenceLayer && hasRelationIntent && targetLayer?.name !== referenceLayer.name) {
      plan.capa_referencia = referenceLayer.name
      if (!entities.departamento) {
        plan.filtro_referencia = ''
      }
      plan.relacion_espacial = 'cerca_de'
      if (!plan.buffer_metros) {
        plan.buffer_metros = entities.corredorBioceanico.bufferMeters || DEFAULT_NEAR_BUFFER_METERS
      }
      ensureFiltrarRelacion(plan, 'cerca_de')
    }
  }

  if (entities.fibraOptica) {
    const referenceLayer = resolveLayer(entities.fibraOptica.layer)
    const hasRelationIntent = Boolean(entities.relationHint) || plan.operacion === 'filtrar_relacion'
    if (referenceLayer && hasRelationIntent && targetLayer?.name !== referenceLayer.name) {
      plan.capa_referencia = referenceLayer.name
      if (!entities.departamento) {
        plan.filtro_referencia = ''
      }
      plan.relacion_espacial = 'cerca_de'
      if (!plan.buffer_metros) {
        plan.buffer_metros = entities.fibraOptica.bufferMeters || DEFAULT_NEAR_BUFFER_METERS
      }
      ensureFiltrarRelacion(plan, 'cerca_de')
    }
  }

  return plan
}

async function getFeatureTypeSchema(wfsEndpoint, typeName) {
  const key = `${wfsEndpoint}|${typeName}`
  if (!schemaCache.has(key)) {
    schemaCache.set(
      key,
      describeFeatureType(wfsEndpoint, typeName).catch(() => null)
    )
  }
  return schemaCache.get(key)
}

function formatSchemaAttributes(properties) {
  if (!Array.isArray(properties)) return []

  return properties
    .filter((property) => property.name && !property.type.startsWith('gml:'))
    .slice(0, 60)
    .map((property) => `${property.name}:${property.type || 'desconocido'}`)
}

function geometryTypeFromProperties(properties) {
  const geometryProperty = Array.isArray(properties)
    ? properties.find((property) => String(property.type || '').startsWith('gml:'))
    : null
  if (!geometryProperty) return 'Desconocida'
  return String(geometryProperty.type).replace(/^gml:/i, '') || 'Desconocida'
}

async function buildGeminiContext() {
  if (!props.catalogLayers.length) {
    throw new Error('Primero conectá el catálogo WMS/WFS para que la IA conozca las capas reales.')
  }

  const endpoint = resolveBaseEndpoint()
  const wfsEndpoint = wfsEndpointFromWms(endpoint)

  const layerContexts = await Promise.all(
    props.catalogLayers.map(async (layer) => {
      const properties = await getFeatureTypeSchema(wfsEndpoint, layer.name)
      return {
        name: layer.name,
        title: layer.title,
        geometria: geometryTypeFromProperties(properties),
        atributos: formatSchemaAttributes(properties)
      }
    })
  )

  const attributeNamesByLayer = new Map(
    layerContexts.map((layer) => [
      layer.name,
      layer.atributos.map((attribute) => attribute.split(':')[0])
    ])
  )

  return { endpoint, wfsEndpoint, layerContexts, attributeNamesByLayer }
}

function buildSystemInstruction(layerContexts) {
  return `Sos un asistente para un visor de IDEJuy basado en GeoServer OGC.
Tu única salida debe ser un objeto JSON válido, sin markdown ni texto adicional.

Capas WFS reales disponibles (name/title/geometria/atributos ya verificados):
${JSON.stringify(layerContexts)}

Aliases/referencias frecuentes del catálogo semántico:
${catalogPromptSummary}

Operaciones permitidas para "operacion":
- "mostrar_capas": mostrar una o varias capas sin relación espacial. Usá "capas" como array de {capa, filtro_cql, max_features}. No uses capa_referencia.
- "filtrar_relacion": consultar una capa objetivo dentro/cerca/intersectando una referencia. Usá capa, filtro_cql, capa_referencia, filtro_referencia, relacion_espacial y buffer_metros si corresponde.
- "responder": la pregunta no es una búsqueda de datos geográficos; solo devolvé explicacion.

Reglas estrictas:
- Usá siempre "name" exacto de la lista para capa/capa_referencia y respetá el campo geometria.
- "filtro_cql" y "filtro_referencia" deben ser filtros CQL de atributos solamente.
- Nunca uses en CQL operadores espaciales ni literales de geometría: EXISTS, INTERSECTS, DWITHIN, BEYOND, WITHIN, TOUCHES, CROSSES, OVERLAPS, DISJOINT, RELATE, BBOX, ENVELOPE, POINT, LINESTRING, POLYGON, MULTIPOINT, MULTILINESTRING, MULTIPOLYGON.
- Para "mostrame A y B" usá "mostrar_capas" con dos elementos en "capas"; nunca pongas la segunda capa en capa_referencia.
- "dentro_de" e "interseca" exigen capa_referencia con geometria Polygon o MultiPolygon.
- "cerca_de" acepta cualquier geometria de referencia y requiere buffer_metros en metros; si el usuario no indica distancia, usá ${DEFAULT_NEAR_BUFFER_METERS}.
- Si el usuario menciona un departamento por nombre, usá capa_referencia "geonode:_38_jujuy_departamentos" y filtro_referencia "fna ILIKE '%Nombre%'".
- Si menciona corredor bioceánico/CBC, usá capa_referencia "geonode:red_vial_cbc" y relacion_espacial "cerca_de" con buffer_metros.
- Ejemplo "escuelas dentro del departamento Humahuaca": {"operacion":"filtrar_relacion","explicacion":"...","capa":"geonode:establecimientos_educativos_26092025","filtro_cql":"","capa_referencia":"geonode:_38_jujuy_departamentos","filtro_referencia":"fna ILIKE '%Humahuaca%'","relacion_espacial":"dentro_de","max_features":500}
- Ejemplo "mostrame traza de fibra y localidades": {"operacion":"mostrar_capas","explicacion":"...","capas":[{"capa":"geonode:traza_de_fibra_optica","filtro_cql":"","max_features":500},{"capa":"geonode:localidades_censales_puntos_jujuy","filtro_cql":"","max_features":500}]}
- No inventes capas, atributos ni valores.`
}

// Extrae objetos JSON balanceados e ignora texto/markdown alrededor.
// Prefiere el objeto que contiene el plan esperado por el asistente.
function extractJsonObject(text) {
  const candidates = []
  let index = 0

  while (index < text.length) {
    if (text[index] !== '{') {
      index += 1
      continue
    }

    let depth = 0
    let inString = false
    let escaped = false
    let end = -1

    for (let i = index; i < text.length; i++) {
      const char = text[i]
      if (inString) {
        if (escaped) {
          escaped = false
        } else if (char === '\\') {
          escaped = true
        } else if (char === '"') {
          inString = false
        }
        continue
      }
      if (char === '"') {
        inString = true
        continue
      }
      if (char === '{') depth += 1
      if (char === '}') {
        depth -= 1
        if (depth === 0) {
          end = i
          break
        }
      }
    }

    if (end === -1) {
      index += 1
      continue
    }

    candidates.push(text.slice(index, end + 1))
    index = end + 1
  }

  if (!candidates.length) return null
  return (
    candidates.find((candidate) => /"operacion"|"ejecutar_wfs"/.test(candidate)) ||
    candidates[candidates.length - 1]
  )
}

function parseGeminiPlan(rawText) {
  let text = rawText.trim()
  text = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()

  const jsonText = extractJsonObject(text)
  if (!jsonText) {
    throw new Error('Gemini no devolvió un JSON válido.')
  }

  const plan = JSON.parse(jsonText)

  if (!validOperations.includes(plan.operacion)) {
    if (typeof plan.ejecutar_wfs === 'boolean') {
      plan.operacion = plan.ejecutar_wfs
        ? plan.capa_referencia
          ? 'filtrar_relacion'
          : 'mostrar_capas'
        : 'responder'
      if (plan.operacion === 'mostrar_capas' && !Array.isArray(plan.capas) && plan.capa) {
        plan.capas = [{ capa: plan.capa, filtro_cql: plan.filtro_cql, max_features: plan.max_features }]
      }
    } else {
      throw new Error('La respuesta de Gemini no tiene una operación válida.')
    }
  }

  return plan
}

function collectPropertyKeys(features, limit = 80) {
  const keys = []
  for (const feature of features.slice(0, limit)) {
    for (const key of Object.keys(feature.properties || {})) {
      if (!keys.includes(key)) keys.push(key)
    }
  }
  return keys.slice(0, 14)
}

function featureToRow(feature) {
  return {
    id: feature.id ?? null,
    ...(feature.properties || {}),
    ...(Number.isFinite(feature.distanceMeters)
      ? { _distancia_metros: Math.round(feature.distanceMeters) }
      : {})
  }
}

// Mantiene la forma { id, properties } que usa FeaturePanel para tablas verticales.
function featureToPanelFeature(feature) {
  return {
    id: feature.id ?? null,
    properties: {
      ...(feature.properties || {}),
      ...(Number.isFinite(feature.distanceMeters)
        ? { _distancia_metros: Math.round(feature.distanceMeters) }
        : {})
    }
  }
}

function clampMaxFeatures(value) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return 300
  return Math.min(Math.max(Math.floor(parsed), 1), 2000)
}

function clampBufferMeters(value) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_NEAR_BUFFER_METERS
  return Math.min(Math.max(Math.floor(parsed), 10), 100000)
}

function buildLayerResult({ layer, features, truncated, query, referenceGeojson = null }) {
  return {
    title: layer.title,
    layerName: layer.name,
    count: features.length,
    truncated,
    fields: collectPropertyKeys(features),
    rows: features.slice(0, 80).map(featureToRow),
    features: features.slice(0, 80).map(featureToPanelFeature),
    geojson: featuresToGeoJson(features),
    referenceGeojson,
    query
  }
}

async function fetchTargetFeatures(layer, filtroCql, maxFeatures, bbox, context) {
  validateCqlAttributes(filtroCql, context.attributeNamesByLayer?.get(layer.name), layer.title)
  const endpoint = wfsEndpointFromWms(layer.endpoint || context.wfsEndpoint)
  return fetchWfsFeatures({
    endpoint,
    typeName: layer.name,
    cqlFilter: filtroCql,
    maxFeatures,
    bbox
  })
}

function executionMessage(plan, results, errors) {
  const total = results.reduce((sum, result) => sum + (result.count || 0), 0)
  let message = `${plan.explicacion ? `${plan.explicacion} ` : ''}Resultado: ${total} elemento${total === 1 ? '' : 's'} en ${results.length} capa${results.length === 1 ? '' : 's'}.`
  if (errors.length) {
    message += ` No se pudo consultar: ${errors.join(' | ')}`
  }
  return message
}

async function executeMostrarCapas(plan, context) {
  const requested = Array.isArray(plan.capas) ? plan.capas : plan.capa ? [{ capa: plan.capa }] : []
  const items = requested
    .map((item) => (typeof item === 'string' ? { capa: item } : item))
    .filter((item) => item?.capa)

  if (!items.length) {
    throw new Error('La IA no especificó ninguna capa para mostrar.')
  }

  const results = []
  const errors = []
  const limitedItems = items.slice(0, 5)
  if (items.length > limitedItems.length) {
    errors.push(`Se limitaron a las primeras ${limitedItems.length} capas solicitadas.`)
  }

  for (const item of limitedItems) {
    try {
      const layer = resolveLayer(item.capa)
      if (!layer) throw new Error(`capa inexistente: ${item.capa}`)
      const filtroCql = sanitizeCql(item.filtro_cql || plan.filtro_cql || '')
      const maxFeatures = clampMaxFeatures(item.max_features || plan.max_features || 300)
      const collection = await fetchTargetFeatures(layer, filtroCql, maxFeatures, null, context)
      results.push(
        buildLayerResult({
          layer,
          features: collection.features,
          truncated: collection.features.length >= maxFeatures,
          query: { capa: layer.name, filtroCql }
        })
      )
    } catch (error) {
      errors.push(`${item.capa}: ${error.message}`)
    }
  }

  if (!results.length && errors.length) {
    throw new Error(errors.join(' | '))
  }

  return {
    payload: {
      operation: 'mostrar_capas',
      explanation: plan.explicacion || '',
      results,
      errors
    },
    message: executionMessage(plan, results, errors)
  }
}

async function executeFiltrarRelacion(plan, context) {
  const targetSpec = plan.capa
    ? { capa: plan.capa, filtro_cql: plan.filtro_cql, max_features: plan.max_features }
    : Array.isArray(plan.capas)
      ? plan.capas[0]
      : null

  if (!targetSpec?.capa) {
    throw new Error('La IA no especificó la capa objetivo para la relación espacial.')
  }

  const layer = resolveLayer(targetSpec.capa)
  if (!layer) {
    throw new Error('La IA seleccionó una capa objetivo que no existe en el catálogo IDEJuy.')
  }

  const referenceCandidates = Array.isArray(plan.capas)
    ? plan.capas.map((item) => (typeof item === 'string' ? { capa: item } : item))
    : []
  const referenceSpec = referenceCandidates.find(
    (item) => item?.capa && item.capa !== targetSpec.capa
  )
  const referenceName =
    plan.capa_referencia ||
    plan.referencia ||
    plan.capaReferencia ||
    plan.area_referencia ||
    referenceSpec?.capa
  const referenceLayer = referenceName ? resolveLayer(referenceName) : null
  const effectiveReferenceFilter =
    plan.filtro_referencia || plan.filtroReferencia || referenceSpec?.filtro_cql || ''

  if (!referenceLayer) {
    throw new Error('La IA no especificó una capa de referencia válida para la relación espacial.')
  }

  const rawRelation = String(plan.relacion_espacial || 'dentro_de').trim().toLowerCase()
  const relation = rawRelation.includes('cerca')
    ? 'cerca_de'
    : rawRelation.includes('intersec') || rawRelation.includes('cruza') || rawRelation.includes('cruce')
      ? 'interseca'
      : rawRelation.includes('dentro') || rawRelation.includes('within')
        ? 'dentro_de'
        : rawRelation
  const allowedRelations = ['dentro_de', 'interseca', 'cerca_de']
  if (!allowedRelations.includes(relation)) {
    throw new Error(`Relación espacial no soportada: ${plan.relacion_espacial}`)
  }

  const bufferMeters = relation === 'cerca_de' ? clampBufferMeters(plan.buffer_metros) : null
  const filtroCql = sanitizeCql(targetSpec.filtro_cql || '')
  const referenceFilter = sanitizeCql(effectiveReferenceFilter || '')
  const maxFeatures = clampMaxFeatures(
    targetSpec.max_features || plan.max_features || (relation === 'cerca_de' ? 1500 : 800)
  )

  validateCqlAttributes(filtroCql, context.attributeNamesByLayer?.get(layer.name), layer.title)
  validateCqlAttributes(
    referenceFilter,
    context.attributeNamesByLayer?.get(referenceLayer.name),
    referenceLayer.title
  )

  const referenceEndpoint = wfsEndpointFromWms(referenceLayer.endpoint || context.wfsEndpoint)
  const referenceCollection = await fetchWfsFeatures({
    endpoint: referenceEndpoint,
    typeName: referenceLayer.name,
    cqlFilter: referenceFilter,
    maxFeatures: relation === 'cerca_de' ? 500 : 10
  })

  const referenceGeojson = featuresToGeoJson(referenceCollection.features)
  const referenceGeometries = referenceCollection.features
    .map((feature) => feature.geometry)
    .filter(Boolean)

  if (!referenceGeometries.length) {
    throw new Error('No se encontró geometría válida en la capa de referencia.')
  }

  let referencePolygons = []
  let bbox = null
  const referenceBbox = getGeoJsonBbox(referenceGeojson)

  if (relation === 'cerca_de') {
    const expandedBbox = expandBboxDegrees(referenceBbox, bufferMeters)
    bbox = expandedBbox ? `${expandedBbox.join(',')},EPSG:4326` : null
  } else {
    referencePolygons = flattenReferencePolygons(referenceGeometries)
    if (!referencePolygons.length) {
      throw new Error(
        `La capa de referencia "${referenceLayer.title}" no tiene geometría poligonal. ` +
          'Para "dentro de" o "interseca" usá departamentos, radios o fracciones censales.'
      )
    }
    bbox = referenceBbox ? `${referenceBbox.join(',')},EPSG:4326` : null
  }

  const targetCollection = await fetchTargetFeatures(layer, filtroCql, maxFeatures, bbox, context)
  let features = []
  let truncated = targetCollection.features.length >= maxFeatures

  const isSelfReference = layer.name === referenceLayer.name
  if (relation === 'cerca_de') {
    features = isSelfReference
      ? targetCollection.features
      : filterFeaturesByDistance(targetCollection.features, referenceGeometries, bufferMeters)
  } else {
    features = filterFeaturesByReference(targetCollection.features, referencePolygons)
  }

  const result = buildLayerResult({
    layer,
    features,
    truncated,
    referenceGeojson,
    query: {
      capa: layer.name,
      filtroCql,
      capaReferencia: referenceLayer.name,
      filtroReferencia: referenceFilter,
      relacion: relation,
      bufferMetros: bufferMeters
    }
  })

  return {
    payload: {
      operation: 'filtrar_relacion',
      explanation: plan.explicacion || '',
      results: [result],
      errors: []
    },
    message: executionMessage(plan, [result], [])
  }
}

// Ejecuta una relación espacial sobre varios targets reutilizando la misma referencia.
async function executeFiltrarRelacionMulti(plan, context) {
  const results = []
  const errors = []

  for (const target of plan.targets || []) {
    const targetSpec = typeof target === 'string' ? { capa: target } : target
    if (!targetSpec?.capa) continue

    try {
      const singlePlan = {
        ...plan,
        capa: targetSpec.capa,
        filtro_cql: targetSpec.filtro_cql || '',
        max_features: targetSpec.max_features || plan.max_features,
        targets: undefined
      }
      const executed = await executeFiltrarRelacion(singlePlan, context)
      results.push(...(executed.payload?.results || []))
      errors.push(...(executed.payload?.errors || []))
    } catch (error) {
      errors.push(`${targetSpec.capa}: ${error.message}`)
    }
  }

  if (!results.length && errors.length) {
    throw new Error(errors.join(' | '))
  }

  return {
    payload: {
      operation: 'filtrar_relacion',
      explanation: plan.explicacion || '',
      results,
      errors
    },
    message: executionMessage(plan, results, errors)
  }
}

async function executePlan(plan, context) {
  if (plan.operacion === 'mostrar_capas') {
    return executeMostrarCapas(plan, context)
  }
  if (plan.operacion === 'filtrar_relacion') {
    if (Array.isArray(plan.targets) && plan.targets.length > 1) {
      return executeFiltrarRelacionMulti(plan, context)
    }
    return executeFiltrarRelacion(plan, context)
  }
  return { message: plan.explicacion || 'La pregunta no corresponde a una consulta WFS.' }
}

// Pide a Gemini una única corrección cuando el plan generado no se pudo ejecutar en WFS.
async function repairPlan(question, failedPlan, error, context) {
  try {
    const rawPlan = await askGemini({
      systemInstruction:
        buildSystemInstruction(context.layerContexts) +
        '\n\nLa respuesta JSON anterior no se pudo ejecutar. Devolvé únicamente el JSON corregido.',
      userText: `Pregunta original: ${question}\nJSON anterior: ${JSON.stringify(failedPlan)}\nError: ${error.message}`,
      generationConfig: {
        responseSchema: geminiResponseSchema,
        maxOutputTokens: 4000,
        temperature: 0
      }
    })
    return applyEntityRules(parseGeminiPlan(rawPlan), question)
  } catch {
    return null
  }
}

async function processQuestion(question) {
  const context = await buildGeminiContext()

  // Fast-path determinístico para patrones de alta confianza del catálogo.
  const deterministicPlan = buildDeterministicPlan(question, resolveLayer)
  if (deterministicPlan) {
    return executePlan(deterministicPlan, context)
  }

  const rawPlan = await askGemini({
    systemInstruction: buildSystemInstruction(context.layerContexts),
    userText: `Pregunta del usuario: ${question}\n\nRespondé únicamente con el JSON solicitado.`,
    generationConfig: {
      responseSchema: geminiResponseSchema,
      maxOutputTokens: 4000,
      temperature: 0
    }
  })

  let plan
  try {
    plan = applyEntityRules(parseGeminiPlan(rawPlan), question)
  } catch (error) {
    const repairedPlan = await repairPlan(question, { respuesta_cruda: rawPlan }, error, context)
    if (!repairedPlan) throw error
    plan = repairedPlan
  }

  if (plan.operacion === 'responder') {
    return { message: plan.explicacion || 'La pregunta no corresponde a una consulta WFS.' }
  }

  try {
    return await executePlan(plan, context)
  } catch (error) {
    const repairedPlan = await repairPlan(question, plan, error, context)
    if (!repairedPlan) throw error
    if (repairedPlan.operacion === 'responder') {
      return { message: repairedPlan.explicacion || error.message }
    }
    return executePlan(repairedPlan, context)
  }
}

async function send(text) {
  const question = (typeof text === 'string' ? text : input.value).trim()
  if (!question || loading.value || missingApiKey.value) return

  input.value = ''
  messages.value.push({ role: 'user', text: question })
  loading.value = true

  try {
    const result = await processQuestion(question)
    messages.value.push({ role: 'assistant', text: result.message })
    if (result.payload) {
      emit('ai-results', result.payload)
    }
  } catch (error) {
    messages.value.push({
      role: 'assistant',
      text: `No pude completar la consulta: ${error.message}`
    })
  } finally {
    loading.value = false
  }
}

function clearResults() {
  emit('clear-results')
  messages.value.push({ role: 'assistant', text: 'Limpié los resultados del mapa y del panel.' })
}
</script>

<template>
  <div class="ai-chat" :class="{ open: isOpen }">
    <button
      v-if="!isOpen"
      class="ai-chat-fab"
      title="Abrir asistente IA"
      aria-label="Abrir asistente IA"
      @click="isOpen = true"
    >
      IA
    </button>

    <section v-else class="ai-chat-panel" aria-label="Asistente IA IDEJuy">
      <header class="ai-chat-header">
        <div>
          <h2>Asistente IDEJuy</h2>
          <span>Gemini + WFS</span>
        </div>
        <div class="ai-chat-actions">
          <button class="button secondary small" :disabled="loading" @click="clearResults">
            Limpiar resultados
          </button>
          <button class="button secondary small" title="Minimizar chat" @click="isOpen = false">
            —
          </button>
        </div>
      </header>

      <p v-if="missingApiKey" class="ai-warning">
        Falta configurar <code>VITE_GEMINI_API_KEY</code> en el archivo <code>.env</code>.
      </p>

      <div ref="messagesElement" class="ai-messages">
        <div
          v-for="(message, index) in messages"
          :key="index"
          class="ai-message"
          :class="message.role"
        >
          {{ message.text }}
        </div>
        <div v-if="loading" class="ai-message assistant">Consultando Gemini y WFS...</div>
      </div>

      <div class="ai-chips">
        <button
          v-for="example in exampleQuestions"
          :key="example"
          class="ai-chip"
          :disabled="loading || missingApiKey"
          @click="send(example)"
        >
          {{ example }}
        </button>
      </div>

      <form class="ai-form" @submit.prevent="send()">
        <input
          v-model="input"
          class="ai-input"
          type="text"
          placeholder="Escribí una consulta en español..."
          :disabled="loading || missingApiKey"
        />
        <button class="button" type="submit" :disabled="loading || missingApiKey || !input.trim()">
          Enviar
        </button>
      </form>
    </section>
  </div>
</template>
