// Plan determinístico de alta confianza.
// Devuelve un plan compatible con el contrato del asistente o null si no aplica.

import { detectQueryEntities } from './entityResolver.js'
import { queryCatalog } from '../data/queryCatalog.js'

const departamentoReference = queryCatalog.referenceEntities.find((item) => item.id === 'departamento')

function mentionedLayers(entities) {
  const layers = new Set()
  if (entities.target?.layer) layers.add(entities.target.layer)
  if (entities.health?.name) layers.add(entities.health.name)
  for (const layer of entities.health?.layers || []) layers.add(layer)
  if (entities.corredorBioceanico?.layer) layers.add(entities.corredorBioceanico.layer)
  if (entities.fibraOptica?.layer) layers.add(entities.fibraOptica.layer)
  if (entities.departamento && departamentoReference?.layer) layers.add(departamentoReference.layer)
  return layers
}

function pickReference(entities) {
  const hasInfrastructure = entities.corredorBioceanico || entities.fibraOptica
  const preferInfrastructure = hasInfrastructure && entities.relationHint === 'cerca_de'

  if (entities.departamento && !preferInfrastructure && departamentoReference) {
    const relation =
      entities.relationHint === 'cerca_de' || entities.relationHint === 'interseca'
        ? entities.relationHint
        : 'dentro_de'
    return {
      id: 'departamento',
      layer: departamentoReference.layer,
      filtro: `${departamentoReference.filterAttribute} ILIKE '%${entities.departamento}%'`,
      relation,
      buffer: null
    }
  }

  if (entities.corredorBioceanico) {
    return {
      id: 'corredorBioceanico',
      layer: entities.corredorBioceanico.layer,
      filtro: '',
      relation: 'cerca_de',
      buffer: entities.corredorBioceanico.bufferMeters || queryCatalog.defaults?.nearBufferMeters || 2000
    }
  }

  if (entities.fibraOptica) {
    return {
      id: 'fibraOptica',
      layer: entities.fibraOptica.layer,
      filtro: '',
      relation: 'cerca_de',
      buffer: entities.fibraOptica.bufferMeters || queryCatalog.defaults?.nearBufferMeters || 2000
    }
  }

  return null
}

function targetCandidates(entities, referenceLayer) {
  const candidates = []
  if (entities.target?.layer && entities.target.layer !== referenceLayer) {
    candidates.push(entities.target.layer)
  }
  const healthLayers = entities.health?.layers?.length
    ? entities.health.layers
    : entities.health?.name
      ? [entities.health.name]
      : []
  for (const name of healthLayers) {
    if (name !== referenceLayer) candidates.push(name)
  }
  return candidates
}

function firstResolvableLayer(candidates, resolveLayer) {
  for (const name of candidates) {
    const layer = resolveLayer(name)
    if (layer) return layer
  }
  return null
}

function deterministicMessage(question) {
  return `Plan determinístico aplicado a: ${question}`
}

// Evita fast-path cuando la pregunta pide filtros atributivos que el plan simple no modela.
function hasExtraFilterHint(question) {
  const lower = (question || '').toLowerCase()
  return /\b(con|mayor|menor|superficie|poblacion|cantidad|numero|primarias|secundarias|nombre|codigo|cue)\b/.test(lower)
}

// Intenta construir un plan sin llamar al LLM para patrones de alta confianza.
export function buildDeterministicPlan(question, resolveLayer) {
  const entities = detectQueryEntities(question)
  if (hasExtraFilterHint(question)) return null
  const reference = pickReference(entities)
  const mentioned = mentionedLayers(entities)

  if (reference) {
    const candidates = targetCandidates(entities, reference.layer)
    const isInfrastructure = reference.id !== 'departamento'
    const wantsRelation = isInfrastructure ? Boolean(entities.relationHint) : candidates.length > 0

    if (wantsRelation && candidates.length) {
      // Solo fast-path para relaciones simples de dos capas; casos más ambiguos van a Gemini.
      if (mentioned.size > 2 && !(entities.health?.layers?.length && mentioned.size <= 5)) return null
      const uniqueCandidates = [...new Set(candidates)]
      const resolvedTargets = uniqueCandidates
        .map((name) => resolveLayer(name))
        .filter(Boolean)
      const referenceLayer = resolveLayer(reference.layer)
      if (resolvedTargets.length && referenceLayer) {
        const targetSpecs = resolvedTargets.map((layer) => ({
          capa: layer.name,
          filtro_cql: '',
          max_features: reference.relation === 'cerca_de' ? 1500 : 800
        }))
        const basePlan = {
          operacion: 'filtrar_relacion',
          explicacion: deterministicMessage(question),
          capa_referencia: referenceLayer.name,
          filtro_referencia: reference.filtro || '',
          relacion_espacial: reference.relation,
          ...(reference.buffer ? { buffer_metros: reference.buffer } : {}),
          max_features: reference.relation === 'cerca_de' ? 1500 : 800
        }
        if (targetSpecs.length === 1) {
          return { ...basePlan, capa: targetSpecs[0].capa, filtro_cql: targetSpecs[0].filtro_cql }
        }
        return { ...basePlan, targets: targetSpecs }
      }
    }
  }

  // Salud genérica sin relación muestra las cuatro capas de efectores.
  if (entities.health?.layers?.length && mentioned.size === entities.health.layers.length) {
    const healthSpecs = entities.health.layers
      .map((name) => resolveLayer(name))
      .filter(Boolean)
      .map((layer) => ({ capa: layer.name, filtro_cql: '', max_features: 500 }))
    if (healthSpecs.length) {
      return {
        operacion: 'mostrar_capas',
        explicacion: deterministicMessage(question),
        capas: healthSpecs
      }
    }
  }

  // Mostrar una sola capa/referencia cuando no hay relación ni ambigüedad.
  if (mentioned.size === 1) {
    const layerName =
      entities.target?.layer ||
      entities.health?.name ||
      (entities.departamento ? departamentoReference?.layer : null) ||
      entities.corredorBioceanico?.layer ||
      entities.fibraOptica?.layer

    const layer = layerName ? resolveLayer(layerName) : null
    if (layer) {
      const filtroCql =
        entities.departamento && layer.name === departamentoReference?.layer
          ? `${departamentoReference.filterAttribute} ILIKE '%${entities.departamento}%'`
          : ''
      return {
        operacion: 'mostrar_capas',
        explicacion: deterministicMessage(question),
        capas: [
          {
            capa: layer.name,
            filtro_cql: filtroCql,
            max_features: entities.departamento ? 50 : 500
          }
        ]
      }
    }
  }

  return null
}
