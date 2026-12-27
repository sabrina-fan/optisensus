from __future__ import annotations

import hashlib
import io
import json
import zipfile
from collections.abc import Mapping
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, TypedDict
from unittest import TestCase
from unittest.mock import patch

from tools.bundle_release import prepare
from tools.bundle_release.ic import items
from tools.bundle_scan import scan


def archive(entries: Mapping[str, str | bytes]) -> bytes:
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as z:
        for key, value in entries.items():
            z.writestr(key, value)
    return data.getvalue()


def release(tmp_path: Path, entries: Mapping[str, str | bytes], source: str = "ic") -> list[dict[str, Any]]:
    path = tmp_path / "fixture.zip"
    path.write_bytes(archive(entries))
    with (
        patch.dict("tools.bundle_scan.reader.PINS", {source: hashlib.sha256(path.read_bytes()).hexdigest()}),
        scan(source, path) as bundle,
    ):
        folder = tmp_path / "out"
        token = prepare(bundle, items(bundle), folder, version=1)
        if token != prepare(bundle, items(bundle), folder, version=1):
            raise AssertionError("non-idempotent")
        return json.loads((folder / "manifests" / (token + ".json")).read_bytes())["items"]


class CanvasEntry(TypedDict):
    project: dict[str, object]
    files: list[dict[str, str | int]]


class CanvasArchive(TypedDict):
    app: str
    version: int
    projects: list[CanvasEntry]


class IcTest(TestCase):
    def temporary_path(self) -> Path:
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        return Path(directory.name)

    def test_nested_exact_references_and_groups(self) -> None:
        tmp_path = self.temporary_path()
        photo = b"\xff\xd8\xffsynthetic"

        def entry(path: str) -> CanvasEntry:
            return {
                "project": {
                    "title": "练习",
                    "nodes": [
                        {"id": "g", "type": "group"},
                        {
                            "id": "n",
                            "type": "image",
                            "metadata": {"groupId": "g", "storageKey": "a", "prompt": "合成"},
                        },
                    ],
                    "connections": [],
                },
                "files": [{"storageKey": "a", "path": path, "bytes": len(photo), "mimeType": "image/jpeg"}],
            }

        doc: CanvasArchive = {
            "app": "infinite-canvas",
            "version": 3,
            "projects": [entry(n + "/a.jpg") for n in ("first", "other", "missing", "private")],
        }
        rows = release(
            tmp_path,
            {
                "board.zip": archive(
                    {
                        "projects.json": json.dumps(doc),
                        "first/a.jpg": photo,
                        "other/a.jpg": photo,
                        "private/a.jpg": photo,
                    }
                )
            },
            "tutorial",
        )
        boards = [r for r in rows if r["kind"] == "ic-canvas"]
        self.assertEqual([r["visibility"] for r in boards], ["shared", "shared", "hold", "hold"])
        self.assertEqual(boards[2]["reason"], "missing_media")
        self.assertEqual(len(list((tmp_path / "out/objects").iterdir())), 1)
        a, b = boards[:2]
        self.assertNotEqual(a["sources"], b["sources"])
        self.assertEqual(a["payload"]["project"]["nodes"], doc["projects"][0]["project"]["nodes"])
        self.assertNotEqual(a["payload"]["project"]["id"], b["payload"]["project"]["id"])
        self.assertNotIn("createdAt", a["payload"]["project"])
        self.assertEqual(a["payload"]["timeSource"], "copy")

    def test_business_relationships_and_static_content(self) -> None:
        tmp_path = self.temporary_path()
        base = "InfiniteCanvas/视频工程与画布/"
        pet = base + "02 宠物复刻工程/样例/"
        video = b"\0\0\0\x18ftypisom"
        entries = {
            pet + "生成工程.json": json.dumps(
                {"images": ["参考图/ref-1.jpg"], "videos": ["动捕.mp4"], "prompt": "合成"}
            ),
            pet + "参考图/ref-1.jpg": b"\xff\xd8\xffsynthetic",
            pet + "锚点.json": "[[1,2]]",
            pet + "帧映射.json": '{"anchors":[[1,2]],"source_frames":[1]}',
            pet + "提示词.txt": "合成",
            base + "05 Popost 创作工程/演示-可编辑工程.zip": archive(
                {
                    "canvas.json": "{}",
                    "social-studio-project.json": '{"pages":[{"htmlPath":"pages/a.html"}]}',
                    "pages/a.html": "<script>doNotRun()</script>",
                }
            ),
            base + "05 Popost 创作工程/演示-p1.png": b"\x89PNG\r\n\x1a\nsynthetic",
            "InfiniteCanvas/web/public/hypit/unknown.mp4": video,
        }
        for name in ("原片", "对比", "动捕", "成片"):
            entries[pet + name + ".mp4"] = video
        rows = release(tmp_path, entries)
        cases = {r["kind"]: r for r in rows if r["visibility"] == "shared"}
        self.assertEqual(cases["ic-pet"]["payload"]["documents"]["帧映射.json"]["anchors"], [[1, 2]])
        self.assertEqual(len(cases["ic-pet"]["media"]), 5)
        self.assertEqual(len(cases["ic-pages"]["media"]), 1)
        self.assertNotIn("doNotRun", json.dumps(rows))
        self.assertTrue(any(r["reason"] == "static_only" for r in rows))
        self.assertTrue(all(r["kind"] != "ic-hypit" for r in cases.values()))

    def test_script_links_and_timezone(self) -> None:
        tmp_path = self.temporary_path()
        base = "InfiniteCanvas/data/script-video/"
        video = b"\0\0\0\x18ftypisom"
        project = {
            "id": "shorts-pets-four",
            "title": "合成",
            "createdAt": "2026-01-01T08:00:00+08:00",
            "updatedAt": "2026-01-01T08:00:00+08:00",
            "nodes": [
                {
                    "id": "video",
                    "type": "video",
                    "metadata": {"prompt": "镜头", "size": "9:16", "seconds": "12", "storageKey": "v:1"},
                },
                {"id": "raw", "type": "text", "metadata": {"content": "原文"}},
                {"id": "shot", "type": "text", "metadata": {"content": "镜头"}},
            ],
            "connections": [
                {"fromNodeId": "shot", "toNodeId": "video"},
                {"fromNodeId": "raw", "toNodeId": "shot"},
            ],
        }
        doc = {
            "project": project,
            "files": [{"storageKey": "v:1", "path": "01.mp4", "mimeType": "video/mp4", "bytes": len(video)}],
        }
        data = release(
            tmp_path,
            {
                base + "project.json": json.dumps(doc),
                base + "01.mp4": video,
                base + "cover.webp": b"RIFFxxxxWEBP",
            },
        )[0]["payload"]
        self.assertEqual(
            data["scripts"],
            [{"text": "原文", "prompt": "镜头", "ratio": "9:16", "seconds": 12, "video": "v:1"}],
        )
        self.assertEqual(data["project"]["createdAt"], "2026-01-01T00:00:00.000Z")
        self.assertEqual(data["originalTimes"]["createdAt"], project["createdAt"])

    def test_reviewed_index_projects_metadata_only(self) -> None:
        tmp_path = self.temporary_path()
        prefix = "InfiniteCanvas/desktop/popost/node_modules/popost/assets/video/examples/"
        catalog = {
            "entries": [
                {
                    "name": "片头",
                    "file": "scene.html",
                    "seconds": 3,
                    "about": "仅展示",
                    "url": "https://example.invalid",
                }
            ]
        }
        rows = release(
            tmp_path,
            {
                prefix + "catalogue.json": json.dumps(catalog),
                prefix + "scene.html": "<script>doNotRun()</script>",
                prefix + "other.json": json.dumps(catalog),
            },
        )
        shared = [r for r in rows if r["visibility"] == "shared"]
        self.assertEqual(len(shared), 1)
        self.assertIn("片头", json.dumps(shared, ensure_ascii=False))
        self.assertNotIn("example.invalid", json.dumps(rows))
        self.assertNotIn("doNotRun", json.dumps(rows))

    def test_only_readable_lesson_text(self) -> None:
        path = self.temporary_path()
        html = '<style>styleHidden</style><h1>合成跟练</h1><script>ignored()</script><img src="https://example.invalid">'
        rows = release(path, {"00-先看这里.html": html, "unknown.html": html}, "tutorial")
        self.assertEqual([r["visibility"] for r in rows], ["shared", "excluded"])
        self.assertIn("合成跟练", json.dumps(rows, ensure_ascii=False))
        self.assertNotIn("ignored", json.dumps(rows))
        self.assertNotIn("example.invalid", json.dumps(rows))

    def test_remake_rejects_wrong_export(self) -> None:
        path = self.temporary_path()
        folder = "InfiniteCanvas/视频工程与画布/04 逐镜复刻工程/"
        doc = {
            "canvas.json": '{"referenceHash":"ref","scenes":[{}]}',
            "remake-map.json": '{"hash":"ref","shots":[{}]}',
            "remake-review.json": '{"fileHash":"different"}',
            "video.json": '{"materials":[]}',
        }
        video = b"\0\0\0\x18ftypisom"
        rows = release(
            path,
            {
                folder + "夏夜-Codex工程.zip": archive(doc),
                folder + "夏夜-Codex复刻.mp4": video,
                folder + "雨夜-原片.mp4": video,
            },
        )
        self.assertEqual(rows[0]["reason"], "export_digest")
        self.assertEqual(rows[0]["visibility"], "hold")

    def test_exact_board_links_with_repeated_bytes(self) -> None:
        path = self.temporary_path()
        folder = "InfiniteCanvas/视频工程与画布/"
        file = b"\0\0\0\x18ftypisom"
        entries = [
            {"storageKey": "video:" + str(i), "path": f"{i}.mp4", "bytes": len(file), "mimeType": "video/mp4"}
            for i in range(2)
        ]
        nodes = [
            {"id": str(i), "type": "video", "metadata": {"storageKey": f["storageKey"]}}
            for i, f in enumerate(entries)
        ]
        doc = {
            "app": "infinite-canvas",
            "version": 3,
            "projects": [
                {"project": {"title": "合成深度", "nodes": nodes, "connections": []}, "files": entries}
            ],
        }
        rows = release(
            path,
            {
                folder + "演示.zip": archive(
                    {"projects.json": json.dumps(doc), "0.mp4": file, "1.mp4": file}
                ),
                folder + "03 深度捕捉/合成/原片.mp4": file,
                folder + "03 深度捕捉/合成/深度.mp4": file,
            },
        )
        self.assertEqual(rows[1]["payload"]["canvasKey"], rows[0]["key"])

    def test_kit_names_are_not_programs(self) -> None:
        folder = "InfiniteCanvas/runtime/hypit/node_modules/@hypit/seedance-kits/kits/"
        path = self.temporary_path()
        rows = release(path, {folder + "broll-v1.svs": "doNotRun()", folder + "unknown.svs": "unknown()"})
        shared = [r for r in rows if r["visibility"] == "shared"]
        self.assertEqual(len(shared), 1)
        self.assertEqual(shared[0]["payload"]["documents"]["套件"], ["broll-v1"])
        self.assertNotIn("doNotRun", json.dumps(rows))

    def test_builtin_template_index_requires_explicit_license(self) -> None:
        folder = "InfiniteCanvas/desktop/popost/node_modules/popost/templates/generic/"
        path = self.temporary_path()
        meta = {"id": "a", "title": "合成场景", "license": "internal-original", "html": "scene.html"}
        rows = release(
            path,
            {
                folder + "a/template.json": json.dumps(meta),
                folder + "b/template.json": json.dumps({**meta, "license": "undecided"}),
                folder + "a/scene.html": "<script>doNotRun()</script>",
            },
        )
        shared = [r for r in rows if r["visibility"] == "shared"]
        self.assertEqual(len(shared), 1)
        self.assertEqual(len(shared[0]["sources"]), 1)
        self.assertNotIn("doNotRun", json.dumps(rows))
