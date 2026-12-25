<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  ArrowDown, ArrowUp, ArrowUpRight, CalendarDays, Flame, LayoutGrid, LoaderCircle,
  MessageCircle, Newspaper, TrendingUp, Video, X,
} from 'lucide-vue-next'
import MasonryFeed from './MasonryFeed.vue'
import { cover, fetchFeed, isDemo, isLocalFeed } from './feed.js'

const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' }).formatToParts(new Date())
const year = parts.find((part) => part.type === 'year').value
const monthNumber = parts.find((part) => part.type === 'month').value
const month = `${year}-${monthNumber}`
const monthLabel = `${year} 年 ${Number(monthNumber)} 月`
const pageTitle = isDemo ? '本月热榜' : '本月聚合'
const categories = {
  all: { label: '全部', icon: LayoutGrid },
  news: { label: '新闻', icon: Newspaper },
  video: { label: '短视频', icon: Video },
  weibo: { label: '微博', icon: MessageCircle },
  message: { label: '消息', icon: MessageCircle },
}

const activeType = ref('all')
const items = ref([])
const loading = ref(false)
const hasMore = ref(true)
const error = ref(false)
const sentinel = ref(null)
let cursor = null
let request = null
let scrollObserver
const seenIds = new Set()
const visitedCursors = new Set()

async function loadMore() {
  if (loading.value || !hasMore.value) return
  const controller = new AbortController()
  request = controller
  loading.value = true
  error.value = false

  try {
    const page = await fetchFeed({ month, type: activeType.value, cursor, signal: controller.signal })
    if (request !== controller) return

    const newIds = new Set()
    const fresh = page.items.filter(({ id }) => {
      if (seenIds.has(id) || newIds.has(id)) return false
      newIds.add(id)
      return true
    })
    if (page.nextCursor !== null && (!fresh.length || page.nextCursor === cursor || visitedCursors.has(page.nextCursor))) {
      throw new Error('分页未返回新内容')
    }

    newIds.forEach((id) => seenIds.add(id))
    visitedCursors.add(cursor)
    items.value.push(...fresh)
    cursor = page.nextCursor
    hasMore.value = cursor !== null
  } catch {
    if (request === controller) error.value = true
  } finally {
    if (request === controller) {
      loading.value = false
      request = null
      if (!error.value && hasMore.value && scrollObserver && sentinel.value) {
        // Recheck if the new page still leaves the sentinel close to the viewport.
        scrollObserver.unobserve(sentinel.value)
        scrollObserver.observe(sentinel.value)
      }
    }
  }
}

function selectType(type, force = false) {
  if (type === activeType.value && !force) return
  request?.abort()
  request = null
  activeType.value = type
  items.value = []
  cursor = null
  seenIds.clear()
  visitedCursors.clear()
  hasMore.value = true
  loading.value = false
  loadMore()
}

const agentStatus = ref(null)
const statusError = ref(false)
let statusTimer
let statusRequest
async function checkStatus() {
  if (!isLocalFeed || statusRequest) return
  const controller = new AbortController()
  statusRequest = controller
  const timeout = setTimeout(() => controller.abort(), 8000)
  try {
    const response = await fetch('/api/agent/status', { signal: controller.signal })
    if (!response.ok) throw new Error('Status unavailable')
    agentStatus.value = await response.json()
    statusError.value = false
  } catch { statusError.value = true }
  finally { clearTimeout(timeout); statusRequest = null }
}
function displayTime(value) {
  return value ? new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '尚未完成首轮采集'
}

onMounted(() => {
  document.title = `热浪 HOTWAVE · ${pageTitle}`
  checkStatus()
  if (isLocalFeed) statusTimer = setInterval(checkStatus, 60000)
  if ('IntersectionObserver' in window) {
    scrollObserver = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !error.value) loadMore()
    }, { rootMargin: '0px 0px 240px 0px' })
  }
  loadMore()
})

onBeforeUnmount(() => {
  clearInterval(statusTimer)
  statusRequest?.abort()
  scrollObserver?.disconnect()
  request?.abort()
  request = null
})

const detail = ref(null)
const dialog = ref(null)
const hideDetailImage = ref(false)
const videoFailed = ref(false)

async function openDetail(item) {
  videoFailed.value = false
  hideDetailImage.value = false
  detail.value = item
  await nextTick()
  if (dialog.value && !dialog.value.open) dialog.value.showModal()
}
</script>

<template>
  <header id="top" class="site-header">
    <div class="shell header-inner">
      <a class="brand" href="#top" aria-label="热浪首页">
        <span class="brand-mark"><Flame :size="22" :stroke-width="2.2" aria-hidden="true" /></span>
        <span class="brand-text">
          <strong>热浪</strong>
          <span>HOTWAVE</span>
        </span>
      </a>
      <nav class="site-nav" aria-label="站点导航">
        <a href="#trending" aria-current="page">{{ pageTitle }}</a>
      </nav>
      <div class="header-info">
        <span v-if="isDemo" class="demo-tag"><span></span>示例数据</span>
        <time class="month-chip" :datetime="month"><CalendarDays :size="15" aria-hidden="true" />{{ monthLabel }}</time>
      </div>
    </div>
  </header>

  <main class="shell">
    <section class="hero" aria-labelledby="hero-title">
      <img class="hero-image" :src="cover('hero')" alt="" fetchpriority="high" />
      <div class="hero-scrim"></div>
      <div class="hero-content">
        <p class="hero-kicker"><span></span> HOTWAVE MONTHLY</p>
        <h1 id="hero-title">这个月，<br />都在看什么<span>？</span></h1>
        <p class="hero-description">{{ isDemo ? '从热门新闻到短视频，再到微博热议，一页浏览本月热点。' : '每小时采集媒体新闻、短视频和头条消息，按时间浏览本月内容。' }}</p>
        <a class="hero-link" href="#trending">浏览热榜 <ArrowDown :size="15" :stroke-width="2" aria-hidden="true" /></a>
      </div>
      <div class="hero-edition" aria-hidden="true">
        <span>MONTHLY EDITION</span>
        <strong>{{ year }}<span> / </span>{{ monthNumber }}</strong>
      </div>
    </section>

    <section id="trending" class="trending" aria-labelledby="trending-title">
      <div class="feed-heading">
        <div>
          <p class="section-kicker"><TrendingUp :size="15" :stroke-width="2.3" aria-hidden="true" /> TRENDING NOW</p>
          <h2 id="trending-title">{{ pageTitle }}</h2>
        </div>
        <div class="filter-group" role="group" aria-label="筛选内容分类">
          <button
            v-for="(category, type) in categories"
            :key="type"
            type="button"
            class="filter"
            :aria-pressed="activeType === type"
            @click="selectType(type)"
          >
            <component :is="category.icon" :size="16" :stroke-width="1.9" aria-hidden="true" />
            {{ category.label }}
          </button>
        </div>
      </div>

      <aside v-if="isLocalFeed" class="agent-notice" aria-label="自动采集状态">
        <div class="agent-notice-main">
          <p v-if="statusError" role="status">采集服务未连接，请先运行 npm run agent。</p>
          <p v-else-if="agentStatus" role="status">{{ agentStatus.running ? '正在采集' : '定时自动采集' }} · 媒体智能体{{ agentStatus.mediaAgent?.enabled ? (agentStatus.mediaAgent.state === 'error' ? '异常' : '已启用') : '未启用' }} · 上次更新：{{ displayTime(agentStatus.updatedAt) }}（北京时间）</p>
          <p v-else>正在连接采集服务…</p>
          <button type="button" class="more-button" @click="selectType(activeType, true); checkStatus()">刷新列表</button>
        </div>
        <details v-if="agentStatus">
          <summary>查看数据源状态 · 媒体智能体 {{ agentStatus.mediaAgent?.state === 'ok' ? '正常' : agentStatus.mediaAgent?.state === 'partial' ? '部分成功' : agentStatus.mediaAgent?.state === 'error' ? '失败' : '未启用' }} · AI {{ agentStatus.ai?.enabled ? '已开启' : '未开启' }}</summary>
          <p v-if="agentStatus.mediaAgent?.scannedAt">媒体智能体本轮从 {{ agentStatus.mediaAgent.candidates }} 个候选中精选 {{ agentStatus.mediaAgent.selected }} 条（新增 {{ agentStatus.mediaAgent.added }} 条）。</p>
          <p v-if="agentStatus.nextRunAt">下次采集：{{ displayTime(agentStatus.nextRunAt) }}；接口热度仅代表各自来源，不作跨平台排名。</p>
          <p v-if="agentStatus.lastError">{{ agentStatus.lastError }}</p>
          <ul><li v-for="source in agentStatus.sources" :key="source.id">{{ source.name }}：{{ { ok: '正常', partial: '部分成功', error: '失败（保留旧内容）', disabled: '未配置 / 未启用' }[source.state] }} <span v-if="source.message">· {{ source.message }}</span></li></ul>
          <p v-if="agentStatus.ai?.error">{{ agentStatus.ai.error }}</p>
        </details>
      </aside>
      <MasonryFeed v-if="items.length" :items="items" :categories="categories" :show-ranks="isDemo" @open="openDetail" />
      <div ref="sentinel" class="feed-sentinel" aria-hidden="true"></div>

      <div class="feed-status" :class="{ 'feed-status--empty': !items.length }">
        <template v-if="error">
          <p role="status">暂时无法加载内容。请确认采集服务已启动；若分页快照已失效，请刷新列表。</p>
          <button class="more-button" type="button" @click="loadMore">重试</button>
        </template>
        <template v-else-if="hasMore">
          <p v-if="loading" class="loading-text" role="status"><LoaderCircle :size="16" aria-hidden="true" /> 正在加载内容…</p>
          <button v-else class="more-button" type="button" @click="loadMore">加载更多 <ArrowDown :size="14" aria-hidden="true" /></button>
        </template>
        <p v-else class="end-text" role="status">{{ items.length ? '已浏览全部内容' : '这个分类暂时没有内容' }}</p>
      </div>
    </section>
  </main>

  <footer class="site-footer">
    <div class="shell footer-inner">
      <span><strong>热浪 HOTWAVE</strong> <span v-if="isDemo" class="footer-note">· 标题与热度均为示例</span></span>
      <a href="#top">回到顶部 <ArrowUp :size="15" aria-hidden="true" /></a>
    </div>
  </footer>

  <dialog ref="dialog" class="detail-dialog" aria-labelledby="detail-title" @click.self="dialog.close()" @close="detail = null">
    <div v-if="detail" class="detail-panel">
      <button type="button" class="dialog-close" aria-label="关闭详情" autofocus @click="dialog.close()"><X :size="22" aria-hidden="true" /></button>
      <img v-if="detail.image && !hideDetailImage && !detail.videoUrl" class="detail-image" :src="detail.image" alt="" @error="hideDetailImage = true" />
        <video v-if="detail.videoUrl && !videoFailed" class="detail-video" :src="detail.videoUrl" :poster="detail.image" controls preload="none" @error="videoFailed = true">浏览器无法播放此视频，请查看原内容。</video>
        <p v-else-if="detail.type === 'video' && !isDemo" class="video-note">{{ videoFailed ? '当前浏览器或网络无法播放该视频，请通过下方链接前往源站观看。' : '来源未提供可直接播放的视频地址，请通过下方链接前往源站观看。' }}</p>
      <div class="detail-content">
        <p class="detail-kicker">{{ categories[detail.type].label }} · {{ detail.source }}</p>
        <h2 id="detail-title">{{ detail.title }}</h2>
        <p v-if="detail.summary" class="detail-summary">{{ detail.summary }}</p>
        <p v-if="detail.aiGenerated" class="detail-note">以上为 AI 摘要，请以来源原文为准。</p>
        <details v-if="detail.content" class="article-text"><summary>查看采集文字（{{ detail.contentScope === 'article' ? '页面正文' : '来源提供的文字，未必完整' }}）</summary><p>{{ detail.content }}</p></details>
        <a v-if="detail.url" class="detail-link" :href="detail.url" target="_blank" rel="noopener noreferrer">查看原内容 <ArrowUpRight :size="17" aria-hidden="true" /></a>
        <p v-else-if="isDemo" class="detail-note">这是一条示例内容，没有原文或视频链接。</p>
      </div>
    </div>
  </dialog>
</template>
