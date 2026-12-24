"""独立检查 Python 类型豁免和结构，仅读取源码。"""

import ast
import io
import json
import re
import sys
import tokenize
from pathlib import Path
from typing import Union

WAIVER = re.compile(
    r"#\s*(?:(?:type|ty|pyright)\s*:\s*ignore\b|pyright\s*:[^#]*(?:\b(?:basic|off|standard)\b|=\s*(?:false|none|information|warning)\b))",
    re.IGNORECASE,
)
BLOCK = (ast.If, ast.For, ast.AsyncFor, ast.While, ast.Try, ast.With, ast.AsyncWith, ast.Match)
FUNCTION = (ast.FunctionDef, ast.AsyncFunctionDef)
SKIP = {tokenize.COMMENT, tokenize.NL, tokenize.NEWLINE, tokenize.INDENT, tokenize.DEDENT, tokenize.ENDMARKER}
Finding = dict[str, Union[str, int]]


def inspect_lines(path: Path, source: str) -> set[int]:
    lines: set[int] = set()
    for token in tokenize.generate_tokens(io.StringIO(source).readline):
        if token.type == tokenize.COMMENT and WAIVER.search(token.string):
            reason = token.string[1:].partition("#")[2]
            if len(re.findall(r"\w", reason)) < 3 or WAIVER.search("#" + reason):
                print(f"{path}:{token.start[0]} 类型豁免须追加 # 原因说明", file=sys.stderr)
                raise SystemExit(1)
        if token.type not in SKIP:
            lines.update(range(token.start[0], token.end[0] + 1))
    return lines


def scan(path: Path) -> list[Finding]:
    source = path.read_text(encoding="utf-8-sig")
    lines = inspect_lines(path, source)
    issues: list[Finding] = []

    def check(code: str, line: int, value: int, limit: int) -> None:
        if value > limit:
            issues.append(
                {
                    "filename": str(path),
                    "line": line,
                    "code": code,
                    "message": f"{value} 超过建议上限 {limit}",
                }
            )

    def visit(node: ast.AST, depth: int) -> None:
        if isinstance(node, FUNCTION):
            end = node.end_lineno or node.lineno
            check("max-lines-per-function", node.lineno, sum(node.lineno <= i <= end for i in lines), 60)
            depth = 0
        if isinstance(node, ast.stmt) and (isinstance(node, BLOCK) or type(node).__name__ == "TryStar"):
            depth += 1
            check("max-depth", node.lineno, depth, 4)
        for child in ast.iter_child_nodes(node):
            # elif 在 AST 中表示为同缩进的嵌套 if。
            sibling = (
                isinstance(node, ast.If) and isinstance(child, ast.If) and node.col_offset == child.col_offset
            )
            visit(child, depth - int(sibling))

    check("max-lines", 1, len(lines), 400)
    visit(ast.parse(source, filename=str(path)), 0)
    return issues


if __name__ == "__main__":
    issues = [item for name in sys.argv[1:] for item in scan(Path(name))]
    print(json.dumps(issues))
