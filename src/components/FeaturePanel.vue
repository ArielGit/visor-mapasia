<script setup>
defineProps({
  results: {
    type: Array,
    default: () => []
  },
  loading: {
    type: Boolean,
    default: false
  },
  message: {
    type: String,
    default: ''
  },
  point: {
    type: Object,
    default: null
  }
})

function formatKey(key) {
  return String(key).replace(/_/g, ' ')
}

function formatValue(value) {
  if (value === null || value === undefined) return '—'
  if (Array.isArray(value)) return value.join(', ')
  if (typeof value === 'object') return JSON.stringify(value)
  if (typeof value === 'boolean') return value ? 'Sí' : 'No'
  return String(value)
}

function hasAttributes(feature) {
  return Object.keys(feature.properties || {}).length > 0
}
</script>

<template>
  <div class="feature-panel">
    <h2>Atributos</h2>

    <p v-if="point" class="coords">
      Punto consultado: {{ point.lat.toFixed(5) }}, {{ point.lng.toFixed(5) }}
    </p>

    <p v-if="loading" class="status">Consultando atributos...</p>
    <p v-else-if="message" class="status">{{ message }}</p>

    <template v-else>
      <p v-if="!results.length" class="status">
        Hacé clic en el mapa para consultar los elementos de las capas visibles.
      </p>

      <article v-for="result in results" :key="result.layerName" class="feature-result">
        <h3>{{ result.layerTitle }}</h3>

        <p v-if="result.status === 'empty'" class="status">
          No se encontraron elementos en este punto.
        </p>

        <p v-else-if="result.status === 'error'" class="alert">
          {{ result.error }}
        </p>

        <pre v-else-if="result.status === 'html'" class="html-result">{{ result.html }}</pre>

        <template v-else>
          <p class="feature-count">
            {{ result.features.length }} elemento{{ result.features.length === 1 ? '' : 's' }} encontrado{{ result.features.length === 1 ? '' : 's' }}
          </p>

          <div v-for="(feature, index) in result.features" :key="feature.id || index" class="feature-card">
            <h4 v-if="result.features.length > 1">Elemento {{ index + 1 }}</h4>

            <table v-if="hasAttributes(feature)" class="attribute-table">
              <tbody>
                <tr v-for="(value, key) in feature.properties" :key="key">
                  <th>{{ formatKey(key) }}</th>
                  <td>{{ formatValue(value) }}</td>
                </tr>
              </tbody>
            </table>

            <p v-else class="status">El elemento no tiene atributos para mostrar.</p>
          </div>
        </template>
      </article>
    </template>
  </div>
</template>
