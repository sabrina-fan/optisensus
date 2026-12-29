"""MIG-009 public command checks with isolated synthetic releases."""

import hashlib
import importlib
import io
import json
import tempfile
import unittest
import zipfile
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

from tools.bundle_scan.reader import PINS

MODULE = "tools.original-data-migration.retained-index"


class RetainedTest(unittest.TestCase):
    def setUp(self) -> None:
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.path = self.root / "private.zip"

    def invoke(self, source: str, *args: str, status: int = 0) -> str:
        path = self.root if source == "samples" else self.path
        with redirect_stdout(io.StringIO()) as output:
            code = importlib.import_module(MODULE).main(["--source", source, "--archive", str(path), *args])
        self.assertEqual(code, status)
        self.assertNotIn(str(path), output.getvalue())
        return output.getvalue()

    def pin_fixture(self, source: str) -> None:
        sha = hashlib.sha256(self.path.read_bytes()).hexdigest()
        pins = patch.dict(PINS, {source: sha})
        pins.start()
        self.addCleanup(pins.stop)

    def test_release(self) -> None:
        nested = io.BytesIO()
        with zipfile.ZipFile(nested, "w") as child:
            child.writestr("remake-review.json", "never-print")
            child.writestr("remake-map.json", "{}")
        with zipfile.ZipFile(self.path, "w") as z:
            z.writestr("逐镜复刻工程/hidden.zip", nested.getvalue())
            z.writestr("data/popost-depth/demo-1.2.3.dist-info/LICENSE", "pending")
            z.writestr("data/popost-depth/token.json", "blocked")
            z.writestr("宠物复刻工程/private-photo.png", "isolate")
            z.writestr("深度捕捉/example.mp4", "media")
        # Damaged excluded payloads must never be decompressed or inspected.
        self.path.write_bytes(self.path.read_bytes().replace(b"blocked", b"damaged"))
        self.pin_fixture("ic")
        first = self.invoke("ic")
        for word in ("hidden", "private", "never-print", "token.json"):
            self.assertNotIn(word, first)
        report = json.loads(first)
        self.assertEqual(report["excluded"], {"credentials": 1})
        rows = report["items"]
        self.assertEqual(len(rows), 6)
        self.assertEqual(len({r["key"] for r in rows}), 6)
        by_kind = {r["kind"]: r for r in rows}
        review = by_kind["remake_review"]
        self.assertEqual(review["sha256"], hashlib.sha256(b"never-print").hexdigest())
        self.assertEqual(review["parent"], by_kind["remake_archive"]["key"])
        self.assertEqual(by_kind["dependency"]["version"], "1.2.3")
        self.assertIsNone(by_kind["pet"]["sha256"])
        self.assertTrue(all(r["license"] == "pending" for r in rows))
        self.assertEqual(self.invoke("ic", "--expect", report["digest"]), first)
        self.path.write_bytes(b"changed")
        self.assertEqual(json.loads(self.invoke("ic", status=1)), {"status": "rejected", "reason": "digest"})

    def test_model_snapshot_and_credential_counts(self) -> None:
        prefix = "data/models/sample/snapshots/" + "a" * 40 + "/"
        with zipfile.ZipFile(self.path, "w") as z:
            z.writestr(prefix + "tokenizer.json", "vocabulary")
            z.writestr(prefix + "access_token.json", "blocked")
            z.writestr(prefix + "weights.bin", b"x" * 2_000_000)
        self.pin_fixture("jm")
        report = json.loads(self.invoke("jm"))
        self.assertEqual(report["counts"], {"model": 2})
        self.assertEqual(report["excluded"], {"credentials": 1})
        self.assertTrue(all(r["version"] == "a" * 40 for r in report["items"]))
        self.assertIn(hashlib.sha256(b"x" * 2_000_000).hexdigest(), {r["sha256"] for r in report["items"]})

    def test_samples(self) -> None:
        for group in ("hypit-sample", "hypit-oneclip", "hypit-twotracks", "ic-analysis", "cy-pairing"):
            (self.root / group).mkdir()
        folder = self.root / "hypit-sample"
        (folder / "session.sqlite").write_text("excluded")
        project = folder / "hidden.svs"
        project.write_text("never-print")
        first = self.invoke("samples")
        self.assertNotIn("hidden", first)
        report = json.loads(first)
        self.assertEqual(report["excluded"], {"credentials": 1})
        self.assertEqual(report["groupTotals"]["hypit-sample"], 2)
        self.assertIsNone(report["items"][0]["sha256"])
        project.write_text("replacement")
        changed = self.invoke("samples", "--expect", report["digest"], status=1)
        self.assertEqual(json.loads(changed), {"status": "rejected", "reason": "changed"})
        self.assertEqual(json.loads(self.invoke("samples"))["items"][0]["key"], report["items"][0]["key"])
        (folder / "escape").symlink_to(project)
        self.assertEqual(json.loads(self.invoke("samples", status=1))["reason"], "file_type")

    def test_invalid_member_and_integrity(self) -> None:
        for name in ("../escape", "深度捕捉/example.mp4"):
            with zipfile.ZipFile(self.path, "w") as z:
                z.writestr(name, "original")
            self.path.write_bytes(self.path.read_bytes().replace(b"original", b"modified"))
            self.pin_fixture("ic")
            report = json.loads(self.invoke("ic", status=1))
            self.assertNotIn("items", report)
            self.assertEqual(report["reason"], "path" if name.startswith("..") else "integrity")
