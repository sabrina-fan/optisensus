"""Exercise the release scanner and writer with synthetic, pinned ZIPs."""

import hashlib
import json
import tempfile
import unittest
import zipfile
from collections.abc import Mapping
from pathlib import Path
from typing import Literal, Protocol, TypedDict, overload
from unittest.mock import patch

from tools.bundle_release import prepare
from tools.bundle_release.prepare import Visibility
from tools.bundle_scan import scan

ROOT = "CY-Studio/skills/talking-head-shotcraft/assets/style-library/"
SOUND = "CY-Studio/app/book_sound_assets/"
POSTER = b"\x89PNG\r\n\x1a\nfixture"
WAV = b"RIFF\x04\x00\x00\x00WAVE"


class CyPayload(Protocol):
    """Fields read by the synthetic fixtures vary by item kind and visibility."""

    @overload
    def __getitem__(self, key: Literal["attachments"], /) -> dict[str, list[str]]: ...

    @overload
    def __getitem__(self, key: Literal["note", "aliases"], /) -> str: ...

    @overload
    def __getitem__(self, key: str, /) -> object: ...


class CyManifestItem(TypedDict):
    key: str
    title: str
    visibility: Visibility
    payload: CyPayload
    media: list[dict[str, object]]


class CyManifest(TypedDict):
    items: list[CyManifestItem]


def style(key: str, **fields: str) -> dict[str, str]:
    return {
        "id": key,
        "library": "local",
        "kind": "style",
        "name": "合成风格",
        "family": "合成",
        "note": "例" * 524,
        "poster": "portable-posters/" + key + ".png",
    } | fields


class CyReleaseTest(unittest.TestCase):
    def publish(self, files: Mapping[str, object]) -> dict[str, CyManifestItem]:
        from tools.bundle_release.cy import items

        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        path = Path(temp.name) / "provided.zip"
        with zipfile.ZipFile(path, "w") as archive:
            for key, data in files.items():
                archive.writestr(key, data if isinstance(data, bytes) else json.dumps(data))
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        with patch.dict("tools.bundle_scan.reader.PINS", {"cy": digest}), scan("cy", path) as bundle:
            rows = items(bundle)
            out = Path(temp.name) / "private"
            release = prepare(bundle, rows, out, version=1)
            self.assertEqual(release, prepare(bundle, items(bundle), out, version=1))
            result: CyManifest = json.loads((out / "manifests" / (release + ".json")).read_text())
        return {row["key"]: row for row in result["items"]}

    def test_catalog_and_hub(self) -> None:
        rows = self.publish(
            {
                ROOT + "catalog.json": {
                    "entries": [style("LOCAL-ROUTE"), style("CODE-one", library="code", kind="engine")]
                },
                ROOT + "portable-posters/LOCAL-ROUTE.png": POSTER,
                ROOT + "portable-posters/CODE-one.png": POSTER,
                "CY-Studio/app/template/LibraryStyles.json": {"lib-route": {"id": "LOCAL-ROUTE"}},
                "CY-Studio/app/template/StyleDirections.json": {
                    "grid": {"name": "合成网格", "desc": "网格", "color": "#112233"}
                },
            }
        )
        self.assertEqual(set(rows), {"LOCAL-ROUTE", "CODE-one", "HUB-GRID"})
        entry = rows["LOCAL-ROUTE"]
        self.assertEqual(entry["visibility"], "shared")
        self.assertEqual(len(entry["payload"]["note"]), 524)
        self.assertEqual(entry["payload"]["implementation"], "lib-route")
        self.assertEqual(entry["media"][0]["key"], "poster")
        self.assertFalse(rows["CODE-one"]["payload"]["editable"])
        self.assertEqual(rows["HUB-GRID"]["payload"]["template"], "grid")

    def test_base_hubs_preserve_planner_metadata(self) -> None:
        planner = b"# synthetic reviewed planner marker"
        digest = hashlib.sha256(planner).hexdigest()
        expected = {
            "HUB-ROUTE": ("路线图", "#a04835", "浅色网格 · 连续横移"),
            "HUB-CONSOLE": ("深色操作台", "#e7ac63", "深色画布 · 暖色标记"),
            "HUB-ARCHIVE": ("档案纸面", "#285e54", "纸面档案 · 编号索引"),
            "HUB-WARM-PAPER": ("暖纸手绘", "#b96b43", "暖色纸面 · 手绘笔迹 · 关键词卡片"),
            "HUB-PAPER-STAGE": ("暖纸", "#ac3929", "浅暖纸面 · 悬浮人物窗 · 口播重点跟随"),
        }
        with patch("tools.bundle_release.cy.PLANNER_HASH", digest):
            rows = self.publish(
                {
                    "CY-Studio/app/planner.py": planner,
                    "CY-Studio/app/template/StyleDirections.json": {},
                }
            )
        for key, (name, color, note) in expected.items():
            with self.subTest(key=key):
                self.assertEqual(rows[key]["title"], name)
                self.assertEqual(rows[key]["payload"]["color"], color)
                self.assertEqual(rows[key]["payload"]["note"], note)

    def test_sounds_provenance(self) -> None:
        row = {
            "id": "tap",
            "file": "tap.wav",
            "sha256": hashlib.sha256(WAV).hexdigest(),
            "name": "轻点",
            "author": "QA",
            "license": "CC0-1.0",
            "licenseUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
            "source": "https://opengameart.org/content/tap",
            "kind": "tap",
        }
        data = {
            SOUND + "library/index.json": {
                "clips": [row, row | {"id": "bad", "file": "bad.wav", "sha256": "0" * 64}]
            },
            SOUND + "library/tap.wav": WAV,
            SOUND + "library/bad.wav": WAV,
            SOUND + "library/orphan.wav": WAV,
            SOUND + "samples/unverified.wav": WAV,
            SOUND + "samples/fs-1.mp3": b"ID3audio",
            SOUND + "samples/FREESOUND-CREDITS.md": b"",
            SOUND + "cat-walk.mp3": b"ID3abc",
            "CY-Studio/runtime/beep.wav": WAV,
        }
        data[SOUND + "samples/FREESOUND-CREDITS.md"] = (
            "fs-1.mp3 — Synthetic / QA\nhttps://freesound.org/people/QA/sounds/1/\nCC0-1.0 — http://creativecommons.org/publicdomain/zero/1.0/\n".encode()
        )
        rows = self.publish(data)
        self.assertEqual(len(rows), 6)
        self.assertEqual(
            {r["key"] for r in rows.values() if r["visibility"] == "shared"},
            {"library.tap.wav", "samples.fs-1.mp3"},
        )
        for item in rows.values():
            if item["visibility"] == "shared":
                self.assertEqual(item["payload"]["author"], "QA")
                self.assertEqual(item["payload"]["license"], "CC0-1.0")
                self.assertEqual(len(item["media"]), 1)
            else:
                self.assertEqual(item["visibility"], "hold")
                self.assertEqual(item["media"], [])
                self.assertEqual(item["payload"], {})

    def test_isolate_broken_and_adapted(self) -> None:
        key = "HAT9-FX-magnet_sort"
        rows = self.publish(
            {
                ROOT + "catalog.json": {
                    "entries": [
                        style(
                            key,
                            aliases="split in the data: 97.5 %",
                            note="password field, and title",
                            preview=f"motion-samples/{key}.mp4",
                            previewSource="adapted",
                        ),
                        style("bad", preview="motion-samples/bad.mp4"),
                        style("foreign", poster="../personal.png"),
                    ]
                },
                ROOT + "portable-posters/" + key + ".png": POSTER,
                ROOT + "portable-posters/bad.png": POSTER,
                ROOT + "motion-samples/" + key + ".mp4": b"".join(
                    b"\0\0\0\x0c" + t + b"0000" for t in [b"ftyp", b"moov", b"mdat"]
                ),
                ROOT + "motion-samples/bad.mp4": b"\0\0\0\x80ftypXXX",
            }
        )
        self.assertEqual(rows["bad"]["visibility"], "hold")
        self.assertEqual(rows["foreign"]["visibility"], "hold")
        self.assertEqual(rows[key]["payload"]["note"], "password field, and title")
        self.assertNotIn("data:", rows[key]["payload"]["aliases"])
        self.assertFalse(rows[key]["payload"]["referenceAllowed"])
        self.assertEqual(len(rows[key]["media"]), 2)

    def test_no_implicit_approval(self) -> None:
        rows = self.publish(
            {
                ROOT + "catalog.json": {"entries": [style("one", note="许可存疑"), style("two")]},
                ROOT + "portable-posters/one.png": POSTER,
                ROOT + "portable-posters/two.png": POSTER,
                SOUND
                + "samples/FREESOUND-CREDITS.md": b"fs-1.mp3 \xe2\x80\x94 sound / QA\nhttps://freesound.org/people/wrong/sounds/1/\nCC0-1.0 \xe2\x80\x94 http://creativecommons.org/publicdomain/zero/1.0/\n",
                SOUND + "samples/fs-1.mp3": b"ID3test",
            }
        )
        self.assertEqual(rows["one"]["visibility"], "hold")
        self.assertEqual(rows["two"]["visibility"], "shared")
        self.assertEqual(rows["samples.fs-1.mp3"]["media"], [])

    def test_provenance_text_does_not_gate_visible_style(self) -> None:
        negated = "linked/a0000000000000000001/asset.md"
        visual_hud = "linked/a0000000000000000002/asset.md"
        creative = "linked/a0000000000000000003/asset.md"
        rows = self.publish(
            {
                ROOT + "catalog.json": {
                    "entries": [
                        style("negated", source=negated),
                        style("visual-hud", source=visual_hud),
                        style("creative", source=creative),
                    ]
                },
                ROOT + negated: b"Not used: CC BY-SA, unclear licences, YouTube re-uploads.",
                ROOT + visual_hud: b'Subtitles use "voiceprint" bars moving with speech.',
                ROOT + creative: "背景加来源不明的戏曲唱腔。".encode(),
                ROOT + "portable-posters/negated.png": POSTER,
                ROOT + "portable-posters/visual-hud.png": POSTER,
                ROOT + "portable-posters/creative.png": POSTER,
            }
        )
        for key in ("negated", "visual-hud", "creative"):
            with self.subTest(key=key):
                self.assertEqual(rows[key]["visibility"], "shared")
                self.assertEqual([m["key"] for m in rows[key]["media"]], ["poster"])
                self.assertEqual(len(rows[key]["payload"]["attachments"]["source"]), 1)

    def test_exact_static_references(self) -> None:
        guide = "../../references/style-library.md"
        juzu = "linked/7ba7af6bd31ce4f12528/source"
        keys = ["LOCAL-ROUTE", "LOCAL-UNKNOWN", "JUZU-study-set"]
        inputs = {ROOT + "portable-posters/" + k + ".png": POSTER for k in keys}
        rows = self.publish(
            {
                **inputs,
                ROOT + "catalog.json": {
                    "entries": [
                        style(keys[0], guide=guide),
                        style(keys[1], guide=guide),
                        style(keys[2], library="juzu", kind="engine", source=juzu),
                    ]
                },
                "CY-Studio/skills/talking-head-shotcraft/references/style-library.md": b"synthetic guide",
                ROOT + juzu + "/a.tsx": b"synthetic source",
                ROOT + juzu + "/nested/b.html": b"synthetic document",
                ROOT + juzu + "-other/c.js": b"outside",
            }
        )
        refs = [rows[k]["payload"]["attachments"] for k in keys]
        self.assertEqual(len(refs[0]["guide"]), 1)
        self.assertEqual(refs[1]["guide"], [])
        self.assertEqual(len(refs[2]["source"]), 2)
        for row in rows.values():
            self.assertEqual([m["key"] for m in row["media"]], ["poster"])
            self.assertNotIn("synthetic", json.dumps(row["payload"]))
            self.assertNotIn("../", json.dumps(row["payload"]))


def browser_fixture() -> None:
    """Bridge synthetic media from the CY browser suite to real scan and prepare."""
    import base64
    import sys

    from tools.bundle_release.cy import items

    request: dict[str, str] = json.load(sys.stdin)
    out = Path(request["root"])
    wav = base64.b64decode(request["wav"])
    clip = {
        "id": "qa",
        "file": "qa.wav",
        "author": "QA",
        "source": "https://opengameart.org/content/qa",
        "license": "CC0-1.0",
        "licenseUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
        "sha256": hashlib.sha256(wav).hexdigest(),
        "name": "水滴",
        "kind": "tap",
    }
    key = "HYPERFRAMES-one"
    path = out / "synthetic.zip"
    entry = style(
        key,
        name="海面",
        note="合成样片 · 以水平色带区分远景和近景。",
        library="hyperframes",
        kind="effect",
        preview=f"motion-samples/{key}.mp4",
        previewSource="native",
    )
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr(ROOT + "catalog.json", json.dumps({"entries": [entry]}))
        archive.writestr(ROOT + entry["poster"], base64.b64decode(request["pixel"]))
        archive.writestr(ROOT + entry["preview"], base64.b64decode(request["video"]))
        archive.writestr(SOUND + "library/index.json", json.dumps({"clips": [clip]}))
        archive.writestr(SOUND + "library/qa.wav", wav)
        archive.writestr(SOUND + "samples/unknown.wav", wav)
        archive.writestr(
            "CY-Studio/app/template/StyleDirections.json",
            json.dumps({"grid": {"name": "合成网格", "desc": "网格", "color": "#456789"}}),
        )
    with (
        patch.dict("tools.bundle_scan.reader.PINS", {"cy": hashlib.sha256(path.read_bytes()).hexdigest()}),
        scan("cy", path) as bundle,
    ):
        print(json.dumps([prepare(bundle, items(bundle), out, version=v) for v in (1, 2)]))


if __name__ == "__main__":
    browser_fixture()
