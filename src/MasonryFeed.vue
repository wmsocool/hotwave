<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Flame, Image as ImageIcon } from 'lucide-vue-next'
import { cover } from './feed.js'

const props = defineProps({
  items: { type: Array, required: true },
  categories: { type: Object, required: true },
  showRanks: { type: Boolean, default: false },
})
defineEmits(['open'])

const container = ref(null)
const width = ref(0)
const failed = ref(new Set())
let observer

const fallbackCovers = { news: 'city', video: 'film', weibo: 'street', message: 'computer' }
function imageCandidates(item) {
  return [...new Set([item.image, ...(Array.isArray(item.images) ? item.images : [])].filter(Boolean))]
}
function fallbackImage(item) {
  return cover(fallbackCovers[item.type] || 'city')
}
function imageFor(item) {
  const remote = imageCandidates(item).find((url) => !failed.value.has(`${item.id}:${url}`))
  const fallback = fallbackImage(item)
  return remote || (failed.value.has(`${item.id}:${fallback}`) ? '' : fallback)
}
function markImageFailed(item, url) {
  if (!url) return
  const next = new Set(failed.value)
  next.add(`${item.id}:${url}`)
  failed.value = next
}

const layout = computed(() => {
  const w = width.value
  const columns = w >= 920 ? 5 : w >= 800 ? 4 : w >= 600 ? 3 : w >= 300 ? 2 : 1
  const compact = w < 600
  const gap = compact ? 12 : 18
  const body = compact ? 87 : 98
  if (!w || !props.items.length) return { body, compact, height: 0, tiles: [] }

  const cardWidth = (w - gap * (columns - 1)) / columns
  const heights = Array(columns).fill(0)
  const tiles = props.items.map((item) => {
    const column = heights.indexOf(Math.min(...heights))
    const top = heights[column]
    const imageHeight = Math.round(cardWidth / item.ratio)
    heights[column] += imageHeight + body + gap
    return { item, top, imageHeight, left: column * (cardWidth + gap), width: cardWidth }
  })
  return { body, compact, height: Math.max(...heights) - gap, tiles }
})

function measure() {
  width.value = container.value?.getBoundingClientRect().width ?? 0
}

onMounted(() => {
  measure()
  if ('ResizeObserver' in window) {
    observer = new ResizeObserver(([entry]) => { width.value = entry.contentRect.width })
    observer.observe(container.value)
  } else {
    window.addEventListener('resize', measure)
  }
})
onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener('resize', measure)
})

const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 })
function formatHeat(value) {
  if (value >= 100_000_000) return `${number.format(value / 100_000_000)} 亿`
  if (value >= 10_000) return `${number.format(value / 10_000)} 万`
  return number.format(value)
}
</script>

<template>
  <ol
    ref="container"
    class="masonry"
    :class="{ 'masonry--compact': layout.compact }"
    :style="{ height: `${layout.height}px`, '--card-body-height': `${layout.body}px` }"
    role="list"
    aria-label="按热度排列的内容"
  >
    <li
      v-for="({ item, top, left, width: cardWidth, imageHeight }, index) in layout.tiles"
      :key="item.id"
      class="masonry-tile"
      :style="{ top: `${top}px`, left: `${left}px`, width: `${cardWidth}px` }"
    >
      <button class="feed-card" type="button" :aria-label="`${categories[item.type].label}：${item.title}`" @click="$emit('open', item)">
        <span class="card-cover" :class="`card-cover--${item.type}`" :style="{ height: `${imageHeight}px` }">
          <img
            v-if="imageFor(item)"
            :src="imageFor(item)"
            alt=""
            :loading="index < 5 ? 'eager' : 'lazy'"
            decoding="async"
            @error="markImageFailed(item, $event.currentTarget.currentSrc || $event.currentTarget.src)"
          />
          <ImageIcon v-else class="cover-fallback" :size="32" :stroke-width="1.4" aria-hidden="true" />
          <span class="type-badge" :class="`type-badge--${item.type}`">
            <component :is="categories[item.type].icon" :size="13" :stroke-width="2" aria-hidden="true" />
            {{ categories[item.type].label }}
          </span>
          <span v-if="showRanks && index < 3" class="rank-badge" :class="{ 'rank-badge--first': index === 0 }" aria-hidden="true">
            {{ String(index + 1).padStart(2, '0') }}
          </span>
          <span v-if="item.type === 'video' && item.duration" class="duration-badge">{{ item.duration }}</span>
        </span>
        <span class="card-body">
          <span class="card-title">{{ item.title }}</span>
          <span class="card-meta">
            <span class="card-source" :title="item.source">{{ item.source }}</span>
            <span v-if="item.heat != null" class="card-heat" :aria-label="`热度 ${formatHeat(item.heat)}`">
              <Flame :size="14" :stroke-width="2" aria-hidden="true" />
              {{ formatHeat(item.heat) }}
            </span>
          </span>
        </span>
      </button>
    </li>
  </ol>
</template>
