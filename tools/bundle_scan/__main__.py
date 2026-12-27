"""Offline inventory. Never echo CLI arguments or archive exception messages."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
from typing import NoReturn

from .guard import ScanError
from .reader import PINS, scan


class Parser(argparse.ArgumentParser):
    def error(self, message: str) -> NoReturn:
        self.exit(2, "invalid arguments\n")


def main(argv: list[str] | None = None) -> int:
    parser = Parser(prog="python -m tools.bundle_scan", allow_abbrev=False)
    parser.add_argument("--source", choices=tuple(PINS), action="append", required=True)
    parser.add_argument("--archive", type=Path, action="append", required=True)
    parser.add_argument("--report", type=Path, action="append", required=True)
    args = parser.parse_args(argv)
    if any(len(values) != 1 for values in vars(args).values()):
        parser.error("duplicate")
    try:
        with scan(args.source[0], args.archive[0]) as bundle:
            result = bundle.report()
    except ScanError as exc:
        result = {"status": "rejected", "reason": str(exc)}
    try:
        fd = os.open(args.report[0], os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as output:
            json.dump(result, output, separators=(",", ":"))
            output.write("\n")
    except (OSError, ValueError):
        return 2
    return 0 if result["status"] == "ok" else 1


if __name__ == "__main__":
    raise SystemExit(main())
