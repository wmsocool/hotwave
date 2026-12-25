import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { normalize, parseRss, parseSource, extractArticle, safeUrl, parseDate, canonicalUrl, parseCctvPlayback } from '../server/extract.js'
import { collect } from '../server/collector.js'
import { readStore, withStoreLock } from '../server/store.js'
import { feedPage, createAppServer } from '../server/http.js'
import { isPublicAddress, fetchText } from '../server/network.js'
import { annotate, enrichItems, aiInputHash } from '../server/ai.js'
import { scanMediaSources } from '../server/media-agent.js'

const source = { id: 'test', name: '测试媒体', enabled: true, adapter: 'json', type: 'news', url: 'https://example.com/feed', detailHosts: [], maxItems: 30, maxDetails: 0 }
const row = (id, extra = {}) => ({ title: `标题 ${id}`, url: `https://example.com/${id}`, content: '<p>正文 &amp; 内容</p>', publishedAt: '2026-11-11 12:00:00', ...extra })
async function temp(t) { const dir = await mkdtemp(join(tmpdir(), 'hotwave-test-')); t.after(() => rm(dir, { recursive: true, force: true })); return dir }
const feed = (...rows) => JSON.stringify({ items: rows })

// All network and AI calls in these tests are fixtures; no live API spending.
test('normalization preserves content, media, source and timezone without inventing heat', () => {
  const item = normalize(row(1, { content: '<p>文字</p><img src="/cover.jpg"><video src="/clip.mp4"></video><script>alert(1)</script>', type: 'video' }), source)
  assert.equal(item.image, 'https://example.com/cover.jpg')
  assert.equal(item.videoUrl, 'https://example.com/clip.mp4')
  assert.equal(item.videoPageUrl, 'https://example.com/1')
  assert.equal(item.content, '文字')
  assert.equal(item.publishedAt, '2026-11-11T04:00:00.000Z')
  assert.equal(item.heat, null)
  assert.equal(normalize(row(1), source).id, item.id)
})

test('RSS handles escaped HTML, namespaced media, enclosure and Atom', () => {
  const [item] = parseRss('<rss><channel><item><title>新闻</title><link>https://example.com/1</link><description>&lt;p&gt;正文&lt;/p&gt;&lt;img src="https://example.com/a.jpg"&gt;</description><enclosure url="https://example.com/v.mp4" type="video/mp4"/><media:thumbnail url="https://example.com/thumb.jpg"/></item></channel></rss>')
  const parsed = normalize(item, source)
  assert.equal(parsed.content, '正文')
  assert.equal(parsed.images.length, 2)
  assert.equal(parsed.videoUrl, 'https://example.com/v.mp4')
  const atom = parseRss('<feed><entry><title>Atom</title><link href="https://example.com/atom"/><summary>正文</summary></entry></feed>')
  assert.equal(atom[0].url, 'https://example.com/atom')
})

test('rejects invalid XML, entities, invalid JSON lists, unsafe URLs', () => {
  assert.throws(() => parseRss('<!DOCTYPE rss [<!ENTITY x "evil">]><rss/>'))
  assert.throws(() => parseRss('<html>not a feed</html>'))
  assert.throws(() => parseSource('{}', source))
  assert.equal(safeUrl('javascript:alert(1)'), '')
  assert.equal(safeUrl('https://user:password@example.com'), '')
  assert.equal(parseDate('not-a-date'), null)
})

test('CCTV video pages are not misrepresented as playback URLs', () => {
  const [row] = parseSource(JSON.stringify({ data: { list: [{ title: '短新闻', url: 'https://tv.cctv.com/video.shtml', image: 'https://img.example.com/a.jpg', guid: 'abcdef', length: '00:01:30', time: '2026-11-11 12:00:00' }] } }), { adapter: 'cctv' })
  const item = normalize(row, { ...source, type: 'video' })
  assert.equal(item.videoUrl, '')
  assert.equal(item.videoPageUrl, item.url)
})

test('CCTV playback uses supplied URLs and refuses restricted or preview streams', () => {
  const metadata = { ack: 'yes', public: '1', play: '1', is_preview: '0', is_protected: '0', is_invalid_copyright: '0', hls_url: 'https://example.com/main.m3u8', video: { chapters: [{ url: 'https://example.com/video.mp4' }] } }
  const result = parseCctvPlayback(JSON.stringify(metadata))
  assert.equal(result.videoUrl, 'https://example.com/video.mp4')
  assert.equal(result.videoUrls.length, 2)
  assert.equal(parseCctvPlayback(JSON.stringify({ ...metadata, is_protected: '1' })).videoUrl, '')
  assert.equal(parseCctvPlayback(JSON.stringify({ ...metadata, is_preview: '1' })).playbackAccess, 'restricted')
  assert.throws(() => parseCctvPlayback('{"ack":"no"}'))
})

test('Toutiao hot board preserves real source heat/rank and unknown publication date', () => {
  const [row] = parseSource(JSON.stringify({ data: [{ Title: '头条', Url: 'https://example.com/topic', HotValue: '12345', Image: { url: 'https://example.com/i.jpg' } }] }), { adapter: 'toutiao' })
  const item = normalize(row, { ...source, type: 'message' })
  assert.equal(item.heat, 12345)
  assert.equal(item.sourceRank, 1)
  assert.equal(item.publishedAt, null)
})

test('article extraction strips scripts and keeps body text/media only', () => {
  const result = extractArticle('<nav>菜单</nav><article><p>正文</p><img src="/a.jpg"><script>evil()</script></article><footer>页脚</footer>', source.url)
  assert.equal(normalize({ ...row(1), ...result }, source).content, '正文')
  assert.throws(() => extractArticle('<div>none</div>', source.url))
})

test('normalizes URL tracking without deleting content identifiers', () => {
  assert.equal(canonicalUrl('https://example.com/x?id=2&utm_source=a#foo'), 'https://example.com/x?id=2')
})

test('network denies private addresses and unapproved hosts before requesting', async () => {
  for (const ip of ['127.0.0.1', '10.0.0.1', '192.168.1.1', '172.16.2.2', '169.254.169.254', '100.64.0.1', '::1', '::ffff:127.0.0.1', 'fd00::1']) assert.equal(isPublicAddress(ip), false, ip)
  assert.equal(isPublicAddress('8.8.8.8'), true)
  assert.equal(isPublicAddress('192.0.66.108'), true)
  await assert.rejects(fetchText('https://example.com', { hosts: ['other.example'] }), /not permitted/)
  await assert.rejects(fetchText('file:///tmp/no', { hosts: [] }), /not permitted/)
})

test('collect merges duplicate observations and preserves previous content on source error', async (t) => {
  const dataDir = await temp(t)
  const first = await collect({ dataDir, sources: [source], fetcher: async () => feed(row(1), row(2)) })
  assert.equal(first.items.length, 2)
  assert.equal(first.ai.enabled, false)
  const second = await collect({ dataDir, sources: [source], fetcher: async () => feed(row(1, { title: '更新标题' }), row(1), row(3)) })
  assert.equal(second.items.length, 3)
  assert.equal(second.items.find((item) => item.url.endsWith('/1')).firstSeenAt, first.items[0].firstSeenAt)
  const failed = await collect({ dataDir, sources: [source], fetcher: async () => { throw new Error('HTTP 403') } })
  assert.equal(failed.items.length, 3)
  assert.equal(failed.sources[0].state, 'error')
  assert.equal(failed.sources[0].message, 'HTTP 403')
  assert.equal((await readStore(dataDir, first.version)).items.length, 2)
  assert.equal(JSON.parse(await readFile(join(dataDir, 'content.json'), 'utf8')).version, failed.version)
})

test('collector reports malformed entries and disabled sources', async (t) => {
  const dataDir = await temp(t)
  const store = await collect({ dataDir, sources: [source, { ...source, id: 'off', enabled: false }], fetcher: async () => feed(row(1), { title: 'bad' }) })
  assert.equal(store.items.length, 1)
  assert.equal(store.sources[0].state, 'partial')
  assert.equal(store.sources[1].state, 'disabled')
})

test('file lock prevents simultaneous writers and releases after failure', async (t) => {
  const dataDir = await temp(t)
  await withStoreLock(dataDir, async () => {
    await assert.rejects(withStoreLock(dataDir, async () => {}), /采集锁/)
  })
  await assert.rejects(withStoreLock(dataDir, async () => { throw new Error('test') }), /test/)
  await withStoreLock(dataDir, async () => {})
})

test('corrupted JSON is never silently replaced', async (t) => {
  const dataDir = await temp(t)
  await writeFile(join(dataDir, 'content.json'), '{broken')
  await assert.rejects(collect({ dataDir, sources: [], fetcher: async () => '' }))
  assert.equal(await readFile(join(dataDir, 'content.json'), 'utf8'), '{broken')
})

test('stable cursor continues old snapshot even if hourly data changes', async (t) => {
  const dataDir = await temp(t)
  await collect({ dataDir, sources: [source], fetcher: async () => feed(...[1, 2, 3].map((i) => row(i))) })
  const first = await feedPage(dataDir, new URLSearchParams('month=2026-11&type=all&limit=2'))
  assert.equal(first.items.length, 2)
  assert(first.nextCursor)
  await collect({ dataDir, sources: [source], fetcher: async () => feed(row(4, { publishedAt: '2026-11-12 12:00:00' })) })
  const second = await feedPage(dataDir, new URLSearchParams({ month: '2026-11', type: 'all', limit: '2', cursor: first.nextCursor }))
  assert.equal(second.version, first.version)
  assert.equal(second.items.length, 1)
  assert.equal(second.nextCursor, null)
  assert(!first.items.some((item) => item.id === second.items[0].id))
})

test('month uses China time, missing publication uses observation time; invalid cursor rejected', async (t) => {
  const dataDir = await temp(t)
  await collect({ dataDir, sources: [source], fetcher: async () => feed(row(1, { publishedAt: '2026-10-31T18:00:00Z' }), row(2, { publishedAt: '2026-10-31T12:00:00Z' })) })
  const page = await feedPage(dataDir, new URLSearchParams('month=2026-11'))
  assert.equal(page.items.length, 1)
  await assert.rejects(feedPage(dataDir, new URLSearchParams('cursor=bad')), /cursor/)
  await assert.rejects(feedPage(dataDir, new URLSearchParams('type=wrong')), /Invalid/)
  await assert.rejects(feedPage(dataDir, new URLSearchParams('limit=999')), /Invalid/)
})

test('AI output is supplemental, validated and cached by input hash', async () => {
  let calls = 0
  const items = [normalize(row(1), source), normalize(row(2), source)]
  const annotateItem = async (item) => { calls++; return { summary: '摘要', topic: '社会', tags: [], inputHash: aiInputHash(item) } }
  await enrichItems(items, { enabled: false, maxItems: 1, annotateItem })
  assert.equal(calls, 0)
  await enrichItems(items, { enabled: true, maxItems: 1, annotateItem })
  assert.equal(calls, 1)
  await enrichItems(items, { enabled: true, maxItems: 10, annotateItem })
  assert.equal(calls, 2)
  assert.equal(items[0].content, '正文 & 内容')
})

test('AI refuses truncated/refused output; mock SDK verifies current model and fallback', async () => {
  const client = { beta: { messages: { stream: (params) => {
    assert.equal(params.model, 'claude-opus-5-5')
    assert.equal(params.fallbacks, 'default')
    return { finalMessage: async () => ({ stop_reason: 'max_tokens', content: [] }) }
  } } } }
  await assert.rejects(annotate(normalize(row(1), source), client), /max_tokens/)
  const report = await enrichItems([normalize(row(1), source)], { enabled: true, maxItems: 1, annotateItem: async () => { throw new Error('secret') } })
  assert.equal(report.processed, 0)
  assert.equal(report.pending, 1)
  assert(!report.error.includes('secret'))
})

test('media discovery agent selects recent media and keeps source heat separate', async () => {
  const mediaSource = {
    id: 'media', name: '媒体源', enabled: true, adapter: 'rss', type: 'news',
    url: 'https://media.example/feed', detailHosts: [], maxItems: 10, maxDetails: 0,
  }
  const result = await scanMediaSources({
    sources: [mediaSource],
    maxItems: 2,
    now: '2026-11-12T12:00:00.000Z',
    fetcher: async () => '<rss><channel>'
      + '<item><title>图片</title><link>https://media.example/image</link><pubDate>2026-11-12T11:00:00Z</pubDate><media:thumbnail url="https://cdn.example/image.jpg"/></item>'
      + '<item><title>视频</title><link>https://media.example/video</link><pubDate>2026-11-12T10:00:00Z</pubDate><media:content url="https://cdn.example/video.mp4" type="video/mp4"/></item>'
      + '<item><title>无媒体</title><link>https://media.example/text</link></item>'
      + '</channel></rss>',
  })
  assert.equal(result.items.length, 2)
  assert.equal(result.items.some((item) => item.type === 'video'), true)
  assert.equal(result.items.every((item) => item.mediaAgent === 'discovery'), true)
  assert.equal(result.items.every((item) => item.heat === null), true)
  assert.equal(result.reports[0].rejected, 1)
  assert.equal(result.report.selected, 2)
})

test('media discovery agent can extract media from an allowed detail host', async () => {
  const mediaSource = {
    id: 'detail-media', name: '详情媒体源', enabled: true, adapter: 'rss', type: 'news',
    url: 'https://media.example/feed', detailHosts: ['media.example'], maxItems: 10, maxDetails: 1,
  }
  const result = await scanMediaSources({
    sources: [mediaSource],
    fetcher: async (url) => url.endsWith('/feed')
      ? '<rss><channel><item><title>详情图片</title><link>https://media.example/story</link></item></channel></rss>'
      : '<article><img src="/image.webp" width="1200" height="800" /></article>',
  })
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].image, 'https://media.example/image.webp')
  assert.equal(result.items[0].contentScope, 'feed')
})

test('collector persists the media agent report and selected candidates', async (t) => {
  const dataDir = await temp(t)
  const mediaSource = {
    id: 'media', name: '媒体源', enabled: true, adapter: 'rss', type: 'news',
    url: 'https://media.example/feed', detailHosts: [], maxItems: 10, maxDetails: 0,
  }
  const store = await collect({
    dataDir,
    sources: [],
    mediaEnabled: true,
    mediaSources: [mediaSource],
    fetcher: async () => '<rss><channel><item><title>图片</title><link>https://media.example/image</link><media:thumbnail url="https://cdn.example/image.jpg"/></item></channel></rss>',
  })
  assert.equal(store.items.length, 1)
  assert.equal(store.mediaAgent.selected, 1)
  assert.equal(store.mediaAgent.added, 1)
  assert.equal(store.sources[0].id, 'media-agent:media')
  assert.equal((await readStore(dataDir)).mediaAgent.selected, 1)
})

test('media agent ranks media already collected by regular sources', async (t) => {
  const dataDir = await temp(t)
  const store = await collect({
    dataDir,
    sources: [source],
    mediaEnabled: true,
    mediaSources: [],
    fetcher: async () => feed(row(1, { content: '<p>正文</p><img src="https://example.com/image.jpg" />' }), row(2)),
  })
  assert.equal(store.mediaAgent.enabled, true)
  assert.equal(store.mediaAgent.selected, 1)
  assert.equal(store.items.find((item) => item.url.endsWith('/1')).mediaAgent, 'discovery')
})

test('HTTP status, pagination, method guard and private file isolation', async (t) => {
  const dataDir = await temp(t)
  await collect({ dataDir, sources: [source], fetcher: async () => feed(row(1)) })
  const server = createAppServer({ dataDir, distDir: join(dataDir, 'dist'), runtime: () => ({ running: false }) })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections(); server.close() })
  const base = `http://127.0.0.1:${server.address().port}`
  const status = await (await fetch(`${base}/api/agent/status`)).json()
  assert.equal(status.total, 1)
  assert.equal(status.running, false)
  assert.equal((await fetch(`${base}/api/hot-feed?month=2026-11`)).status, 200)
  assert.equal((await fetch(`${base}/api/agent/status`, { method: 'POST' })).status, 405)
  assert.equal((await fetch(`${base}/.env.agent`)).status, 404)
})
