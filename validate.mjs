// 校验 data.json：省级缺失、父级完整性、层级分布、抽查
import { readFileSync } from 'node:fs'
const rows = JSON.parse(readFileSync(new URL('./data.json', import.meta.url), 'utf8'))
const codes = new Set(rows.map((r) => r.areacode))
console.log('total:', rows.length, 'unique:', codes.size)

// 1. 顶层节点（名称路径两级，如 全国/北京市）但不匹配省级代码模式的
let topOk = 0
for (const r of rows) {
  const path = (r.areanamepathrecord || '').split('/')
  if (path.length === 2) {
    if (/^\d{2}0{10}$/.test(r.areacode)) topOk++
    else console.log('非省级模式顶层节点:', r.areacode, r.areaname, 'display=' + r.displaycode, 'path=' + r.areanamepathrecord)
  }
}
console.log('顶层节点匹配省级模式:', topOk)

// 2. 父级推断 + 就近上溯修复统计
function parentCodeOf(code) {
  if (!/^\d{12}$/.test(code)) return null // 台湾省"资料暂缺"等非数字代码视为顶级
  if (/^\d{2}0{10}$/.test(code)) return null
  if (/^\d{4}0{8}$/.test(code)) return code.slice(0, 2) + '0000000000'
  if (/^\d{6}0{6}$/.test(code)) return code.slice(0, 4) + '00000000'
  return code.slice(0, 6) + '000000'
}
let orphan = 0, fixed = 0, unfixed = 0
const samples = []
for (const r of rows) {
  const p = parentCodeOf(r.areacode)
  if (p !== null && !codes.has(p)) {
    orphan++
    if (samples.length < 10) samples.push(r.areacode + ' ' + r.areaname + ' -> ' + p + ' [' + r.areanamepathrecord + ']')
    let cur = p, ok = false
    while (cur !== null) {
      if (codes.has(cur)) { ok = true; break }
      cur = parentCodeOf(cur)
    }
    if (ok) fixed++; else { unfixed++; if (unfixed <= 5) console.log('无法修复:', r.areacode, r.areaname, r.areanamepathrecord) }
  }
}
console.log('orphan:', orphan, '可就近上溯修复:', fixed, '无法修复:', unfixed)
samples.forEach((s) => console.log('  orphan样本:', s))

// 3. 层级分布（按代码模式）
const lv = { 1: 0, 2: 0, 3: 0, 4: 0 }
for (const r of rows) {
  const c = r.areacode
  lv[/^\d{2}0{10}$/.test(c) ? 1 : /^\d{4}0{8}$/.test(c) ? 2 : /^\d{6}0{6}$/.test(c) ? 3 : 4]++
}
console.log('byPatternLevel:', JSON.stringify(lv))

// 4. 抽查
for (const code of ['340102001000', '110101000000', '340000000000', '110000000000', '710000000000', '820000000000', '441900000000', '659000000000']) {
  const r = rows.find((x) => x.areacode === code)
  console.log('抽查', code, r ? r.areaname + ' display=' + r.displaycode + ' path=' + r.areanamepathrecord : '缺失!')
}

// 5. displaycode 空值统计
const emptyDisplay = rows.filter((r) => !r.displaycode)
console.log('displaycode 为空:', emptyDisplay.length, emptyDisplay.slice(0, 5).map((r) => r.areacode + ' ' + r.areaname).join('; '))
