import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
import { readStore } from './store.js'
import { distinctItems } from './collector.js'

const types = ['all', 'news', 'video', 'weibo', 'message']
const chinaMonth = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' }).format(new Date(date)).replace('/', '-').replace(/^(\d{2})-(\d{4})$/, '$2-$1')

function badRequest(message, status = 400) { return Object.assign(new Error(message), { status }) }

export async function feedPage(dataDir, query) {
  const month = query.get('month') || chinaMonth(new Date())
  const type = query.get('type') || 'all'
  const limit = Number(query.get('limit') || 10)
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !types.includes(type) || !Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw badRequest('Invalid month, type or limit')
  }
  let cursor
  if (query.has('cursor')) {
    try {
      const encoded = query.get('cursor')
      if (encoded.length > 1000) throw new Error()
      cursor = JSON.parse(Buffer.from(encoded, 'base64url').toString())
      if (!/^[a-f0-9-]{36}$/.test(cursor.v) || !Number.isSafeInteger(cursor.offset) || cursor.offset < 0
        || cursor.month !== month || cursor.type !== type || cursor.limit !== limit) throw new Error()
    } catch { throw badRequest('Invalid pagination cursor') }
  }
  let store
  try { store = await readStore(dataDir, cursor?.v) } catch (error) {
    if (error.code === 'ENOENT' && cursor) throw badRequest('Snapshot unavailable; refresh the feed', 409)
    throw error
  }
  const filtered = distinctItems(store.items.filter((item) => (type === 'all' || item.type === type)
    && chinaMonth(item.publishedAt || item.firstSeenAt) === month))
  const start = cursor?.offset || 0
  const end = start + limit
  return {
    items: filtered.slice(start, end).map((item) => ({ ...item, summary: item.ai?.summary || item.summary })),
    nextCursor: end < filtered.length ? Buffer.from(JSON.stringify({ v: store.version, offset: end, month, type, limit })).toString('base64url') : null,
    version: store.version, updatedAt: store.updatedAt, total: filtered.length,
    order: 'publishedAt-or-firstSeenAt-desc',
  }
}

export function createAppServer({ dataDir, distDir, runtime }) {
  const json = (response, status, body) => {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
    response.end(JSON.stringify(body))
  }
  return createServer(async (request, response) => {
    try {
      if (request.method !== 'GET') { response.setHeader('Allow', 'GET'); json(response, 405, { error: 'Method not allowed' }); return }
      const url = new URL(request.url, 'http://localhost')
      if (url.pathname === '/api/hot-feed') { json(response, 200, await feedPage(dataDir, url.searchParams)); return }
      if (url.pathname === '/api/agent/status') {
        const store = await readStore(dataDir)
        json(response, 200, { ...runtime(), updatedAt: store.updatedAt, total: store.items.length, sources: store.sources, mediaAgent: store.mediaAgent, ai: store.ai })
        return
      }
      if (url.pathname.startsWith('/api/')) { json(response, 404, { error: 'Not found' }); return }
      const path = resolve(distDir, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname))
      if (!path.startsWith(distDir + sep)) { json(response, 403, { error: 'Forbidden' }); return }
      const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' }[extname(path)]
      if (!mime || !(await stat(path)).isFile()) { json(response, 404, { error: 'Not found; run npm run build for the website' }); return }
      response.writeHead(200, { 'Content-Type': mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' })
      response.end(await readFile(path))
    } catch (error) {
      json(response, error.status || (error.code === 'ENOENT' ? 404 : 500), { error: error.status ? error.message : 'Local service unavailable; check server logs and data files' })
    }
  })
}
