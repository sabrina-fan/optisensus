"""Common offline archive selection and exclusive, private report output."""

from __future__ import annotations

import argparse
import json
import os
from collections.abc import Callable
from pathlib import Path
from typing import NoReturn

from .guard import ScanError
from .reader import PINS, Bundle, scan


class Parser(argparse.ArgumentParser):
    def __init__(self, module: str) -> None:
        super().__init__(prog="python -m " + module, allow_abbrev=False)
        self.add_argument("--source", choices=tuple(PINS), action="append", required=True)
        self.add_argument("--archive", type=Path, action="append", required=True)
        self.add_argument("--report", type=Path, action="append", required=True)

    def error(self, message: str) -> NoReturn:
        self.exit(2, "invalid arguments\n")

    def options(self, argv: list[str] | None) -> argparse.Namespace:
        args = self.parse_args(argv)
        for key, values in vars(args).items():
            if values is not None:
                if len(values) != 1:
                    self.error("duplicate")
                setattr(args, key, values[0])
        return args


def write_report(args: argparse.Namespace, inspect: Callable[[Bundle], dict[str, object]]) -> int:
    try:
        fd = os.open(args.report, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as output:
            try:
                with scan(args.source, args.archive) as bundle:
                    result = inspect(bundle)
            except ScanError as exc:
                result = {"status": "rejected", "reason": str(exc)}
            except (OSError, ValueError, KeyError, TypeError, OverflowError, RecursionError):
                result = {"status": "rejected", "reason": "invalid_resource"}
            json.dump(result, output, separators=(",", ":"))
            output.write("\n")
    except (OSError, ValueError):
        return 2
    return 1 if result["status"] == "rejected" else 0
