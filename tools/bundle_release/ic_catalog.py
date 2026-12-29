"""Only the pinned release's named previews qualify for internal display."""

from __future__ import annotations

import json
from collections.abc import Iterator
from pathlib import PurePosixPath as Path
from typing import Any

from tools.bundle_scan import Bundle, Member
from tools.bundle_scan.reader import Name

from .ic_cases import MIME
from .ic_display import display_rows
from .prepare import Item, Media

Index = dict[Name, Member]

UE_MODEL_PATH = "InfiniteCanvas/web/public/director/models/ue-mannequin-retopology.glb"
UE_MODEL_KEY = "ue-mannequin-retopology"
UE_MODEL_BYTES = 750464
UE_MODEL_SHA256 = "5622c6150467fb96ff70d30eb3393286131c8523feaa3b78f80515d499cb1a14"
UE_MODEL_META = {
    "key": UE_MODEL_KEY,
    "title": "UE 人偶（重拓扑）",
    "author": "William Luque",
    "source": "https://sketchfab.com/3d-models/ue-mannequin-retopology-5394d9f894374a2ab7c57a21929ce4c2",
    "license": "Sketchfab Standard License",
    "licenseUrl": "https://sketchfab.com/licenses",
    "usage": "仅限经授权的公司内部导演台使用。模型由受控服务提供，禁止独立分发。",
    "mimeType": "model/gltf-binary",
    "bytes": UE_MODEL_BYTES,
    "sha256": UE_MODEL_SHA256,
    "version": 1,
}


def showcases(index: Index) -> Iterator[Item]:
    public = "InfiniteCanvas/web/public/"
    for style, title in [("interview", "采访"), ("podcast", "播客"), ("ranking", "排行")]:
        names = [
            style + "-" + variant + suffix
            for variant in ("original", "remake")
            for suffix in (".mp4", ".webp")
        ]
        yield from display(index, public + "hypit/", names, "ic-hypit", "Hypit · " + title)
    for name in ("morning", "moon", "rain", "voyage"):
        yield from display(index, public + "popost/", [name + ".mp4"], "ic-showcase", "Popost · " + name)
    yield from display(
        index, public + "popost/", [f"art-{i}.jpg" for i in range(3)], "ic-showcase", "Popost · 图文"
    )
    yield from display(
        index,
        public + "director/",
        ["scene-cover.webp", "timeline-cover.webp"],
        "ic-director",
        "导演台 · 场景与时间线",
    )


def display(index: Index, prefix: str, names: list[str], kind: str, title: str) -> Iterator[Item]:
    refs: list[Media] = []
    labels: dict[str, str] = {}
    for name in names:
        m = index.get((prefix + name,))
        if not m or m.reasons != (Path(prefix).name + "_showcase",):
            continue
        labels[name] = name
        refs.append(Media(name, m, MIME[Path(name).suffix]))
    if refs:
        yield Item(
            kind + "-" + refs[0].member.id,
            kind,
            title,
            {"labels": labels, "usage": "内部展示"},
            media=tuple(refs),
            reviewed=tuple(r.member.id for r in refs),
        )


def dependency(bundle: Bundle, m: Member, path: Path, flags: set[str]) -> str | None:
    reason = None
    if m.category == "excluded" and (
        bundle.source == "tutorial" or flags & {"popost_asset", "popost_template", "hypit_kit"}
    ):
        reason = "scanner_excluded"
    elif "hypit_kit" in flags:
        reason = "hypit_builtin"
    elif "popost_template" in flags:
        reason = "community_template" if "community" in path.parts else "builtin_template"
    elif "popost_asset" in flags:
        reason = (
            "font_dependency"
            if "fonts" in path.parts
            else "video_catalog"
            if "video" in path.parts
            else "runtime_asset"
        )
    return reason


def director_model(bundle: Bundle, m: Member) -> Item:
    if bundle.source == "ic" and m.name == (UE_MODEL_PATH,) and m.category in {"shared", "review"}:
        if m.size == UE_MODEL_BYTES and m.sha256 == UE_MODEL_SHA256:
            return Item(
                UE_MODEL_KEY,
                "ic-model",
                "UE 人偶（重拓扑）",
                {"labels": {"model": "UE 人偶（重拓扑）"}, "model": UE_MODEL_META},
                (m,),
                media=(Media("model", m, "model/gltf-binary"),),
                reviewed=(m.id,),
            )
        return Item(
            m.id,
            "ic-license",
            "导演台人体模型",
            {},
            (m,),
            visibility="hold",
            reason="model_integrity",
        )
    return Item(
        m.id, "ic-license", "导演台人体模型", {}, (m,), visibility="hold", reason="standalone_license"
    )


def inventory_reason(bundle: Bundle, m: Member, outer: str, flags: set[str]) -> str | None:
    if "static_only" in flags:
        return "static_only"
    if flags & {"director_showcase", "hypit_showcase", "popost_showcase"}:
        return "display_support"
    if len(m.name) > 1 or bundle.source == "tutorial" or outer.startswith("InfiniteCanvas/视频工程与画布/"):
        return "unreferenced"
    return None


def remaining(bundle: Bundle, rows: list[Item]) -> Iterator[Item]:
    used = {m.id for row in rows for m in (*row.sources, *(media.member for media in row.media))}
    for m in bundle.members:
        if m.id in used:
            continue
        path = Path(m.name[-1])
        outer = m.name[0]
        flags = set(m.reasons)
        if "container" in flags:
            continue
        reason = dependency(bundle, m, path, flags)
        if reason is not None:
            yield Item(m.id, "ic-inventory", "未发布", {}, (m,), visibility="excluded", reason=reason)
            continue
        if path.suffix == ".glb" and "director_showcase" in flags:
            yield director_model(bundle, m)
            continue
        reason = inventory_reason(bundle, m, outer, flags)
        if reason:
            yield Item(m.id, "ic-inventory", "未发布", {}, (m,), visibility="excluded", reason=reason)


def basic_rows(
    field: str, columns: tuple[str, ...], entries: list[dict[str, Any]]
) -> list[dict[str, object]]:
    listing: list[dict[str, object]] = []
    for entry in entries:
        row = {k: entry[k] for k in columns if isinstance(entry.get(k), (str, float, int))}
        if field == "templates":
            row["name"] = entry["copy"]["zh"]["name"]
        if row:
            listing.append(row)
    return listing


def directories(bundle: Bundle, index: Index, *, version: int = 1) -> Iterator[Item]:
    prefix = "InfiniteCanvas/desktop/popost/node_modules/popost/"
    for path, field, title, columns in [
        ("assets/video/examples/catalogue.json", "entries", "视频示例", ("name", "seconds")),
        ("assets/video/sfx/catalogue.json", "sounds", "音效索引", ("name", "category", "seconds")),
        ("assets/fonts/palette.json", "roles", "字体角色", ("family", "label", "weights")),
        ("templates/community/index.json", "templates", "社区模板", ("platform", "id")),
    ]:
        m = index.get((prefix + path,))
        if not m or m.reasons not in (("popost_asset",), ("popost_template",)):
            continue
        entries = json.loads(bundle.read(m.name)).get(field, [])
        if version >= 2 and field in ("templates", "entries"):
            listing = display_rows(field, entries)
        else:
            listing = basic_rows(field, columns, entries)
        if listing:
            yield Item(
                m.id,
                "ic-directory",
                "Popost · " + title,
                {"documents": {title: listing}},
                (m,),
                reviewed=(m.id,),
            )


def kits(index: Index) -> Iterator[Item]:
    """Catalogue the eight known kit IDs without reading any program source."""
    prefix = "InfiniteCanvas/runtime/hypit/node_modules/@hypit/"
    selected: list[Member] = []
    for family, names in [
        ("gpt-image", ["phone-ugc"]),
        (
            "seedance",
            [
                "broll",
                "call",
                "camera-reference",
                "motion-reference",
                "podcast",
                "speaker",
                "street-interview",
            ],
        ),
    ]:
        for name in names:
            m = index.get((prefix + family + "-kits/kits/" + name + "-v1.svs",))
            if m and m.reasons == ("hypit_kit", "static_only"):
                selected.append(m)
    if selected:
        labels = [Path(m.name[0]).stem for m in selected]
        yield Item(
            "hypit-kits",
            "ic-directory",
            "Hypit · 内置套件",
            {"documents": {"套件": labels}},
            tuple(selected),
            reviewed=tuple(m.id for m in selected),
        )


def originals(bundle: Bundle) -> Iterator[Item]:
    prefix = "InfiniteCanvas/desktop/popost/node_modules/popost/templates/generic/"
    sources: list[Member] = []
    listing: list[dict[str, str]] = []
    for m in bundle.members:
        if m.reasons != ("popost_template",) or len(m.name) != 1 or not m.name[0].startswith(prefix):
            continue
        if Path(m.name[0]).name != "template.json":
            continue
        doc = json.loads(bundle.read(m.name))
        if doc.get("license") != "internal-original" or not isinstance(doc.get("title"), str):
            continue
        sources.append(m)
        listing.append({"title": doc["title"], "license": doc["license"]})
    if sources:
        yield Item(
            "popost-originals",
            "ic-directory",
            "Popost · 原创模板",
            {"documents": {"内置模板": listing}},
            tuple(sources),
            reviewed=tuple(m.id for m in sources),
        )
