// 离线下载:把 /offline.json(vite.config.ts 构建期生成)列出的文件全部存进 sw.js 的缓存。
// 清单最后才写进缓存,它在就表示那一版下完整了;文件逐个按内容哈希校验,已存且对得上的跳过,
// 所以中断后重下、版本更新都只补缺的那部分。
import { makeStore } from './store'

type Manifest = { version: string; bytes: number; files: [string, string, number][] }

export type Offline =
  | { kind: 'unsupported' }
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'absent'; bytes: number | null }
  | { kind: 'loading'; done: number; total: number }
  | { kind: 'ready' }
  | { kind: 'stale'; bytes: number }
  | { kind: 'failed' }

const MANIFEST = '/offline.json'
const PARALLEL = 6
const ASK_MS = 5000

const supported =
  import.meta.env.PROD && 'serviceWorker' in navigator && 'caches' in window

let current: Offline = supported ? { kind: 'idle' } : { kind: 'unsupported' }

const [useOffline, setOffline] = makeStore<Offline>(
  () => current,
  () => {},
)
export { useOffline }

const set = (next: Offline) => {
  current = next
  setOffline(next)
}

// 缓存名只在 sw.js 里有一份,向正在运行的 worker 问;还没换上会应答的 worker 时超时算失败。
async function openCache(): Promise<Cache> {
  const registration = await navigator.serviceWorker.ready
  const worker = registration.active
  if (!worker) throw new Error('no active service worker')
  const name = await new Promise<string>((resolve, reject) => {
    const channel = new MessageChannel()
    const timer = window.setTimeout(() => reject(new Error('service worker did not answer')), ASK_MS)
    channel.port1.onmessage = (event) => {
      window.clearTimeout(timer)
      resolve(event.data)
    }
    worker.postMessage('cache', [channel.port2])
  })
  return caches.open(name)
}

async function digest(body: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', body))
  return Array.from(bytes.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function fetchManifest(): Promise<Manifest> {
  const response = await fetch(MANIFEST, { cache: 'no-store' })
  if (!response.ok) throw new Error(`${MANIFEST}: ${response.status}`)
  return response.json()
}

async function keptManifest(cache: Cache): Promise<Manifest | null> {
  const hit = await cache.match(MANIFEST)
  return hit ? hit.json() : null
}

export async function checkOffline() {
  if (current.kind !== 'idle' && current.kind !== 'failed') return
  set({ kind: 'checking' })
  try {
    const cache = await openCache()
    const kept = await keptManifest(cache)
    const latest = await fetchManifest().catch(() => null)
    if (kept && (!latest || latest.version === kept.version)) set({ kind: 'ready' })
    else if (kept && latest) set({ kind: 'stale', bytes: latest.bytes })
    else set({ kind: 'absent', bytes: latest?.bytes ?? null })
  } catch (error) {
    console.warn('offline check failed', error)
    set({ kind: 'failed' })
  }
}

async function store(cache: Cache, [url, hash]: [string, string, number]) {
  const kept = await cache.match(url, { ignoreVary: true })
  if (kept && (await digest(await kept.arrayBuffer())) === hash) return
  const response = await fetch(url, { cache: 'reload' })
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  if ((await digest(await response.clone().arrayBuffer())) !== hash) {
    throw new Error(`${url}: content does not match ${MANIFEST}`)
  }
  await cache.put(url, response)
}

export async function downloadOffline() {
  if (current.kind === 'loading' || current.kind === 'unsupported') return
  set({ kind: 'loading', done: 0, total: 1 })
  navigator.storage?.persist?.().catch(() => {})
  try {
    const cache = await openCache()
    const manifest = await fetchManifest()
    const queue = [...manifest.files]
    let done = 0
    let broken = false
    const worker = async () => {
      for (let file = queue.shift(); file && !broken; file = queue.shift()) {
        try {
          await store(cache, file)
        } catch (error) {
          broken = true
          throw error
        }
        if (broken) return
        done += file[2]
        set({ kind: 'loading', done, total: manifest.bytes })
      }
    }
    await Promise.all(Array.from({ length: PARALLEL }, worker))

    // 带哈希的打包产物换一版就是新 URL,旧的不清会一直堆在缓存里。
    const wanted = new Set(manifest.files.map((file) => file[0]))
    for (const request of await cache.keys()) {
      const path = new URL(request.url).pathname
      if (path.startsWith('/assets/') && !wanted.has(path)) await cache.delete(request)
    }
    await cache.put(
      MANIFEST,
      new Response(JSON.stringify(manifest), { headers: { 'Content-Type': 'application/json' } }),
    )
    set({ kind: 'ready' })
  } catch (error) {
    console.warn('offline download failed', error)
    set({ kind: 'failed' })
  }
}
