import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { fetchWithRetry } from './network.js'
import { parseSource, normalize, canonicalUrl, extractArticle, parseCctvPlayback } from './extract.js'
import { readStore, withStoreLock, saveStore, writeJson } from './store.js'
import { enrichItems } from './ai.js'
import { scanMediaSources, selectMediaItems } from './media-agent.js'

export async function collect({
  dataDir,
  sources,
  mediaSources = [],
  mediaEnabled = false,
  mediaMaxItems = 30,
  aiEnabled = false,
  aiMaxItems = 10,
  signal,
  fetcher = fetchWithRetry,
  annotateItem,
}) {
  return withStoreLock(dataDir, async () => {
    const previous = await readStore(dataDir)
    const items = new Map(previous.items.map((item) => [item.id, item]))
    const at = new Date().toISOString()
    const version = randomUUID()
    const reports = []
    const mediaCandidates = []
    const mergeItem = (item) => {
      const old = items.get(item.id)
      if (old) {
        // Feeds may contain only an excerpt; do not replace a previously fetched article body with it.
        if (old.contentScope === 'article' && item.contentScope !== 'article') {
          item.content = old.content; item.contentScope = old.contentScope; item.summary = old.summary
        }
        if (!item.images.length) { item.images = old.images; item.image = old.image }
        if (!item.videoUrls.length && item.playbackAccess !== 'restricted') {
          item.videoUrls = old.videoUrls; item.videoUrl = old.videoUrl
          item.playbackCheckedAt ||= old.playbackCheckedAt
          item.playbackAccess ||= old.playbackAccess
        }
        item.publishedAt ||= old.publishedAt
        item.firstSeenAt = old.firstSeenAt
        if (old.ai) item.ai = old.ai
        if (old.mediaScore != null && item.mediaScore == null) item.mediaScore = old.mediaScore
      }
      items.set(item.id, item)
      return Boolean(old)
    }
    for (const source of sources) {
      if (signal?.aborted) throw signal.reason
      if (!source.enabled) {
        reports.push({ id: source.id, name: source.name, state: 'disabled', message: '未启用；请配置公开或已授权的数据接口' })
        continue
      }
      const started = Date.now()
      const report = { id: source.id, name: source.name, state: 'ok', received: 0, added: 0, updated: 0, detailErrors: 0, playbackErrors: 0, rejected: 0 }
      try {
        const text = await fetcher(source.url, {
          hosts: [new URL(source.url).hostname], token: source.tokenEnv ? process.env[source.tokenEnv] : undefined, signal,
        })
        const rows = parseSource(text, source).slice(0, source.maxItems)
        report.received = rows.length
        let details = 0
        let playbackRequests = 0
        for (const row of rows) {
          if (signal?.aborted) throw signal.reason
          let item
          try { item = normalize(row, source, at) } catch { report.rejected++; continue }
          const old = items.get(item.id)
          const hostname = new URL(item.url).hostname
          if ((!old || old.contentScope !== 'article') && details < source.maxDetails && source.detailHosts.includes(hostname)) {
            details++
            try {
              const html = await fetcher(item.url, { hosts: source.detailHosts, signal })
              item = normalize({ ...row, ...extractArticle(html, item.url, source.contentSelector) }, source, at)
            } catch { report.detailErrors++ }
          }
          if (source.adapter === 'cctv' && playbackRequests < (source.maxVideoRequests || 0) && /^[a-f0-9]{32}$/i.test(row.sourceMediaId || '')) {
            playbackRequests++
            try {
              const metadata = await fetcher(`https://vdn.apps.cntv.cn/api/getHttpVideoInfo.do?pid=${row.sourceMediaId}`, {
                hosts: ['vdn.apps.cntv.cn'], signal,
              })
              item = normalize({ ...row, ...parseCctvPlayback(metadata), playbackCheckedAt: at }, source, at)
            } catch { report.playbackErrors++ }
          }
          if (mergeItem(item)) report.updated++
          else report.added++
          const storedItem = items.get(item.id)
          if (storedItem.type === 'video' || storedItem.image || storedItem.images?.length || storedItem.videoUrl || storedItem.videoUrls?.length) {
            mediaCandidates.push(storedItem)
          }
        }
        if (report.rejected || report.detailErrors || report.playbackErrors) report.state = 'partial'
      } catch (error) {
        if (signal?.aborted) throw signal.reason
        report.state = 'error'
        // Exclude URLs/tokens/bodies from persisted errors.
        report.message = /^HTTP \d{3}$/.test(error.message) ? error.message : '读取或解析失败，请检查数据源地址、返回格式和网络'
      }
      report.durationMs = Date.now() - started
      reports.push(report)
    }
    let mediaAgent = { enabled: false, state: 'disabled', scannedAt: null, candidates: 0, selected: 0, added: 0, updated: 0, sources: [] }
    if (mediaEnabled) {
      const scan = mediaSources.length
        ? await scanMediaSources({ sources: mediaSources, maxItems: mediaMaxItems, signal, fetcher, now: at })
        : null
      let added = 0
      let updated = 0
      const extraItems = scan?.items || []
      for (const item of extraItems) {
        if (mergeItem(item)) updated++
        else added++
      }
      for (const item of items.values()) {
        if (item.mediaAgent === 'discovery') {
          delete item.mediaAgent
          delete item.mediaScore
        }
      }
      const selected = selectMediaItems([...mediaCandidates, ...extraItems], {
        maxItems: mediaMaxItems,
        now: Date.parse(at),
      })
      for (const item of selected) {
        const stored = items.get(item.id)
        if (stored) {
          stored.mediaAgent = item.mediaAgent
          stored.mediaScore = item.mediaScore
        }
      }
      const external = scan?.report || { state: 'ok', scannedAt: at, sources: [] }
      mediaAgent = {
        ...external,
        enabled: true,
        state: external.state === 'disabled' ? 'ok' : external.state === 'error' && selected.length ? 'partial' : external.state,
        candidates: mediaCandidates.length + extraItems.length,
        selected: selected.length,
        added,
        updated,
      }
      reports.push(...(scan?.reports || []).map((report) => ({
        ...report,
        id: `media-agent:${report.id}`,
        name: `媒体智能体 · ${report.name}`,
      })))
    }
    const sorted = [...items.values()].sort((a, b) => {
      const agentRank = a.mediaAgent === 'discovery' && b.mediaAgent === 'discovery'
        ? (b.mediaScore ?? 0) - (a.mediaScore ?? 0)
        : 0
      return agentRank || (b.publishedAt || b.firstSeenAt).localeCompare(a.publishedAt || a.firstSeenAt) || a.id.localeCompare(b.id)
    })
    const ai = await enrichItems(sorted, { enabled: aiEnabled, maxItems: aiMaxItems, annotateItem })
    if (signal?.aborted) throw signal.reason
    const store = { schemaVersion: 1, version, updatedAt: new Date().toISOString(), items: sorted, sources: reports, mediaAgent, ai }
    await saveStore(dataDir, store)
    await writeJson(resolve(dataDir, 'runs', `${version}.json`), {
      version, startedAt: at, completedAt: store.updatedAt, total: sorted.length,
      sources: reports, mediaAgent, ai,
    })
    return store
  })
}

// Used by API pagination as well as tests; preserve cross-source provenance.
export function distinctItems(items) {
  const urls = new Set()
  return items.filter((item) => {
    const key = canonicalUrl(item.url)
    if (urls.has(key)) return false
    urls.add(key)
    return true
  })
}
