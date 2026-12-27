"""Operator boundary, using a synthetic signed-off scan and real staging."""

import hashlib
import json
import tempfile
import unittest
import zipfile
from collections.abc import Mapping
from pathlib import Path
from unittest.mock import patch

from tools.bundle_release import prepare
from tools.bundle_release.jm import items
from tools.bundle_release.prepare import ManifestItem
from tools.bundle_scan import scan

ROOT = "即梦自动生成工作台/app/style_assets/"
SVG = '<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient x2="1" y2="0"></linearGradient></defs><rect width="20" height="10"/></svg>'


def preset(key: str) -> dict[str, object]:
    return {
        "id": key,
        "title": "合成场景",
        "category": "室外",
        "tags": "街道",
        "description": "合成说明",
        "image": f"/assets/styles/{key}.svg",
        "legacy_descriptions": ["旧说明"],
        "lighting": "明亮",
    }


class JmTest(unittest.TestCase):
    def release(self, catalog: Mapping[str, object], files: dict[str, str]) -> dict[str, ManifestItem]:
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        path = Path(temp.name) / "jm.zip"
        with zipfile.ZipFile(path, "w") as archive:
            archive.writestr(ROOT + "catalog.json", json.dumps(catalog, ensure_ascii=False))
            for key, value in files.items():
                archive.writestr(ROOT + key + ".svg", value)
            archive.writestr("runtime/browser-packages/logo.svg", SVG)
        with (
            patch.dict(
                "tools.bundle_scan.reader.PINS", {"jm": hashlib.sha256(path.read_bytes()).hexdigest()}
            ),
            scan("jm", path) as bundle,
        ):
            output = Path(temp.name) / "private"
            rows = items(bundle)
            version = prepare(bundle, rows, output, version=1)
            self.assertEqual(prepare(bundle, items(bundle), output, version=1), version)
            manifest = json.loads((output / "manifests" / (version + ".json")).read_bytes())
            self.assertEqual(len(list((output / "objects").iterdir())), 1)
            return {row["key"]: row for row in manifest["items"]}

    def test_duplicate_content_retains_references_and_legacy(self) -> None:
        keys = ["sky", "coat", "camera-tripod", "camera-car-passenger", "tour-city-natural-cafe"]
        rows = self.release(
            {"scene": [preset("sky")], "wardrobe": [preset("coat")]}, dict.fromkeys(keys, SVG)
        )
        self.assertEqual(set(rows), set(keys))
        self.assertEqual(rows["sky"]["payload"]["legacy_descriptions"], ["旧说明"])
        self.assertEqual(rows["sky"]["payload"]["lighting"], "明亮")
        self.assertEqual(rows["sky"]["sources"][0], rows["coat"]["sources"][0])
        self.assertNotEqual(rows["sky"]["sources"][1], rows["coat"]["sources"][1])
        self.assertEqual(rows["coat"]["kind"], "jm-wardrobe")
        self.assertEqual(rows["tour-city-natural-cafe"]["payload"]["area"], "cafe")
        self.assertEqual(rows["camera-car-passenger"]["visibility"], "excluded")
        for key in set(keys) - {"camera-car-passenger"}:
            self.assertEqual(rows[key]["visibility"], "shared")
            self.assertEqual(rows[key]["media"][0]["contentType"], "image/svg+xml")

    def test_mixed_permissions_are_per_reference(self) -> None:
        catalog = {
            "scene": [
                preset("ok"),
                {**preset("maybe"), "tags": "许可存疑"},
                {**preset("mine"), "description": "私人肖像"},
            ]
        }
        rows = self.release(catalog, dict.fromkeys(["ok", "maybe", "mine"], SVG))
        self.assertEqual(rows["ok"]["visibility"], "shared")
        for key in ("maybe", "mine"):
            self.assertEqual(rows[key]["visibility"], "hold")
            self.assertEqual(rows[key]["media"], [])

    def test_only_verified_references(self) -> None:
        catalog = {"scene": [preset("ok"), preset("bad"), preset("lost"), preset("external")]}
        catalog["scene"][-1]["image"] = "/assets/styles/ok.svg"
        rows = self.release(
            catalog,
            {
                "ok": SVG,
                "bad": '<svg onload="x"></svg>',
                "orphan": SVG,
                "tour-city-warm-unknown": SVG,
                "external": SVG,
            },
        )
        self.assertEqual(rows["ok"]["visibility"], "shared")
        self.assertEqual(rows["lost"]["reason"], "missing_image")
        for key in ("bad", "lost", "external", "orphan", "tour-city-warm-unknown"):
            self.assertEqual(rows[key]["visibility"], "hold")
            self.assertEqual(rows[key]["media"], [])
            self.assertEqual(rows[key]["payload"], {})


def browser_release(dest: Path, owner: str, version: int) -> str:
    """Small disk fixture for the real administrator, API and browser test."""
    from tools.bundle_release import Item, Media

    scenes = [dict(preset("garden"), title="花园", description=f"第{version}版花园", context="vehicle")]
    clothes = [dict(preset("coat"), title="蓝外套", description="浅蓝外套")]
    keys = ["garden", "coat", "camera-tripod", "camera-selfie", "camera-car-side"]
    for theme, area in [
        ("villa", "garden"),
        ("cruise", "lobby"),
        ("city", "park"),
        ("factory", "packing"),
        ("yacht", "deck"),
        ("coast", "beach"),
    ]:
        keys.append(f"tour-{theme}-warm-{area}")
    path = dest / "demo.zip"
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr(
            ROOT + "catalog.json", json.dumps({"wardrobe": clothes, "scene": scenes}, ensure_ascii=False)
        )
        for i, key in enumerate(keys):
            image = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#e5f5f2"/><circle cx="{40 + i * 5}" cy="30" r="16" fill="#ef9965"/><path d="M0 90 L70 38 L160 90Z" fill="#308977"/></svg>'
            archive.writestr(ROOT + key + ".svg", image)
        archive.writestr("private-photo.png", b"\x89PNG\r\n\x1a\nsynthetic")
    pin = hashlib.sha256(path.read_bytes()).hexdigest()
    with patch.dict("tools.bundle_scan.reader.PINS", {"jm": pin}), scan("jm", path) as bundle:
        private = Media("portrait", bundle.members[-1], "image/png")
        personal = Item("portrait", "portrait", "合成私有", {}, media=(private,), visibility="personal")
        return prepare(bundle, [*items(bundle), personal], dest, version=version, target_user_id=owner)


if __name__ == "__main__":
    import sys

    print(browser_release(Path(sys.argv[1]), sys.argv[2], int(sys.argv[3])))
