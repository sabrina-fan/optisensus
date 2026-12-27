"""JM diagram references. The pinned archive is the only media authority."""

from __future__ import annotations

import json
import re
import unicodedata
from collections import Counter
from collections.abc import Mapping
from typing import TYPE_CHECKING

from tools.bundle_scan import Bundle, Member
from tools.bundle_scan.guard import require
from tools.bundle_scan.policy import DOUBT, LOCAL, PERSONAL, SECRET, terms

from .prepare import Item, Media

if TYPE_CHECKING:
    from typing import TypeGuard

ROOT = "即梦自动生成工作台/app/style_assets/"
KEY = re.compile(r"[a-z0-9][a-z0-9_-]{0,95}")
# Reference identities only. JM-007 supplies display metadata and all route rules.
AREAS = {
    "villa": (
        "别墅生活",
        "living garden kitchen terrace pool_inside pool_seated pool_edge golf billiards study entry",
    ),
    "yacht": ("豪华游艇", "marina saloon deck upper bow dining"),
    "cruise": ("豪华游船", "lobby lounge promenade dining cabin sunset"),
    "factory": ("产品工厂", "production inspection display packing entrance materials sample loading"),
    "coast": ("海边出行", "car_inside car_exit boardwalk beach cafe marina garden view"),
    "city": ("城市日常", "park cafe riverside street bookstore market restaurant parking"),
}
STYLES = ("natural", "urban", "warm", "heritage")
CAMERAS = {"tripod": "固定机位", "selfie": "手持自拍", "car-side": "车内侧面", "car-passenger": "车内副驾"}
FIELDS = terms(
    "id title tags description category posture context open_air spatial_rules lighting natural_detail "
    "ambience legacy_descriptions camera_angle exterior_label exterior seat roof image"
)
TAGS = terms(
    "svg g ellipse circle path rect line polygon polyline text tspan defs linearGradient radialGradient "
    "stop clipPath pattern filter feDropShadow title desc"
)
ATTRS = terms(
    "dx height fill x d ry stroke-width offset stroke-opacity filter cx stdDeviation flood-opacity "
    "viewBox stroke-linejoin width patternUnits fill-opacity dy y2 clip-path r x2 id font-size cy stroke "
    "font-family text-anchor stroke-linecap y rx stroke-dasharray stop-color transform opacity"
)
PALETTE = re.compile(r"--base:#[0-9a-f]{6};--light:#[0-9a-f]{6};--dark:#[0-9a-f]{6}", re.IGNORECASE)


# A small, closed drawing vocabulary. Never invoke an XML parser on the archive.
ATTRIBUTE = re.compile(r'\s+([A-Za-z0-9-]+)="([^"<>]*)"')
ELEMENT = re.compile(r"<(/?)([A-Za-z]+)([^<>]*?)(/?)>")


def attributes(tag: str, text: str) -> bool:
    names: set[str] = set()
    pos = 0
    end = len(text.rstrip())
    while pos < end:
        match = ATTRIBUTE.match(text, pos)
        if not match or match[1] in names:
            return False
        key, value = match.groups()
        names.add(key)
        pos = match.end()
        if key == "xmlns" and tag == "svg" and value == "http://www.w3.org/2000/svg":
            continue
        if key == "style" and PALETTE.fullmatch(value):
            continue
        if key not in ATTRS or re.search(r"[:\\@]|/\*|url\s*\(\s*[^#]", value, re.IGNORECASE):
            return False
    return True


def passive(data: bytes) -> bool:
    if len(data) > 2 * 1024 * 1024 or b"&" in data:
        return False
    try:
        text = data.decode("utf8").strip()
    except UnicodeError:
        return False
    if not text.startswith("<svg") or not text.endswith("</svg>"):
        return False
    stack: list[str] = []
    pos = 0
    for match in ELEMENT.finditer(text):
        close, tag, attrs, empty = match.groups()
        if "<" in text[pos : match.start()] or tag not in TAGS:
            return False
        if close:
            if attrs.strip() or empty or not stack or stack.pop() != tag:
                return False
        elif not attributes(tag, attrs) or (not stack and match.start() != 0):
            return False
        elif not empty:
            stack.append(tag)
        pos = match.end()
    return not stack and pos == len(text)


Diagram = tuple[str, str, Mapping[str, object]]


def _catalog_record(value: object) -> TypeGuard[dict[str, object]]:
    # json.loads decodes object keys as strings. Field values are checked separately.
    return isinstance(value, dict)


def _catalog_list(value: object) -> TypeGuard[list[object]]:
    return isinstance(value, list)


def checked(row: Mapping[str, object], key: str) -> bool:
    if set(row) - FIELDS or row.get("image") != f"/assets/styles/{key}.svg":
        return False
    if not all(
        isinstance(text := row.get(k), str) and text.strip()
        for k in ("title", "category", "description", "tags")
    ):
        return False
    for field, value in row.items():
        if field == "legacy_descriptions":
            if not _catalog_list(value) or not all(isinstance(v, str) for v in value):
                return False
        elif field == "open_air":
            if not isinstance(value, bool):
                return False
        elif not isinstance(value, str):
            return False
    return True


def diagram(key: str) -> Diagram | None:
    if key.startswith("camera-"):
        mode = key[7:]
        if mode in CAMERAS:
            return "jm-camera", CAMERAS[mode], {"mode": mode}
    parts = key.split("-")
    if len(parts) == 4 and parts[0] == "tour":
        _, theme, style, area = parts
        if theme in AREAS and style in STYLES and area in AREAS[theme][1].split():
            return (
                "jm-tour",
                f"{AREAS[theme][0]} · {style} · {area}",
                {"theme": theme, "style": style, "area": area},
            )
    return None


def withheld(key: str, reason: str, refs: tuple[Member, ...]) -> Item:
    return Item(key, "jm-review", "暂未发布", {}, sources=refs, visibility="hold", reason=reason)


def entry(
    bundle: Bundle,
    key: str,
    spec: Diagram | None,
    image: Member | None,
    index: Member | None = None,
) -> Item:
    sources = (index,) if index else ()
    refs = sources + ((image,) if image else ())
    if not image:
        return withheld(key, "missing_image", refs)
    if not spec:
        return withheld(key, "unverified_reference", refs)
    kind, title, payload = spec
    if key == "camera-car-passenger":
        return Item(key, kind, title, {}, refs, visibility="excluded", reason="unused_camera")
    if image.reasons != ("jm_icon", "static_only") or not passive(bundle.read(image.name)):
        return withheld(key, "unverified_svg", refs)
    return Item(
        key,
        kind,
        title,
        payload,
        sources,
        (Media("preview", image, "image/svg+xml"),),
        reviewed=(index.id, image.id) if index else (image.id,),
    )


def catalog_entries(bundle: Bundle, index: Member, images: dict[str, Member]) -> list[Item]:
    allowed = {
        "jm_index",
        "permission_body",
        "permission_value",
        "personal_body",
        "personal_value",
        "local_body",
        "local_value",
    }
    if index.category != "review" or "jm_index" not in index.reasons or set(index.reasons) - allowed:
        return [withheld("invalid.index", "unverified_catalog", (index,))]
    data: object = json.loads(bundle.read(index.name))
    if not _catalog_record(data):
        return [withheld("invalid.index", "unverified_catalog", (index,))]
    rows: list[tuple[str, dict[str, object] | None]] = []
    for kind in ("wardrobe", "scene"):
        group = data.get(kind, [])
        if not _catalog_list(group):
            return [withheld("invalid.index", "unverified_catalog", (index,))]
        rows.extend((kind, value if _catalog_record(value) else None) for value in group)
    keys = [row.get("id") if row is not None else None for _, row in rows]
    counts = Counter(k for k in keys if isinstance(k, str))
    result: list[Item] = []
    for i, ((kind, row), key) in enumerate(zip(rows, keys)):
        if (
            row is None
            or not isinstance(key, str)
            or not KEY.fullmatch(key)
            or counts[key] != 1
            or diagram(key)
        ):
            result.append(withheld(f"invalid.{i}", "invalid_reference", (index,)))
            continue
        payload = {k: v for k, v in row.items() if k != "image"}
        title = row.get("title")
        spec = ("jm-" + kind, title, payload) if isinstance(title, str) and checked(row, key) else None
        image = images.pop(key, None)
        text = unicodedata.normalize("NFKC", json.dumps(row, ensure_ascii=False))
        if any(rule.search(text) for rule in (DOUBT, LOCAL, PERSONAL, SECRET)):
            result.append(withheld(key, "check_rights", (index, image) if image else (index,)))
        else:
            result.append(entry(bundle, key, spec, image, index))
    return result


def items(bundle: Bundle) -> list[Item]:
    require(bundle.source == "jm", "wrong_source")
    files = {
        m.name[0][len(ROOT) :]: m for m in bundle.members if len(m.name) == 1 and m.name[0].startswith(ROOT)
    }
    images = {name[:-4]: m for name, m in files.items() if name.endswith(".svg")}
    index = files.get("catalog.json")
    rows = catalog_entries(bundle, index, images) if index else []
    for key, image in sorted(images.items()):
        if KEY.fullmatch(key):
            rows.append(entry(bundle, key, diagram(key), image))
        else:
            rows.append(withheld("unknown." + image.id, "invalid_reference", (image,)))
    return rows
