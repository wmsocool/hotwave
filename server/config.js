import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { loadEnvFile } from 'node:process'

export const root = fileURLToPath(new URL('../', import.meta.url))
// Backend credentials never go through Vite's VITE_ variables.
try { loadEnvFile(resolve(root, '.env.agent')) } catch (error) { if (error.code !== 'ENOENT') throw error }

function integer(name, fallback, min, max) {
  const value = process.env[name] === undefined ? fallback : Number(process.env[name])
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${name} must be ${min}..${max}`)
  return value
}

export const config = {
  dataDir: resolve(root, process.env.AGENT_DATA_DIR || 'data'),
  sourceFile: resolve(root, process.env.AGENT_SOURCES_FILE || 'server/sources.json'),
  mediaSourceFile: resolve(root, process.env.AGENT_MEDIA_SOURCES_FILE || 'server/media-sources.json'),
  port: integer('AGENT_PORT', 3001, 1, 65535),
  intervalMs: integer('AGENT_INTERVAL_MINUTES', 60, 1, 1440) * 60_000,
  mediaAgentEnabled: process.env.AGENT_MEDIA_ENABLED !== 'false',
  mediaMaxItems: integer('AGENT_MEDIA_MAX_ITEMS', 30, 1, 100),
  aiEnabled: process.env.AGENT_AI_ENABLED === 'true',
  aiMaxItems: integer('AGENT_AI_MAX_ITEMS', 10, 1, 100),
}

async function loadSourceFile(file, { media = false } = {}) {
  const sources = JSON.parse(await readFile(file, 'utf8'))
  if (!Array.isArray(sources) || sources.length > 50) throw new Error('sources must be an array with at most 50 entries')
  const ids = new Set()
  for (const source of sources) {
    if (!source || !/^[a-z0-9_-]+$/.test(source.id) || ids.has(source.id)) throw new Error('Invalid or duplicate source ID')
    ids.add(source.id)
    const adapters = media ? ['rss', 'json'] : ['rss', 'cctv', 'toutiao', 'json']
    if (!adapters.includes(source.adapter)) throw new Error(`Unsupported adapter: ${source.id}`)
    if (!['news', 'video', 'weibo', 'message'].includes(source.type)) throw new Error(`Invalid type: ${source.id}`)
    if (typeof source.name !== 'string' || !Array.isArray(source.detailHosts)) throw new Error(`Invalid source: ${source.id}`)
    for (const key of ['maxItems', 'maxDetails']) {
      if (!Number.isInteger(source[key]) || source[key] < 0 || source[key] > 100) throw new Error(`Invalid ${key}: ${source.id}`)
    }
    if (source.maxVideoRequests !== undefined && (!Number.isInteger(source.maxVideoRequests) || source.maxVideoRequests < 0 || source.maxVideoRequests > 100)) {
      throw new Error(`Invalid maxVideoRequests: ${source.id}`)
    }
    source.url = (source.urlEnv && process.env[source.urlEnv]) || source.url
    if (source.enabled && !/^https?:\/\//.test(source.url)) throw new Error(`Missing HTTP(S) URL: ${source.id}`)
  }
  return sources
}

export function loadSources(file = config.sourceFile) {
  return loadSourceFile(file)
}

export function loadMediaSources(file = config.mediaSourceFile) {
  return loadSourceFile(file, { media: true })
}
