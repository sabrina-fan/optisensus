"""Relationships in the release's offline case studies. HTML is never an input to a renderer."""

from __future__ import annotations

import json
from collections import defaultdict
from collections.abc import Iterator, Mapping, Sized
from pathlib import PurePosixPath as Path
from typing import Any

from tools.bundle_scan import Bundle, Member

from .ic_lessons import lesson_text
from .prepare import Item, Media

CASES = "InfiniteCanvas/视频工程与画布/"
MIME = {
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".mp4": "video/mp4",
    ".wav": "audio/wav",
}
PET = "02 宠物复刻工程"
DEPTH = "03 深度捕捉"
REMAKE = "04 逐镜复刻工程"
POST = "05 Popost 创作工程"
OUTPUTS = {
    "夏夜-Codex工程": ["夏夜-Codex复刻.mp4", "雨夜-原片.mp4"],
    "晴晨-复刻工程": ["晴晨-换配音.mp4", "雨夜-原片.mp4"],
    "月下行旅-复刻工程": ["月下行旅-复刻.mp4", "日行山海-原片.mp4", "日行山海与月下行旅-上下对比.mp4"],
    "月下行旅-深度版工程": ["月下行旅-深度版.mp4", "日行山海-原片.mp4"],
}


def read_case(bundle: Bundle, kind: str, title: str, files: dict[str, Member], required: list[str]) -> Item:
    refs: list[Media] = []
    labels: dict[str, str] = {}
    docs: dict[str, Any] = {}
    sources: list[Member] = []
    for label, m in files.items():
        if m.category != "shared":
            continue
        ext = Path(label).suffix
        if ext in MIME:
            key = f"asset-{len(refs)}"
            labels[key] = label
            refs.append(Media(key, m, MIME[ext]))
        elif ext in {".json", ".txt", ".md", ".srt"}:
            data = bundle.read(m.name).decode("utf-8-sig")
            docs[label] = json.loads(data) if ext == ".json" else data
            sources.append(m)
    first = next(iter(files.values()))
    key = kind + "-" + first.id
    content: dict[str, object] = {"documents": docs, "labels": labels}
    missing = set(required) - set(docs) - set(labels.values())
    if missing:
        return Item(
            key, kind, title, {}, tuple(files.values()), visibility="hold", reason="missing_reference"
        )
    if kind == "ic-remake":
        issue = remake_issue(docs, files[OUTPUTS[title][0]])
        if issue:
            return Item(key, kind, title, {}, tuple(files.values()), visibility="hold", reason=issue)
        if not any(m.sha256 == docs["remake-map.json"]["hash"] for m in files.values()):
            content["referenceStatus"] = "镜头映射与复核成片已核对。目录原片仅供对照，摘要与工程记录不一致。"
    return Item(key, kind, title, content, tuple(sources), tuple(refs))


def shot_count(value: object) -> int:
    if not isinstance(value, Sized):
        raise TypeError(f"object of type '{type(value).__name__}' has no len()")
    return len(value)


def remake_issue(
    docs: Mapping[str, dict[str, object] | list[object] | str | float | None], export: Member
) -> str | None:
    mapped = docs["remake-map.json"]
    canvas = docs["canvas.json"]
    review = docs["remake-review.json"]
    if not isinstance(mapped, dict) or not isinstance(canvas, dict) or not isinstance(review, dict):
        return "invalid_map"
    if (
        not mapped.get("hash")
        or mapped["hash"] != canvas.get("referenceHash")
        or shot_count(mapped.get("shots", [])) != shot_count(canvas.get("scenes", []))
    ):
        return "shot_mapping"
    if review.get("fileHash") != export.sha256:
        return "export_digest"
    return None


def folders(bundle: Bundle, outer: dict[str, Member]) -> Iterator[Item]:
    groups: defaultdict[tuple[str, ...], dict[str, Member]] = defaultdict(dict)
    for path, m in outer.items():
        parts = path.split("/")
        if parts[0] not in (PET, DEPTH):
            continue
        if len(parts) == 2:
            yield read_case(bundle, "ic-depth", Path(path).stem, {parts[1]: m}, [parts[1]])
        else:
            groups[tuple(parts[:2])]["/".join(parts[2:])] = m
    for (folder, title), files in groups.items():
        if folder == DEPTH:
            yield read_case(bundle, "ic-depth", title, files, ["原片.mp4", "深度.mp4"])
            continue
        required = [
            "原片.mp4",
            "成片.mp4",
            "对比.mp4",
            "帧映射.json",
            "锚点.json",
            "提示词.txt",
            "生成工程.json",
        ]
        config = files.get("生成工程.json")
        if config and config.category == "shared":
            args = json.loads(bundle.read(config.name))
            required.extend(args["videos"] + args["images"])
        yield read_case(bundle, "ic-pet", title, {k: v for k, v in files.items() if k in required}, required)


def page_outputs(bundle: Bundle, files: dict[str, Member], stem: str, required: list[str]) -> list[str]:
    doc = files["social-studio-project.json"]
    if doc.category != "shared":
        return []
    pages = json.loads(bundle.read(doc.name))["pages"]
    if not pages or any(p["htmlPath"] not in files for p in pages):
        required.append("missing_page")
    return [f"{stem}-p{i + 1}.png" for i in range(len(pages))]


def video_inputs(bundle: Bundle, files: dict[str, Member]) -> list[str]:
    required = ["video.json"]
    video = files.get("video.json")
    if video and video.category == "shared":
        required.extend(x["file"] for x in json.loads(bundle.read(video.name))["materials"])
    canvas = files.get("canvas.json")
    if canvas and canvas.category == "shared":
        visuals = json.loads(bundle.read(canvas.name)).get("files", [])
        required.extend("assets/" + item["visual"] for item in visuals if "visual" in item)
    return required


def exports(bundle: Bundle, outer: dict[str, Member]) -> Iterator[Item]:
    nested = nested_members(bundle)
    for path, source in outer.items():
        folder = Path(path).parent.name
        if folder not in (POST, REMAKE) or not path.endswith(".zip"):
            continue
        stem = Path(path).stem
        files = nested[source.name[0]]
        if not files:
            yield Item(source.id, "ic-case", stem, {}, (source,), visibility="hold", reason="empty_case")
            continue
        required = ["canvas.json"]
        if folder == REMAKE:
            kind = "ic-remake"
            required.extend(["remake-map.json", "remake-review.json"])
            if stem not in OUTPUTS:
                yield Item(source.id, kind, stem, {}, (source,), visibility="hold", reason="unknown_export")
                continue
            outputs = OUTPUTS[stem]
        else:
            stem = stem.removesuffix("-可编辑工程")
            kind = "ic-pages" if "social-studio-project.json" in files else "ic-popost"
            outputs = [stem + ".mp4"]
            if "雨夜与晴晨-上下对比.mp4" in [Path(k).name for k in outer] and kind == "ic-popost":
                outputs.append("雨夜与晴晨-上下对比.mp4")
        if kind == "ic-pages":
            required.append("social-studio-project.json")
            outputs = page_outputs(bundle, files, stem, required)
        else:
            required.extend(video_inputs(bundle, files))
        for name in outputs:
            if m := outer.get(folder + "/" + name):
                files[name] = m
        yield read_case(bundle, kind, stem, files, required + outputs)


def cases(bundle: Bundle) -> Iterator[Item]:
    outer = {
        m.name[0][len(CASES) :]: m for m in bundle.members if len(m.name) == 1 and m.name[0].startswith(CASES)
    }
    yield from folders(bundle, outer)
    yield from exports(bundle, outer)
    if "打开方法.txt" in outer:
        yield read_case(
            bundle, "ic-guide", "打开方法", {"打开方法.txt": outer["打开方法.txt"]}, ["打开方法.txt"]
        )


def lessons(bundle: Bundle) -> Iterator[Item]:
    for m in bundle.members:
        path = Path(m.name[0])
        if len(m.name) == 1 and path.suffix == ".html" and (page := lesson_text(bundle, m)):
            yield page
        if len(m.name) > 1 or path.suffix not in (".md", ".txt", ".srt", ".jpg", ".mp4"):
            continue
        yield read_case(bundle, "ic-lesson", path.name, {path.name: m}, [path.name])


def nested_members(bundle: Bundle) -> dict[str, dict[str, Member]]:
    nested: defaultdict[str, dict[str, Member]] = defaultdict(dict)
    for m in bundle.members:
        if len(m.name) == 2:
            nested[m.name[0]][m.name[1]] = m
    return nested
