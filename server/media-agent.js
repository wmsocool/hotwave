import { canonicalUrl, mediaFromHtml, normalize, parseSource } from './extract.js'
import { fetchWithRetry } from './network.js'

const DAY_MS = 24 * 60 * 60 * 1000

function hasMedia(item) {
  // A video page with a thumbnail is still a useful video candidate even when
  // the provider does not expose a directly playable stream.
  return item.type === 'video' || Boolean(item.image || item.videoUrl || item.images?.length || item.videoUrls?.length)
}

function sourceErrorMessage(error) {
  return /^HTTP \d{3}$/.test(error.message) ? error.message : '读取或解析失败，请检查媒体源地址和网络'
}

/**
 * Rank candidates only for selecting the agent's small result set. This is
 * deliberately kept separate from `heat`: heat is a value reported by a
 * single provider and must not be presented as a cross-platform ranking.
 */
export function mediaScore(item, now = Date.now()) {
  const observedAt = Date.parse(item.publishedAt || item.firstSeenAt || '')
  const age = Number.isFinite(observedAt) ? Math.max(0, now - observedAt) : 0
  const freshness = Math.exp(-age / (2 * DAY_MS))
  const rank = Number.isInteger(item.sourceRank) && item.sourceRank > 0
    ? Math.max(0, 1 - (item.sourceRank - 1) / 50)
    : 0
  const heat = Number.isFinite(item.heat) && item.heat >= 0
    ? Math.min(1, Math.log10(item.heat + 1) / 10)
    : 0
  const mediaBonus = item.type === 'video' ? 0.12 : item.image ? 0.08 : 0
  return Math.round((freshness * 0.58 + heat * 0.24 + rank * 0.12 + mediaBonus) * 1000) / 10
}

export function selectMediaItems(items = [], { maxItems = 30, now = Date.now() } = {}) {
  const seenUrls = new Set()
  return items
    .filter(hasMedia)
    .map((item) => ({ ...item, mediaAgent: 'discovery', mediaScore: mediaScore(item, now) }))
    .sort((a, b) => b.mediaScore - a.mediaScore
      || (b.publishedAt || b.firstSeenAt).localeCompare(a.publishedAt || a.firstSeenAt)
      || a.id.localeCompare(b.id))
    .filter((item) => {
      const url = canonicalUrl(item.url)
      if (seenUrls.has(url)) return false
      seenUrls.add(url)
      return true
    })
    .slice(0, maxItems)
}

/**
 * Scan explicitly configured public feeds or authorized APIs. The agent does
 * not follow arbitrary links: every request is restricted by the same host
 * allowlist and public-address checks as the regular collector.
 */
export async function scanMediaSources({
  sources = [],
  maxItems = 30,
  signal,
  fetcher = fetchWithRetry,
  now = new Date(),
} = {}) {
  const at = new Date(now).toISOString()
  const reports = []
  const candidates = []

  for (const source of sources) {
    if (signal?.aborted) throw signal.reason
    if (!source.enabled) {
      reports.push({ id: source.id, name: source.name, state: 'disabled', received: 0, selected: 0, rejected: 0 })
      continue
    }

    const started = Date.now()
    const report = { id: source.id, name: source.name, state: 'ok', received: 0, selected: 0, rejected: 0 }
    try {
      const feedHost = new URL(source.url).hostname
      const text = await fetcher(source.url, {
        hosts: [feedHost],
        token: source.tokenEnv ? process.env[source.tokenEnv] : undefined,
        signal,
      })
      const rows = parseSource(text, source).slice(0, source.maxItems)
      report.received = rows.length
      let details = 0

      for (const row of rows) {
        if (signal?.aborted) throw signal.reason
        try {
          let item = normalize({
            ...row,
            type: row.type || (row.videoUrl || row.videoUrls?.length ? 'video' : source.type),
          }, source, at)
          if (!hasMedia(item) && details < source.maxDetails && source.detailHosts.includes(new URL(item.url).hostname)) {
            details++
            try {
              const html = await fetcher(item.url, { hosts: source.detailHosts, signal })
              const media = mediaFromHtml(html, item.url)
              item = normalize({
                ...row,
                ...media,
                videoUrls: media.videos,
                type: row.type || (media.videos.length ? 'video' : source.type),
              }, source, at)
            } catch (error) {
              if (signal?.aborted) throw signal.reason || error
              // The feed item remains eligible if it already identifies a
              // video page; a detail-page failure should not discard it.
            }
          }
          if (!hasMedia(item)) {
            report.rejected++
            continue
          }

          candidates.push(item)
        } catch {
          report.rejected++
        }
      }
      if (report.rejected) report.state = 'partial'
    } catch (error) {
      if (signal?.aborted) throw signal.reason
      report.state = 'error'
      report.message = sourceErrorMessage(error)
    }
    report.durationMs = Date.now() - started
    reports.push(report)
  }

  const items = selectMediaItems(candidates, { maxItems, now: Date.parse(at) })
  for (const report of reports) report.selected = items.filter((item) => item.sourceId === report.id).length

  const successful = reports.filter((report) => report.state !== 'disabled')
  const state = !successful.length ? 'disabled'
    : successful.some((report) => report.state === 'ok' || report.state === 'partial')
      ? (successful.some((report) => report.state === 'error') ? 'partial' : 'ok')
      : 'error'

  return {
    items,
    reports,
    report: {
      enabled: sources.some((source) => source.enabled),
      state,
      scannedAt: at,
      candidates: candidates.length,
      selected: items.length,
      sources: reports,
    },
  }
}
