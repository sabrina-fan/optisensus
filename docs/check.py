"""Check the project documentation and its TypeScript configuration."""

import csv
import json
import re
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parent
spec = (root / "Optisensus.md").read_text(encoding="utf-8")
todo = (root / "to-do-list.md").read_text(encoding="utf-8")
page = (root / "Optisensus.html").read_text(encoding="utf-8")
with (root / "features.csv").open(encoding="utf-8-sig", newline="") as f:
    features = list(csv.reader(f))[1:]

errors: list[str] = []
# 对照架构文档中的共同选项，避免工程配置与文档发生偏差。
options = json.loads((root.parent / "tsconfig.json").read_text(encoding="utf-8"))["compilerOptions"]
block = re.search(r"### 工具职责与严格模式.*?```json\s*(.*?)```", spec, re.DOTALL)
if not block:
    errors.append("第 14 章缺少类型检查配置")
else:
    listed = json.loads(block[1])["compilerOptions"]
    for name, value in listed.items():
        if options.get(name) != value:
            errors.append(f"tsconfig.json 与第 14 章的 {name} 不一致")
ids = [row[0] for row in features]
scope = {"IC": 17, "CY": 20, "JM": 16, "SH": 7, "PL": 6}
expected = {f"{k}-{i:03}" for k, count in scope.items() for i in range(1, count + 1)}
if set(ids) != expected:
    errors.append(f"统一交付编号不一致，差异为 {sorted(expected ^ set(ids))}")
if not ids or len(ids) != len(set(ids)):
    errors.append("功能清单为空或编号重复")
for code, name, source, status, text in features:
    if not name.startswith(f"【{source}】"):
        errors.append(f"{code} 来源前缀不一致")
    if f"| {code} | {name} | {status} | {text} |" not in spec.replace(chr(96), ""):
        errors.append(f"{code} 架构文档与 CSV 不一致")
    if todo.count(f"**{name}** · {code}　") != 1:
        errors.append(f"{code} 待办项缺失、重复或名称不符")
    if page.count(f'id="{code}"') != 1:
        errors.append(f"{code} 阅读版锚点缺失或重复")
if sorted(re.findall(r"^\| ((?:IC|CY|JM|SH|PL)-\d{3}) \|", spec, re.MULTILINE)) != sorted(ids):
    errors.append("架构文档与 CSV 的编号集合不一致")
commands = ("check", "fix", "test", "verify", "e2e", "audit:all")
for cmd in commands:
    for filename, content in [("架构文档", spec), ("待办", todo), ("阅读版", page)]:
        if not re.search(r"pnpm " + cmd + r"(?=`|<)", content):
            errors.append(f"{filename} 缺少 pnpm {cmd}")
mp = [f"MP-{i:03}" for i in range(1, 13)]
if sorted(re.findall(r"^\| (MP-\d+) \|", spec, re.MULTILINE)) != mp:
    errors.append("后端能力编号缺失或重复")
specialized = {"MP-007": "CY·Studio＋无限画布", "MP-008": "无限画布", "MP-011": "即梦自动生成工作台"}
for code in mp:
    owners = re.findall(rf"^- \[[ xX]\] 【([^】]+)】{code} ", todo, re.MULTILINE)
    if owners != [specialized.get(code, "平台新增")] or page.count(f"<td>{code}</td>") != 1:
        errors.append(f"{code} 归属错误、缺失或重复")
for n in ("07", "12", "13", "16", "17", "18"):
    if f'id="s{n}"' not in page or f"Optisensus.html#s{n}" not in todo:
        errors.append(f"架构章节 {n} 链接缺失")
subprocess.run([sys.executable, str(root / "check_tickets.py")], check=True, timeout=10)
if errors:
    sys.exit("\n".join(errors))
print(
    f"文档检查通过，{len(ids)} 个功能编号，12 项后端能力，{todo.count('- [ ] ')} 个待办，{len(commands)} 条目标命令。"
)
done = sum(f"- [x] **{name}** · {code}　" in todo for code, name, *_ in features)
backend_done = len(re.findall(r"^- \[x\] 【[^】]+】MP-\d{3} ", todo, re.MULTILINE))
print(f"清单勾选进度（不代表发布验收通过）　功能 {done}/{len(ids)}，后端 {backend_done}/{len(mp)}。")
