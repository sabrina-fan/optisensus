"""Validate ticket sources and render reproducible indexes. Default to read-only."""

import csv
import json
import re
import sys
from dataclasses import dataclass
from graphlib import CycleError, TopologicalSorter
from pathlib import Path

DOCS = Path(__file__).resolve().parent
ROOT = DOCS.parent / ".scratch" / "delivery"
READY = {"ready-for-agent", "ready-for-human"}
HEADER = "<!-- 由 python3 docs/check_tickets.py --write 生成，请修改 issues 中的执行票。 -->"


def require(ok: bool, message: str) -> None:
    if not ok:
        raise SystemExit(message)


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def field(text: str, prefix: str, default: str = "") -> str:
    values = [line.removeprefix(prefix).strip() for line in text.splitlines() if line.startswith(prefix)]
    if not values and default:
        return default
    require(len(values) == 1 and bool(values[0]), f"字段缺失或重复 {prefix}")
    return values[0]


def parts(value: str) -> list[str]:
    return [] if value == "无" else value.split("、")


@dataclass
class Ticket:
    title: str
    status: str
    items: list[str]
    start: list[str]
    finish: list[str]
    text: str

    @property
    def dependencies(self) -> list[str]:
        return [item.partition("@")[0] for item in self.start + self.finish]


def evidence(key: str, text: str, label: str) -> None:
    path = (ROOT / field(text, f"**{label}证据**")).resolve()
    require(path.is_relative_to((ROOT / "evidence").resolve()) and path.is_file(), f"{key} 缺{label}证据文件")
    record = read(path)
    require(
        key in record
        and all(re.search(rf"^{name}　\S", record, re.MULTILINE) for name in ("版本", "复跑", "结果")),
        f"{key} 证据缺编号、版本、复跑或结果",
    )


def check_progress(key: str, ticket: Ticket, claimed: dict[str, str]) -> None:
    state = ticket.status
    require(state in READY | {"in-progress", "done"}, f"{key} 非法状态 {state}")
    if state == "done":
        evidence(key, ticket.text, "验收")
        require("- [ ]" not in ticket.text and "- [x]" in ticket.text, f"{key} 验收项未勾完")
    if state == "in-progress":
        field(ticket.text, "**负责人**")
        field(ticket.text, "**复用核对**")
        paths = parts(field(ticket.text, "**写入文件**"))
        require(bool(paths), f"{key} 缺写入文件")
        for name in paths:
            require(
                bool(re.fullmatch(r"(Optisensus|tc-agent-runtime)/[^*]+", name))
                and ".." not in Path(name).parts,
                f"{key} 文件需带仓库名",
            )
            path = Path(name).as_posix().casefold()
            require(path not in claimed, f"写入冲突 {name} {claimed.get(path)} / {key}")
            claimed[path] = key


def check_items(key: str, ticket: Ticket) -> None:
    criteria = ticket.text.partition("## 验收标准")[2]
    require(bool(re.search(r"^- \[[ x]\] \S", criteria, re.MULTILINE)), f"{key} 缺验收标准")
    for item in ticket.items:
        if item != key:
            require(f"**{item}**" in criteria or f"[{item}]" in criteria, f"{key} 缺验收明细 {item}")


def inventory() -> tuple[dict[str, Ticket], dict[str, str], dict[str, str], dict[str, str]]:
    tickets: dict[str, Ticket] = {}
    pending: dict[str, str] = {}
    rejected: dict[str, str] = {}
    owners: dict[str, str] = {}
    claimed: dict[str, str] = {}
    for path in sorted((ROOT / "issues").glob("*.md")):
        key, text = path.stem, read(path)
        title = field(text, f"# {key} · ")
        status = field(text, "**Status:**")
        if status == "needs-info":
            pending[key] = title
            continue
        if status == "wontfix":
            rejected[key] = title
            continue
        ticket = Ticket(
            title,
            status,
            parts(field(text, "**原任务归属**")),
            parts(field(text, "**Blocked by:**")),
            parts(field(text, "**签收前置**", "无")),
            text,
        )
        check_progress(key, ticket, claimed)
        require(len(ticket.dependencies) == len(set(ticket.dependencies)), f"重复依赖 {key}")
        require(bool(ticket.items), f"{key} 无原任务")
        for item in ticket.items:
            require(item not in owners, f"重复归属 {item} → {owners.get(item)} / {key}")
            owners[item] = key
        tickets[key] = ticket
    baseline = [s for s in read(ROOT / "baseline.txt").splitlines() if s and not s.startswith("#")]
    require(len(set(baseline)) == len(baseline), "原任务基准重复")
    waiting = {s[1:] for s in baseline if s.startswith("?")}
    unresolved = set(pending) | set(rejected)
    require(unresolved == waiting, f"待确认差异 {waiting ^ unresolved}")
    expected = {s for s in baseline if not s.startswith("?")}
    require(set(owners) == expected, f"原任务差异 {expected ^ set(owners)}")
    for key, ticket in tickets.items():
        check_items(key, ticket)
    return tickets, owners, pending, rejected


def validate_edge(key: str, ref: str, tickets: dict[str, Ticket]) -> None:
    parent, sep, marker = ref.partition("@")
    before = tickets[parent]
    if sep:
        require(
            bool(marker) and field(before.text, "**检查点**", "无") == marker and marker != "无",
            f"{key} 无效检查点 {ref}",
        )
    current = tickets[key]
    needed = current.status == "done" or (current.status == "in-progress" and ref in current.start)
    if needed and before.status != "done":
        require(bool(sep) and before.status == "in-progress", f"{key} 前置未完成 {parent}")
        evidence(parent, before.text, marker)


def check_order(tickets: dict[str, Ticket]) -> tuple[dict[str, int], dict[str, set[str]]]:
    graph = {k: t.dependencies for k, t in tickets.items()}
    start: dict[str, int] = {}
    finish: dict[str, int] = {}
    ancestors: dict[str, set[str]] = {}
    try:
        for key in TopologicalSorter(graph).static_order():
            require(key in graph, f"前置不存在或待确认 {key}")
            t = tickets[key]
            for ref in t.start + t.finish:
                validate_edge(key, ref, tickets)
            ancestors[key] = {key}.union(*(ancestors[dep] for dep in t.dependencies))
            start[key] = 1 + max((finish[ref.partition("@")[0]] for ref in t.start), default=0)
            finish[key] = max([start[key], *(finish[ref] + 1 for ref in t.finish)])
    except CycleError as error:
        raise SystemExit(f"依赖成环 {error.args[1]}") from error
    require(ancestors.get("QA-FINAL") == set(tickets), "存在未纳入总验收的票")
    return start, ancestors


def features() -> dict[str, str]:
    with (DOCS / "features.csv").open(encoding="utf-8-sig") as source:
        names = {row[0]: row[1] for row in list(csv.reader(source))[1:]}
    for code, name in re.findall(r"^\| (MP-\d+) \| (.*?) · ", read(DOCS / "Optisensus.md"), re.MULTILINE):
        prefix = {"MP-007": "CY·Studio＋无限画布", "MP-008": "无限画布", "MP-011": "即梦自动生成工作台"}.get(
            code, "平台新增"
        )
        names[code] = f"【{prefix}】{name}"
    return names


def link(key: str) -> str:
    return f"[{key}](issues/{key}.md)"


def join(items: list[str]) -> str:
    return "、".join(items) or "无"


def coverage(
    owners: dict[str, str],
    pending: dict[str, str],
    rejected: dict[str, str],
    ancestors: dict[str, set[str]],
    tickets: dict[str, Ticket],
) -> str:
    lines = [
        HEADER,
        "# 功能覆盖与验收归属",
        "",
        "[排期](ticket-plan.md) · [原版证据](../../docs/baseline/original-behavior.md) · [开发待办](../../docs/to-do-list.md)",
        "",
        "| 编号 | 功能 | 实现或决定 | 汇总验收 |",
        "|---|---|---|---|",
    ]
    names = features()
    additions: dict[str, list[str]] = {}
    for key, ticket in sorted(tickets.items()):
        codes = parts(field(ticket.text, "**增量覆盖**", "无"))
        if field(ticket.text, "**产品追溯**", "无") != "无":
            require(bool(codes), f"产品追溯票缺增量覆盖 {key}")
        require(len(codes) == len(set(codes)), f"重复增量映射 {key}")
        for code in codes:
            require(
                code in names and code not in pending and code not in rejected, f"无效增量编号 {key} → {code}"
            )
            require(key in tickets["QA-FINAL"].finish, f"增量票未纳入总签收 {key}")
            additions.setdefault(code, []).append(key)
    for code, name in names.items():
        if code in pending:
            lines.append(f"| {code} | {name} | {link(code)} | 待定 |")
            continue
        if code in rejected:
            lines.append(f"| {code} | {name} | {link(code)} | 暂不纳入当前交付 |")
            continue
        tasks = sorted({k for item, k in owners.items() if item[:6] == code and not k.startswith("QA-")})
        group = code[:2]
        review = {"MP": "QA-RUNTIME", "SH": "QA-SHARED", "PL": "QA-SHARED"}.get(group, "QA-" + group)
        require(bool(tasks) and set(tasks) <= ancestors.get(review, set()), f"漏验 {code}")
        lines.append(f"| {code} | {name} | {join([link(k) for k in tasks])} | {link(review)} |")
    if additions:
        lines.extend(
            [
                "",
                "## 增量验收",
                "",
                "原专项验收保留历史范围。下列新增行为由执行票逐项验收，QA-FINAL 汇总签收。",
                "",
            ]
        )
        lines.extend(["| 功能编号 | 增量执行票 | 签收 |", "|---|---|---|"])
        for code, keys in sorted(additions.items()):
            lines.append(f"| {code} | {join([link(key) for key in keys])} | {link('QA-FINAL')} |")
    return "\n".join(lines) + "\n"


def ownership(tickets: dict[str, Ticket], order: list[str], first: set[str]) -> str:
    lines = [HEADER, "# 唯一归属与依赖", "", "[全量排期](ticket-plan.md) · [功能覆盖](coverage.md)"]
    for title, scope in [("首条链路", first), ("其余工单", set(tickets) - first)]:
        lines.extend(
            [
                "",
                f"## {title}",
                "",
                "| 原任务 | 唯一执行票 | 交付 | 开工前置 | 追加签收前置 |",
                "|---|---|---|---|---|",
            ]
        )
        for key in order:
            if key in scope:
                t = tickets[key]
                lines.append(
                    f"| {join(t.items)} | {link(key)} | {t.title} | {join(t.start)} | {join(t.finish)} |"
                )
    return "\n".join(lines) + "\n"


def schedule(
    tickets: dict[str, Ticket],
    pending: dict[str, str],
    rejected: dict[str, str],
    levels: dict[str, int],
    order: list[str],
) -> str:
    reviews = [k for k in order if k.startswith("QA-")]
    scope: list[str] = []
    if pending:
        scope.append(f"{len(pending)} 项待确认")
    if rejected:
        scope.append(f"{len(rejected)} 项暂不纳入当前交付")
    scope_note = f"另有 {'、'.join(scope)}。" if scope else ""
    lines = [
        HEADER,
        "# 全量开发顺序",
        "",
        "[执行规则与提示词](guide.md) · [唯一归属](ownership.md) · [功能覆盖](coverage.md) · [开发待办](../../docs/to-do-list.md)",
        "",
        f"{len(order)} 张执行票，其中开发与准备 {len(order) - len(reviews)} 张、验收 {len(reviews)} 张。{scope_note}按最早开工批次排列，实际以各票前置及签收条件为准。",
        "",
        "## 开发顺序",
        "",
        "| 批次 | 基础与共用 | 无限画布 | CY·Studio | 即梦 | 验收 |",
        "|---|---|---|---|---|---|",
    ]
    for n in sorted(set(levels.values())):
        cells: list[list[str]] = [[], [], [], [], []]
        for key in order:
            if levels[key] == n:
                cells[{"IC": 1, "CY": 2, "FRAME": 2, "JM": 3, "QA": 4}.get(key.split("-")[0], 0)].append(
                    link(key)
                )
        lines.append(f"| {n} | " + " | ".join("、".join(c) or "—" for c in cells) + " |")
    lines.extend(["", "## 验收工单", "", *(f"- {link(k)}　{tickets[k].title}" for k in reviews)])
    if pending:
        lines.extend(["", "## 待确认", "", *(f"- {link(k)}　{v}" for k, v in pending.items())])
    if rejected:
        lines.extend(["", "## 暂不纳入当前交付", "", *(f"- {link(k)}　{v}" for k, v in rejected.items())])
    return "\n".join(lines) + "\n"


def check_commands() -> None:
    scripts = set(json.loads(read(DOCS.parent / "package.json"))["scripts"])
    for p in [DOCS / "Optisensus.md", DOCS / "to-do-list.md", *ROOT.rglob("*.md")]:
        for run, name in re.findall(r"\bpnpm (run )?([a-z][\w:-]*)", read(p)):
            require(name != "doctor" or bool(run), f"{p.name} 请用 pnpm run doctor")
            require(name in scripts or name in {"exec", "audit"}, f"{p.name} 未声明命令 {name}")


def main() -> None:
    require(sys.argv[1:] in ([], ["--write"]), "仅支持 --write")
    tickets, owners, pending, rejected = inventory()
    levels, ancestors = check_order(tickets)
    order = sorted(tickets, key=lambda k: (levels[k], k))
    outputs = {
        "coverage.md": coverage(owners, pending, rejected, ancestors, tickets),
        "ownership.md": ownership(tickets, order, ancestors["QA-FRAME"]),
        "ticket-plan.md": schedule(tickets, pending, rejected, levels, order),
    }
    check_commands()
    for name, result in outputs.items():
        target = ROOT / name
        if sys.argv[1:]:
            target.write_text(result, encoding="utf-8")
        else:
            require(
                target.is_file() and read(target) == result,
                f"{name} 已过期，请运行 python3 docs/check_tickets.py --write",
            )
    for path in ROOT.rglob("*.md"):
        for target in re.findall(r"\]\(([^)#]+)(?:#[^)]*)?\)", read(path)):
            if "://" not in target:
                require((path.parent / target).exists(), f"失效链接 {path.name} → {target}")
    print(
        f"{len(owners)} 项归属唯一，{len(tickets)} 张工单，{max(levels.values())} 批，{len(features())} 个编号，"
        f"{len(pending)} 项待确认，{len(rejected)} 项暂不纳入当前交付。"
    )


if __name__ == "__main__":
    main()
