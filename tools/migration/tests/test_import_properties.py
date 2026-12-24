"""隔离运行真实扫描器，每批同时检查四个同名模块目录。"""

import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from hypothesis import given, settings
from hypothesis import strategies as st

imports = st.lists(st.sampled_from(["a", "b", "external"]), min_size=1, max_size=10)


@settings(max_examples=6, deadline=None, database=None, derandomize=True)
@given(st.lists(imports, min_size=4, max_size=4, unique_by=tuple))
def test_local_import_set(groups: list[list[str]]) -> None:
    with TemporaryDirectory() as tmp:
        paths: list[str] = []
        expected: dict[str, list[str]] = {}
        for index, names in enumerate(groups):
            folder = Path(tmp) / str(index)
            folder.mkdir()
            caller = folder / "caller.py"
            caller.write_text("\n".join(f"import {n} as alias" for n in names), encoding="utf8")
            paths.append(caller.as_posix())
            expected[caller.as_posix()] = []
            for name in ["a", "b"]:
                path = folder / f"{name}.py"
                path.write_text("raise RuntimeError('do not execute')", encoding="utf8")
                paths.append(path.as_posix())
                expected[path.as_posix()] = []
                if name in names:
                    expected[caller.as_posix()].append(path.as_posix())
        result = subprocess.run(
            [sys.executable, "-IBS", str(Path(__file__).parents[1] / "python-imports.py")],
            input=json.dumps(paths),
            text=True,
            capture_output=True,
            check=True,
            timeout=5,
        )
        assert json.loads(result.stdout) == expected
