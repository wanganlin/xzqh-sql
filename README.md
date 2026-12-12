# xzqh-sql

从民政部政务服务平台「行政区划查询」抓取**全国省 / 地 / 县 / 乡四级行政区划代码**，并生成一份可直接导入 MySQL 的通用数据表 SQL 文件。

- 数据来源：[民政部政务服务平台 · 行政区划查询](https://zwfw.mca.gov.cn/appsv2/xzqhcx/detail.html)
- 数据规模：41,935 条（省级 34、地级 333、县级 2845、乡级 38723，2025-12-31 口径）
- 无第三方依赖，仅使用 Node.js 内置能力

## 工作原理

页面为 Vue 单页应用，数据由后端接口提供（请求为普通 POST 表单，无需鉴权）：

```
POST https://zwfw.mca.gov.cn/gateway/webglbiz/interface/service/queryXzqhChildren
Content-Type: application/x-www-form-urlencoded

parentCode=&checkCode=&nvc=1   # parentCode 为空返回 34 个省级，否则返回该节点的直接子级
```

返回节点字段：`areaname`（名称）、`areacode`（12 位原始码）、`displaycode`（末尾零压缩的展示码）、
`areanamepathrecord`（名称路径）、`hasChildren`（是否还有下级）。

抓取策略为 BFS 逐级遍历（省 → 地 → 县 → 乡），单次响应小、成功率高，全量约 3200 次请求。

## 使用

### 环境要求

- Node.js ≥ 18（使用内置 `fetch` 与 `AbortSignal.timeout`）
- 可访问 `zwfw.mca.gov.cn` 的网络

### 步骤

```bash
node fetch.mjs      # 1. 抓取全量数据 → data.json（约 30 分钟，含限速与重试）
node validate.mjs   # 2. 校验：唯一性 / 父级完整性 / 层级分布 / 抽查
node gen_sql.mjs    # 3. 生成 → admin_divisions.sql
```

导入（建议显式指定字符集，避免 Windows 终端编码问题）：

```bash
mysql -u<user> -p <db_name> --default-character-set=utf8mb4 < admin_divisions.sql
```

### 可调参数（均在 `fetch.mjs` 顶部）

| 参数 | 默认值 | 说明 |
|---|---|---|
| `CONCURRENCY` | 5 | 并发请求数 |
| `DELAY_MS` | 80 | 每次请求后的额外延迟 |
| `MAX_RETRY` | 4 | 失败重试次数（指数退避） |

如只需省 / 地 / 县三级，把主流程 `for (let level = 2; level <= 4; level++)` 的上界改为 `3` 即可；
只抓单个省份，将起始 `frontier` 换成对应省级节点（如安徽 `340000000000`）。

## 产出表结构

`admin_divisions`（InnoDB / utf8mb4）：

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | BIGINT UNSIGNED PK | 自增主键 |
| `code` | CHAR(12) UNIQUE | 行政区划代码（12 位原始码，如 `340102001000`） |
| `display_code` | VARCHAR(9) | 页面展示代码（末尾零压缩，如 `340102001`） |
| `name` | VARCHAR(100) | 行政区划名称 |
| `level` | TINYINT UNSIGNED | 层级：1 省级 / 2 地级 / 3 县级 / 4 乡级 |
| `parent_code` | CHAR(12) NULL | 父级区划代码，自关联 `code`，省级为 NULL |
| `name_path` | VARCHAR(255) | 上级名称路径（如 `全国/安徽省/合肥市/瑶海区`） |

典型用法——级联查询某区县下的乡镇：

```sql
SELECT name, code FROM admin_divisions
WHERE parent_code = (SELECT code FROM admin_divisions WHERE name = '瑶海区'
                     AND parent_code = (SELECT code FROM admin_divisions WHERE name = '合肥市'));
```

## 数据说明与已知边界

1. **台湾省**：源页面即标注「资料暂缺」，无区划代码。表中保留该行但 `code` / `display_code` 为空串，未杜撰编码。
2. **「市辖区」虚拟节点回退**：直辖市及省直辖县级行政区划下的区县，源数据不设「市辖区」中间层，
   生成时 `parent_code` 会就近回退至最近存在的实际上级（如北京东城区 → 北京市），涉及 117 条，已在校验中确认无悬空引用。
3. `displaycode` 全量非空（台湾省除外）；代码唯一性全量通过。
4. 数据版权归民政部及相应发布机构，请遵循源站使用规范；本工具仅做格式转换，抓取时已内置限速，请勿调高并发对源站施压。

## License

未附带许可证，开源发布前请按需添加（如 MIT）。
