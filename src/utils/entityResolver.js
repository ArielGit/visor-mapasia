// Resolución determinística de entidades nombradas frecuentes en las consultas.
// Las aliases y capas salen de src/data/queryCatalog.js.

import { queryCatalog } from '../data/queryCatalog.js'

const normalizeText = (value = '') =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const sortedDepartments = [...queryCatalog.departments].sort((a, b) => b.key.length - a.key.length)

function matchesAlias(normalized, alias) {
  const aliasNorm = normalizeText(alias)
  if (!aliasNorm) return false
  if (aliasNorm.length <= 3) {
    return new RegExp(`\\b${escapeRegExp(aliasNorm)}\\b`).test(normalized)
  }
  return normalized.includes(aliasNorm)
}

function anyAliasMatches(normalized, aliases = []) {
  return aliases.some((alias) => matchesAlias(normalized, alias))
}

// Detecta "departamento <nombre>" y devuelve el nombre canónico para filtro_referencia.
export function detectDepartamento(text) {
  const normalized = normalizeText(text)
  const match = normalized.match(/\b(?:departamento|depto|dpto)\s+(?:de\s+)?([a-zñü][a-zñü\s]{0,30})/)
  if (!match) return null

  const tail = match[1]
  for (const department of sortedDepartments) {
    if (new RegExp(`^${escapeRegExp(department.key)}\\b`).test(tail)) {
      return department.name
    }
  }

  return null
}

// Devuelve la entidad de referencia del catálogo que matchea el texto, si existe.
export function detectReferenceEntity(text, id) {
  const normalized = normalizeText(text)
  const entity = queryCatalog.referenceEntities.find((item) => item.id === id)
  if (!entity || !anyAliasMatches(normalized, entity.aliases)) return null
  return entity
}

export function detectCorredorBioceanico(text) {
  return detectReferenceEntity(text, 'corredorBioceanico')
}

export function detectFibraOptica(text) {
  return detectReferenceEntity(text, 'fibraOptica')
}

// Detecta la capa de salud según qualifiers explícitos.
// explicit=true cuando el usuario nombra CAPS/CIC/NODOS/puestos; si no, usa healthDefault.
export function detectHealthLayer(text) {
  const normalized = normalizeText(text)
  if (!/(salud|efector|caps|cic|nodo|puesto)/.test(normalized)) return null

  if (/\bcic\b|centro integrador/.test(normalized)) {
    return { name: queryCatalog.healthLayers.cic, explicit: true }
  }
  if (/\bnodos?\b/.test(normalized)) {
    return { name: queryCatalog.healthLayers.nodos, explicit: true }
  }
  if (/puestos? de salud|puesto de salud/.test(normalized)) {
    return { name: queryCatalog.healthLayers.puestos, explicit: true }
  }
  if (/\bcaps\b|atencion primaria|centro de atencion/.test(normalized)) {
    return { name: queryCatalog.healthLayers.caps, explicit: true }
  }
  if (/centros? de salud|salud publica|efectores de salud/.test(normalized)) {
    const group = queryCatalog.healthGroups?.salud
    if (group?.layers?.length) {
      return { group: 'salud', layers: group.layers, explicit: false }
    }
    return { name: queryCatalog.healthDefault || queryCatalog.healthLayers.caps, explicit: false }
  }

  return null
}

// Detecta una capa objetivo simple por aliases del catálogo.
// El orden de targetLayers prioriza entidades antes que infraestructura.
export function detectTargetLayer(text) {
  const normalized = normalizeText(text)
  for (const target of queryCatalog.targetLayers) {
    if (anyAliasMatches(normalized, target.aliases)) {
      return { id: target.id, layer: target.layer }
    }
  }
  return null
}

// Pista de relación espacial por palabras clave, sin decidir todavía la capa.
export function detectRelationHint(text) {
  const normalized = normalizeText(text)
  if (/(cerca|proxim|a menos de|radio de|alrededor)/.test(normalized)) return 'cerca_de'
  if (/(intersec|cruza|cruce|atraviesa|cruzan)/.test(normalized)) return 'interseca'
  if (/(dentro|en el departamento|en la provincia)/.test(normalized)) return 'dentro_de'
  return null
}

export function detectQueryEntities(question) {
  return {
    departamento: detectDepartamento(question),
    corredorBioceanico: detectCorredorBioceanico(question),
    fibraOptica: detectFibraOptica(question),
    health: detectHealthLayer(question),
    target: detectTargetLayer(question),
    relationHint: detectRelationHint(question)
  }
}
