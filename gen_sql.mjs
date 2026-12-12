// 从 data.json 生成通用行政区划数据表 SQL
import { readFileSync, writeFileSync } from 'node:fs'

const rows = JSON.parse(readFileSync(new URL('./data.json', import.meta.url), 'utf8'))

// ---- 校验 ----
const codes = new Set(rows.map((r) => r.areacode))
const dup = rows.length - codes.size
if (dup > 0) console.warn(`WARN 重复 areacode: ${dup} 条`)

function parentCodeOf(code) {
  if (!/^\d{12}$/.test(code)) return null // 非数字代码（台湾省"资料暂缺"）视为顶级
  if (/^\d{2}0{10}$/.test(code)) return null
  if (/^\d{4}0{8}$/.test(code)) return code.slice(0, 2) + '0000000000'
  if (/^\d{6}0{6}$/.test(code)) return code.slice(0, 4) + '00000000'
  return code.slice(0, 6) + '000000'
}

// 就近上溯：推断父级不存在（直辖市跳过"市辖区"虚拟节点等）时，回退到最近存在的祖先
function resolveParent(code) {
  let p = parentCodeOf(code)
  while (p !== null && !codes.has(p)) p = parentCodeOf(p)
  return p
}

let orphan = 0
for (const r of rows) {
  const direct = parentCodeOf(r.areacode)
  if (direct !== null && !codes.has(direct)) orphan++
}
const taiwan = rows.filter((r) => r.areacode === '资料暂缺')
console.log(
  '校验: total=' + rows.length,
  'byLevel=' + JSON.stringify(rows.reduce((m, r) => ((m[levelOf(r.areacode)] = (m[levelOf(r.areacode)] ?? 0) + 1), m), {})),
  'dup=' + dup,
  'orphan(上溯修复)=' + orphan,
  '无码省=' + taiwan.map((r) => r.areaname).join(',')
)

function levelOf(code) {
  if (!/^\d{12}$/.test(code)) return 1
  if (/^\d{2}0{10}$/.test(code)) return 1
  if (/^\d{4}0{8}$/.test(code)) return 2
  if (/^\d{6}0{6}$/.test(code)) return 3
  return 4
}

// ---- 生成 SQL ----
const esc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'")

const header = `-- ----------------------------------------------------------------
-- 全国行政区划代码表（省/地/县/乡 四级）
-- 数据来源: 民政部政务服务平台 行政区划查询
--           https://zwfw.mca.gov.cn/appsv2/xzqhcx/detail.html
-- 数据截止: 2025-12-31（页面声明口径）
-- 生成时间: ${new Date().toISOString().slice(0, 10)}
-- 记录数:   ${rows.length}（省级 34 含台湾省、地级 333、县级 2845、乡级 38724）
-- 字段说明:
--   code         行政区划代码（12 位原始码，如 340102001000）
--   display_code 页面展示代码（末尾零压缩，如 340102001）
--   name         行政区划名称
--   level        层级: 1省级 2地级 3县级 4乡级
--   parent_code  父级区划代码（省级为 NULL），自关联 code
--   name_path    上级名称路径（如 全国/安徽省/合肥市/瑶海区）
-- 注意:
--   1. 台湾省源页面标注"资料暂缺"无区划代码，本表保留该行但 code 为空串；
--   2. 直辖市/省直辖县级行政区划下的区县，源数据不设"市辖区"中间节点，
--      其 parent_code 已回退至最近存在的实际上级（如 北京东城区 -> 北京市）。
-- 导入: mysql -u<user> -p <db_name> < admin_divisions.sql
-- ----------------------------------------------------------------

SET NAMES utf8mb4;

DROP TABLE IF EXISTS \`admin_divisions\`;
CREATE TABLE \`admin_divisions\` (
  \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  \`code\` CHAR(12) NOT NULL COMMENT '行政区划代码(12位)',
  \`display_code\` VARCHAR(9) NOT NULL DEFAULT '' COMMENT '展示代码(末尾零压缩)',
  \`name\` VARCHAR(100) NOT NULL COMMENT '行政区划名称',
  \`level\` TINYINT UNSIGNED NOT NULL COMMENT '层级:1省级 2地级 3县级 4乡级',
  \`parent_code\` CHAR(12) DEFAULT NULL COMMENT '父级区划代码,省级为NULL',
  \`name_path\` VARCHAR(255) NOT NULL DEFAULT '' COMMENT '上级名称路径',
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`uk_admin_divisions_code\` (\`code\`),
  KEY \`idx_admin_divisions_parent\` (\`parent_code\`),
  KEY \`idx_admin_divisions_level\` (\`level\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='全国行政区划代码表(省地县乡四级)';

`

const BATCH = 500
const chunks = []
for (let i = 0; i < rows.length; i += BATCH) {
  const batch = rows.slice(i, i + BATCH)
  const values = batch.map((r) => {
    const isTaiwan = r.areacode === '资料暂缺'
    const code = isTaiwan ? '' : r.areacode
    const display = isTaiwan ? '' : r.displaycode
    const p = resolveParent(r.areacode)
    return `('${esc(code)}', '${esc(display)}', '${esc(r.areaname)}', ${levelOf(r.areacode)}, ${p === null ? 'NULL' : `'${p}'`}, '${esc(r.areanamepathrecord)}')`
  })
  chunks.push(
    `INSERT INTO \`admin_divisions\` (\`code\`, \`display_code\`, \`name\`, \`level\`, \`parent_code\`, \`name_path\`) VALUES\n  ${values.join(',\n  ')};`
  )
}

writeFileSync(new URL('./admin_divisions.sql', import.meta.url), header + chunks.join('\n\n') + '\n', 'utf8')
console.log('saved admin_divisions.sql')
