import { kinds, type Sample } from './scenarios.mts'
import type { inventory, Row, Suites } from './contracts.mts'

const labels: Record<string, string> = {
  blocked: '新版一致，回放待授权',
  pending: '待确认',
  partial: '部分通过',
  empty: '待补样例',
  waiting: '待新版接入',
  drift: '原版输出变化',
  failed: '对照有差异',
  matched: '样例一致',
}

function escape(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function label(row: Row) {
  const names: Record<string, string> = { frame: '取帧', annotation: '批注', revision: '改片' }
  const suffix = row.missing ? ' · 缺' + row.missing.map((s) => names[s]).join('、') : ''
  return labels[row.state] + suffix
}

function behaviorDetails(samples: Sample[]) {
  const groups = new Map<string, string[]>()
  for (const sample of samples) {
    const title = escape(kinds[sample.kind] + ' · ' + sample.behavior + ' ｜ ' + sample.basis)
    const labels = groups.get(title) ?? []
    labels.push(escape(sample.name))
    groups.set(title, labels)
  }
  return [...groups]
    .map(([title, labels]) => '<p><b>' + title + '</b><br>' + labels.join(' · ') + '</p>')
    .join('')
}

function tableRows(rows: Row[], suites: Suites) {
  return [...rows]
    .sort((a, b) => Number(!!b.count) - Number(!!a.count))
    .map((row) => {
      const details = behaviorDetails(suites[row.id] ?? [])
      const status = row.source
        ? !row.replayCount
          ? '未回放，待授权'
          : row.state === 'drift'
            ? '输出变化'
            : `${row.replayCount} 条通过`
        : '—'
      return `<tr data-state="${row.state}">
      <td><code>${row.id}</code></td><td><details><summary>${escape(row.name)}</summary>
      <p>${escape(row.acceptance ?? '')}</p>${details}
      <a href="../../docs/Optisensus.html#${row.backend ? 's16' : row.id}">查看设计</a> · 待办第 ${row.line} 行</details></td>
      <td class="${row.replayCount && row.state !== 'drift' ? 'ok' : ''}">${status}</td>
      <td><span class="${row.state}">${label(row)}</span>${row.count ? ' · ' + row.count + ' 条' : ''}</td></tr>`
    })
    .join('')
}

export function render(rows: Row[], snapshot: ReturnType<typeof inventory>, time: string, suites: Suites) {
  const total = (state: string) => rows.filter((row) => row.state === state).length
  const features = rows.filter((r) => !r.backend).length
  const recorded = rows.filter((r) => r.source)
  const count = recorded.reduce((sum, r) => sum + (r.replayCount ?? 0), 0)
  const waiting = recorded.filter((row) => !row.replayCount).length
  const replaySummary = total('drift')
    ? '有差异'
    : [count ? count + ' 条通过' : '', waiting ? waiting + ' 项待授权' : ''].filter(Boolean).join(' · ') ||
      '无回放'
  const entries = tableRows(rows, suites)
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Optisensus 迁移验收</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f3f5f8;color:#1b2e42;font:15px/1.55 system-ui,sans-serif}
main{width:min(1080px,94%);margin:30px auto}header,section,nav{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
header,nav{justify-content:space-between}b,code{font:600 14px ui-monospace,monospace;letter-spacing:.4px;color:#335a91}
h1{margin:4px 0 0;font-size:29px}small,p,th{color:#566b80}small{font-size:13px}header div:last-child{text-align:right}
section{margin:22px 0}article{flex:1;min-width:150px}article,.sheet{background:white;border:1px solid #dae2ec;border-radius:12px}
article{padding:15px 20px}strong{display:block;font-size:30px;line-height:1.4;font-variant-numeric:tabular-nums}
em{font-style:normal;font-size:16px;color:#647889}.sheet{overflow:auto}nav{padding:17px 20px}nav strong{font-size:18px}
input,select{border-radius:7px;border:1px solid #cbd6e1;padding:8px 10px;background:#fff;color:inherit;font:inherit}
table{border-collapse:collapse;width:100%;min-width:640px;table-layout:fixed}td,th{text-align:left;padding:13px 20px;border-top:1px solid #e2e8ef}
th{background:#f7f9fc;font-size:13px}th:first-child{width:16%}th:nth-child(3){width:16%}th:last-child{width:25%}
summary{cursor:pointer}details{overflow-wrap:anywhere}details b{font:600 13px system-ui,sans-serif}p{font-size:14px}a{color:#345bb2}span{display:inline-block;padding:3px 10px;border-radius:6px;background:#eff2f6;color:#586b80;font-size:14px}
.waiting{color:#2756a1;background:#eaf1ff}.partial,.pending,.blocked{color:#865b19;background:#fff1cd}.ok,.matched{color:#00785f}.failed,.drift{color:#ad2424;background:#ffe5df}
</style>
<main><header><div><b>OPTISENSUS　/　MIGRATION</b><h1>迁移验收清单</h1></div>
<div><small>参考快照　${snapshot.tree.slice(0, 8)}　·　${Object.values(snapshot.counts).reduce((a, b) => a + b, 0)} 个文件<br>${time.slice(0, 19).replace('T', ' ')} UTC</small></div></header>
<section><article>功能与后端能力<strong>${features} <em>+ ${rows.length - features} 项</em></strong></article>
<article>原版回放<strong class="${count && !waiting && !total('drift') ? 'ok' : ''}">${replaySummary}</strong></article>
<article>样例一致<strong>${total('matched')} <em>/ ${rows.length} 项</em></strong></article>
<article>范围待确认<strong>${total('pending')} <em>项</em></strong></article></section>
<p>已有 ${recorded.length} 项原版行为基线。样例一致仅表示所列输入输出相同，完整功能仍按项目验收清单核实。</p>
<div class="sheet"><nav><strong>对照进度　<small id="count"></small></strong><div>
<input aria-label="搜索" placeholder="搜索编号或功能" type="search">
<select aria-label="状态"><option value="">全部状态</option>${Object.entries(labels)
    .map(([key, label]) => `<option value="${key}">${label} (${total(key)})</option>`)
    .join('')}</select></div></nav>
<table><thead><tr><th>编号</th><th>验收项</th><th>原版回放</th><th>新版对照</th></tr></thead><tbody>${entries}</tbody></table></div></main>
<script>
const search = document.querySelector('input'), statusFilter = document.querySelector('select')
function refresh() {
  let count = 0
  for (const row of document.querySelectorAll('tbody tr')) {
    row.hidden = !!((statusFilter.value && row.dataset.state !== statusFilter.value) ||
      !row.textContent.toLowerCase().includes(search.value.trim().toLowerCase()))
    if (!row.hidden) count++
  }
  document.getElementById('count').textContent = count + ' 项'
}
search.oninput = statusFilter.onchange = refresh
refresh()
</script></html>`
}
