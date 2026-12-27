"""The scanner owns archive I/O. Adapters describe resources, never output paths."""

from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal, TypedDict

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
    for key in (item.key, item.kind, item.reason):
        require(bool(KEY.fullmatch(key)) and not SECRET.search(key), "invalid_key")
    require(item.visibility in ("shared", "personal", "hold", "excluded"), "visibility")
    require(
        len(item.media) <= 256 and len({m.key.casefold() for m in item.media}) == len(item.media), "media"
    )
    for ref in item.media:
        require(
            bool(KEY.fullmatch(ref.key)) and not SECRET.search(ref.key) and ref.content_type in TYPES,
            "media_type",
        )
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


def _asset(ref: Media, scope: str) -> dict[str, object]:
    require(not ref.member.container and ref.member.size > 0, "invalid_media")
    return {
        "key": ref.key,
        "visibility": scope,
        "contentType": ref.content_type,
        "sha256": ref.member.sha256,
        "bytes": ref.member.size,
    }


class ManifestItem(TypedDict):
    key: str
    kind: str
    visibility: Visibility
    reason: str
    title: str
    payload: dict[str, object]
    sources: list[str]
    media: list[dict[str, object]]


def _row(item: Item, known: Mapping[str, Member], bound: bool, objects: dict[str, Member]) -> ManifestItem:
    selected = _validate(item, known)
    scope, reason = _decide(item, selected, bound)
    blocked = scope in {"hold", "excluded"}
    media: list[dict[str, object]] = []
    if not blocked:
        require(bool(item.title.strip()) and len(item.title.encode("utf-16-le")) <= 1024, "title")
        for ref in item.media:
            media.append(_asset(ref, scope))
            objects.setdefault(ref.member.sha256, ref.member)
    sources = list(dict.fromkeys(m.id for m in selected))
    require(len(sources) <= 2048, "sources")
    return {
        "key": item.key,
        "kind": item.kind,
        "visibility": scope,
        "reason": reason,
        "title": "暂未发布" if blocked else item.title,
        "payload": {} if blocked else dict(item.payload),
        "sources": sources,
        "media": media,
    }


@dataclass(frozen=True)
class ReleasePlan:
    """Freeze every decision before any objects can be written."""

    manifest: bytes = field(repr=False)
    objects: tuple[Member, ...] = field(repr=False)

    @property
    def release(self) -> str:
        return digest(self.manifest)

    def stage(self, bundle: Bundle, dest: Path) -> None:
        _ensure_root(dest)
        for member in self.objects:
            data = bundle.read(member.name)
            require(len(data) == member.size and digest(data) == member.sha256, "changed")
            _put(dest / "objects" / member.sha256, data)
        require(bundle.report()["sha256"] == json.loads(self.manifest)["sourceSha256"], "changed")
        _put(dest / "manifests" / (self.release + ".json"), self.manifest)


def plan(
    bundle: Bundle, items: Sequence[Item], *, version: int, target_user_id: str | None = None
) -> ReleasePlan:
    require(type(version) is int and 0 < version < 2**31, "version")
    require(target_user_id is None or bool(re.fullmatch(r"[A-Za-z0-9._:-]{1,128}", target_user_id)), "target")
    require(0 < len(items) <= 10000 and len({i.key.casefold() for i in items}) == len(items), "unique_keys")
    known = {m.id: m for m in bundle.members}
    objects: dict[str, Member] = {}
    records = [_row(item, known, target_user_id is not None, objects) for item in items]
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
    return ReleasePlan(raw, tuple(objects.values()))


def prepare(
    bundle: Bundle, items: Sequence[Item], dest: Path, *, version: int, target_user_id: str | None = None
) -> str:
    """Only the final manifest makes an object eligible for administrator preflight."""
    release = plan(bundle, items, version=version, target_user_id=target_user_id)
    release.stage(bundle, dest)
    return release.release
