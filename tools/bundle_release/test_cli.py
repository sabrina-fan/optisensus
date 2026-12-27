"""Public operator flow. Only the content adapter is substituted with synthetic rows."""

import hashlib
import json
import tempfile
import unittest
import zipfile
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

from tools.bundle_release import Item, Media
from tools.bundle_release.__main__ import main
from tools.bundle_scan import Bundle


def synthetic_items(bundle: Bundle) -> list[Item]:
    public, image, personal, session = bundle.members
    return [
        Item(
            "demo",
            "canvas",
            "示例",
            {"prompt": "合成文本"},
            sources=(public,),
            media=(Media("cover", image, "image/png"), Media("poster", image, "image/png")),
        ),
        Item("private", "portrait", "私用", {}, (personal,), visibility="personal"),
        Item("mixed", "draft", "混合", {}, (public, personal)),
        Item("sensitive", "draft", "未发布", {}, (session,)),
    ]


class CliTest(unittest.TestCase):
    def setUp(self) -> None:
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        folder = Path(temp.name)
        self.path = folder / "unlisted.zip"
        self.report = folder / "inventory.json"
        self.staged = folder / "staged.json"
        self.root = folder / "private"
        with zipfile.ZipFile(self.path, "w") as out:
            out.writestr("draft.json", "{}")
            out.writestr("cover.png", b"\x89PNG\r\n\x1a\nsample")
            out.writestr("private-photo.png", b"\x89PNG\r\n\x1a\npersonal")
            out.writestr(".env", b"synthetic")
        pin = hashlib.sha256(self.path.read_bytes()).hexdigest()
        contexts = ExitStack()
        self.addCleanup(contexts.close)
        contexts.enter_context(patch.dict("tools.bundle_scan.reader.PINS", {"ic": pin}))
        contexts.enter_context(patch("tools.bundle_release.__main__.items", synthetic_items))
        self.args = ["--source", "ic", "--archive", str(self.path), "--version", "1"]

    def run_cli(self, report: Path, *extra: str) -> int:
        return main([*self.args, "--report", str(report), *extra])

    def test_preview_then_stage_matches_fingerprint_without_publication(self) -> None:
        self.assertEqual(self.run_cli(self.report), 0)
        self.assertEqual(self.report.stat().st_mode & 0o077, 0)
        self.assertEqual(set(self.path.parent.iterdir()), {self.path, self.report})
        raw = self.report.read_text()
        for sensitive in ("合成文本", "私用", "portrait", "draft.json", "private-photo", "unlisted.zip"):
            self.assertNotIn(sensitive, raw)
        result = json.loads(raw)
        self.assertEqual(result["status"], "preview")
        self.assertEqual(result["counts"], {"shared": 1, "personal": 0, "hold": 2, "excluded": 1})
        self.assertEqual(result["media"], {"references": 2, "unique": 1, "bytes": 14})
        self.assertEqual(len(result["items"]), 4)
        self.assertEqual(result["items"][1]["reason"], "unbound")
        self.assertEqual(result["items"][2]["reason"], "mixed")
        stage = ["--stage", str(self.root), "--expect", result["release"]]
        self.assertEqual(self.run_cli(self.staged, *stage), 0)
        self.assertEqual(json.loads(self.staged.read_bytes()), result | {"status": "staged"})
        data = (self.root / "manifests" / (result["release"] + ".json")).read_bytes()
        self.assertEqual(hashlib.sha256(data).hexdigest(), result["release"])
        self.assertEqual(len(list((self.root / "objects").iterdir())), 1)
        self.assertEqual(self.run_cli(self.report.with_suffix(".repeat"), *stage), 0)
        self.assertEqual(len(list((self.root / "manifests").iterdir())), 1)

    def test_mismatch_and_occupied_report_never_stage(self) -> None:
        self.assertEqual(self.run_cli(self.report, "--target-user-id", "qa-only"), 0)
        raw = self.report.read_text()
        self.assertNotIn("qa-only", raw)
        summary = json.loads(raw)
        self.assertEqual(summary["counts"]["personal"], 1)
        stage = ["--stage", str(self.root), "--expect", summary["release"]]
        self.assertNotEqual(self.run_cli(self.staged, *stage), 0)
        self.assertEqual(json.loads(self.staged.read_text())["reason"], "release_changed")
        self.assertNotEqual(self.run_cli(self.report, *stage, "--target-user-id", "qa-only"), 0)
        self.assertEqual(self.report.read_text(), raw)
        self.assertFalse(self.root.exists())

    def test_stage_keeps_materials_out_of_repositories_and_public_paths(self) -> None:
        self.assertEqual(self.run_cli(self.report), 0)
        release = json.loads(self.report.read_bytes())["release"]
        repo = self.root / "repo"
        (repo / ".git").mkdir(parents=True)
        link = self.root / "linked"
        link.symlink_to(repo)
        for i, base in enumerate([repo, link, self.root / "public", self.root / "wwwroot"]):
            dest = base / "private"
            with self.subTest(index=i):
                output = self.staged.with_suffix(f".{i}")
                self.assertNotEqual(self.run_cli(output, "--stage", str(dest), "--expect", release), 0)
                self.assertFalse(dest.exists())

    def test_sensitive_media_key_cannot_enter_manifest(self) -> None:
        def unsafe(bundle: Bundle) -> list[Item]:
            image = Media("secret-key", bundle.members[1], "image/png")
            return [Item("demo", "canvas", "示例", {}, media=(image,))]

        with patch("tools.bundle_release.__main__.items", unsafe):
            self.assertNotEqual(self.run_cli(self.report), 0)
        self.assertNotIn("secret-key", self.report.read_text())
        self.assertFalse(self.root.exists())

    def test_bad_archive_and_adapter_rejection_are_redacted(self) -> None:
        with patch("tools.bundle_release.__main__.items", side_effect=ValueError("sample-private-path")):
            self.assertNotEqual(self.run_cli(self.report), 0)
        self.assertNotIn("sample-private-path", self.report.read_text())
        self.path.write_bytes(b"changed")
        self.assertNotEqual(self.run_cli(self.staged), 0)
        self.assertEqual(json.loads(self.staged.read_text()), {"status": "rejected", "reason": "digest"})
        self.assertFalse(self.root.exists())


class SourceRoutingTest(unittest.TestCase):
    def test_cli_stages_only_reviewed_contents_for_each_source(self) -> None:
        from tools.bundle_release.test_ic import archive

        project: dict[str, object] = {"title": "合成", "nodes": [], "connections": []}
        package: dict[str, object] = {
            "app": "infinite-canvas",
            "version": 3,
            "projects": [{"project": project, "files": []}],
        }
        cameras = "即梦自动生成工作台/app/style_assets/"
        inputs = {
            "ic": ({"board.zip": archive({"projects.json": json.dumps(package)})}, "ic-canvas", "shared"),
            "tutorial": ({"guide.txt": "合成练习"}, "ic-lesson", "shared"),
            "jm": ({cameras + "camera-selfie.svg": "<svg><rect/></svg>"}, "jm-camera", "shared"),
            "cy": ({"CY-Studio/app/book_sound_assets/cat-walk.mp3": b"ID3clip"}, "cy-sound", "hold"),
        }
        for source, (entries, kind, visibility) in inputs.items():
            with self.subTest(source=source), tempfile.TemporaryDirectory() as temp:
                folder = Path(temp)
                file = folder / "provided.zip"
                file.write_bytes(archive(entries))
                digest = hashlib.sha256(file.read_bytes()).hexdigest()
                args = ["--source", source, "--archive", str(file), "--version", "1"]
                report = folder / "preview"
                dest = folder / "private"
                with patch.dict("tools.bundle_scan.reader.PINS", {source: digest}):
                    self.assertEqual(main([*args, "--report", str(report)]), 0)
                    token = json.loads(report.read_bytes())["release"]
                    stage = ["--stage", str(dest), "--expect", token, "--report", str(folder / "final")]
                    self.assertEqual(main([*args, *stage]), 0)
                data = json.loads((dest / "manifests" / (token + ".json")).read_bytes())
                self.assertEqual(data["source"], source)
                self.assertEqual(data["sourceSha256"], digest)
                self.assertEqual([(x["kind"], x["visibility"]) for x in data["items"]], [(kind, visibility)])
                if visibility == "hold":
                    self.assertEqual(list((dest / "objects").iterdir()), [])
