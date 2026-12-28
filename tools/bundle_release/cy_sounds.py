"""Resolve the two sound inventories independently. Unverified files have no media."""

from __future__ import annotations

import json
import re
from collections import Counter
from collections.abc import Iterator, Mapping
from typing import TypedDict

from tools.bundle_scan import Bundle, Member
from tools.bundle_scan.policy import DOUBT, LOCAL, PERSONAL, SECRET

from .prepare import KEY, Item, Media

ROOT = "CY-Studio/app/book_sound_assets/"
INDEX = ROOT + "library/index.json"
CREDITS = ROOT + "samples/FREESOUND-CREDITS.md"
CC0 = "https://creativecommons.org/publicdomain/zero/1.0/"
CLIP_SOURCE = re.compile(r"https://(?:opengameart\.org/content/|freesound\.org/people/)[\w./%-]+")
CREDIT = re.compile(
    r"^fs-(\d+)\.mp3 — (.+?) / (.+?) *\n(https://freesound\.org/people/[^/\s]+/sounds/\1/) *\nCC0-1\.0 — https?://creativecommons.org/publicdomain/zero/1\.0/ *$",
    re.MULTILINE,
)


# User exclusions apply only to this verified archive, even after a future pin update.
EXCLUSION_ARCHIVE = "e79668e57bd6aa5a2f55f6022f0d88879d19847e066484b25fa2f93bdee5e2cf"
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


def excluded_members(bundle: Bundle) -> dict[str, Member]:
    if bundle.source != "cy" or bundle.report()["sha256"] != EXCLUSION_ARCHIVE:
        return {}
    return {
        m.name[0]: m for m in bundle.members if len(m.name) == 1 and m.name[0].removeprefix(ROOT) in OMITTED
    }


class ClipFile(TypedDict):
    file: str


class LibraryClip(ClipFile, total=False):
    name: str
    author: str
    sha256: str
    id: str
    source: str
    license: str
    licenseUrl: str


def credits(text: str) -> dict[str, dict[str, str] | None]:
    rows: dict[str, dict[str, str] | None] = {}
    for n, title, author, url in CREDIT.findall(text.replace("\r", "")):
        name = f"fs-{n}.mp3"
        if name in rows or url.split("/")[4] != author:
            rows[name] = None
        else:
            rows[name] = {
                "name": title,
                "author": author,
                "source": url,
                "license": "CC0-1.0",
                "kind": "sample",
            }
    return rows


def clips(text: str) -> dict[str, LibraryClip]:
    data: list[LibraryClip] = json.loads(text)["clips"]
    counts = Counter(row["file"] for row in data)
    return {
        r["file"]: r
        for r in data
        if counts[r["file"]] == 1
        and r.get("license") == "CC0-1.0"
        and r.get("licenseUrl") == CC0
        and CLIP_SOURCE.fullmatch(r.get("source", ""))
        and r["file"] == r.get("id", "") + ".wav"
    }


def text(bundle: Bundle, doc: Member | None) -> str:
    if not doc or doc.reasons != ("cy_sound_index",):
        return ""
    return bundle.read(doc.name, max_bytes=2 * 1024 * 1024).decode("utf-8-sig")


def reviewed_audio(member: Member) -> bool:
    if member.reasons == ("cy_sound",):
        return True
    # A two-character false path match inside compressed audio. 76 MPEG frames
    # account for every byte. The separate credit and author check still applies.
    return (
        member.reasons == ("cy_sound", "local_body")
        and member.id == "e118a2865aa25000df77da4dde7bb2d837e0eead10ff8a75f98bce2058197b5b"
        and member.sha256 == "a53b3f70a53ad976c0fa02ffc12bac54ce010cb8201ed0cc2adeb46fb3071768"
    )


def sound_payload(row: Mapping[str, object], folder: str) -> dict[str, object]:
    payload = {
        k: row[k] for k in ("author", "source", "license", "kind", "tags", "seconds", "anchor") if k in row
    }
    payload["role"] = "effect"
    payload["library"] = folder
    return payload


def unapproved_sound(key: str, member: Member, doc: Member | None, reason: str, omit: bool) -> Item:
    return Item(
        key,
        "cy-sound",
        key,
        {},
        (member, doc) if doc else (member,),
        visibility="excluded" if omit else "hold",
        reason="user_excluded_" + reason if omit else reason,
    )


def sounds(bundle: Bundle, index: dict[str, Member]) -> Iterator[Item]:
    excluded = excluded_members(bundle)
    library = text(bundle, index.get(INDEX))
    refs = clips(library) if library else {}
    samples = credits(text(bundle, index.get(CREDITS)))
    for name, member in index.items():
        if not name.startswith(ROOT) or not name.endswith((".wav", ".mp3")):
            continue
        rel = name[len(ROOT) :]
        key = rel.replace("/", ".")
        if not KEY.fullmatch(key) or any(rx.search(key) for rx in (SECRET, PERSONAL, LOCAL, DOUBT)):
            key = "sound." + member.id
        folder, _, filename = rel.rpartition("/")
        evidence = (
            INDEX if folder == "library" else CREDITS if folder == "samples" else ROOT + "ATTRIBUTION.md"
        )
        row = (
            refs.get(filename)
            if folder == "library"
            else samples.get(filename)
            if folder == "samples"
            else None
        )
        doc = index.get(evidence)
        reason = (
            "index_unverified"
            if folder == "library"
            else "sample_rights"
            if folder == "samples"
            else "mixkit_scope"
        )
        if row and not reviewed_audio(member):
            reason = "sound_review"
        if row and folder == "library" and row.get("sha256") != member.sha256:
            reason = "index_digest"
            row = None
        if row and doc and reviewed_audio(member) and (title := row.get("name")) and row.get("author"):
            payload = sound_payload(row, folder)
            raw = json.dumps([title, payload], ensure_ascii=False)
            if not any(p.search(raw) for p in (SECRET, PERSONAL, DOUBT, LOCAL)):
                mime = "audio/wav" if filename.endswith(".wav") else "audio/mpeg"
                yield Item(
                    key,
                    "cy-sound",
                    title,
                    payload,
                    (doc,),
                    (Media("audio", member, mime),),
                    reviewed=(member.id, doc.id),
                )
                continue
            reason = "metadata_review"
        omit = excluded.get(name) is member and OMITTED.get(rel) == reason
        yield unapproved_sound(key, member, doc, reason, omit)
