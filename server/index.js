import { resolve } from 'node:path'
import { config, loadMediaSources, loadSources, root } from './config.js'
import { collect } from './collector.js'
import { createAppServer } from './http.js'

const controller = new AbortController()
let running = false
let nextRunAt = null
let lastError = null
let timer
let current
let stopping = false

async function run() {
  if (running || stopping) return
  running = true
  lastError = null
  try {
    const sources = await loadSources()
    const mediaSources = config.mediaAgentEnabled ? await loadMediaSources() : []
    const store = await collect({
      ...config,
      sources,
      mediaSources,
      mediaEnabled: config.mediaAgentEnabled,
      mediaMaxItems: config.mediaMaxItems,
      signal: controller.signal,
    })
    console.log(JSON.stringify({ event: 'collected', at: store.updatedAt, total: store.items.length, sources: store.sources, ai: store.ai }))
    if (!store.sources.some((source) => ['ok', 'partial'].includes(source.state))) {
      lastError = '本轮没有成功数据源；旧内容已保留'
      console.error(lastError)
    }
  } catch (error) {
    // Configuration and lock failures are safe to log; no network response bodies are included.
    lastError = error.message
    console.error(JSON.stringify({ event: 'collection-failed', message: lastError }))
  } finally { running = false }
}

function schedule() {
  if (stopping) return
  const next = (Math.floor(Date.now() / config.intervalMs) + 1) * config.intervalMs
  nextRunAt = new Date(next).toISOString()
  timer = setTimeout(() => {
    // A slow job is never overlapped; the next wall-clock tick remains scheduled.
    if (!running) current = run()
    schedule()
  }, Math.max(1, next - Date.now()))
}

if (process.argv.includes('--once')) {
  await run()
  if (lastError) process.exitCode = 1
} else {
  const server = createAppServer({
    dataDir: config.dataDir, distDir: resolve(root, 'dist'),
    runtime: () => ({ running, nextRunAt, lastError, intervalMinutes: config.intervalMs / 60000, timezone: 'Asia/Shanghai' }),
  })
  server.on('error', (error) => { console.error(error.message); process.exitCode = 1; controller.abort(); clearTimeout(timer) })
  server.listen(config.port, '127.0.0.1', () => {
    console.log(`Hotwave API + collector: http://127.0.0.1:${config.port} (every ${config.intervalMs / 60000} min; media agent ${config.mediaAgentEnabled ? 'ON' : 'OFF'}; AI ${config.aiEnabled ? 'ON / billable' : 'OFF'})`)
    current = run()
    schedule()
  })
  const stop = async () => {
    if (stopping) return
    stopping = true
    clearTimeout(timer)
    nextRunAt = null
    controller.abort(new Error('Service stopping'))
    server.close()
    await current
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}
