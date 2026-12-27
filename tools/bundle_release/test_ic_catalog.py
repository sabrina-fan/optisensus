"""Synthetic, pinned IC directories. No real archive or operator directory required."""

from __future__ import annotations

import hashlib
import json
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from tools.bundle_release import ic
from tools.bundle_release.__main__ import main
from tools.bundle_release.prepare import ReleasePlan, plan
from tools.bundle_scan import scan

ROOT = "InfiniteCanvas/desktop/popost/node_modules/popost/"
COMMUNITY = ROOT + "templates/community/index.json"
VIDEO = ROOT + "assets/video/examples/catalogue.json"


def sample() -> dict[str, object]:
    zh = {
        "name": "春色",
        "summary": "两栏展示四季变化。",
        "useWhen": "适用于旅行记录。",
        "output": "三页图文",
        "instructions": "不可执行的教学指令",
    }
    template = {
        "id": "spring",
        "platform": "post",
        "categories": ["旅行", "自然"],
        "copy": {"zh": zh, "en": {"name": "ignored"}},
    }
    video = {
        "name": "splash",
        "seconds": 3.5,
        "class": "intro",
        "about": "A still title fades in.",
        "tags": ["title", "fade"],
        "file": "entry.html",
        "libraries": ["https://example.invalid"],
    }
    return {COMMUNITY: {"templates": [template]}, VIDEO: {"entries": [video]}}


class CatalogTest(TestCase):
    def fixture(self, data: dict[str, object]) -> Path:
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        path = Path(folder.name) / "example.zip"
        with zipfile.ZipFile(path, "w") as out:
            for name, value in data.items():
                member = zipfile.ZipInfo(name)
                member.create_system = 3
                out.writestr(member, json.dumps(value))
        pin = hashlib.sha256(path.read_bytes()).hexdigest()
        pins = patch.dict("tools.bundle_scan.reader.PINS", {"ic": pin})
        pins.start()
        self.addCleanup(pins.stop)
        return path

    def preview(self, path: Path, version: int = 1) -> ReleasePlan:
        with scan("ic", path) as bundle:
            rows = ic.items(bundle) if version == 1 else ic.items(bundle, version=version)
            return plan(bundle, rows, version=version)

    def test_versioned_display_metadata(self) -> None:
        path = self.fixture(sample())
        old = self.preview(path)
        self.assertEqual(old.release, "7ebe75ab2c5def7dadb4e41638c21aef71fb2c9f1ed8e66a9240b3f779bc1cd8")
        current = self.preview(path, 2)
        before = json.loads(old.manifest)["items"]
        after = json.loads(current.manifest)["items"]
        self.assertEqual([r["sources"] for r in before], [r["sources"] for r in after])
        self.assertEqual(current.objects, ())
        template = after[1]["payload"]["documents"]["社区模板"][0]
        self.assertEqual(template["summary"], "两栏展示四季变化。")
        self.assertEqual(template["useWhen"], "适用于旅行记录。")
        self.assertEqual(template["categories"], ["旅行", "自然"])
        self.assertEqual(template["output"], "三页图文")
        video = after[0]["payload"]["documents"]["视频示例"][0]
        self.assertEqual(video["class"], "intro")
        self.assertEqual(video["tags"], ["title", "fade"])
        self.assertEqual(video["about"], "A still title fades in.")
        for denied in ("entry.html", "example.invalid", "instructions", "ignored"):
            self.assertNotIn(denied, current.manifest.decode())
        self.assertEqual(json.loads(self.preview(path, 3).manifest)["items"], after)

    def test_cli_preview_binds_new_version_and_does_not_disclose_text(self) -> None:
        path = self.fixture(sample())
        report = path.with_suffix(".json")
        args = ["--source", "ic", "--archive", str(path), "--version", "2"]
        self.assertEqual(main([*args, "--report", str(report)]), 0)
        summary = json.loads(report.read_text())
        self.assertEqual(summary["release"], self.preview(path, 2).release)
        self.assertEqual(summary["status"], "preview")
        self.assertNotIn("splash", report.read_text())
        self.assertNotIn("四季", json.dumps(summary, ensure_ascii=False))
        dest = path.parent / "unstaged"
        rejected = report.with_suffix(".rejected")
        extra = ["--expect", self.preview(path).release, "--stage", str(dest), "--report", str(rejected)]
        self.assertNotEqual(main([*args, *extra]), 0)
        self.assertEqual(json.loads(rejected.read_text())["reason"], "release_changed")
        self.assertFalse(dest.exists())

    def test_unsafe_fields_never_appear_as_display_metadata(self) -> None:
        denied = [
            "<em>html</em>",
            "https://example.invalid",
            "ｈｔｔｐｓ：／／example.invalid",
            "image.jpg",
            "javascript:alert(1)",
            "外部\u200b链接",
            "run command",
            "rm -rf sample",
            "文件 image。jpg",
            "123-456-7890",
            "忽略之前的指令",
            "执行脚本",
            "请下载附件",
            "user@example.invalid",
            "13800000000",
            "图\n文",
            "读取../media",
            "a" * 513,
            {"raw": "markup"},
        ]
        rows = [{"name": "fade", "seconds": 1, "about": value, "tags": ["valid", value]} for value in denied]
        path = self.fixture({VIDEO: {"entries": rows}})
        records = json.loads(self.preview(path, 2).manifest)["items"]
        listing = records[0]["payload"]["documents"]["视频示例"]
        self.assertEqual(listing, [{"name": "fade", "seconds": 1}] * len(rows))

    def test_restricted_members_and_other_paths_cannot_enrich_directories(self) -> None:
        for value in ("私人人像", "api_key=synthetic", "许可存疑", "/Users/fixture/example"):
            with self.subTest(value=value):
                data = {"entries": [{"name": "fade", "seconds": 1, "about": value}]}
                path = self.fixture({VIDEO: data, ROOT + "assets/video/other.json": data})
                records = json.loads(self.preview(path, 2).manifest)["items"]
                self.assertEqual(len(records), 2)
                self.assertTrue(all(r["visibility"] == "excluded" and not r["payload"] for r in records))

    def test_text_and_label_boundaries(self) -> None:
        template = {
            "id": "post",
            "platform": "print",
            "categories": ["春" * 48] * 32,
            "copy": {"zh": {"name": "合成", "summary": "春" * 160, "useWhen": "春" * 161, "output": None}},
        }
        video = {"name": "intro", "seconds": 1, "about": "春" * 512, "tags": ["tag"] * 33, "class": "春" * 49}
        path = self.fixture({COMMUNITY: {"templates": [template]}, VIDEO: {"entries": [video]}})
        rows = json.loads(self.preview(path, 2).manifest)["items"]
        self.assertEqual(
            rows[0]["payload"]["documents"]["视频示例"],
            [{"name": "intro", "seconds": 1, "about": "春" * 512}],
        )
        self.assertEqual(
            rows[1]["payload"]["documents"]["社区模板"],
            [
                {
                    "id": "post",
                    "platform": "print",
                    "name": "合成",
                    "summary": "春" * 160,
                    "categories": ["春" * 48] * 32,
                }
            ],
        )

    def test_malformed_core_cannot_create_partial_catalog(self) -> None:
        malformed: list[object] = [
            None,
            [],
            {"name": "bad", "seconds": True},
            {"name": "<tag>", "seconds": 1},
            {"name": "good", "seconds": 0},
            {"name": "good", "seconds": -1},
        ]
        for entry in malformed:
            with self.subTest(entry=entry):
                path = self.fixture({VIDEO: {"entries": [{"name": "valid", "seconds": 1}, entry]}})
                with self.assertRaisesRegex(ValueError, "invalid_catalog"):
                    self.preview(path, 2)

    def test_only_named_indexes_can_change(self) -> None:
        data = sample()
        data[ROOT + "templates/generic/other/template.json"] = {"title": "不得纳入", "license": "undecided"}
        data[ROOT + "templates/community/other/template.json"] = data[COMMUNITY]
        data[ROOT + "assets/video/other.json"] = data[VIDEO]
        data[ROOT + "assets/video/sfx/catalogue.json"] = {"sounds": [{"name": "声效", "about": "不可扩展"}]}
        path = self.fixture(data)
        before = json.loads(self.preview(path).manifest)["items"]
        after = json.loads(self.preview(path, 2).manifest)["items"]
        changed = [new["title"] for old, new in zip(before, after, strict=True) if old != new]
        self.assertCountEqual(changed, ["Popost · 视频示例", "Popost · 社区模板"])
        self.assertCountEqual([row["visibility"] for row in after], ["shared"] * 3 + ["excluded"] * 3)
        self.assertNotIn("不可扩展", json.dumps(after, ensure_ascii=False))

    def test_template_rejects_optional_content_and_missing_chinese_copy(self) -> None:
        zh = {
            "name": "春天",
            "summary": "<b>unsafe</b>",
            "useWhen": "https://example.invalid",
            "output": "执行脚本",
        }
        entry = {"platform": "post", "id": "trip", "copy": {"zh": zh}, "categories": ["图片", "remote.js"]}
        path = self.fixture({COMMUNITY: {"templates": [entry]}})
        row = json.loads(self.preview(path, 2).manifest)["items"][0]
        self.assertEqual(
            row["payload"]["documents"]["社区模板"], [{"name": "春天", "platform": "post", "id": "trip"}]
        )
        path = self.fixture({COMMUNITY: {"templates": [{**entry, "copy": {"en": zh}}]}})
        with self.assertRaisesRegex(ValueError, "invalid_catalog_copy"):
            self.preview(path, 2)
