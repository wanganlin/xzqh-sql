// 抓取民政部全国行政区划（省地县乡四级），输出扁平 JSON
// 数据源: https://zwfw.mca.gov.cn/appsv2/xzqhcx/detail.html
// 接口:   POST /gateway/webglbiz/interface/service/queryXzqhChildren  { parentCode }
import { writeFileSync } from 'node:fs'

const OUT_FILE = new URL('./data.json', import.meta.url)

const API = 'https://zwfw.mca.gov.cn/gateway/webglbiz/interface/service/queryXzqhChildren'
const CONCURRENCY = 5
const MAX_RETRY = 4
const DELAY_MS = 80 // 每请求后小延迟，礼貌限速

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function fetchChildren(parentCode) {
  const body = new URLSearchParams({ parentCode: parentCode || '', checkCode: '', nvc: '1' })
  let lastErr
  for (let attempt = 1; attempt <= MAX_RETRY; attempt++) {
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Origin': 'https://zwfw.mca.gov.cn',
          'Referer': 'https://zwfw.mca.gov.cn/appsv2/xzqhcx/detail.html',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        },
        body,
        signal: AbortSignal.timeout(30000),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = await res.json()
      if (json.code !== 200) throw new Error(`code=${json.code} errors=${JSON.stringify(json.errors ?? null)}`)
      await sleep(DELAY_MS)
      return json.data?.data ?? []
    } catch (e) {
      lastErr = e
      const backoff = attempt * 1500
      console.warn(`retry ${attempt}/${MAX_RETRY} parent=${parentCode || '(root)'}: ${e.message}; sleep ${backoff}ms`)
      await sleep(backoff)
    }
  }
  throw new Error(`give up parent=${parentCode || '(root)'}: ${lastErr.message}`)
}

async function runLevel(parents, level) {
  const result = []
  let done = 0
  const workers = Array.from({ length: CONCURRENCY }, async () => {
    while (parents.length) {
      const p = parents.shift()
      const rows = await fetchChildren(p.code)
      result.push(...rows)
      done++
      if (done % 200 === 0) console.log(`  level ${level}: ${done}/${parents.length + done} done`)
    }
  })
  await Promise.all(workers)
  return result
}

const t0 = Date.now()
// 第 1 级：省级
const provinces = await fetchChildren('')
console.log(`level 1 provinces: ${provinces.length}`)

const all = []
let frontier = provinces
for (let level = 2; level <= 4; level++) {
  const parents = frontier.map((n) => ({ code: n.areacode }))
  const result = await runLevel(parents, level)
  // hasChildren=false 或返回空列表则自然不再下钻
  frontier = result.filter((n) => n.hasChildren)
  all.push(...result)
  console.log(`level ${level}: +${result.length} rows, next frontier=${frontier.length}`)
}

function levelOf(code) {
  if (/^\d{2}0{10}$/.test(code)) return 1
  if (/^\d{4}0{8}$/.test(code)) return 2
  if (/^\d{6}0{6}$/.test(code)) return 3
  return 4
}

// 汇总（含省级）
const merged = [...provinces, ...all].map((n) => ({ ...n, level: levelOf(n.areacode) }))

const byLevel = {}
for (const r of merged) byLevel[r.level] = (byLevel[r.level] ?? 0) + 1
console.log('total:', merged.length, 'byLevel:', JSON.stringify(byLevel), `${((Date.now() - t0) / 1000).toFixed(0)}s`)

writeFileSync(OUT_FILE, JSON.stringify(merged), 'utf8')
console.log('saved', OUT_FILE.pathname)
