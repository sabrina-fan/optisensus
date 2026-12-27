"""Offline inventory. Never echo CLI arguments or archive exception messages."""

from __future__ import annotations

from .cli import Parser, write_report
from .reader import Bundle


def main(argv: list[str] | None = None) -> int:
    return write_report(Parser("tools.bundle_scan").options(argv), Bundle.report)


if __name__ == "__main__":
    raise SystemExit(main())
