import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

type Feature = { id: string; name: string; groups: string[] }
const kinds = { api: 'API', local: '本地', pending: '待定', server: '服务端', gap: '缺口' }
type Operation = {
  features: string[]
  operation: string
  kind: keyof typeof kinds
  entry: string
  client: string
  method: string
  path: string
  test: string
  reason?: string
}
type Report = {
  features: Feature[]
  catalog: Record<string, string[]>
  remaining: string[]
  operations?: Operation[]
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function validate(data: unknown): asserts data is Report {
  assert(record(data) && strings(data.remaining), '报告或 remaining 格式错误')
  assert(record(data.catalog) && Object.values(data.catalog).every(strings), '客户端目录格式错误')
  assert(
    Array.isArray(data.features) &&
      data.features.every(
        (row: unknown) =>
          record(row) && typeof row.id === 'string' && typeof row.name === 'string' && strings(row.groups),
      ),
    '功能清单格式错误',
  )
  if (data.operations === undefined) return
  assert(Array.isArray(data.operations), 'operations 必须是数组')
  const fields = ['entry', 'operation', 'client', 'method', 'path', 'test']
  data.operations.forEach((row: unknown, index: number) => {
    assert(
      record(row) &&
        strings(row.features) &&
        typeof row.kind === 'string' &&
        Object.hasOwn(kinds, row.kind) &&
        fields.every((key) => typeof row[key] === 'string') &&
        (row.reason === undefined || typeof row.reason === 'string'),
      '操作格式错误，序号 ' + (index + 1),
    )
  })
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function field(label: string, value: string) {
  return `<dt>${label}</dt><dd>${escapeHtml(value || '未提供')}</dd>`
}

function collectClients(groups: Set<string>, catalog: Report['catalog']) {
  return Array.from(groups).flatMap((group) => (catalog[group] ?? []).map((method) => group + '.' + method))
}

function missingReasons(features: Map<string, Feature>, ids: string[], op?: Operation) {
  if (!op) return ['未登记操作']
  const missing = []
  if (!ids.length || ids.some((id) => !features.has(id))) missing.push('功能未登记')
  if (op.kind === 'pending' || op.kind === 'gap') missing.push(kinds[op.kind])
  if (!op.entry.trim()) missing.push('缺入口')
  if (!op.test.trim()) missing.push('缺测试')
  if (op.kind === 'api' && ![op.client, op.method, op.path].every((value) => value.trim()))
    missing.push('接口信息不全')
  return missing
}

function rowFields(op: Operation | undefined, endpoint: string) {
  if (!op) return ''
  return (
    field('业务入口', op.entry) +
    field('客户端', op.client) +
    field('接口', endpoint) +
    field('测试证据', op.test) +
    field('说明', op.reason || '—')
  )
}

function endpointFor(op?: Operation) {
  return [op?.method, op?.path].filter(Boolean).join(' ')
}

function operationName(op?: Operation) {
  return op?.operation ?? '未登记操作'
}

function kindName(op?: Operation) {
  return op ? kinds[op.kind] : '待核查'
}

function testState(op?: Operation) {
  return op?.test.trim() ? 'yes' : 'missing'
}

function clientFor(op: Operation | undefined, clients: string[]) {
  return op ? op.client : clients.join(' ')
}

function renderRow(
  features: Map<string, Feature>,
  catalog: Report['catalog'],
  ids: string[],
  op?: Operation,
) {
  const names = ids.map((id) => features.get(id)?.name ?? '未登记功能')
  const groups = new Set(ids.flatMap((id) => features.get(id)?.groups ?? []))
  const clients = collectClients(groups, catalog)
  const endpoint = endpointFor(op)
  const missing = missingReasons(features, ids, op)
  const boards = ids.map((id) => id.split('-')[0]).join(' ')
  const client = clientFor(op, clients)
  return `<details data-board="${escapeHtml(boards)}" data-client="${escapeHtml(client)}" data-path="${escapeHtml(endpoint)}" data-test="${testState(op)}" data-gap="${missing.length > 0}">
 <summary><span class="id">${escapeHtml(ids.join(' · '))}<small>${escapeHtml(names.join(' · '))}</small></span>
 <strong>${escapeHtml(operationName(op))}</strong>
 <span class="kind">${kindName(op)}</span>
 <code>${escapeHtml(endpoint || '—')}</code>
 <span class="status">${missing.join(' · ') || '已列证据'}</span></summary>
 <dl>${rowFields(op, endpoint)}
 ${field('命名空间', Array.from(groups).join(' · '))}
 ${!op ? field('客户端目录', clients.join('\n')) : ''}</dl></details>`
}

function inlineHash(source: string) {
  return 'sha256-' + createHash('sha256').update(source).digest('base64')
}

function render({ features, catalog, remaining, operations }: Report) {
  const index = new Map(features.map((feature) => [feature.id, feature]))
  const linked = new Set(operations?.flatMap((op) => op.features))
  const unlisted = features.filter((feature) => !linked.has(feature.id))
  const rows = [
    ...(operations ?? []).map((op) => renderRow(index, catalog, op.features, op)),
    ...unlisted.map((feature) => renderRow(index, catalog, [feature.id])),
  ]
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
 <meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src '${inlineHash(script)}'; style-src '${inlineHash(styles)}'; base-uri 'none'; form-action 'none'">
 <title>业务 API 覆盖核查</title><style>${styles}</style></head>
 <body><main><header><h1>业务 API 覆盖核查</h1><span>SH-001　/　离线报告</span></header>
 <p>登记功能 <b>${features.length}</b>　操作记录 <b>${operations?.length ?? 0}</b>　未登记操作的功能 <b>${unlisted.length}</b>　待核查文件 <b>${remaining.length}</b></p>
 ${operations?.length ? '' : `<p class="alert">${operations ? 'operations 为空' : '缺少 operations'}，无法判断操作覆盖情况。客户端目录仅供核查。</p>`}
 <p>共用操作只列一次。函数数量不代表覆盖率，测试文件仅为登记线索，需人工核对测试内容及结果。</p>
 <form>
 <label>功能 / 关键字<input type="search" id="keyword" placeholder="编号、操作、文件或说明"></label>
 <label>工作台<select id="board"><option value="">全部</option><option value="IC">无限画布</option><option value="CY">CY·Studio</option><option value="JM">即梦</option><option value="SH">公共能力</option><option value="PL">平台</option></select></label>
 <label>测试证据<select id="proof"><option value="">全部</option><option value="yes">已登记</option><option value="missing">缺少测试</option></select></label>
 <label>接口路径<input type="search" id="path" placeholder="方法或路径片段"></label>
 <label>客户端<input type="search" id="client" placeholder="命名空间或方法"></label>
 <label class="check"><input type="checkbox" id="gap">仅看未覆盖或缺证据</label>
 <button type="button">重置</button>
 </form>
 <header><h2>操作明细</h2><output aria-live="polite"></output></header>
 <section><div class="head"><span>功能</span><span>操作</span><span>类型</span><span>接口路径</span><span>核查状态</span></div>
 ${rows.join('')}<p id="empty" hidden>没有匹配条目，请调整筛选条件。</p></section>
 <h2>待核查请求文件 · ${remaining.length}</h2>
 <p>以下文件来自 remaining，需单独核查，未参与上方筛选。</p>
 <section>${remaining.map((file) => '<p>' + escapeHtml(file) + '</p>').join('') || '<p>暂无记录</p>'}</section>
 </main><script>${script}</script></body></html>`
}

const script = `
 const form = document.querySelector('form')
 const rows = Array.from(document.querySelectorAll('details'))
 const value = id => document.getElementById(id).value.trim().toLowerCase()
 function filter(){
   let count=0
   for(const row of rows){
     const data=row.dataset
     row.hidden = !(row.textContent.toLowerCase().includes(value('keyword'))
       && (!value('board') || data.board.toLowerCase().split(' ').includes(value('board')))
       && (!value('proof') || data.test===value('proof'))
       && data.path.toLowerCase().includes(value('path'))
       && data.client.toLowerCase().includes(value('client'))
       && (!document.getElementById('gap').checked || data.gap==='true'))
     if(!row.hidden) count++
   }
   document.querySelector('output').textContent='显示 '+count+' / '+rows.length+' 条　·　点击展开详情'
   document.getElementById('empty').hidden=count>0
 }
 form.addEventListener('input',filter)
 form.querySelector('button').addEventListener('click',()=>{
   form.reset()
   filter()
 })
 filter()
`

const styles = `
 *{box-sizing:border-box}
 body{margin:0;background:#f4f6fa;color:#172941;font:14px/1.6 system-ui,sans-serif}
 main{max-width:1260px;margin:auto;padding:28px 4% 60px}
 header{display:flex;align-items:center;justify-content:space-between;gap:12px;color:#536780}
 h1,h2{color:#142b47;margin:8px 0}h1{font-size:26px}h2{font-size:18px;margin-top:24px}
 p{color:#52647a;margin:6px 0}b,.id{color:#1856a2;font-weight:650}
 .alert{background:#fff0d5;padding:10px;color:#8d4600}
 form,section{background:white;border:1px solid #dce3ee;border-radius:12px;overflow:hidden}
 form{display:grid;grid-template-columns:2fr 1fr 1fr 1.4fr 1.5fr;gap:14px;padding:18px;margin-top:18px;align-items:end}
 label{font-weight:600;font-size:13px;min-width:0}
 input,select,button{font:inherit;font-weight:400;color:inherit;border:1px solid #cbd6e4;border-radius:6px;background:white;padding:8px}
 input[type=search],select{display:block;width:100%;margin-top:5px;height:38px}
 button{grid-column:-2/-1;background:#164c90;color:white;cursor:pointer}
 .check{grid-column:span 3;align-self:center;display:flex;gap:6px;align-items:center}
 summary,.head{display:grid;grid-template-columns:1.6fr 1.4fr .7fr 2fr 1.2fr;gap:14px;align-items:center;padding:14px 18px;overflow-wrap:anywhere}
 .head{background:#e7edf6;color:#435673;font-size:13px;font-weight:600;padding-block:10px}
 summary{cursor:pointer;border-top:1px solid #e3e8ef}
 summary:hover,details[open]{background:#f1f7ff}
 .id:before{content:'▸';margin-right:8px}details[open] .id:before{content:'▾'}
 small{display:block;font-weight:400;color:#536780;font-size:13px}
 .kind,.status{width:fit-content;padding:2px 8px;border-radius:5px;font-size:13px}
 .kind{background:#eaf0fa;color:#264f83}.status{background:#dcf5ef;color:#076456}
 [data-gap=true] .status{background:#fff0d8;color:#984506}
 dl{display:grid;grid-template-columns:90px 1fr;margin:0 18px;padding:14px 0;border-top:1px dashed #cbd6e4;gap:5px}
 dt{color:#536780}dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
 section p{padding:8px 18px;overflow-wrap:anywhere}
 @media(max-width:800px){form,summary{grid-template-columns:1fr 1fr}.check{grid-column:span 2}.head{display:none}header{flex-wrap:wrap}code{grid-column:1/-1}}
`
const base = '.cache/business-api/coverage'
const report: unknown = JSON.parse(readFileSync(base + '.json', 'utf8'))
validate(report)
writeFileSync(base + '.html', render(report))
