"""从命令行验证预警与阻断的边界。"""

import json
import subprocess
import sys
from pathlib import Path

import pytest


def scan(tmp_path: Path, source: str) -> subprocess.CompletedProcess[str]:
    example = tmp_path / "sample.py"
    example.write_text(source, encoding="utf8")
    return subprocess.run(
        [sys.executable, "-I", str(Path(__file__).parents[2] / "dev/python_quality.py"), str(example)],
        capture_output=True,
        text=True,
        timeout=5,
    )


@pytest.mark.parametrize(
    "directive",
    [
        "type: ignore",
        "pyright: ignore[reportGeneralTypeIssues]",
        "ty: ignore[all]",
        "pyright: basic",
        "pyright: reportUnknownVariableType=false",
    ],
)
def test_explanation(tmp_path: Path, directive: str) -> None:
    line = f"x = 1  # {directive}"
    bad = scan(tmp_path, line)
    assert bad.returncode == 1 and "sample.py:1" in bad.stderr
    assert scan(tmp_path, line + "  # legacy SDK lacks hints").returncode == 0
    assert scan(tmp_path, f'x = "{line}"').returncode == 0


def test_thresholds(tmp_path: Path) -> None:
    source = "async def sample():\n" + "    x = 0\n" * 59 + "    # note\n\n" + "x = 1\n" * 340
    assert json.loads(scan(tmp_path, source).stdout) == []
    result = scan(
        tmp_path,
        source.replace("    # note", "    return x")
        + "if True:\n    if True:\n        if True:\n            if True:\n                if True: pass\n",
    )
    assert result.returncode == 0
    assert {d["code"] for d in json.loads(result.stdout)} == {
        "max-lines",
        "max-lines-per-function",
        "max-depth",
    }
