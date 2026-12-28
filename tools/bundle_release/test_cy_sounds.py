"""CY sound policy using inventory metadata only."""

import hashlib
import unittest
from dataclasses import replace
from unittest.mock import Mock

from tools.bundle_scan import Bundle, Member

from .cy_sounds import ROOT, sounds
from .prepare import plan

ARCHIVE = "e79668e57bd6aa5a2f55f6022f0d88879d19847e066484b25fa2f93bdee5e2cf"
OMITTED = {
    "library/circle-5573dd33be87d15.wav": "index_unverified",
    "library/cross-6ed7418e75aecb7.wav": "index_unverified",
    "library/cross-c5e4450191ad089.wav": "index_unverified",
    "library/publish-d3c2a3ea37b6754.wav": "index_unverified",
    "samples/select-hover.wav": "sample_rights",
    "samples/click-press.wav": "sample_rights",
    "samples/whoosh-short.wav": "sample_rights",
    "samples/type-enter.wav": "sample_rights",
    "samples/click-soft.wav": "sample_rights",
    "samples/select-toggle-on.wav": "sample_rights",
    "cat-walk.mp3": "mixkit_scope",
}


def inventory(path: str) -> Member:
    ident = hashlib.sha256(path.encode()).hexdigest()
    return Member((path,), ident, None, "1" * 64, 42, "hold", ("cy_sound",), None, False)


class CySoundPolicyTest(unittest.TestCase):
    def setUp(self) -> None:
        self.index = {ROOT + name: inventory(ROOT + name) for name in OMITTED}
        self.bundle = Mock(spec=Bundle, source="cy", members=tuple(self.index.values()))
        self.bundle.report.return_value = {"sha256": ARCHIVE}

    def test_excluded_with_audit_only(self) -> None:
        rows = list(sounds(self.bundle, self.index))
        self.assertEqual(len(rows), 11)
        for row in rows:
            name = row.sources[0].name[0].removeprefix(ROOT)
            self.assertEqual(row.visibility, "excluded")
            self.assertEqual(row.reason, "user_excluded_" + OMITTED[name])
            self.assertEqual(row.payload, {})
            self.assertEqual(row.media, ())
        self.assertEqual(plan(self.bundle, rows, version=1).objects, ())

    def test_unknown_or_replaced_file_stays_held(self) -> None:
        path = ROOT + "cat-walk.mp3"
        unknown = ROOT + "samples/cat-walk.mp3"
        other = inventory(unknown)
        self.bundle.members = (*self.bundle.members, other)
        index = {path: replace(self.index[path], sha256="2" * 64), unknown: other}
        rows = list(sounds(self.bundle, index))
        self.assertEqual(
            [(r.visibility, r.reason) for r in rows], [("hold", "mixkit_scope"), ("hold", "sample_rights")]
        )

    def test_other_package_or_revision_stays_held(self) -> None:
        for source, digest in (("ic", ARCHIVE), ("cy", "0" * 64)):
            self.bundle.source = source
            self.bundle.report.return_value = {"sha256": digest}
            rows = list(sounds(self.bundle, self.index))
            self.assertEqual([r.visibility for r in rows], ["hold"] * 11)
            self.assertEqual([r.reason for r in rows], list(OMITTED.values()))
