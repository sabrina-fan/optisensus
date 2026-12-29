"""MIG-009. Run with -B -m tools.original-data-migration.retained-index.
Only stdout receives the anonymous inventory. --expect compares its previous digest.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import re
import stat
import zipfile
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath
from typing import BinaryIO, NoReturn

from tools.bundle_scan import guard, policy
from tools.bundle_scan.guard import ScanError, require
from tools.bundle_scan.reader import INVALID, MAX_ARCHIVE, PINS, stamp

SAMPLES = ("hypit-sample", "hypit-oneclip", "hypit-twotracks", "ic-analysis", "cy-pairing")
REASONS = {
    "model": "model_license_review_no_inference",
    "dependency": "dependency_license_review_no_install",
    "pet": "case_rights_review",
    "depth": "depth_format_and_rights_review",
    "remake_archive": "retain_original_no_execution",
    "remake_map": "mapping_review",
    "remake_review": "manual_review_no_approval_inferred",
    "remake_media": "media_rights_review",
}
SENSITIVE = re.compile(
    r"token|secret|cookie|session|credential|password|passwd|api[-_ ]?key|private[-_ ]?key|"
    r"auth(?:orization)?[._/]|login|keychain|dpapi|\.env|local[ _]state|密钥|凭据|口令|密码"
)
FORMAT = (
    policy.TEXT
    | policy.MEDIA
    | policy.MODEL
    | policy.PROGRAM
    | {".zip", ".svrun", ".hypit", ".npy", ".sqlite", ".log", ".raw", ".input"}
)


def digest(value: object) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def restricted(path: PurePosixPath, model: bool = False) -> str | None:
    # Only these two metadata files inside a pinned model revision are model resources.
    if model and path.name in {"config.json", "tokenizer.json"}:
        path = path.parent
    name = str(path)
    if policy.exclusion(path, None) == "credentials" or SENSITIVE.search(name) or policy.SECRET.search(name):
        return "credentials"
    if path.suffix in {".sqlite", ".sqlite3", ".db", ".log", ".jsonl", ".har"}:
        return "database_or_history"
    if re.search(r"(?:^|/)(?:settings|config|user_configs?|accounts?)(?:[./_-]|$)", name):
        return "configuration"
    return None


def category(source: str, path: PurePosixPath, nested: bool) -> str | None:
    if nested:
        return {"remake-map.json": "remake_map", "remake-review.json": "remake_review"}.get(path.name)
    name = "/" + str(path)
    if source == "jm" and "/data/models/" in name:
        return "model"
    if source == "ic":
        if "popost-depth" in path.parts:
            return "dependency"
        if "宠物复刻工程/" in name:
            return "pet"
        if "深度捕捉/" in name:
            return "depth"
        if "逐镜复刻工程/" in name:
            return "remake_archive" if path.suffix == ".zip" else "remake_media"
    return policy.builtin(source, name, path.suffix)


def version(path: PurePosixPath) -> str | None:
    match = re.search(r"-(\d+(?:\.\d+){1,3})\.dist-info/|/snapshots/([a-f0-9]{40})/", str(path))
    return (match[1] or match[2]) if match else None


@dataclass(frozen=True)
class Evidence:
    size: int
    sha256: str | None = None
    metadata_digest: str | None = None


@dataclass
class Inventory:
    source: str
    items: list[dict[str, object]] = field(default_factory=list[dict[str, object]])
    excluded: Counter[str] = field(default_factory=Counter[str])
    totals: Counter[str] = field(default_factory=Counter[str])
    skipped: int = 0
    budget: guard.Budget = field(default_factory=guard.Budget)

    def record(
        self,
        name: str,
        kind: str,
        evidence: Evidence,
        parent: str | None = None,
    ) -> str:
        path = PurePosixPath(name.casefold())
        key = digest([self.source, parent, name])
        reason = REASONS.get(kind, "bundle_release_review")
        if evidence.sha256 is None:
            reason = "unverified_export_metadata_only" if self.source == "samples" else "isolated_no_content"
        self.items.append(
            {
                "key": key,
                "parent": parent,
                "kind": kind,
                "bytes": evidence.size,
                "sha256": evidence.sha256,
                "metadataDigest": evidence.metadata_digest,
                "format": path.suffix[1:] if path.suffix in FORMAT else "other",
                "version": version(path) if evidence.sha256 else None,
                "license": "pending",
                "reason": reason,
            }
        )
        return key

    def report(self) -> dict[str, object]:
        rows = sorted(self.items, key=lambda item: str(item["key"]))
        result: dict[str, object] = {
            "schema": "retained-index@1",
            "source": self.source,
            "pin": PINS.get(self.source),
            "scope": "metadata_only" if self.source == "samples" else "pinned_release_hash_only",
            "items": rows,
            "excluded": dict(self.excluded),
            "outsideScope": self.skipped,
            "groupTotals": dict(self.totals),
            "counts": dict(Counter(str(row["kind"]) for row in rows)),
        }
        return {**result, "digest": digest(result)}


def inspect_member(
    index: Inventory, stream: BinaryIO, name: str, payload: guard.Payload, parent: str | None
) -> None:
    path = PurePosixPath(name.casefold())
    kind = category(index.source, path, parent is not None)
    if kind:
        index.totals[kind] += 1
    blocked = restricted(
        path, kind == "model" and bool(re.search(r"/snapshots/[a-f0-9]{40}/[^/]+$", str(path)))
    )
    if blocked:
        index.excluded[blocked] += 1
        return
    if not kind:
        index.skipped += 1
        return
    if policy.PERSONAL.search(str(path)) or policy.DOUBT.search(str(path)):
        index.record(name, kind, Evidence(payload.size), parent)
        return
    nested = io.BytesIO() if kind == "remake_archive" else None
    require(nested is None or payload.size <= guard.MAX_CONTAINER, "container_size")
    sha = hashlib.sha256()
    for block in guard.blocks(stream, payload):
        sha.update(block)
        if nested is not None:
            nested.write(block)
    key = index.record(name, kind, Evidence(payload.size, sha.hexdigest()), parent)
    if nested is not None:
        with nested:
            walk(index, nested, key)


def walk(index: Inventory, stream: BinaryIO, parent: str | None = None) -> None:
    end = index.budget.directory(stream)
    names = guard.Names()
    with zipfile.ZipFile(stream) as archive:
        entries = sorted(archive.infolist(), key=lambda info: info.header_offset)
        require((entries[0].header_offset if entries else end) == 0, "prefix")
        for i, entry in enumerate(entries):
            names.add(entry)
            index.budget.charge(entry)
            limit = entries[i + 1].header_offset if i + 1 < len(entries) else end
            payload = guard.local(stream, entry, limit, nested=parent is not None)
            if not entry.is_dir():
                inspect_member(index, stream, entry.filename, payload, parent)


def release(index: Inventory, path: Path) -> None:
    require(
        path.suffix.casefold() == ".zip" and not restricted(PurePosixPath(path.name.casefold())), "source"
    )
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_size <= MAX_ARCHIVE, "archive")
    initial = stamp(info)
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
        require(initial == stamp(os.fstat(stream.fileno())), "changed")
        sha = hashlib.sha256()
        while block := stream.read(guard.MIB):
            require(stream.tell() <= initial[2], "changed")
            sha.update(block)
        require(sha.hexdigest() == PINS[index.source], "digest")
        walk(index, stream)
        require(initial == stamp(path.lstat()) == stamp(os.fstat(stream.fileno())), "changed")


def samples(index: Inventory, folder: int, group: str, prefix: str) -> None:
    initial = stamp(os.fstat(folder))
    for name in sorted(os.listdir(folder)):
        info = os.stat(name, dir_fd=folder, follow_symlinks=False)
        relative = prefix + "/" + name
        require(len(relative.split("/")) <= 48, "depth")
        if stat.S_ISDIR(info.st_mode):
            child = os.open(name, os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=folder)
            try:
                require(stamp(info) == stamp(os.fstat(child)), "changed")
                samples(index, child, group, relative)
            finally:
                os.close(child)
            continue
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1, "file_type")
        index.totals[group] += 1
        blocked = restricted(PurePosixPath(relative.casefold()))
        if blocked:
            index.excluded[blocked] += 1
        else:
            index.record(relative, group, Evidence(info.st_size, metadata_digest=digest(stamp(info))))
    require(initial == stamp(os.fstat(folder)), "changed")


def metadata(index: Inventory, path: Path) -> None:
    root = os.open(path, os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        initial = stamp(os.fstat(root))
        for name in SAMPLES:
            folder = os.open(name, os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=root)
            try:
                samples(index, folder, name, name)
            finally:
                os.close(folder)
        require(initial == stamp(path.lstat()) == stamp(os.fstat(root)), "changed")
    finally:
        os.close(root)


class Options(argparse.ArgumentParser):
    def error(self, message: str) -> NoReturn:
        self.exit(2, "invalid arguments\n")


def main(argv: list[str] | None = None) -> int:
    parser = Options(prog="retained-index", allow_abbrev=False, description=__doc__)
    parser.add_argument("--source", choices=("ic", "cy", "jm", "samples"), required=True)
    parser.add_argument(
        "--archive", type=Path, required=True, help="pinned ZIP or isolated samples directory"
    )
    parser.add_argument("--expect", help="previous inventory digest")
    args = parser.parse_args(argv)
    index = Inventory(args.source)
    try:
        if args.source == "samples":
            metadata(index, args.archive)
        else:
            release(index, args.archive)
        report = index.report()
        require(args.expect is None or args.expect == report["digest"], "changed")
    except INVALID + (ValueError,) as error:
        print(
            json.dumps(
                {
                    "status": "rejected",
                    "reason": str(error) if isinstance(error, ScanError) else "invalid_source",
                }
            )
        )
        return 1
    print(json.dumps(report, sort_keys=True, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
