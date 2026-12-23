"""Run with uv run --locked docs/build.py"""

import csv
import html
import os
import re
from pathlib import Path

from markdown_it import MarkdownIt

os.chdir(Path(__file__).resolve().parent)
md = Path("Optisensus.md").read_text()
render = MarkdownIt("commonmark", {"html": False}).enable("table").render
origins = {
    "IC": "无限画布",
    "CY": "CY·Studio",
    "JM": "即梦自动生成工作台",
    "SH": "无限画布＋CY·Studio＋即梦自动生成工作台",
    "PL": "平台新增",
}
labels = {"IC": "无限画布", "CY": "CY·Studio", "JM": "即梦工作台", "SH": "三方共用", "PL": "平台新增"}
rows: list[list[str]] = []
for line in md.splitlines():
    if re.match(r"^\| (?:IC|CY|JM|SH|PL)-\d{3} ", line):
        cells = [s.strip().replace(chr(96), "") for s in line.strip("|").split("|")]
        key = cells[0].split("-")[0]
        assert len(cells) == 4 and cells[1].startswith("【" + origins[key] + "】"), cells
        rows.append(cells)
assert len({r[0] for r in rows}) == len(rows)
for k in labels:
    assert [r[0] for r in rows if r[0].startswith(k + "-")] == [
        f"{k}-{i + 1:03}" for i in range(sum(r[0].startswith(k + "-") for r in rows))
    ]
with open("features.csv", "w", encoding="utf-8-sig", newline="") as f:
    writer = csv.writer(f, lineterminator="\n")
    writer.writerow(["编号", "带来源的功能名", "来源项目", "原版证据或阶段", "Web 迁移方案与验收重点"])
    for i, n, s, t in rows:
        writer.writerow([i, n, origins[i[:2]], s, t])


def cell(s: str) -> str:
    return re.sub(r"【(.*?)】", r'<span class="tag">【\1】</span>', html.escape(s))


grid = "".join(
    f'<tr data-k="{i[:2]}"><td><a href="#{i}" onclick="readDoc()">{i}</a></td><td>{cell(n)}</td><td>{s}</td><td>{cell(t)}</td></tr>'
    for i, n, s, t in rows
)
md = re.sub(r'(?m)^<a id="s[0-9]+"></a>\n', "", md)
parts = re.split(r"(?m)^## (\d+)　([^\n]+)\n", md)
intro = render(parts[0])
nav = ""
article = ""
for number, title, body in zip(parts[1::3], parts[2::3], parts[3::3]):
    nav += f'<a href="#s{number}" onclick="readDoc()"><small>{number}</small>{title}</a>'
    article += f'<section id="s{number}"><h2><small>{number}</small>{title}</h2>{render(body)}</section>'
article = re.sub(
    r"<tr>\n<td>((?:IC|CY|JM|SH|PL)-\d{3})</td>\n<td>【([^】]+)】",
    lambda m: f'<tr id="{m[1]}" data-k="{m[1][:2]}"><td>{m[1]}</td><td><span class="tag">【{m[2]}】</span>',
    article,
)
assert article.count("data-k=") == len(rows)
filters = "".join(
    f'<button data-filter="{k}">{label} <b>{sum(r[0][:2] == k for r in rows)}</b></button>'
    for k, label in labels.items()
)
page = """<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Optisensus · Web 创作平台架构与功能地图</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#203647;background:#fbfcfd;font:15px/1.8 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}a{color:#00696b;text-decoration:none}a:hover{text-decoration:underline}
aside{position:fixed;inset:0 auto 0 0;width:290px;overflow-y:auto;background:#112c38;color:white;padding:29px 18px}aside a{display:flex;align-items:baseline;color:#d1e3e7;font-size:14px;padding:4px 9px;line-height:1.7;border-radius:6px}aside a:hover,aside .on{background:#234753;color:white;text-decoration:none}aside small{color:#83babd;min-width:27px}small{font:600 12px monospace;color:#017973;margin-right:7px}header{padding:0 8px 16px;font-size:23px;font-weight:650;letter-spacing:.4px}header span{color:#5fd2bf}header div,aside p{font-size:12px;font-weight:500;color:#9dc0c7;letter-spacing:1px}aside p{margin:19px 8px 6px;border-top:1px solid #405963;padding-top:16px}
main{margin-left:290px;padding:38px 4.1vw 100px;max-width:1540px}h1,h2,h3{line-height:1.45;color:#102e3d}h1{font-size:clamp(25px,2.35vw,36px);margin:10px 0 15px}h1+p{color:#647781;margin-top:0}h2{font-size:24px;margin-top:44px;border-top:1px solid #dce4e6;padding-top:26px}h2 small{font-size:18px;margin-right:15px}h3{margin:28px 0 8px;font-size:18px}section,tr{scroll-margin-top:12px}li{margin:7px 0}p,li{max-width:90ch}code{font:13px/1.8 ui-monospace,monospace;color:#126061;background:#e9f2f2;padding:2px 4px;border-radius:4px;overflow-wrap:anywhere}pre{overflow:auto;background:#142f3c;padding:20px;border-radius:10px}pre code{background:none;color:#d6eeea}
table{border-collapse:separate;border-spacing:0;width:100%;background:white;font-size:14px;border:1px solid #dae4e8;border-radius:9px;overflow:hidden;line-height:1.65;margin:18px 0}td,th{padding:12px 14px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#eaf0f4;color:#486071;font-weight:600;white-space:nowrap}td{border-top:1px solid #e3eaee}td:first-child{min-width:90px;font-weight:600}tr[data-k] td:first-child{font:600 13px/1.8 monospace;color:#476374}tr[data-k] td:nth-child(2){width:31%;font-weight:600}tr[data-k] td:nth-child(3){min-width:83px;color:#516a72}tr:hover td{background:#f4f9f9}tr:target td{background:#fff1c2}
.tag{color:#007868;display:inline-block;margin-left:-5px;margin-right:3px;font-size:13px}tr[data-k=CY] .tag{color:#7151b5}tr[data-k=JM] .tag{color:#af501c}tr[data-k=SH] .tag{color:#245ea1}tr[data-k=PL] .tag{color:#566976}
button,input{font:inherit;color:inherit;border:1px solid #ccdadd;border-radius:7px;background:white;padding:7px 13px}button{cursor:pointer;font-size:14px}button b{font-size:12px;opacity:.8}button.on,button:hover,.primary{background:#076d65;color:white;border-color:#076d65}.tools{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:17px 0}input{width:min(100%,460px);font-size:14px}#counter{margin-left:auto;color:#507077;font-size:14px}#catalog h1{margin-top:6px}.eyebrow{color:#00756b;font-size:12px;letter-spacing:2px;font-weight:600}#empty{padding:25px;text-align:center}a[id=all]{color:#82e5d4}main a{overflow-wrap:anywhere}
@media(max-width:950px){aside{position:static;width:100%;padding:12px 18px}header{font-size:19px;padding:0}header div,aside p,nav{display:none}aside a{display:inline-block}main{margin:0;padding:20px}td,th{padding:9px}table{display:block;overflow-x:auto}td{min-width:140px}tr[data-k] td:nth-child(2){min-width:200px}td:last-child{min-width:230px}#counter{margin:0}}
@media print{aside,.tools,button,#catalog{display:none!important}main{margin:0;padding:0}#reader{display:block!important}h2,h3{break-after:avoid}tr,pre{break-inside:avoid}body,table{font-size:10pt}pre{white-space:pre-wrap}pre code{color:#123}}
</style>
<aside><header><span>◈</span> Optisensus<div>工程设计手册　/　v2.15</div></header>
<a id="all" href="#features" onclick="showList()">功能地图　__COUNT__ 项</a><a href="#overview" onclick="readDoc()">架构文档</a><p>章节目录</p><nav>__NAV__</nav></aside>
<main><div id="reader"><div id="overview">__INTRO__</div><button class="primary" onclick="location.hash='features';showList()">按来源查找功能　→</button>__ARTICLE__</div>
<div id="catalog" hidden><div class="eyebrow">OPTISENSUS　/　产品与工程</div><h1 id="features">功能地图</h1>
<p>按原项目查找功能，点击编号查看对应章节。原版证据不代表已经迁入 Web 平台。</p>
<div class="tools"><button data-filter="all" class="on">全部 __COUNT__</button>__FILTERS__</div>
<div class="tools"><input id="query" placeholder="搜索编号、功能、来源或验收要求" aria-label="搜索功能"><button id="clear">清除</button><span id="counter" aria-live="polite"></span></div>
<table><thead><tr><th>编号</th><th>来源项目与功能</th><th>原版 / 规划</th><th>Web 迁移与验收重点</th></tr></thead><tbody>__GRID__</tbody></table><div id="empty" hidden>未匹配到功能，请更换关键词或清除筛选。</div></div></main>
<script>
const $=s=>document.querySelector(s), reader=$('#reader'), catalog=$('#catalog'), q=$('#query')
let scope='all'
function readDoc(){reader.hidden=false;catalog.hidden=true;$('#all').classList.remove('on')}
function showList(){reader.hidden=true;catalog.hidden=false;$('#all').classList.add('on');window.scrollTo(0,0)}
function filter(){
 let n=0
 for(const tr of document.querySelectorAll('#catalog tbody tr')){
 tr.hidden=(scope!=='all'&&tr.dataset.k!==scope)||!tr.textContent.toLowerCase().includes(q.value.trim().toLowerCase())
 if(!tr.hidden)n++
 }
 $('#empty').hidden=n!==0;$('#counter').textContent='匹配 '+n+' / __COUNT__ 项'
 for(const b of document.querySelectorAll('[data-filter]'))b.classList.toggle('on',b.dataset.filter===scope)
}
document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{scope=b.dataset.filter;filter()})
q.oninput=filter;$('#clear').onclick=()=>{scope='all';q.value='';filter()}
function route(){
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('on',a.hash===location.hash))
 if(location.hash==='#features')showList();else{readDoc();document.getElementById(location.hash.slice(1))?.scrollIntoView()}}
window.onhashchange=route;filter();route()
</script></html>"""
for k, v in {
    "NAV": nav,
    "ARTICLE": article,
    "INTRO": intro,
    "GRID": grid,
    "FILTERS": filters,
    "COUNT": str(len(rows)),
}.items():
    page = page.replace("__" + k + "__", v)
Path("Optisensus.html").write_text(page)
print(len(rows), "features", nav.count("<a "), "sections")
