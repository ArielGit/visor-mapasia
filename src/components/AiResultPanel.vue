<script setup>
import { computed, ref, watch } from 'vue'

const props = defineProps({
  result: {
    type: Object,
    default: null
  }
})

const resultList = computed(() => {
  if (Array.isArray(props.result?.results) && props.result.results.length) {
    return props.result.results
  }
  return props.result ? [props.result] : []
})

const errors = computed(() => props.result?.errors || [])

// Secciones de resultados IA colapsables; cada consulta nueva vuelve a quedar cerrada.
const openItems = ref({})

function itemKey(item, index) {
  return item?.layerName || item?.title || `item-${index}`
}

function isItemOpen(key) {
  return Boolean(openItems.value[key])
}

function toggleItem(key) {
  openItems.value = { ...openItems.value, [key]: !openItems.value[key] }
}

watch(() => props.result, () => {
  openItems.value = {}
})

function hasAttributes(feature) {
  return Object.keys(feature.properties || {}).length > 0
}

function querySummary(result) {
  const query = result?.query || {}
  const parts = []
  if (query.capa) parts.push(`Capa: ${query.capa}`)
  if (query.filtroCql) parts.push(`Filtro: ${query.filtroCql}`)
  if (query.capaReferencia) {
    parts.push(`Referencia: ${query.capaReferencia}`)
    if (query.filtroReferencia) parts.push(`ref. filtro: ${query.filtroReferencia}`)
    if (query.relacion) parts.push(query.relacion)
    if (query.bufferMetros) parts.push(`${query.bufferMetros} m`)
  }
  return parts.join(' · ')
}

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
</script>

<template>
  <section v-if="result" class="ai-result-panel">
    <h2>Resultado IA</h2>
    <p class="ai-result-explanation">{{ result.explanation }}</p>
    <p v-if="errors.length" class="ai-result-query">Errores parciales: {{ errors.join(' | ') }}</p>

    <div v-for="(item, index) in resultList" :key="itemKey(item, index)" class="ai-result-item">
      <div class="ai-result-header">
        <div class="ai-result-heading">
          <h3>{{ item.title }}</h3>
          <p class="ai-result-meta">
            {{ item.count }} elemento{{ item.count === 1 ? '' : 's' }}
            <span v-if="item.truncated">(resultado truncado)</span>
          </p>
        </div>
        <button
          type="button"
          class="ai-result-toggle"
          :aria-expanded="isItemOpen(itemKey(item, index)) ? 'true' : 'false'"
          :aria-controls="'ai-result-details-' + index"
          :aria-label="isItemOpen(itemKey(item, index)) ? 'Contraer resultados de ' + item.title : 'Expandir resultados de ' + item.title"
          @click="toggleItem(itemKey(item, index))"
        >
          {{ isItemOpen(itemKey(item, index)) ? '−' : '+' }}
        </button>
      </div>

      <div v-if="isItemOpen(itemKey(item, index))" :id="'ai-result-details-' + index" class="ai-result-details">
        <p v-if="querySummary(item)" class="ai-result-query">{{ querySummary(item) }}</p>

        <div v-if="item.features?.length" class="feature-result">
          <div v-for="(feature, featureIndex) in item.features" :key="feature.id || featureIndex" class="feature-card">
            <h4 v-if="item.features.length > 1">Elemento {{ featureIndex + 1 }}</h4>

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
        </div>

        <p v-else class="status">La consulta no devolvió elementos para mostrar.</p>
      </div>
    </div>
  </section>
</template>
