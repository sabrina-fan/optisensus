"""One authenticated open descriptor, with a bounded index of exact logical names."""

from __future__ import annotations

import hashlib
import io
import os
import stat
import struct
import zipfile
import zlib
from collections import Counter
from collections.abc import Generator
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, BinaryIO

from . import guard
from .guard import Budget, Names, Payload, ScanError, blocks, local, require
from .policy import Inspection

if TYPE_CHECKING:
    from typing import TypeGuard

# docs/baseline/release-sha256.txt at 19f8f7e6, plus the separately supplied tutorial.
PINS = {
    "ic": "cbfa4968e4f02845785458930838f2fb70bc8e81a30e526316aca9a71b349e5f",
    "cy": "e79668e57bd6aa5a2f55f6022f0d88879d19847e066484b25fa2f93bdee5e2cf",
    "jm": "f17b215dec7ed6cd204be0c851897195fac7e97cc6a4cd60be91c559535245f8",
    "tutorial": "63cbfe82f986c127b160914f52f68199168807cadc9cc4d7f585126a03be4df8",
}
MAX_READ = 64 * guard.MIB
MAX_ARCHIVE = 3 * 1024 * guard.MIB
Name = tuple[str, ...]
INVALID = (
    OSError,
    EOFError,
    UnicodeError,
    zipfile.BadZipFile,
    struct.error,
    zlib.error,
    NotImplementedError,
    OverflowError,
)


@dataclass(frozen=True)
class Member:
    name: Name = field(repr=False)
    id: str
    parent: str | None
    sha256: str
    size: int
    category: str
    reasons: tuple[str, ...]
    duplicate_of: str | None
    container: bool

    def public(self) -> dict[str, object]:
        return {
            "id": self.id,
            "parent": self.parent,
            "sha256": self.sha256,
            "bytes": self.size,
            "category": self.category,
            "reasons": list(self.reasons),
            "duplicate_of": self.duplicate_of,
            "container": self.container,
        }


def stamp(s: os.stat_result) -> tuple[int, ...]:
    return s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns


def _is_tuple(value: object) -> TypeGuard[tuple[object, ...]]:
    return isinstance(value, tuple)


def _valid_name(value: object) -> bool:
    return _is_tuple(value) and all(isinstance(component, str) for component in value)


class Bundle:
    """Use via scan(). Exact name components denote archive boundaries, not path segments."""

    def __init__(self, source: str, path: Path, file: BinaryIO) -> None:
        self._path = path
        self._file = file
        self._stamp = stamp(os.fstat(file.fileno()))
        self._source = source
        self._pin = PINS[source]
        self._index: dict[Name, tuple[Member, Payload]] = {}
        self._seen: dict[str, str] = {}
        self._budget = Budget()
        self._cache: tuple[Name, BinaryIO] | None = None

    @property
    def source(self) -> str:
        return self._source

    def _check(self) -> None:
        require(not self._file.closed, "closed")
        try:
            require(
                stamp(self._path.lstat()) == self._stamp == stamp(os.fstat(self._file.fileno())), "changed"
            )
        except OSError:
            raise ScanError("changed") from None

    def _load(self) -> None:
        self._check()
        digest = hashlib.sha256()
        while chunk := self._file.read(guard.MIB):
            require(self._file.tell() <= self._stamp[2], "changed")
            digest.update(chunk)
        require(digest.hexdigest() == self._pin, "digest")
        self._walk(self._file, (), None)
        self._check()

    @staticmethod
    @contextmanager
    def scan(source: str, archive: str | Path) -> Generator[Bundle, None, None]:
        """Verify the complete release before making any member available."""
        path = Path(archive)
        try:
            stream = _open(source, path)
        except (OSError, ValueError) as exc:
            if isinstance(exc, ScanError):
                raise
            raise ScanError("archive") from None
        with stream:
            bundle = Bundle(source, path, stream)
            try:
                bundle._load()
            except ScanError:
                raise
            except (*INVALID, ValueError):
                raise ScanError("invalid_zip") from None
            try:
                yield bundle
            finally:
                bundle._cache = None

    @property
    def members(self) -> tuple[Member, ...]:
        return tuple(m for m, _ in self._index.values())

    def _walk(self, stream: BinaryIO, prefix: Name, parent: str | None) -> None:
        directory = self._budget.directory(stream)
        names = Names()
        with zipfile.ZipFile(stream) as z:
            entries = sorted(z.infolist(), key=lambda entry: entry.header_offset)
            require((entries[0].header_offset if entries else directory) == 0, "prefix")
            for i, entry in enumerate(entries):
                names.add(entry)
                self._budget.charge(entry)
                end = entries[i + 1].header_offset if i + 1 < len(entries) else directory
                payload = local(stream, entry, end, nested=bool(prefix))
                if entry.is_dir():
                    for _ in blocks(stream, payload):
                        raise ScanError("directory_data")
                    continue
                name = (*prefix, entry.filename)
                self._inspect(stream, name, parent, payload)

    def _inspect(self, stream: BinaryIO, name: Name, parent: str | None, payload: Payload) -> None:
        inspector = Inspection(self.source, name[-1])
        digest = hashlib.sha256()
        nested = io.BytesIO() if name[-1].casefold().endswith(".zip") else None
        for chunk in blocks(stream, payload):
            digest.update(chunk)
            if nested is not None:
                require(len(name) <= guard.MAX_DEPTH, "depth")
                require(payload.size <= guard.MAX_CONTAINER, "container_size")
                nested.write(chunk)
            else:
                inspector.feed(chunk)
        sha = digest.hexdigest()
        ident = hashlib.sha256(f"{self._pin}:{len(self._index)}".encode()).hexdigest()
        category, reasons = inspector.result()
        if parent:
            container = self._index[name[:-1]][0]
            if container.category == "excluded" or (
                container.category == "personal" and category != "excluded"
            ):
                category = container.category
                reasons = (*reasons, "parent_" + category)
            elif (
                container.category == "review"
                and container.reasons != ("container",)
                and category == "shared"
            ):
                category = "review"
                reasons = ("parent_review",)
        m = Member(
            name, ident, parent, sha, payload.size, category, reasons, self._seen.get(sha), nested is not None
        )
        self._seen.setdefault(sha, ident)
        self._index[name] = (m, payload)
        if nested is not None:
            with nested:
                self._walk(nested, name, ident)

    def _copy(self, stream: BinaryIO, name: Name) -> io.BytesIO:
        member, payload = self._index[name]
        dest = io.BytesIO()
        digest = hashlib.sha256()
        for chunk in blocks(stream, payload):
            digest.update(chunk)
            dest.write(chunk)
        require(digest.hexdigest() == member.sha256, "changed")
        return dest

    def _container(self, prefix: Name) -> BinaryIO:
        if not prefix:
            return self._file
        if self._cache and self._cache[0] == prefix:
            return self._cache[1]
        self._cache = None
        stream = self._file
        for i in range(1, len(prefix) + 1):
            stream = self._copy(stream, prefix[:i])
        self._cache = (prefix, stream)
        return stream

    def read(self, name: Name, *, max_bytes: int = MAX_READ) -> bytes:
        """Read exactly one non-excluded file. No basename, Unicode or case fallback."""
        try:
            self._check()
            require(_valid_name(name), "name")
            require(name in self._index, "not_found")
            member, _ = self._index[name]
            require(not member.container, "container")
            require(member.category != "excluded", "excluded")
            require(type(max_bytes) is int and 0 <= member.size <= max_bytes <= MAX_READ, "read_limit")
            data = self._copy(self._container(name[:-1]), name)
            self._check()
            return data.getvalue()
        except INVALID:
            raise ScanError("changed") from None

    def report(self) -> dict[str, object]:
        self._check()
        items = self.members
        outer = sum(m.parent is None for m in items)
        stats = {
            "outer": outer,
            "nested": len(items) - outer,
            "containers": sum(m.container for m in items),
            "bytes": self._budget.expanded,
            "unique": len(self._seen),
            "duplicates": len(items) - len(self._seen),
            "categories": dict(Counter(m.category for m in items)),
            "reasons": dict(Counter(reason for m in items for reason in m.reasons)),
        }
        return {
            "status": "ok",
            "source": self.source,
            "sha256": self._pin,
            "stats": stats,
            "items": [m.public() for m in items],
        }


def _open(source: str, path: Path) -> BinaryIO:
    require(source in PINS, "source")
    initial = path.lstat()
    require(stat.S_ISREG(initial.st_mode) and initial.st_size <= MAX_ARCHIVE, "archive")
    flags = (
        os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
    )
    fd = os.open(path, flags)
    try:
        require(stamp(os.fstat(fd)) == stamp(initial), "changed")
        return os.fdopen(fd, "rb")
    except BaseException:
        os.close(fd)
        raise


scan = Bundle.scan
