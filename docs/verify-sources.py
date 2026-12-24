"""Compare the source snapshots to the three original ZIPs outside the repository."""

from __future__ import annotations

import argparse
import json
import subprocess
from collections import Counter
from hashlib import sha1, sha256
from io import BytesIO
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT.parent / "optisensus-archive"
PROJECTS = {
    "InfiniteCanvas": "InfiniteCanvas/portable",
    "CY-Studio": "CY-Studio",
    "即梦自动生成工作台": "即梦自动生成工作台",
}
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--restore", action="store_true", help="add missing files, never overwrite changes")
args = parser.parse_args()
# git ls-files --stage exposes the exact blob recorded in the index.
tracked: dict[str, str] = {}
for entry in subprocess.check_output(["git", "ls-files", "--stage", "-z"], cwd=ROOT).decode().split("\0"):
    if entry:
        meta, key = entry.split("\t", 1)
        tracked[key] = meta.split()[1]
upstream = "references/InfiniteCanvas/upstream"
original_tree = "b7246279efb8aef2d108a8e72d68bcdddee014eb"
# The shared snapshot omits only upstream/.env.example from this tree.
shared_tree = "a9ebbd5460109d1aa89f9b74a80d9c5894274ffb"
tree = subprocess.check_output(
    ["git", "write-tree", "--prefix=" + upstream + "/"], cwd=ROOT, text=True
).strip()
if tree not in (original_tree, shared_tree):
    raise SystemExit("Public source snapshot differs from 7db8241")
subprocess.run(["git", "diff", "--exit-code", "--quiet", "--", upstream], cwd=ROOT, check=True)
variant = "shared, without .env.example" if tree == shared_tree else "original"
print(f"InfiniteCanvas upstream 7db8241: Git tree matches ({variant})")
missing: list[str] = []
counts: Counter[str] = Counter()
skipped: Counter[str] = Counter()
inner: Counter[str] = Counter()
seen: set[str] = set()


def destination(path: str) -> str | None:
    # Preserve Popost's bundled renderer and editable templates outside node_modules.
    if path.startswith("desktop/popost/node_modules/popost/"):
        return "vendor/popost/" + path.split("node_modules/popost/", 1)[1]
    if "node_modules" in PurePosixPath(path).parts:
        return None
    if path.startswith("runtime/") and not path.startswith(
        ("runtime/desktop/resources/app/", "runtime/hypit/", "runtime/render-runtime/", "runtime/codex/")
    ):
        return None
    if path.startswith("data/models/") or path.lower().endswith(
        (".dll", ".pyd", ".exe", ".mp4", ".pth", ".onnx", ".bin", ".mov")
    ):
        return None
    return path


def snapshot_bytes(name: str, path: str, data: bytes) -> bytes:
    # Derive expected bytes from the verified ZIP, including during --restore.
    if tree != shared_tree or name != "InfiniteCanvas":
        return data
    if path == "web/.next/prerender-manifest.json":
        manifest = json.loads(data)
        for key in ("previewModeId", "previewModeSigningKey", "previewModeEncryptionKey"):
            manifest["preview"][key] = "REDACTED"
        return json.dumps(manifest, ensure_ascii=False, indent=2).encode()
    if path == "web/.next/server/server-reference-manifest.json":
        manifest = json.loads(data)
        manifest["encryptionKey"] = "REDACTED"
        return json.dumps(manifest, ensure_ascii=False, separators=(",", ":")).encode()
    return data


def verify(name: str, path: str, data: bytes) -> None:
    if PurePosixPath(path).is_absolute() or ".." in PurePosixPath(path).parts or "\\" in path:
        raise ValueError(path)
    target = ROOT / "references" / PROJECTS[name] / path
    target.resolve().relative_to((ROOT / "references" / PROJECTS[name]).resolve())
    data = snapshot_bytes(name, path, data)
    if args.restore and not target.exists():
        target.parent.mkdir(exist_ok=True, parents=True)
        with target.open("xb") as handle:
            handle.write(data)
    key = target.relative_to(ROOT).as_posix()
    if not target.is_file() or target.read_bytes() != data:
        missing.append("missing or modified " + key)
    if not args.restore:
        blob = sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
        if tracked.get(key) != blob:
            missing.append("missing or different Git blob " + key)
    counts[name] += 1


def verify_nested(name: str, dest: str, data: bytes) -> None:
    with ZipFile(BytesIO(data)) as sub:
        for item in sub.infolist():
            if item.is_dir() or destination(item.filename) is None:
                continue
            verify(name, dest[:-4] + "/" + item.filename, sub.read(item))
            inner[name] += 1


for record in (ROOT / "docs/baseline/release-sha256.txt").read_text().splitlines():
    expected, filename = record.split(maxsplit=1)
    src = ARCHIVE / Path(filename).name
    digest = sha256()
    with src.open("rb") as handle:
        for chunk in iter(lambda: handle.read(2**20), b""):
            digest.update(chunk)
    if digest.hexdigest() != expected:
        raise ValueError("unexpected release: " + src.name)
    with ZipFile(src) as z:
        for entry in z.infolist():
            if entry.is_dir():
                continue
            name, path = entry.filename.split("/", 1)
            seen.add(name)
            dest = destination(path)
            if dest is None:
                skipped[name] += 1
            elif dest.endswith(".zip"):
                verify_nested(name, dest, z.read(entry))
            else:
                verify(name, dest, z.read(entry))
if seen != set(PROJECTS):
    raise ValueError(seen)
for name in PROJECTS:
    print(
        name,
        counts[name],
        "files checked, including",
        inner[name],
        "inside example ZIPs;",
        skipped[name],
        "archive-only files",
    )
if missing:
    raise SystemExit("\n".join(missing[:20]) + f"\n{len(missing)} errors")
