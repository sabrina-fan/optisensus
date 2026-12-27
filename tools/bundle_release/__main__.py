"""Preview a verified archive or stage the exact reviewed release for the administrator."""

from __future__ import annotations

import json
from pathlib import Path

from tools.bundle_scan import Bundle
from tools.bundle_scan.cli import Parser, write_report
from tools.bundle_scan.guard import require

from . import cy, ic, jm
from .prepare import Item, ReleasePlan, digest, plan

ADAPTERS = {"ic": ic.items, "tutorial": ic.items, "cy": cy.items, "jm": jm.items}


def items(bundle: Bundle) -> list[Item]:
    return ADAPTERS[bundle.source](bundle)


def summary(release: ReleasePlan, staged: bool) -> dict[str, object]:
    manifest = json.loads(release.manifest)
    counts = dict.fromkeys(("shared", "personal", "hold", "excluded"), 0)
    rows: list[dict[str, object]] = []
    references = 0
    for record in manifest["items"]:
        counts[record["visibility"]] += 1
        references += len(record["media"])
        rows.append(
            {
                "keyHash": digest(record["key"].encode()),
                "visibility": record["visibility"],
                "reason": record["reason"],
                "sources": record["sources"],
            }
        )
    return {
        "status": "staged" if staged else "preview",
        "source": manifest["source"],
        "sourceSha256": manifest["sourceSha256"],
        "version": manifest["version"],
        "release": release.release,
        "counts": counts,
        "media": {
            "references": references,
            "unique": len(release.objects),
            "bytes": sum(entry.size for entry in release.objects),
        },
        "items": rows,
    }


def operator_root(dest: Path) -> Path:
    # Resolve directory aliases before writing. A mode-0700 directory under a
    # public web root could still be served by a process running as this user.
    require(dest.is_absolute() and not dest.is_symlink(), "private_directory")
    root = dest.resolve()
    for folder in (root, *root.parents):
        require(not (folder / ".git").exists(), "repository_directory")
        require(folder.name.casefold() not in {"public", "wwwroot", "static"}, "public_directory")
    return root


def main(argv: list[str] | None = None) -> int:
    parser = Parser("tools.bundle_release")
    parser.add_argument("--version", type=int, action="append", required=True)
    parser.add_argument("--target-user-id", action="append")
    parser.add_argument("--stage", type=Path, action="append")
    parser.add_argument("--expect", action="append")
    args = parser.options(argv)
    if (args.stage is None) != (args.expect is None):
        parser.error("incomplete stage arguments")

    def inspect(bundle: Bundle) -> dict[str, object]:
        rows = (
            ic.items(bundle, version=args.version)
            if bundle.source == "ic" and args.version >= 2
            else items(bundle)
        )
        release = plan(bundle, rows, version=args.version, target_user_id=args.target_user_id)
        if args.stage is not None:
            require(args.expect == release.release, "release_changed")
            release.stage(bundle, operator_root(args.stage))
        return summary(release, args.stage is not None)

    return write_report(args, inspect)


if __name__ == "__main__":
    raise SystemExit(main())
