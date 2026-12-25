import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { randomUUID } from 'node:crypto'

export const emptyStore = () => ({ schemaVersion: 1, version: null, updatedAt: null, items: [], sources: [], mediaAgent: { enabled: false, state: 'disabled' }, ai: { enabled: false } })

export async function readStore(dataDir, version) {
  if (version && !/^[a-f0-9-]{36}$/.test(version)) throw new Error('Invalid snapshot version')
  const path = version ? resolve(dataDir, 'snapshots', `${version}.json`) : resolve(dataDir, 'content.json')
  try {
    const data = JSON.parse(await readFile(path, 'utf8'))
    if (data.schemaVersion !== 1 || !Array.isArray(data.items)) throw new Error('Invalid local data; refusing to replace it')
    return data
  } catch (error) {
    if (error.code === 'ENOENT' && !version) return emptyStore()
    throw error
  }
}

export async function writeJson(path, value) {
  await mkdir(dirname(path), { recursive: true })
  const temp = `${path}.${randomUUID()}.tmp`
  const file = await open(temp, 'wx', 0o600)
  try {
    await file.writeFile(JSON.stringify(value, null, 2) + '\n', 'utf8')
    await file.sync()
    await file.close()
    await rename(temp, path)
  } catch (error) {
    await file.close().catch(() => {})
    await unlink(temp).catch(() => {})
    throw error
  }
}

export async function withStoreLock(dataDir, callback) {
  await mkdir(dataDir, { recursive: true })
  const path = resolve(dataDir, 'collector.lock')
  let file
  try { file = await open(path, 'wx', 0o600) } catch (error) {
    if (error.code === 'EEXIST') throw new Error('采集锁已存在：另一任务正在运行，或上次异常退出。停止所有采集进程并确认锁内 PID 后才能删除 data/collector.lock')
    throw error
  }
  try {
    await file.writeFile(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }))
    return await callback()
  } finally {
    await file.close()
    await unlink(path)
  }
}

export async function saveStore(dataDir, store) {
  // Immutable snapshots keep cursor pagination consistent across hourly updates.
  await writeJson(resolve(dataDir, 'snapshots', `${store.version}.json`), store)
  await writeJson(resolve(dataDir, 'content.json'), store)
}
