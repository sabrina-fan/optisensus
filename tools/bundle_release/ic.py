"""IC-DATA. Keep a manifest per board, never publish an entire container."""

from __future__ import annotations

import json
from dataclasses import replace
from datetime import datetime, timezone
from pathlib import PurePosixPath as Path
from typing import Any

from tools.bundle_scan import Bundle, Member

from .ic_cases import MIME, cases, lessons
from .ic_catalog import Index, directories, kits, originals, remaining, showcases
from .prepare import Item, Media

ROOT = "InfiniteCanvas/"
SCRIPT = ROOT + "data/script-video/"


def blocked(key: str, kind: str, source: Member, reason: str) -> Item:
    return Item(key, kind, "暂缓", {}, (source,), visibility="hold", reason=reason)


def script_payload(project: dict[str, Any]) -> dict[str, object]:
    nodes = {n["id"]: n for n in project["nodes"]}
    incoming = {e["toNodeId"]: e["fromNodeId"] for e in project["connections"]}
    scripts: list[dict[str, str | int]] = []
    for node in nodes.values():
        if node["type"] != "video":
            continue
        shot = nodes[incoming[node["id"]]]
        raw = nodes[incoming[shot["id"]]]
        meta = node["metadata"]
        scripts.append(
            {
                "text": raw["metadata"]["content"],
                "prompt": shot["metadata"]["content"],
                "ratio": meta["size"],
                "seconds": int(meta["seconds"]),
                "video": meta["storageKey"],
            }
        )
    times = {k: project[k] for k in ("createdAt", "updatedAt")}
    for k, value in times.items():
        date = datetime.fromisoformat(value)
        if not date.tzinfo:
            raise ValueError("timezone")
        project[k] = date.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    return {"scripts": scripts, "originalTimes": times}


def board(index: Index, source: Member, entry: dict[str, Any], ordinal: int, script: bool) -> Item:
    key = f"board-{source.id}-{ordinal}"
    kind = "ic-script" if script else "ic-canvas"
    try:
        project = dict(entry["project"])
        project.setdefault("id", f"board-{source.sha256}-{ordinal}")
        project.pop("agentConfig", None)
        project.pop("chatSessions", None)
        project.pop("activeChatId", None)
        refs: list[Media] = []
        files: list[dict[str, object]] = []
        keys: set[str] = set()
        paths: set[str] = set()
        for f in entry["files"]:
            path = f["path"]
            name = (SCRIPT + path,) if script else (*source.name[:-1], path)
            member = index.get(name)
            if not member:
                return blocked(key, kind, source, "missing_media")
            if member.category != "shared":
                return blocked(key, kind, source, "restricted_media")
            if (
                member.size != f["bytes"]
                or member.sha256 != f.get("sha256", member.sha256)
                or MIME.get(Path(path).suffix) != f["mimeType"]
                or path in paths
                or f["storageKey"] in keys
            ):
                return blocked(key, kind, source, "invalid_media")
            paths.add(path)
            keys.add(f["storageKey"])
            refs.append(Media(f"file-{len(refs)}", member, f["mimeType"]))
            files.append({**f, "sha256": member.sha256})
        for node in project["nodes"]:
            storage = node.get("metadata", {}).get("storageKey")
            if storage and storage not in keys:
                return blocked(key, kind, source, "missing_media")
        payload: dict[str, object] = {
            "project": project,
            "files": files,
            "timeSource": "original" if project.get("createdAt") else "copy",
        }
        if script:
            payload.update(script_payload(project))
            payload["labels"] = {**{r.key: Path(r.member.name[-1]).name for r in refs}, "cover": "封面"}
            cover = index.get((SCRIPT + "cover.webp",))
            if not cover:
                return blocked(key, kind, source, "missing_cover")
            refs.append(Media("cover", cover, "image/webp"))
        return Item(key, kind, project["title"], payload, (source,), tuple(refs))
    except (ValueError, KeyError, TypeError, AttributeError):
        return blocked(key, kind, source, "invalid_project")


def boards(bundle: Bundle, index: Index) -> list[Item]:
    result: list[Item] = []
    for name, m in index.items():
        script = name == (SCRIPT + "project.json",) and bundle.source == "ic"
        if not script and not (len(name) == 2 and name[1] == "projects.json"):
            continue
        if m.category != "shared":
            result.append(blocked(m.id, "ic-canvas", m, "restricted_manifest"))
            continue
        doc = json.loads(bundle.read(name))
        if script:
            result.append(board(index, m, doc, 0, True))
        elif doc.get("app") == "infinite-canvas" and doc.get("version") == 3:
            result.extend(board(index, m, entry, i, False) for i, entry in enumerate(doc["projects"]))
        else:
            result.append(blocked(m.id, "ic-canvas", m, "unsupported_archive"))
    return result


def linked(row: Item, boards: list[Item]) -> Item:
    """Match the complete multiset, never infer a project from one repeated frame."""
    if row.kind not in {"ic-pet", "ic-depth"} or row.visibility != "shared" or len(row.media) < 2:
        return row
    hashes = sorted(ref.member.sha256 for ref in row.media)
    matches = [b.key for b in boards if sorted(ref.member.sha256 for ref in b.media) == hashes]
    if len(matches) != 1:
        return row
    return replace(row, payload={**row.payload, "canvasKey": matches[0]})


def items(bundle: Bundle, *, version: int = 1) -> list[Item]:
    if bundle.source not in ("ic", "tutorial"):
        raise ValueError("wrong_workbench")
    index = {m.name: m for m in bundle.members}
    rows = boards(bundle, index)
    if bundle.source == "tutorial":
        rows.extend(lessons(bundle))
    else:
        source_boards = [r for r in rows if r.kind == "ic-canvas" and r.visibility == "shared"]
        rows.extend(linked(r, source_boards) for r in cases(bundle))
        rows.extend(showcases(index))
        rows.extend(directories(bundle, index, version=version))
        rows.extend(kits(index))
        rows.extend(originals(bundle))
    return rows + list(remaining(bundle, rows))
