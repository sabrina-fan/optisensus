"""Public behavior of the offline scanner. No archive fixtures on disk outside a test directory."""

from __future__ import annotations

import hashlib
import io
import json
import os
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from tools.bundle_scan import ScanError, scan
from tools.bundle_scan.__main__ import main


def archive(*entries: tuple[str | zipfile.ZipInfo, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as writer:
        for name, body in entries:
            writer.writestr(name, body)
    return buf.getvalue()


class BundleTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "synthetic-private.zip"
        self.report = self.path.with_suffix(".json")
        self.argv = ["--source", "ic", "--archive", str(self.path), "--report", str(self.report)]

    def pin(self, payload: bytes, source: str = "ic") -> None:
        self.path.write_bytes(payload)
        pin = patch.dict("tools.bundle_scan.reader.PINS", {source: hashlib.sha256(payload).hexdigest()})
        pin.start()
        self.addCleanup(pin.stop)

    def test_digest_before_parsing_and_redacted_failure(self) -> None:
        self.path.write_bytes(b"not a release")
        self.assertNotEqual(main(self.argv), 0)
        self.assertEqual(json.loads(self.report.read_bytes()), {"status": "rejected", "reason": "digest"})

    def test_exact_nested_read_and_report(self) -> None:
        raw = "合成原文".encode()
        nested = archive(("x/detail.txt", raw), ("y/detail.txt", b"other"))
        self.pin(archive(("user/task-11/detail.txt", raw), ("projects/a.zip", nested)))
        with scan("ic", self.path) as bundle:
            name = ("projects/a.zip", "x/detail.txt")
            self.assertEqual(bundle.read(name, max_bytes=len(raw)), raw)
            for wrong in [("detail.txt",), ("projects/a.zip", "X/detail.txt"), ("x/detail.txt",)]:
                with self.assertRaises(ScanError):
                    bundle.read(wrong)
            with self.assertRaises(ScanError):
                bundle.read(name, max_bytes=len(raw) - 1)
            self.assertEqual(len(bundle.members), 4)
            self.assertEqual(bundle.members[0].category, "shared")
        self.assertEqual(main(self.argv), 0)
        result = json.loads(self.report.read_bytes())
        self.assertEqual(result["stats"]["outer"], 2)
        self.assertEqual(result["stats"]["nested"], 2)
        self.assertEqual(result["stats"]["duplicates"], 1)
        items = result["items"]
        self.assertEqual(items[2]["parent"], items[1]["id"])
        self.assertEqual(items[2]["duplicate_of"], items[0]["id"])
        for text in ["合成原文", "detail", "synthetic-private", "projects/a", "task-11"]:
            self.assertNotIn(text, str(result))
        self.assertEqual({p.name for p in self.path.parent.iterdir()}, {self.path.name, self.report.name})

    def test_control_description_does_not_hide_an_entire_style_catalog(self) -> None:
        catalog = "CY-Studio/skills/talking-head-shotcraft/assets/style-library/catalog.json"
        note = "Sign up with an email field, password field, and submit button."
        safe = json.dumps({"entries": [{"note": note}]}).encode()
        self.pin(archive((catalog, safe)), "cy")
        with scan("cy", self.path) as bundle:
            self.assertEqual(bundle.members[0].category, "review")
            self.assertEqual(bundle.members[0].reasons, ("cy_style",))
            self.assertEqual(bundle.read((catalog,)), safe)
        for extra in (
            {"password": "synthetic"},
            {"password field": "synthetic"},
            {"note": note + " password=synthetic"},
            {"note": "Password field: synthetic"},
            {"note": "password synthetic"},
            {"auth": {"session_token": "synthetic"}},
        ):
            unsafe = json.dumps({"entries": [{"note": note}, extra]}).encode()
            self.pin(archive((catalog, unsafe)), "cy")
            with self.subTest(extra=extra), scan("cy", self.path) as bundle:
                self.assertEqual(bundle.members[0].category, "excluded")
                with self.assertRaises(ScanError):
                    bundle.read((catalog,))

    def test_change_even_same_size_and_replacement(self) -> None:
        data = archive(("x.txt", b"yes"))
        self.pin(data)
        with scan("ic", self.path) as bundle:
            new = self.path.with_suffix(".new")
            new.write_bytes(data)
            os.replace(new, self.path)
            with self.assertRaises(ScanError):
                bundle.read(("x.txt",))
        with scan("ic", self.path) as bundle:
            self.path.write_bytes(archive(("x.txt", b"bad")))
            with self.assertRaises(ScanError):
                bundle.read(("x.txt",))

    def reject(self, data: bytes, code: str) -> None:
        self.pin(data)
        with self.assertRaisesRegex(ScanError, "^" + code + "$"), scan("ic", self.path):
            self.fail("unsafe archive opened")

    def test_path_identity(self) -> None:
        for name in [
            "../a",
            "/a",
            "C:/a",
            "a//b",
            "a/./b",
            "a\\b",
            "x:y",
            "x/CON.txt",
            "x/trailing. ",
            "a/．．/b",
            "a／b",
            "a/\u202efile",
        ]:
            with self.subTest(name=name):
                self.reject(archive((name, b"")), "path")
        for first, second in [
            ("A", "a"),
            ("a/é", "a/e\u0301"),
            ("one", "one/x"),
            ("f/x", "f"),
            ("a/b", "A/c"),
            ("folder/", "FOLDER/"),
        ]:
            self.reject(archive((first, b""), (second, b"")), "collision")
        self.reject(archive(("x!y", b"")).replace(b"x!y", b"x\0y"), "path")

    def test_zip_guards(self) -> None:
        import struct

        for mode in (0o120777, 0o010644, 0o060644):
            info = zipfile.ZipInfo("ref")
            info.external_attr = mode << 16
            self.reject(archive((info, b"ref")), "file_type")
        self.reject(archive(("a.txt", b"0" * 200000)), "ratio")
        self.reject(archive(("x/", b"payload")), "directory_data")
        self.reject(archive(("a.zip", archive(("b.zip", archive(("c.zip", archive(("z", b"")))))))), "depth")
        raw = archive(("name", b"12345"))
        central = raw.index(b"PK\x01\x02")
        altered = bytearray(raw)
        altered[6] = altered[central + 8] = 1
        self.reject(bytes(altered), "encrypted")
        altered = bytearray(raw)
        altered[30] = 65
        self.reject(bytes(altered), "local_name")
        altered = bytearray(raw)
        for at in (22, central + 24):
            struct.pack_into("<I", altered, at, 1)
        self.reject(bytes(altered), "expanded_size")
        altered = bytearray(raw)
        altered[14] ^= 1
        altered[central + 16] ^= 1
        self.reject(bytes(altered), "integrity")
        self.reject(archive(("outer.zip", archive(("../x", b"")))), "path")
        self.reject(archive(("disguised.txt", archive(("x", b"")))), "hidden_archive")

    def test_limits_cross_archive_boundaries(self) -> None:
        inner = archive(("x", b"abc"), ("y", b"xyz"))
        data = archive(("x.zip", inner), ("z", b"1"))
        for key, limit, code in [
            ("MAX_TOTAL", len(inner) + 6, "total_size"),
            ("MAX_ENTRIES", 3, "entries"),
            ("MAX_CONTAINER", len(inner) - 1, "container_size"),
            ("MAX_MEMBER", 5, "member_size"),
        ]:
            with patch("tools.bundle_scan.guard." + key, limit):
                self.reject(data, code)

    def test_safety_categories(self) -> None:
        cases = [
            ("user/alice/tasks/11.json", b'{"author":"a","prompt":"ordinary"}', "shared"),
            ("private/portrait.png", b"image", "personal"),
            ("my/voiceprint.wav", b"audio", "personal"),
            ("mixed.json", '{"prompt":"私人肖像"}'.encode(), "personal"),
            ("key.json", rb'{"api\u004bey":"x"}', "excluded"),
            ("logins.txt", b"Cookie: sid=synthetic", "excluded"),
            ("config.json", b'{"note":"Bearer abcdefghijklmnop"}', "excluded"),
            ("parts.md", hashlib.shake_256(b"seed").hexdigest(65534).encode() + b" api_key=abc", "excluded"),
            ("wide.txt", "password=sample".encode("utf-16"), "excluded"),
            ("notes.txt", b"see /Users/synthetic/Documents/a", "review"),
            ("where.json", rb'{"path":"C:\\Users\\example\\draft"}', "review"),
            ("empty.json", b"{", "review"),
            ("run.sh", b"exit 0", "excluded"),
            ("runtime/packages/thing.whl", b"program", "excluded"),
            ("runtime/payload.gz", b"program", "excluded"),
            ("node_modules/popost/templates/community/box/data.json", b"{}", "review"),
            ("runtime/hypit/node_modules/@hypit/seedance-kits/kits/item.json", b"{}", "review"),
            ("node_modules/other/test.txt", b"abc", "excluded"),
            ("logs/log.txt", b"abc", "excluded"),
            ("data/models/a.onnx", b"abc", "excluded"),
            ("tutorial.html", b"<script>throw 1</script>", "review"),
        ]
        self.pin(archive(*[(name, value) for name, value, _ in cases]))
        with scan("ic", self.path) as bundle:
            for m, (name, _, expected) in zip(bundle.members, cases, strict=True):
                with self.subTest(name=name):
                    self.assertEqual(m.category, expected)
            self.assertNotIn("synthetic", str(bundle.report()))
            with self.assertRaises(ScanError):
                bundle.read(("key.json",))

    def test_business_exceptions(self) -> None:
        for source, good, bad, reason in [
            ("cy", "book_sound_assets/library/a.wav", "runtime/beep.wav", "cy_sound"),
            ("jm", "style_assets/icon.svg", "runtime/browser-packages/a.svg", "jm_icon"),
        ]:
            self.pin(archive((good, b"abc"), (bad, b"abc")), source)
            with scan(source, self.path) as bundle:
                business, dependency = bundle.members
                self.assertIn(reason, business.reasons)
                self.assertEqual(dependency.category, "excluded")
                self.assertEqual(dependency.duplicate_of, business.id)

    def test_no_clobber(self) -> None:
        self.pin(archive(("one", b"text")))
        self.report.symlink_to(self.path)
        old = self.path.read_bytes()
        self.assertEqual(main(self.argv), 2)
        self.assertEqual(self.path.read_bytes(), old)

    def test_matching_zip64_trailer_only(self) -> None:
        import struct

        raw = archive(("a.txt", b"text"))
        end = raw[-22:]
        length, offset = struct.unpack_from("<II", end, 12)
        extra = struct.pack(
            "<4sQHHIIQQQQ4sIQI",
            b"PK\x06\x06",
            44,
            45,
            45,
            0,
            0,
            1,
            1,
            length,
            offset,
            b"PK\x06\x07",
            0,
            len(raw) - 22,
            1,
        )
        self.pin(raw[:-22] + extra + end)
        with scan("ic", self.path) as bundle:
            self.assertEqual(bundle.read(("a.txt",)), b"text")
        invalid = bytearray(extra)
        invalid[32] = 2
        self.reject(raw[:-22] + invalid + end, "directory")

    def test_excluded_container_and_inherited_privacy(self) -> None:
        inner = archive(("project.txt", b"text"))
        self.pin(
            archive(("data/models/x.pth", inner), ("private/portrait.zip", inner), ("logs/other.zip", inner))
        )
        with scan("ic", self.path) as bundle:
            self.assertEqual(
                [m.category for m in bundle.members],
                ["excluded", "personal", "personal", "excluded", "excluded"],
            )
            self.assertNotIn("model", bundle.members[1].reasons)
            with self.assertRaises(ScanError):
                bundle.read(("logs/other.zip", "project.txt"))

    def test_ordinary_urls_and_sensitive_values(self) -> None:
        self.pin(
            archive(
                ("user/data/history.json", b'{"prompt":"https://example.test/data/x","author":"A"}'),
                ("plain.txt", b"access_token: placeholder"),
                ("escaped.json", rb'{"ke\u0079":"normal","list":["\u0042earer abcdefghijklmnop"]}'),
                ("local.json", rb'{"prompt":"inspect /home/local/secret-note"}'),
                ("key.json", rb'{"api\u004bey":"redacted"}'),
            )
        )
        with scan("ic", self.path) as bundle:
            a, b, c, d, e = bundle.members
            self.assertEqual(a.category, "shared")
            self.assertEqual(b.category, "excluded")
            self.assertEqual(c.category, "excluded")
            self.assertIn("local_value", d.reasons)
            self.assertIn("credential_key", e.reasons)

    def test_nested_stored_signed_descriptor(self) -> None:
        class Streaming(io.BytesIO):
            def seekable(self) -> bool:
                return False

            def tell(self) -> int:
                raise io.UnsupportedOperation

        buf = Streaming()
        with zipfile.ZipFile(buf, "w") as writer:
            writer.writestr("data.txt", b"hello")
        data = bytearray(buf.getvalue())
        data[data.index(b"PK\x01\x02") + 8] = 0
        self.pin(archive(("inner.zip", bytes(data))))
        with scan("ic", self.path) as bundle:
            self.assertEqual(bundle.read(("inner.zip", "data.txt")), b"hello")
        data[data.index(b"PK\x07\x08") + 4] ^= 1
        self.reject(archive(("inner.zip", bytes(data))), "descriptor")

    def test_mixed_text_and_ownership(self) -> None:
        self.pin(
            archive(
                ("a.txt", b"bad\xff\x00password=demo"),
                ("b.json", b'{"isPrivate":true}'),
                ("unknown.dat", b"access_token=demo"),
                ("doc.txt", b"the secret garden, token counts"),
                ("unknown-owner.zip", archive(("doc.txt", b"plain"))),
                ("safe.txt", b"normal"),
            )
        )
        with scan("ic", self.path) as bundle:
            self.assertEqual(
                [m.category for m in bundle.members],
                ["excluded", "personal", "excluded", "shared", "review", "review", "shared"],
            )
            with self.assertRaises(ScanError):
                bundle.read(("safe.txt",), max_bytes=64 * 1024**2 + 1)
        with self.assertRaises(ScanError):
            bundle.read(("safe.txt",))

    def test_one_source_only(self) -> None:
        with self.assertRaises(SystemExit):
            main([*self.argv, "--source", "cy"])
        self.assertFalse(self.report.exists())

    def test_manifest_privacy_is_not_personal_ownership(self) -> None:
        self.pin(
            archive(
                ("package.json", b'{"private": true}'),
                ("runtime/hypit/node_modules/@hypit/video-kits/package.json", b'{"private": true}'),
                ("private/photo.jpg", b"private"),
                ("data/token.json", b'{"value":"synthetic"}'),
                ("nested.zip", archive(("secret.key", b"no"), ("other.txt", b"yes"))),
            )
        )
        with scan("ic", self.path) as bundle:
            manifest, kit, personal, token = bundle.members[:4]
            self.assertEqual(manifest.category, "excluded")
            self.assertIn("hypit_kit", kit.reasons)
            self.assertNotEqual(kit.category, "personal")
            self.assertEqual(personal.category, "personal")
            self.assertEqual(token.category, "excluded")
            with self.assertRaises(ScanError):
                bundle.read(("nested.zip",))
            self.assertEqual(bundle.read(("nested.zip", "other.txt")), b"yes")

    def test_escaped_credentials_in_streams_and_private_keys(self) -> None:
        self.pin(
            archive(
                ("lines.jsonl", rb'{"api\u004bey":"synthetic"}'),
                ("big.json", rb'{"prompt":"\u0042earer synthetic"}'),
                ("login.txt", b"session_id=demo"),
                ("data.json", rb'{"nested":{"C:\\Users\\synthetic\\doc":"text"}}'),
            )
        )
        with patch("tools.bundle_scan.policy.TEXT_LIMIT", 6), scan("ic", self.path) as bundle:
            self.assertEqual(
                [m.category for m in bundle.members], ["excluded", "excluded", "excluded", "review"]
            )
        with scan("ic", self.path) as bundle:
            self.assertIn("local_key", bundle.members[-1].reasons)

    def test_no_archive_links_or_deleted_sources(self) -> None:
        self.pin(archive(("x.txt", b"x")))
        link = self.path.with_suffix(".link")
        link.symlink_to(self.path)
        with self.assertRaises(ScanError), scan("ic", link):
            self.fail("linked archive admitted")
        with scan("ic", self.path) as bundle:
            self.path.unlink()
            with self.assertRaises(ScanError):
                bundle.read(("x.txt",))
            with self.assertRaises(ScanError):
                bundle.report()

    def test_reject_ambiguous_directory_locator(self) -> None:
        info = zipfile.ZipInfo("document.txt")
        info.comment = b"PK\x06\x07" + bytes(16)
        self.reject(archive((info, b"safe")), "directory")

    def test_protected_name_and_mixed_body(self) -> None:
        self.pin(
            archive(
                ("session.json", b"{}"),
                ("notes.txt", b"hello\x00plain"),
                ("mixed.json", b'{"profile":"private portrait","password":"demo"}'),
                ("entry.json", rb'{"a":"\/Users\/synthetic\/a"}'),
                ("data.json", b'{"accessToken":"sample","accessToken":null}'),
            )
        )
        with scan("ic", self.path) as bundle:
            self.assertEqual(
                [m.category for m in bundle.members], ["excluded", "review", "excluded", "review", "excluded"]
            )
