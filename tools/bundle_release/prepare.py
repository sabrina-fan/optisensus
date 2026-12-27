"""The scanner owns archive I/O. Adapters describe resources, never output paths."""

from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from tools.bundle_scan import Bundle, Member
from tools.bundle_scan.guard import require
from tools.bundle_scan.policy import LOCAL, PERSONAL, SECRET

Visibility = Literal["shared", "personal", "hold", "excluded"]
KEY = re.compile(r"[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,127}")
TYPES = frozenset(
    [
        "image/jpeg",
        "image/png",
        "image/svg+xml",
        "image/webp",
        "audio/wav",
        "audio/mpeg",
        "video/mp4",
        "model/gltf-binary",
    ]
)


@dataclass(frozen=True)
class Media:
    key: str
    member: Member
    content_type: str


@dataclass(frozen=True)
class Item:
    key: str
    kind: str
    title: str
    payload: Mapping[str, object]
    sources: tuple[Member, ...] = ()
    media: tuple[Media, ...] = ()
    visibility: Visibility = "shared"
    reason: str = "approved"
    # Exact in-package references the adapter has checked, never a blanket permission.
    reviewed: tuple[str, ...] = ()


def encode(value: object) -> bytes:
    return json.dumps(
        value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False
    ).encode()


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _ensure_root(dest: Path) -> None:
    require(not dest.is_symlink(), "directory_link")
    dest.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(dest.is_dir() and not dest.stat().st_mode & 0o077, "private_directory")
    for area in ("manifests", "objects"):
        path = dest / area
        require(not path.is_symlink(), "directory_link")
        path.mkdir(mode=0o700, exist_ok=True)
        require(path.is_dir() and not path.stat().st_mode & 0o077, "private_directory")


def _put(target: Path, data: bytes) -> None:
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as temp:
        tmp = Path(temp.name)
        try:
            temp.write(data)
            temp.flush()
            os.fsync(temp.fileno())
            try:
                os.link(tmp, target)
            except FileExistsError:
                require(not target.is_symlink() and target.is_file(), "unsafe_object")
                require(target.stat().st_size == len(data) and target.read_bytes() == data, "object_changed")
        finally:
            tmp.unlink(missing_ok=True)


def _validate(item: Item, known: Mapping[str, Member]) -> tuple[Member, ...]:
    for field in (item.key, item.kind, item.reason):
        require(bool(KEY.fullmatch(field)) and not SECRET.search(field), "invalid_key")
    require(item.visibility in ("shared", "personal", "hold", "excluded"), "visibility")
    require(
        len(item.media) <= 256 and len({m.key.casefold() for m in item.media}) == len(item.media), "media"
    )
    for ref in item.media:
        require(bool(KEY.fullmatch(ref.key)) and ref.content_type in TYPES, "media_type")
    selected = (*item.sources, *(ref.member for ref in item.media))
    require(bool(selected), "no_source")
    require(all(known.get(m.id) is m for m in selected), "foreign_source")
    return selected


def _decide(item: Item, selected: tuple[Member, ...], bound: bool) -> tuple[Visibility, str]:
    if item.visibility in ("hold", "excluded"):
        return item.visibility, item.reason
    if any(m.category == "excluded" for m in selected):
        return "excluded", "excluded_member"
    content = encode([item.title, dict(item.payload)]).decode()
    if SECRET.search(content):
        return "excluded", "sensitive"
    if LOCAL.search(content):
        return "hold", "local_path"
    if item.visibility == "personal" and not bound:
        return "hold", "unbound"
    private = any(m.category == "personal" for m in selected)
    if item.visibility == "shared" and (private or PERSONAL.search(content)):
        return "hold", "mixed"
    if any(m.category == "review" and m.id not in item.reviewed for m in selected):
        return "hold", "review"
    return item.visibility, "approved"


def _materialize(bundle: Bundle, folder: Path, ref: Media, scope: str) -> dict[str, object]:
    member = ref.member
    data = bundle.read(member.name)
    require(digest(data) == member.sha256, "changed")
    _put(folder / "objects" / member.sha256, data)
    return {
        "key": ref.key,
        "visibility": scope,
        "contentType": ref.content_type,
        "sha256": member.sha256,
        "bytes": len(data),
    }


def _row(
    bundle: Bundle, folder: Path, item: Item, known: Mapping[str, Member], bound: bool
) -> dict[str, object]:
    selected = _validate(item, known)
    scope, reason = _decide(item, selected, bound)
    blocked = scope in {"hold", "excluded"}
    media = [] if blocked else [_materialize(bundle, folder, ref, scope) for ref in item.media]
    return {
        "key": item.key,
        "kind": item.kind,
        "visibility": scope,
        "reason": reason,
        "title": "暂未发布" if blocked else item.title,
        "payload": {} if blocked else dict(item.payload),
        "sources": list(dict.fromkeys(m.id for m in selected)),
        "media": media,
    }


def prepare(
    bundle: Bundle, items: Sequence[Item], dest: Path, *, version: int, target_user_id: str | None = None
) -> str:
    """Stage reviewed resources. Only the final manifest makes an object eligible for preflight."""
    require(type(version) is int and 0 < version < 2**31, "version")
    require(target_user_id is None or bool(KEY.fullmatch(target_user_id)), "target")
    require(0 < len(items) <= 10000 and len({i.key.casefold() for i in items}) == len(items), "unique_keys")
    _ensure_root(dest)
    known = {m.id: m for m in bundle.members}
    records = [_row(bundle, dest, item, known, target_user_id is not None) for item in items]
    raw = encode(
        {
            "source": bundle.source,
            "sourceSha256": bundle.report()["sha256"],
            "version": version,
            "targetUserId": target_user_id,
            "items": records,
        }
    )
    require(len(raw) <= 32 * 1024 * 1024, "manifest_size")
    release = digest(raw)
    _put(dest / "manifests" / (release + ".json"), raw)
    return release
