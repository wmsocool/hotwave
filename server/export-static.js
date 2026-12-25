import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { config, loadMediaSources, loadSources, root } from './config.js'
import { collect } from './collector.js'

const sources = await loadSources()
const mediaSources = config.mediaAgentEnabled ? await loadMediaSources() : []
const store = await collect({
  ...config,
  sources,
  mediaSources,
  mediaEnabled: config.mediaAgentEnabled,
  mediaMaxItems: config.mediaMaxItems,
})

if (!store.sources.some((source) => ['ok', 'partial'].includes(source.state))) {
  throw new Error('No public source succeeded; refusing to publish an empty static feed')
}

const output = {
  schemaVersion: 1,
  version: store.version,
  updatedAt: store.updatedAt,
  items: store.items,
  mediaAgent: store.mediaAgent,
  ai: store.ai,
}
const target = resolve(root, 'public/hot-feed.json')
await mkdir(resolve(root, 'public'), { recursive: true })
await writeFile(target, JSON.stringify(output) + '\n', 'utf8')
console.log(JSON.stringify({ event: 'static-feed-exported', path: 'public/hot-feed.json', updatedAt: store.updatedAt, total: store.items.length, mediaAgent: store.mediaAgent }))
