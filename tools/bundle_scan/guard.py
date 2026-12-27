"""Bound the ZIP directory before zipfile indexes it and verify each local payload."""

from __future__ import annotations

import binascii
import re
import stat
import struct
import unicodedata
import zipfile
import zlib
from collections.abc import Iterator
from dataclasses import dataclass, field
from typing import BinaryIO

MIB = 1024**2
CHUNK = 128 * 1024
MAX_DIRECTORY = 16 * MIB
MAX_ENTRIES = 60000
MAX_MEMBER = 2048 * MIB
MAX_TOTAL = 6 * 1024 * MIB
MAX_RATIO = 200
MAX_CONTAINER = 256 * MIB
MAX_DEPTH = 2
EOCD = struct.Struct("<4s4H2IH")
ZIP64 = struct.Struct("<4sQHHIIQQQQ4sIQI")
LOCAL = struct.Struct("<4s5H3I2H")
DEVICE = re.compile(r"(?:con|prn|aux|nul|com[0-9]|lpt[0-9]|conin\$|conout\$)", re.IGNORECASE)


class ScanError(ValueError):
    """A stable, non-sensitive reason code."""


def require(condition: bool, reason: str) -> None:
    if not condition:
        raise ScanError(reason)


@dataclass
class Budget:
    entries: int = 0
    expanded: int = 0

    def directory(self, stream: BinaryIO) -> int:
        # JM appends a ZIP64 record to an ordinary single-disk directory.
        size = stream.seek(0, 2)
        require(size >= EOCD.size, "directory")
        stream.seek(-EOCD.size, 2)
        sig, disk, start, local, count, length, offset, comment = EOCD.unpack(stream.read(EOCD.size))
        require(sig == b"PK\x05\x06" and not (disk or start or comment) and local == count, "directory")
        trailer = size - EOCD.size - offset - length
        require(length <= MAX_DIRECTORY and trailer in (0, ZIP64.size), "directory")
        if trailer:
            stream.seek(offset + length)
            fields = ZIP64.unpack(stream.read(ZIP64.size))
            require(
                fields[:2] == (b"PK\x06\x06", 44)
                and fields[4:] == (0, 0, count, count, length, offset, b"PK\x06\x07", 0, offset + length, 1),
                "directory",
            )
        elif size >= EOCD.size + 20:
            # zipfile otherwise interprets a member comment as a second directory locator.
            stream.seek(-EOCD.size - 20, 2)
            require(stream.read(4) != b"PK\x06\x07", "directory")
        self.entries += count
        require(self.entries <= MAX_ENTRIES, "entries")
        # Do not let a forged small entry count force an unbounded central-directory parse.
        stream.seek(offset)
        for _ in range(count):
            record = stream.read(46)
            require(len(record) == 46 and record[:4] == b"PK\x01\x02", "directory")
            name, extra, note, volume = struct.unpack_from("<4H", record, 28)
            require(0 < name <= 1024 and not volume, "directory")
            stream.seek(name + extra + note, 1)
        require(stream.tell() == offset + length, "directory")
        return offset

    def charge(self, info: zipfile.ZipInfo) -> None:
        require(info.file_size <= MAX_MEMBER, "member_size")
        require(info.file_size <= info.compress_size * MAX_RATIO, "ratio")
        self.expanded += info.file_size
        require(self.expanded <= MAX_TOTAL, "total_size")


def safe_component(raw: str) -> str:
    name = unicodedata.normalize("NFKC", raw).casefold()
    require(bool(name) and not name.endswith((" ", ".")), "path")
    require(not any(c in '/\\:*?"<>|' or unicodedata.category(c) in {"Cc", "Cf", "Cs"} for c in name), "path")
    require(not DEVICE.fullmatch(name.split(".", 1)[0].rstrip()), "path")
    return name


@dataclass
class Names:
    parents: dict[tuple[str, ...], str] = field(default_factory=dict[tuple[str, ...], str])
    files: set[tuple[str, ...]] = field(default_factory=set[tuple[str, ...]])
    explicit: set[tuple[str, ...]] = field(default_factory=set[tuple[str, ...]])

    def add(self, info: zipfile.ZipInfo) -> None:
        require(info.filename == info.orig_filename, "path")
        raw = info.orig_filename.removesuffix("/").split("/")
        require(len(raw) <= 48, "path")
        key = tuple(safe_component(p) for p in raw)
        require(key not in self.explicit, "collision")
        self.explicit.add(key)
        for n in range(1, len(key) + int(info.is_dir())):
            prefix = key[:n]
            require(prefix not in self.files, "collision")
            require(self.parents.setdefault(prefix, raw[n - 1]) == raw[n - 1], "collision")
        if not info.is_dir():
            require(key not in self.parents, "collision")
            self.files.add(key)


@dataclass(frozen=True)
class Payload:
    start: int
    size: int
    packed: int
    method: int
    crc: int


def local(stream: BinaryIO, info: zipfile.ZipInfo, end: int, *, nested: bool) -> Payload:
    flags = info.flag_bits
    require(not flags & 0x2041, "encrypted")
    require(not flags & ~0x80E and info.compress_type in (0, 8), "compression")
    kind = stat.S_IFMT(info.external_attr >> 16)
    require(kind in (0, stat.S_IFDIR if info.is_dir() else stat.S_IFREG), "file_type")
    require(not info.external_attr & 0x408, "file_type")
    require(not info.external_attr & 16 or info.is_dir(), "file_type")
    require(not info.is_dir() or info.file_size == 0, "directory_data")
    stream.seek(info.header_offset)
    sig, _, bits, method, _, _, crc, packed, size, n, e = LOCAL.unpack(stream.read(LOCAL.size))
    # Some IC inner ZIPs signal a signed descriptor only in the local header.
    if nested and flags == 0 and bits == 8 and method == 0:
        require(
            (crc, packed, size) == (0, 0, 0) and end - stream.tell() - n - e - info.compress_size == 16,
            "descriptor",
        )
        flags = bits
    require(sig == b"PK\x03\x04" and method == info.compress_type and flags == bits, "local_header")
    require(stream.read(n) == info.orig_filename.encode("utf-8" if bits & 2048 else "cp437"), "local_name")
    start = stream.seek(e, 1)
    tail = start + info.compress_size
    expected = (info.CRC, info.compress_size, info.file_size)
    if flags & 8:
        require((crc, packed, size) in ((0, 0, 0), expected), "local_size")
        stream.seek(tail)
        if end - tail == 16:
            require(stream.read(4) == b"PK\x07\x08", "descriptor")
        require(end - stream.tell() == 12 and struct.unpack("<3I", stream.read(12)) == expected, "descriptor")
    else:
        require((crc, packed, size) == expected and tail == end, "local_size")
    return Payload(start, info.file_size, info.compress_size, method, info.CRC)


def blocks(stream: BinaryIO, payload: Payload) -> Iterator[bytes]:
    """Check the full DEFLATE stream, including output beyond the advertised size."""
    stream.seek(payload.start)
    left = payload.packed
    decoder = zlib.decompressobj(-15) if payload.method == 8 else None
    size = crc = 0
    while left:
        data = stream.read(min(CHUNK, left))
        require(bool(data), "truncated")
        left -= len(data)
        while data:
            if decoder:
                chunk = decoder.decompress(data, CHUNK)
                require(not decoder.unused_data, "trailing")
                data = decoder.unconsumed_tail
            else:
                chunk, data = data, b""
            size += len(chunk)
            require(size <= payload.size, "expanded_size")
            crc = binascii.crc32(chunk, crc)
            if chunk:
                yield chunk
    require(not decoder or decoder.eof, "truncated")
    require(size == payload.size and crc == payload.crc, "integrity")
