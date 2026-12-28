"""只解析参考应用内同目录的静态 Python 导入，不加载原版模块。"""

import ast
import json
import sys
from pathlib import Path

paths = {Path(s) for s in json.load(sys.stdin)}
graph: dict[str, list[str]] = {}
for path in sorted(paths - {Path(s) for s in sys.argv[1:]}):
    names: set[str] = set()
    for node in ast.walk(ast.parse(path.read_bytes(), filename=str(path))):
        if isinstance(node, ast.Import):
            names.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.level < 2:
            if node.module:
                names.add(node.module)
            elif node.level == 1:
                names.update(alias.name for alias in node.names)
    siblings = {path.with_name(name.split(".")[0] + ".py") for name in names}
    graph[path.as_posix()] = sorted(p.as_posix() for p in siblings & paths)

json.dump(graph, sys.stdout)
