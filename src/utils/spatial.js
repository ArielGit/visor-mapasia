// Utilidades geométricas simples en coordenadas EPSG:4326 (lng, lat).
// Se usan para filtrar client-side los resultados WFS dentro de una capa de referencia.

export function getGeoJsonBbox(geojson) {
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  let found = false

  function walk(value) {
    if (!Array.isArray(value)) return
    if (typeof value[0] === 'number' && typeof value[1] === 'number') {
      bounds.minX = Math.min(bounds.minX, value[0])
      bounds.minY = Math.min(bounds.minY, value[1])
      bounds.maxX = Math.max(bounds.maxX, value[0])
      bounds.maxY = Math.max(bounds.maxY, value[1])
      found = true
      return
    }
    value.forEach(walk)
  }

  if (geojson?.type === 'FeatureCollection') {
    geojson.features.forEach((feature) => walk(feature?.geometry?.coordinates))
  } else if (geojson?.type === 'Feature') {
    walk(geojson.geometry?.coordinates)
  } else {
    walk(geojson?.coordinates)
  }

  return found ? [bounds.minX, bounds.minY, bounds.maxX, bounds.maxY] : null
}

function collectPolygonsFromGeometry(geometry, output = []) {
  if (!geometry) return output

  if (geometry.type === 'Polygon') {
    output.push(geometry.coordinates)
  } else if (geometry.type === 'MultiPolygon') {
    geometry.coordinates.forEach((polygon) => output.push(polygon))
  } else if (geometry.type === 'GeometryCollection') {
    geometry.geometries.forEach((child) => collectPolygonsFromGeometry(child, output))
  }

  return output
}

export function flattenReferencePolygons(geometries) {
  const polygons = []
  geometries.forEach((geometry) => collectPolygonsFromGeometry(geometry, polygons))
  return polygons
}

function pointInRing(point, ring) {
  const [x, y] = point
  let inside = false

  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    const intersects = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
    if (intersects) inside = !inside
  }

  return inside
}

export function pointInPolygon(point, polygon) {
  if (!polygon?.length || !pointInRing(point, polygon[0])) return false
  return !polygon.slice(1).some((hole) => pointInRing(point, hole))
}

function pointInAnyPolygon(point, polygons) {
  return polygons.some((polygon) => pointInPolygon(point, polygon))
}

function collectPositions(geometry, output = []) {
  if (!geometry) return output

  const pushCoordinates = (coordinates) => {
    if (!Array.isArray(coordinates)) return
    if (typeof coordinates[0] === 'number' && typeof coordinates[1] === 'number') {
      output.push([coordinates[0], coordinates[1]])
      return
    }
    coordinates.forEach((child) => pushCoordinates(child))
  }

  if (geometry.type === 'GeometryCollection') {
    geometry.geometries.forEach((child) => collectPositions(child, output))
  } else {
    pushCoordinates(geometry.coordinates)
  }

  return output
}

function extractSegments(geometry, output = []) {
  const addLine = (line) => {
    if (!Array.isArray(line) || line.length < 2) return
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i]
      const b = line[i + 1]
      if (Array.isArray(a) && Array.isArray(b)) output.push([a, b])
    }
  }

  if (!geometry) return output

  if (geometry.type === 'LineString') {
    addLine(geometry.coordinates)
  } else if (geometry.type === 'MultiLineString') {
    geometry.coordinates.forEach(addLine)
  } else if (geometry.type === 'Polygon') {
    geometry.coordinates.forEach(addLine)
  } else if (geometry.type === 'MultiPolygon') {
    geometry.coordinates.forEach((polygon) => polygon.forEach(addLine))
  } else if (geometry.type === 'GeometryCollection') {
    geometry.geometries.forEach((child) => extractSegments(child, output))
  }

  return output
}

function extractSegmentsFromPolygons(polygons) {
  const segments = []
  polygons.forEach((polygon) => {
    polygon.forEach((ring) => {
      if (ring.length < 2) return
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]
        const b = ring[(i + 1) % ring.length]
        if (Array.isArray(a) && Array.isArray(b)) segments.push([a, b])
      }
    })
  })
  return segments
}

function orientation(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

function onSegment(a, b, point) {
  return (
    Math.min(a[0], b[0]) <= point[0] &&
    point[0] <= Math.max(a[0], b[0]) &&
    Math.min(a[1], b[1]) <= point[1] &&
    point[1] <= Math.max(a[1], b[1])
  )
}

function segmentsIntersect(segmentA, segmentB) {
  const [a, b] = segmentA
  const [c, d] = segmentB
  const o1 = orientation(a, b, c)
  const o2 = orientation(a, b, d)
  const o3 = orientation(c, d, a)
  const o4 = orientation(c, d, b)

  if (o1 * o2 < 0 && o3 * o4 < 0) return true
  if (o1 === 0 && onSegment(a, b, c)) return true
  if (o2 === 0 && onSegment(a, b, d)) return true
  if (o3 === 0 && onSegment(c, d, a)) return true
  if (o4 === 0 && onSegment(c, d, b)) return true
  return false
}

function positionsBbox(positions) {
  return positions.reduce(
    (bbox, point) => ({
      minX: Math.min(bbox.minX, point[0]),
      minY: Math.min(bbox.minY, point[1]),
      maxX: Math.max(bbox.maxX, point[0]),
      maxY: Math.max(bbox.maxY, point[1])
    }),
    { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  )
}

function polygonsBbox(polygons) {
  const positions = []
  polygons.forEach((polygon) => polygon.forEach((ring) => positions.push(...ring)))
  return positionsBbox(positions)
}

function bboxOverlap(a, b) {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY
}

// Determina si una geometría WFS intersecta alguna de las geometrías de referencia.
export function geometryIntersectsReference(geometry, referencePolygons) {
  if (!geometry || !referencePolygons.length) return false

  const positions = collectPositions(geometry)
  if (!positions.length) return false

  const geometryBbox = positionsBbox(positions)
  const referenceBbox = polygonsBbox(referencePolygons)
  if (!bboxOverlap(geometryBbox, referenceBbox)) return false

  if (geometry.type === 'Point' || geometry.type === 'MultiPoint') {
    return positions.some((point) => pointInAnyPolygon(point, referencePolygons))
  }

  if (positions.some((point) => pointInAnyPolygon(point, referencePolygons))) {
    return true
  }

  const featurePolygons = collectPolygonsFromGeometry(geometry)
  if (featurePolygons.length) {
    const referencePoints = referencePolygons.flatMap((polygon) => polygon[0] || [])
    if (referencePoints.some((point) => pointInAnyPolygon(point, featurePolygons))) {
      return true
    }
  }

  const geometrySegments = extractSegments(geometry)
  const referenceSegments = extractSegmentsFromPolygons(referencePolygons)

  return geometrySegments.some((segmentA) =>
    referenceSegments.some((segmentB) => segmentsIntersect(segmentA, segmentB))
  )
}

export function filterFeaturesByReference(features, referencePolygons) {
  return features.filter((feature) => geometryIntersectsReference(feature?.geometry, referencePolygons))
}

export function featuresToGeoJson(features) {
  return {
    type: 'FeatureCollection',
    features: features.filter((feature) => feature?.geometry)
  }
}

// Convierte lon/lat a metros aproximados de Web Mercator (EPSG:3857).
// Es suficiente para buffers/distancias locales del visor.
export function lonLatToMeters(position) {
  const [lng, lat] = position
  const x = (lng * 20037508.34) / 180
  const latRad = (lat * Math.PI) / 180
  const y = Math.log(Math.tan(Math.PI / 4 + latRad / 2)) * (20037508.34 / Math.PI)
  return [x, y]
}

function geometryPrimitivesMeters(geometry) {
  const positions = collectPositions(geometry)
  const segments = extractSegments(geometry)
  return {
    points: positions.map(lonLatToMeters),
    segments: segments.map(([a, b]) => [lonLatToMeters(a), lonLatToMeters(b)])
  }
}

function pointSegmentDistance(point, a, b) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const lengthSquared = dx * dx + dy * dy
  if (lengthSquared === 0) {
    return Math.hypot(point[0] - a[0], point[1] - a[1])
  }
  const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / lengthSquared))
  const projected = [a[0] + t * dx, a[1] + t * dy]
  return Math.hypot(point[0] - projected[0], point[1] - projected[1])
}

function orientationMeters(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

function onSegmentMeters(a, b, point) {
  return (
    Math.min(a[0], b[0]) <= point[0] &&
    point[0] <= Math.max(a[0], b[0]) &&
    Math.min(a[1], b[1]) <= point[1] &&
    point[1] <= Math.max(a[1], b[1])
  )
}

function segmentsIntersectMeters(segmentA, segmentB) {
  const [a, b] = segmentA
  const [c, d] = segmentB
  const o1 = orientationMeters(a, b, c)
  const o2 = orientationMeters(a, b, d)
  const o3 = orientationMeters(c, d, a)
  const o4 = orientationMeters(c, d, b)

  if (o1 * o2 < 0 && o3 * o4 < 0) return true
  if (o1 === 0 && onSegmentMeters(a, b, c)) return true
  if (o2 === 0 && onSegmentMeters(a, b, d)) return true
  if (o3 === 0 && onSegmentMeters(c, d, a)) return true
  if (o4 === 0 && onSegmentMeters(c, d, b)) return true
  return false
}

function minSegmentDistance(segmentA, segmentB) {
  if (segmentsIntersectMeters(segmentA, segmentB)) return 0
  const [a, b] = segmentA
  const [c, d] = segmentB
  return Math.min(
    pointSegmentDistance(a, c, d),
    pointSegmentDistance(b, c, d),
    pointSegmentDistance(c, a, b),
    pointSegmentDistance(d, a, b)
  )
}

// Distancia aproximada en metros entre dos geometrías GeoJSON.
// Devuelve 0 si se tocan, se cruzan o una contiene a la otra.
export function geometryDistanceMeters(geometryA, geometryB) {
  if (!geometryA || !geometryB) return Infinity

  const polygonsA = collectPolygonsFromGeometry(geometryA)
  const polygonsB = collectPolygonsFromGeometry(geometryB)
  const positionsA = collectPositions(geometryA)
  const positionsB = collectPositions(geometryB)

  if (positionsB.some((point) => pointInAnyPolygon(point, polygonsA))) return 0
  if (positionsA.some((point) => pointInAnyPolygon(point, polygonsB))) return 0
  if (polygonsA.length && geometryIntersectsReference(geometryB, polygonsA)) return 0
  if (polygonsB.length && geometryIntersectsReference(geometryA, polygonsB)) return 0

  const primitivesA = geometryPrimitivesMeters(geometryA)
  const primitivesB = geometryPrimitivesMeters(geometryB)
  let min = Infinity

  for (const point of primitivesA.points) {
    for (const otherPoint of primitivesB.points) {
      min = Math.min(min, Math.hypot(point[0] - otherPoint[0], point[1] - otherPoint[1]))
    }
    for (const segment of primitivesB.segments) {
      min = Math.min(min, pointSegmentDistance(point, segment[0], segment[1]))
    }
  }

  for (const segment of primitivesA.segments) {
    for (const otherPoint of primitivesB.points) {
      min = Math.min(min, pointSegmentDistance(otherPoint, segment[0], segment[1]))
    }
    for (const otherSegment of primitivesB.segments) {
      min = Math.min(min, minSegmentDistance(segment, otherSegment))
    }
  }

  return min
}

function prepareGeometryForDistance(geometry) {
  return {
    geometry,
    polygons: collectPolygonsFromGeometry(geometry),
    positions: collectPositions(geometry),
    primitives: geometryPrimitivesMeters(geometry)
  }
}

function distanceBetweenPrepared(target, reference) {
  if (reference.positions.some((point) => pointInAnyPolygon(point, target.polygons))) return 0
  if (target.positions.some((point) => pointInAnyPolygon(point, reference.polygons))) return 0
  if (target.polygons.length && geometryIntersectsReference(reference.geometry, target.polygons)) return 0
  if (reference.polygons.length && geometryIntersectsReference(target.geometry, reference.polygons)) return 0

  let min = Infinity
  for (const point of target.primitives.points) {
    for (const otherPoint of reference.primitives.points) {
      min = Math.min(min, Math.hypot(point[0] - otherPoint[0], point[1] - otherPoint[1]))
    }
    for (const segment of reference.primitives.segments) {
      min = Math.min(min, pointSegmentDistance(point, segment[0], segment[1]))
    }
  }
  for (const segment of target.primitives.segments) {
    for (const otherPoint of reference.primitives.points) {
      min = Math.min(min, pointSegmentDistance(otherPoint, segment[0], segment[1]))
    }
    for (const otherSegment of reference.primitives.segments) {
      min = Math.min(min, minSegmentDistance(segment, otherSegment))
    }
  }
  return min
}

// Filtra features cuya geometría esté a <= maxDistanceMeters de alguna referencia.
export function filterFeaturesByDistance(features, referenceGeometries, maxDistanceMeters) {
  const references = referenceGeometries.filter(Boolean)
  if (!references.length || !Number.isFinite(maxDistanceMeters)) return []

  const combinedReference =
    references.length === 1 ? references[0] : { type: 'GeometryCollection', geometries: references }
  const preparedReference = prepareGeometryForDistance(combinedReference)
  const matches = []

  for (const feature of features) {
    if (!feature?.geometry) continue
    const target = prepareGeometryForDistance(feature.geometry)
    const distance = distanceBetweenPrepared(target, preparedReference)
    if (distance <= maxDistanceMeters) {
      feature.distanceMeters = distance
      matches.push(feature)
    }
  }
  return matches
}

// Expande un bbox en grados para cubrir un buffer en metros de forma aproximada.
export function expandBboxDegrees(bbox, meters) {
  if (!bbox || !Number.isFinite(meters) || meters <= 0) return bbox
  const [minX, minY, maxX, maxY] = bbox
  const centerLat = (minY + maxY) / 2
  const deltaLat = meters / 110540
  const deltaLng = meters / (111320 * Math.max(0.01, Math.cos((centerLat * Math.PI) / 180)))
  return [
    Math.max(-180, minX - deltaLng),
    Math.max(-85, minY - deltaLat),
    Math.min(180, maxX + deltaLng),
    Math.min(85, maxY + deltaLat)
  ]
}
