// 改了缓存规则、或 public/ 里有东西改名:CACHE 必须升版本,老条目比部署活得久。
const CACHE = 'puzzles-v2'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // addAll 名单少一条就整个 reject,worker 永不激活,离线支持一起没。
      .then((cache) => cache.addAll(['/', '/icon-192.png', '/manifest.webmanifest']))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))),
      )
      .then(() => self.clients.claim()),
  )
})

// 离线下载(src/offline.ts)向这里问缓存名,两边只认这一份 CACHE。
self.addEventListener('message', (event) => {
  if (event.data === 'cache') event.ports[0]?.postMessage(CACHE)
})

// 离线下载按裸 URL 存条目,module script 等请求却带 Origin;响应带 Vary 时不忽略就永远对不上。
const ANY = { ignoreVary: true }

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  // cache: 'reload' 是离线下载要的网络原件,不能拿缓存里的旧条目顶替。
  if (request.cache === 'reload') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname === '/offline.json') return

  // 这三个目录只读离线下载存下的条目,不顺手写缓存;没下载过就走 vercel.json 给它们发的缓存头。
  if (/^\/(tiles|howto|art)\//.test(url.pathname)) {
    event.respondWith(caches.match(request, ANY).then((hit) => hit ?? fetch(request)))
    return
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone()
            caches.open(CACHE).then((cache) => cache.put(request, copy))
          }
          return response
        })
        .catch(() => caches.match(request, ANY).then((hit) => hit ?? caches.match('/', ANY))),
    )
    return
  }

  event.respondWith(
    caches.match(request, ANY).then((hit) => {
      const fresh = fetch(request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone()
          caches.open(CACHE).then((cache) => cache.put(request, copy))
        }
        return response
      })
      // 命中也要让 fresh 在后面刷新条目:/engine/** 是同地址换内容的 URL,陈旧度限成「一次访问深」。
      if (!hit) return fresh
      event.waitUntil(fresh.catch(() => {}))
      return hit
    }),
  )
})
