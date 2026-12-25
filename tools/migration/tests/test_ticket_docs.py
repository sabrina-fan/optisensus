"""Run the real inventory checker against isolated, deliberately inconsistent documents."""

import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]


def invoke(tmp: Path, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "docs/check_tickets.py", *args],
        cwd=tmp,
        timeout=10,
        capture_output=True,
        text=True,
        check=False,
    )


def seed_excluded_links(tmp: Path) -> None:
    root = tmp.resolve()
    for path in (root / ".scratch").rglob("*.md"):
        for target in re.findall(r"\]\(([^)#]+)(?:#[^)]*)?\)", path.read_text()):
            if "://" in target:
                continue
            destination = (path.parent / target).resolve()
            if destination.exists() or not destination.is_relative_to(root):
                continue
            source = ROOT / destination.relative_to(root)
            if not source.exists():
                continue
            if source.is_dir():
                destination.mkdir(parents=True, exist_ok=True)
            else:
                destination.parent.mkdir(parents=True, exist_ok=True)
                destination.touch()


@pytest.fixture
def work(tmp_path: Path) -> Path:
    for area in ("foundation", "cy-007-frame", "delivery"):
        shutil.copytree(
            ROOT / ".scratch" / area, tmp_path / ".scratch" / area, ignore=shutil.ignore_patterns("evidence")
        )
    # Status and evidence change as real tickets close. Exercise the checker on fresh local copies.
    for path in (tmp_path / ".scratch/delivery/issues").glob("*.md"):
        text = re.sub(
            r"^\*\*Status:\*\* (done|in-progress)$",
            "**Status:** ready-for-agent",
            path.read_text(),
            flags=re.MULTILINE,
        )
        path.write_text(
            re.sub(r"^\*\*(负责人|复用核对|写入文件|验收证据|取帧证据)\*\*.*$", "", text, flags=re.MULTILINE)
        )
    (tmp_path / "docs").mkdir()
    (tmp_path / "docs/baseline").mkdir()
    shutil.copytree(ROOT / "docs/adr", tmp_path / "docs/adr")
    (tmp_path / "docs/baseline/original-behavior.md").touch()
    (tmp_path / "docs/baseline/usage-issues.md").touch()
    for name in ["check_tickets.py", "features.csv", "Optisensus.md", "to-do-list.md"]:
        shutil.copyfile(ROOT / "docs" / name, tmp_path / "docs" / name)
    shutil.copyfile(ROOT / "package.json", tmp_path / "package.json")
    shutil.copytree(ROOT / "contracts", tmp_path / "contracts")
    seed_excluded_links(tmp_path)
    return tmp_path


@pytest.mark.parametrize(
    ("file", "old", "new", "message"),
    [
        ("issues/FRAME-03.md", "MP-003@取帧", "MP-003@未知", "检查点"),
        ("issues/MP-003.md", "、MP-003-B", "", "原任务"),
        ("issues/BASE-001.md", "ready-for-agent", "done", "证据"),
        ("issues/BASE-002.md", "by:** BASE-001", "by:** BASE-001、BASE-001", "重复依赖"),
        ("issues/BASE-002.md", "by:** BASE-001", "by:** BASE-003", "成环"),
        ("issues/BASE-002.md", "原任务归属**　BASE-002", "原任务归属**　BASE-001", "重复归属"),
        ("issues/BASE-008.md", "pnpm run doctor", "pnpm doctor", "doctor"),
    ],
)
def test_invalid_ticket(work: Path, file: str, old: str, new: str, message: str) -> None:
    path = work / ".scratch/delivery" / file
    text = path.read_text()
    assert old in text
    path.write_text(text.replace(old, new, 1))
    result = invoke(work, "--write")
    assert result.returncode and message in result.stderr, result.stderr


def test_missing_decision(work: Path) -> None:
    (work / ".scratch/delivery/issues/OPT-SAVE.md").unlink()
    result = invoke(work, "--write")
    assert result.returncode and "待确认" in result.stderr


def test_rebuild_is_deterministic(work: Path) -> None:
    index = work / ".scratch/delivery/coverage.md"
    original = index.read_bytes()
    index.write_text("stale")
    assert invoke(work).returncode
    assert index.read_text() == "stale"
    result = invoke(work, "--write")
    assert result.returncode == 0, result.stderr
    assert index.read_bytes() == original
    assert invoke(work).returncode == 0


def test_claim_collision(work: Path) -> None:
    for key in ["BASE-001", "ENG-RIGHTS"]:
        path = work / ".scratch/delivery/issues" / f"{key}.md"
        path.write_text(
            path.read_text().replace("ready-for-agent", "in-progress")
            + "\n**负责人**　测试\n**复用核对**　仅夹具\n**写入文件**　Optisensus/shared.ts\n"
        )
    result = invoke(work)
    assert result.returncode and "写入冲突" in result.stderr


def test_acceptance_reference(work: Path) -> None:
    path = work / ".scratch/delivery/issues/MP-003.md"
    path.write_text(path.read_text().replace("**MP-003-B**", "其他范围"))
    result = invoke(work)
    assert result.returncode and "验收明细" in result.stderr


def test_close_with_evidence(work: Path) -> None:
    root = work / ".scratch/delivery"
    path = root / "issues/BASE-001.md"
    path.write_text(
        path.read_text().replace("ready-for-agent", "done").replace("[ ]", "[x]")
        + "\n**验收证据**　evidence/test.md\n"
    )
    (root / "evidence").mkdir(exist_ok=True)
    report = root / "evidence/test.md"
    report.write_text("BASE-001\n版本　fixture\n复跑　fixture\n")
    assert invoke(work).returncode
    report.write_text(report.read_text() + "结果　合成样例通过\n")
    result = invoke(work)
    assert result.returncode == 0, result.stderr


def test_in_progress_cannot_skip_prerequisite(work: Path) -> None:
    path = work / ".scratch/delivery/issues/BASE-002.md"
    path.write_text(
        path.read_text().replace("ready-for-agent", "in-progress")
        + "\n**负责人**　测试\n**复用核对**　仅夹具\n**写入文件**　Optisensus/schema.sql\n"
    )
    result = invoke(work)
    assert result.returncode and "前置未完成" in result.stderr
