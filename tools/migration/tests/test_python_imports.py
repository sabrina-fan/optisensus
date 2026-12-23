"""验证静态扫描的输出及隔离性。"""

import json
import subprocess
import sys
from pathlib import Path

import pytest


@pytest.mark.parametrize("source", ["import sibling as alias", "from sibling.child import value"])
def test_graph_without_execution(tmp_path: Path, source: str) -> None:
    caller = tmp_path / "caller.py"
    sibling = tmp_path / "sibling.py"
    marker = tmp_path / "executed"
    caller.write_text(f"open({str(marker)!r}, 'w').close()\n{source}\nimport external\n", encoding="utf8")
    sibling.write_text("raise RuntimeError('must never run')", encoding="utf8")
    result = subprocess.run(
        [sys.executable, "-IBS", str(Path(__file__).parents[1] / "python-imports.py")],
        input=json.dumps([caller.as_posix(), sibling.as_posix()]),
        capture_output=True,
        text=True,
        timeout=5,
        check=True,
    )
    assert not marker.exists()
    assert json.loads(result.stdout) == {caller.as_posix(): [sibling.as_posix()], sibling.as_posix(): []}
