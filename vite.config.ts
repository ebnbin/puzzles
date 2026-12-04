import { execSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
// 构建期跑数据的不变量,挂在配置加载时,dev 和 build 都拦:
// 注册表和 games.json 对账、深色申报的规矩;两份文案 JSON 的键集与占位符对账。
// 写全 index:裸的 ./src/games 会被解析成 src/games.json。
import { GAMES } from './src/games/index'
import { verifyGames } from './src/games/util/verify'
import { verifyStrings } from './src/i18n/verify'
import games from './src/games.json'
import en from './src/i18n/en.json'
import zh from './src/i18n/zh.json'

const bad = [...verifyGames(GAMES, games), ...verifyStrings(en, zh)]
if (bad.length > 0) {
  for (const line of bad) console.error(`FAIL  ${line}`)
  throw new Error(`static data check failed (${bad.length})`)
}

// 版本号 = 这份构建的 commit,截成 GitHub 短 SHA 的 7 位(src/version.ts 拿它拼 URL)。Vercel 注入的
// 环境变量优先,git 只是本地回落;两头都没有就留空,读不到版本号不许让 build 挂。
function buildCommit(): string {
  let sha = process.env.VERCEL_GIT_COMMIT_SHA ?? ''
  if (sha === '') {
    try {
      sha = execSync('git rev-parse HEAD', {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
    } catch {
      sha = ''
    }
  }
  return sha.trim().slice(0, 7)
}

// 离线下载的清单 dist/offline.json:files 是 [URL, 内容哈希, 字节数],哈希算法和截断长度与
// src/offline.ts 的 digest 一致。index.html 以 / 的身份收录,它是所有导航的离线回落;独立手册页
// 引用的 doc.css 带摘要 query,按手册页里写的那条 URL 收录,缓存才对得上。
const OFFLINE_SKIP = new Set(['/offline.json', '/sw.js', '/og.png', '/robots.txt', '/sitemap.txt'])

function offlineManifest(): Plugin {
  let outDir = ''
  return {
    name: 'offline-manifest',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir
    },
    closeBundle() {
      const page = readFileSync(join(outDir, 'doc', 'en', 'index.html'), 'utf8')
      const stylesheet = page.match(/href="(\/doc\/doc\.css\?[^"]+)"/)?.[1]
      if (!stylesheet) throw new Error('offline manifest: doc.css link not found in doc/en/index.html')
      const files: [string, string, number][] = []
      for (const name of readdirSync(outDir, { recursive: true, encoding: 'utf8' }).sort()) {
        const path = join(outDir, name)
        if (!statSync(path).isFile()) continue
        const url = '/' + relative(outDir, path).split(sep).join('/')
        if (OFFLINE_SKIP.has(url) || url.endsWith('.map')) continue
        const body = readFileSync(path)
        const hash = createHash('sha256').update(body).digest('hex').slice(0, 16)
        const listed = url === '/index.html' ? '/' : url === '/doc/doc.css' ? stylesheet : url
        files.push([listed, hash, body.length])
      }
      const version = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 16)
      const bytes = files.reduce((sum, file) => sum + file[2], 0)
      writeFileSync(join(outDir, 'offline.json'), JSON.stringify({ version, bytes, files }))
    },
  }
}

export default defineConfig({
  plugins: [react(), offlineManifest()],
  define: { __COMMIT__: JSON.stringify(buildCommit()) },
})
