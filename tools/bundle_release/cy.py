"""CY release metadata only. Never evaluate planner, HTML, JS or template code."""

from __future__ import annotations

import json
import re
import unicodedata
from collections.abc import Iterator, Mapping
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import TYPE_CHECKING

from tools.bundle_scan import Bundle, Member
from tools.bundle_scan.guard import ScanError, require
from tools.bundle_scan.policy import DOUBT, LOCAL, PERSONAL, SECRET

from .cy_sounds import sounds
from .prepare import KEY, Item, Media

if TYPE_CHECKING:
    from typing import TypeGuard

APP = "CY-Studio/app/"
KIT = "CY-Studio/skills/talking-head-shotcraft/"
ROOT = KIT + "assets/style-library/"
GUIDE = KIT + "references/style-library.md"
LOCAL_GUIDES = frozenset(
    [
        "ROUTE",
        "ARCHIVE",
        "EVIDENCE",
        "COMPARE",
        "CONSOLE",
        "COLLAGE",
        "COMMAND",
        "EDITORIAL",
        "MILESTONES",
        "TIMELINE",
        "NETWORK",
        "PAPER",
        "SIGNAL",
        "DARK",
        "BRIGHT",
    ]
)
LINK = re.compile(r"linked/[a-f0-9]{20}/asset[.][a-z0-9]+")
COVERS = {".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
LIBRARIES = frozenset(
    ["local", "opus", "hat9", "showreel", "prompts", "studio", "shotcraft", "hyperframes", "code", "juzu"]
)
PLANNER_HASH = "7650a57a8f2ac1eaab3f354586d9feb6c5320b480c063218e5ca9cd90cfdeea7"
# Static IDs and frame-independent duration constraints, verified at planner.py 15–44.
BASE = {
    "route": ("路线图", "#a04835", "浅色网格 · 连续横移"),
    "console": ("深色操作台", "#e7ac63", "深色画布 · 暖色标记"),
    "archive": ("档案纸面", "#285e54", "纸面档案 · 编号索引"),
    "warm-paper": ("暖纸手绘", "#b96b43", "暖色纸面 · 手绘笔迹 · 关键词卡片"),
    "paper-stage": ("暖纸", "#ac3929", "浅暖纸面 · 悬浮人物窗 · 口播重点跟随"),
}
SEGMENTS = {
    "SHOTCRAFT-CursorFlyover": ("cursor-flyover", 6, 16),
    "SHOTCRAFT-Basic3DScene": ("spatial-steps", 6, 16),
    "SHOTCRAFT-CrashZoomReal": ("crash-zoom", 3, 8),
    "SHOTCRAFT-ScanBracketSweep": ("scan-brackets", 3, 8),
    "SHOTCRAFT-LineCarryTransition": ("line-carry", 5, 12),
    "SHOTCRAFT-MarkerUnderlineTitle": ("marker-underline", 2, 6),
    "SHOTCRAFT-OutlineWordFill": ("outline-fill", 2, 7),
    "SHOTCRAFT-DocumentTypewriterReveal": ("document-reveal", 4, 11),
    "SHOTCRAFT-DrawSvgTrace": ("svg-trace", 3, 9),
    "HAT9-FX-typewriter": ("hat-typewriter", 2, 7),
    "HAT9-FX-scanline": ("hat-scanline", 3, 8),
}


def approved_catalog(member: Member) -> bool:
    return (
        member.category == "review"
        and member.name == (ROOT + "catalog.json",)
        and member.reasons in (("cy_style",), ("cy_style", "permission_body", "permission_value"))
    )


def is_record(value: object) -> TypeGuard[dict[str, object]]:
    # JSON object keys are always strings.
    return isinstance(value, dict)


def is_entries(value: object) -> TypeGuard[list[object]]:
    return isinstance(value, list)


def style_text(value: object) -> str:
    if not isinstance(value, str):
        raise ScanError("cy_entry")
    return value


def document(bundle: Bundle, member: Member | None) -> dict[str, object]:
    if not member:
        return {}
    require(approved_catalog(member) or member.reasons == ("business",), "cy_source_blocked")
    data = json.loads(bundle.read(member.name, max_bytes=4 * 1024 * 1024).decode("utf-8-sig"))
    if not is_record(data):
        raise ScanError("cy_document")
    return data


def media_member(index: dict[str, Member], row: Mapping[str, object], field: str) -> Media | None:
    value = row.get(field)
    if not isinstance(value, str):
        return None
    ident = row["id"]
    named = (
        {f"portable-posters/{ident}.png", f"cover-atlas/{ident}.webp"}
        if field == "poster"
        else {f"motion-samples/{ident}.mp4"}
    )
    if not (LINK.fullmatch(value) or value in named):
        return None
    member = index.get(ROOT + value)
    if not member or member.category != "review" or member.reasons != ("cy_style",):
        return None
    suffix = PurePosixPath(value).suffix
    mime = COVERS.get(suffix) if field == "poster" else "video/mp4" if suffix == ".mp4" else None
    return Media(field, member, mime) if mime else None


def attachments(index: dict[str, Member], row: Mapping[str, object], ident: str) -> dict[str, list[str]]:
    # These are provenance only. Never expose scripts or document bodies as media.
    refs: dict[str, list[str]] = {}

    for key in ("source", "guide"):
        rel = row.get(key)
        if not rel:
            continue
        name = None
        if (
            key == "guide"
            and rel == "../../references/style-library.md"
            and row["library"] == "local"
            and ident.startswith("LOCAL-")
            and ident.removeprefix("LOCAL-") in LOCAL_GUIDES
        ):
            name = GUIDE
        elif isinstance(rel, str) and (LINK.fullmatch(rel) or rel == "route-reference.tsx"):
            name = ROOT + rel
        elif (
            isinstance(rel, str)
            and ident == "JUZU-study-set"
            and key == "source"
            and rel == "linked/7ba7af6bd31ce4f12528/source"
        ):
            refs[key] = [m.id for path, m in index.items() if path.startswith(ROOT + rel + "/")]
            continue
        refs[key] = [index[name].id] if name is not None and name in index else []
    return refs


def complete_mp4(data: bytes) -> bool:
    """Validate container boundaries only. No codec or executable content is loaded."""
    offset = 0
    seen: set[bytes] = set()
    while offset + 8 <= len(data):
        size = int.from_bytes(data[offset : offset + 4], "big")
        tag = data[offset + 4 : offset + 8]
        if not offset and tag != b"ftyp":
            return False
        header = 8
        if size == 1:
            header = 16
            size = int.from_bytes(data[offset + 8 : offset + 16], "big")
        elif not size:
            size = len(data) - offset
        if size < header or size > len(data) - offset:
            return False
        if size > header:
            seen.add(tag)
        offset += size
    return offset == len(data) and seen.issuperset({b"ftyp", b"moov", b"mdat"})


def preview_source(preview: Media | None, row: Mapping[str, object], key: str, group: str) -> str | None:
    if preview:
        label = row.get("previewSource")
        if key in {"BATCH-CONSOLE", "STUDIO-02"}:
            label = "hub-example"
        if label not in {"native", "adapted", "official", "hub-example"}:
            label = "source" if group in {"opus", "hat9", "shotcraft"} else "catalog"
        return style_text(label)
    return None


@dataclass(frozen=True)
class StyleVariants:
    adapted: Mapping[str, str]
    planner: Member | None

    def apply(self, payload: dict[str, object], key: str) -> None:
        payload["editable"] = False
        if key in self.adapted:
            payload["implementation"] = self.adapted[key]
        if self.planner and key in SEGMENTS:
            effect, low, high = SEGMENTS[key]
            payload.update(effect=effect, minSeconds=low, maxSeconds=high, planner=self.planner.id)


def style(
    bundle: Bundle,
    index: dict[str, Member],
    catalog: Member,
    row: Mapping[str, object],
    variants: StyleVariants,
) -> Item:
    key = style_text(row["id"])
    group = style_text(row["library"])
    require(
        KEY.fullmatch(key) is not None
        and group in LIBRARIES
        and row["kind"] in {"engine", "style", "effect", "reference"},
        "cy_entry",
    )
    title = row.get("name") or key
    payload = {k: row.get(k, "") for k in ("library", "kind", "family", "note", "aliases")}
    if key == "HAT9-FX-magnet_sort":
        payload["aliases"] = style_text(payload["aliases"]).replace(
            "split in the data: 97.5 %", "split in the data 97.5 %"
        )
    payload["attachments"] = attachments(index, row, key)
    variants.apply(payload, key)
    cover = "source" if group in {"opus", "hat9", "studio", "shotcraft"} else "catalog"
    payload["coverSource"] = "illustration" if row.get("coverSource") == "illustration" else cover
    poster = media_member(index, row, "poster")
    preview = media_member(index, row, "preview")
    if preview and not complete_mp4(bundle.read(preview.member.name)):
        return Item(
            key, "cy-style", key, {}, (catalog, preview.member), visibility="hold", reason="damaged_preview"
        )
    label = preview_source(preview, row, key, group)
    if label:
        payload["previewSource"] = label
    payload["referenceAllowed"] = bool(label and label not in {"adapted", "hub-example"})
    media = tuple(x for x in (poster, preview) if x)
    sources = [catalog]
    if key in variants.adapted:
        sources.append(index[APP + "template/LibraryStyles.json"])
    flags = unicodedata.normalize("NFKC", json.dumps([row, payload], ensure_ascii=False))
    if any(p.search(flags) for p in (SECRET, LOCAL, PERSONAL, DOUBT)):
        return Item(key, "cy-style", key, {}, tuple(sources), visibility="hold", reason="metadata_review")
    if not poster or (row.get("preview") and not preview):
        return Item(key, "cy-style", key, {}, tuple(sources), visibility="hold", reason="media_review")
    return Item(
        key,
        "cy-style",
        style_text(title),
        payload,
        tuple(sources),
        media,
        reviewed=(catalog.id, *(m.member.id for m in media)),
    )


def hub(index: dict[str, Member], planner: Member | None, directions: Mapping[str, object]) -> Iterator[Item]:
    member = index.get(APP + "template/StyleDirections.json")
    if not member:
        return
    entries = dict(directions)
    if planner:
        for key, (name, color, note) in BASE.items():
            entries[key] = {"name": name, "color": color, "desc": note}
    for key, spec in entries.items():
        ident = "HUB-" + key.upper()
        if not KEY.fullmatch(ident) or not is_record(spec):
            raise ScanError("hub_key")
        payload = {
            "library": "hub",
            "kind": "style",
            "family": "Hub 自有排版",
            "note": spec["desc"],
            "template": key,
            "color": spec["color"],
            "editable": True,
            "referenceAllowed": False,
        }
        payload.update({k: spec[k] for k in ("bg", "ink", "card", "tone", "pace", "tags") if k in spec})
        if planner:
            payload["planner"] = planner.id
        yield Item(ident, "cy-style", style_text(spec["name"]), payload, (member,))


def adapted_styles(legacy: Mapping[str, object]) -> dict[str, str]:
    adapted: dict[str, str] = {}
    for key, spec in legacy.items():
        if not is_record(spec):
            raise ScanError("cy_entry")
        adapted[style_text(spec["id"])] = key
    return adapted


def catalog_entries(entries: object) -> Iterator[Mapping[str, object]]:
    if not is_entries(entries):
        raise ScanError("cy_entry")
    for entry in entries:
        if not is_record(entry):
            raise ScanError("cy_entry")
        yield entry


def items(bundle: Bundle) -> list[Item]:
    require(bundle.source == "cy", "cy_source")
    index = {m.name[0]: m for m in bundle.members if len(m.name) == 1}
    catalog = index.get(ROOT + "catalog.json")
    blocked = catalog and not approved_catalog(catalog)
    styles = () if blocked else catalog_entries(document(bundle, catalog).get("entries", []))
    legacy = document(bundle, index.get(APP + "template/LibraryStyles.json"))
    adapted = adapted_styles(legacy)
    directions = document(bundle, index.get(APP + "template/StyleDirections.json"))
    planner = index.get(APP + "planner.py")
    if planner and planner.sha256 != PLANNER_HASH:
        planner = None
    variants = StyleVariants(adapted, planner)
    result = [style(bundle, index, catalog, r, variants) for r in styles] if catalog else []
    if blocked and catalog:
        result.append(
            Item(
                "catalog", "cy-style", "目录待核", {}, (catalog,), visibility="hold", reason="catalog_review"
            )
        )
    result.extend(hub(index, planner, directions))
    guide = index.get("CY-Studio/自动选镜素材/如何放素材.txt")
    if guide and guide.sha256 == "e9554b4b8b3e4e5eb09936f12ea904b863e05cc5d322f1d447593517c1675897":
        result.append(
            Item(
                "shot-guide",
                "cy-guide",
                "自动选镜素材分类",
                {
                    "categories": [
                        "内页",
                        "冰垫",
                        "宠物窝",
                        "封面",
                        "开场",
                        "快递",
                        "手机",
                        "打包",
                        "扣带",
                        "拍摄",
                        "按书分组",
                        "牵引绳",
                        "狗狗",
                        "狗粮",
                        "猫咪",
                        "猫抓板",
                        "猫粮",
                        "玩具",
                        "生活",
                        "翻书",
                        "键盘",
                        "饮水",
                    ],
                    "note": "原包分类说明 · 每份 MP4 只放在一个分类下，可再分子类。建议用连续竖屏原片，单份不超过 300 MB，前 15 秒用于选镜。公共素材跨书使用，专用封面、内页和翻书按书分组，再按 16 位图书编号分类。原版出片时按口播、镜头和使用历史选片，可在剪辑中手动替换。没有实拍可用书页和动画。本页不扫描本机文件夹。",
                },
                (guide,),
            )
        )
    result.extend(sounds(bundle, index))
    return result
