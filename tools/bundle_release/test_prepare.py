"""Exercise the operator boundary with small synthetic archives."""

import hashlib
import json
import tempfile
import unittest
import zipfile
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

from tools.bundle_release import Item, Media, prepare
from tools.bundle_scan import scan


class PrepareTest(unittest.TestCase):
    def setUp(self) -> None:
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.output = Path(temp.name) / "private"
        path = Path(temp.name) / "provided.zip"
        with zipfile.ZipFile(path, "w") as data:
            data.writestr("case.json", b'{"nodes":[]}')
            data.writestr("icon.png", b"\x89PNG\r\n\x1a\nsynthetic")
            data.writestr("private-photo.png", b"\x89PNG\r\n\x1a\nprivate")
            data.writestr(".env", b"synthetic")
            data.writestr("other.png", b"\x89PNG\r\n\x1a\nsynthetic")
        contexts = ExitStack()
        self.addCleanup(contexts.close)
        contexts.enter_context(
            patch.dict("tools.bundle_scan.reader.PINS", {"ic": hashlib.sha256(path.read_bytes()).hexdigest()})
        )
        self.bundle = contexts.enter_context(scan("ic", path))
        self.case, self.icon, self.personal, self.excluded, self.same = self.bundle.members

    def test_stable_content_distinct_references(self) -> None:
        entry = Item(
            "board",
            "canvas",
            "合成画布",
            {"nodes": []},
            sources=(self.case,),
            media=(Media("one", self.icon, "image/png"), Media("two", self.same, "image/png")),
        )
        digest = prepare(self.bundle, [entry], self.output, version=1)
        self.assertEqual(prepare(self.bundle, [entry], self.output, version=1), digest)
        self.assertEqual(len(list((self.output / "objects").iterdir())), 1)
        data = (self.output / "manifests" / (digest + ".json")).read_bytes()
        self.assertEqual(hashlib.sha256(data).hexdigest(), digest)
        row = json.loads(data)["items"][0]
        self.assertEqual(row["visibility"], "shared")
        self.assertEqual(len(row["sources"]), 3)
        self.assertEqual(len(row["media"]), 2)
        self.assertNotIn(b"case.json", data)
        (self.output / "objects" / self.icon.sha256).write_bytes(b"corrupt")
        with self.assertRaises(ValueError):
            prepare(self.bundle, [entry], self.output, version=2)
        self.assertEqual(len(list((self.output / "manifests").iterdir())), 1)

    def test_never_materialize_blocked_or_unbound(self) -> None:
        items = [
            Item(
                "private",
                "avatar",
                "私用标题",
                {"data": "私用正文"},
                visibility="personal",
                media=(Media("portrait", self.personal, "image/png"),),
            ),
            Item(
                "mixed",
                "example",
                "混合",
                {},
                sources=(self.case,),
                media=(Media("portrait", self.personal, "image/png"),),
            ),
            Item("excluded", "example", "排除", {}, sources=(self.excluded,)),
            Item(
                "sensitive", "example", "字段", {"nested": {"password": "fake-value"}}, sources=(self.case,)
            ),
            Item(
                "guide",
                "example",
                "待审",
                {"note": "私用正文"},
                visibility="hold",
                reason="rights",
                sources=(self.case,),
            ),
        ]
        digest = prepare(self.bundle, items, self.output, version=1)
        data = (self.output / "manifests" / (digest + ".json")).read_text()
        self.assertEqual(
            [row["visibility"] for row in json.loads(data)["items"]],
            ["hold", "hold", "excluded", "excluded", "hold"],
        )
        self.assertNotIn("私用正文", data)
        self.assertNotIn("fake-value", data)
        self.assertEqual(list((self.output / "objects").iterdir()), [])

    def test_rejects_ambiguous_keys_and_redirects(self) -> None:
        item = Item("abc", "example", "例", {}, sources=(self.case,))
        with self.assertRaises(ValueError):
            prepare(self.bundle, [item, item], self.output, version=1)
        peer = self.output.parent / "unchecked"
        peer.mkdir()
        link = self.output.parent / "symlink"
        link.symlink_to(peer)
        with self.assertRaises(ValueError):
            prepare(self.bundle, [item], link, version=1)
        self.assertEqual(list(peer.iterdir()), [])


def _publish_fixture(folder: Path, image: bytes) -> str:
    """Cross-language fixture for the HTTP integration suite. Always generates its own archive."""
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "synthetic.zip"
        with zipfile.ZipFile(path, "w") as data:
            data.writestr("case.json", b'{"nodes":[]}')
            data.writestr("image.png", image)
            data.writestr("private-photo.png", image)
            data.writestr(".env", b"synthetic")
        pin = hashlib.sha256(path.read_bytes()).hexdigest()
        with patch.dict("tools.bundle_scan.reader.PINS", {"ic": pin}), scan("ic", path) as bundle:
            case, icon, private, excluded = bundle.members
            cases = [
                Item(
                    "first-case",
                    "canvas",
                    "案例一",
                    {"nodes": []},
                    (case,),
                    (Media("cover", icon, "image/png"),),
                ),
                Item("second-case", "prompt", "案例二", {"prompt": "蓝天"}, (case,)),
                Item("portrait", "avatar", "示意", {}, (private,), visibility="personal"),
                Item("excluded", "record", "排除", {}, (excluded,)),
            ]
            return prepare(bundle, cases, folder, version=6)


if __name__ == "__main__":
    import sys

    print(_publish_fixture(Path(sys.argv[1]), sys.stdin.buffer.read()))
