"""Conservative, file-level candidate labels only. No execution or publication."""

from __future__ import annotations

import codecs
import json
import re
import unicodedata
from pathlib import PurePosixPath

from .guard import MIB, require


def terms(text: str) -> frozenset[str]:
    return frozenset(text.split())


TEXT_LIMIT = 4 * MIB
TEXT = terms(
    ".md .txt .json .jsonl .csv .srt .vtt .html .htm .xml .svg .yaml .yml .toml .ini .svs .svml .tsv .ass .css .tsx .js .py .ts .jsx .prompt"
)
MEDIA = terms(
    ".jpg .jpeg .png .gif .webp .avif .bmp .mp4 .mov .mkv .avi .webm .mp3 .wav .aac .flac .ogg .m4a .glb"
)
STATIC = terms(".html .htm .svg .xml .jsx .tsx .ts .js .py .svs .svml .css")
DEPENDENCIES = terms(
    "runtime node_modules site-packages _internal __pycache__ browser-packages .venv vendor python ffmpeg .git .next"
)
ARCHIVES = terms(".whl .gz .npz .jar .pyz .tgz .7z .rar .tar .bz2 .xz .asar .docx .pptx .xlsx .apk .egg")
MODEL = terms(".onnx .pt .pth .ckpt .safetensors .gguf .tflite .torchscript .pb .pkl .weights .model .bin")
PROGRAM = terms(
    ".bat .cmd .com .sh .ps1 .vbs .exe .dll .pyd .dylib .so .msi .wasm .pyc .lnk .url .scpt .app .reg .jar .deb .dmg .pkg .class .scr .psm1 .hta .cjs .mjs .ts .js .py .tsx .jsx"
)
SESSION = terms(
    ".env credentials secrets sessions cookies login localstorage sessionstorage indexeddb browser-data user-data local_state .ssh .aws"
)
SECRET = re.compile(
    r"(?<![a-z0-9])(?:api[-_ ]?key|access[-_ ]?(?:token|key(?:id|secret)?)|refresh[-_ ]?token|"
    r"session[-_ ]?(?:token|id|key)|"
    # A form-control list describes the UI. Keys, assignments and other matches still block.
    r"password(?![ \t]+(?:field|input|textbox),[ \t]+(?:and|or)\b)|"
    r"passwd|authorization|cookie[s]?|auth[-_ ]?token|"
    r"secret[-_ ]?key|client[-_ ]?secret|private[-_ ]?key|credential[s]?)(?![a-z0-9])|"
    r"(?<![a-z0-9])(?:token|session|secret)(?=[\x22']?\s*[:=]|$)|"
    r"\bbearer\s+\S+|-----begin [^\r\n]{0,40}private key|\b(?:sk-|gh[pousr]_|akia)[a-z0-9_-]{8,}|"
    r"\beyj[a-z0-9_-]{5,}\.[a-z0-9_-]+\.[a-z0-9_-]+|密码|密钥|登录态|访问令牌|登录凭证",
    re.IGNORECASE,
)
LOCAL = re.compile(
    r"(?i)(?:(?<![a-z0-9])[a-z]:[\\/]|file:/|\\\\[^\\\s]+\\|~[/\\]|(?<![a-z0-9._-])/(?:users|home|root|tmp|private|var|mnt|volumes|opt|etc|data|storage|desktop)/)"
)
PERSONAL = re.compile(
    r"私(?:人|用)(?:肖像|人像|声音|音色|录音|参考|素材)|个人(?:人像|录音|音色|肖像)|未授权私用|"
    r"\b(?:private|personal)[ _/-]*(?:portrait|voice|reference|recording|assets?|photo)|"
    r"voiceprint|voice[_ -]?clone|face[_ -]?embedding",
    re.IGNORECASE,
)
DOUBT = re.compile(
    r"许可存疑|来源不明|授权不明|待授权|未授权|(?:unknown|unclear)[-_ ](?:licen[cs]e|owner)", re.IGNORECASE
)


def builtin(source: str, path: str, suffix: str) -> str | None:
    if source == "cy":
        if "/book_sound_assets/" in path:
            return "cy_sound" if suffix in {".wav", ".mp3"} else "cy_sound_index"
        if "/style-library/" in path:
            return "cy_style"
    if source == "jm" and "/style_assets/" in path:
        return "jm_icon" if suffix == ".svg" else "jm_index"
    return ic_builtin(path) if source == "ic" else None


def ic_builtin(path: str) -> str | None:
    if "/popost/templates/" in path:
        return "popost_template"
    if "/popost/assets/" in path:
        return "popost_asset"
    if "/hypit/" in path and ("/kits/" in path or "-kits/" in path):
        return "hypit_kit"
    for label in ("hypit", "popost", "director"):
        if "/web/public/" + label + "/" in path:
            return label + "_showcase"
    return None


def exclusion(path: PurePosixPath, special: str | None) -> str | None:
    parts = set(path.parts)
    suffix = path.suffix
    if (
        path.name.startswith(".env")
        or parts & SESSION
        or suffix in {".pem", ".key", ".pfx", ".p12", ".jks", ".kdbx"}
    ):
        return "credentials"
    if parts & {"logs", "log", "cache", "caches", ".cache", "tmp", "crashpad"} or suffix in {
        ".log",
        ".dmp",
        ".tmp",
    }:
        return "log_cache"
    if path.name in {
        "package.json",
        "package-lock.json",
        "pnpm-lock.yaml",
        "yarn.lock",
        "pyproject.toml",
        "requirements.txt",
    }:
        return "package_manifest"
    if path.stem in {"token", "session", "secret", "auth", "login", "cookies", "local state"}:
        return "credentials"
    if suffix in MODEL or "models" in parts and not special:
        return "model"
    if suffix in ARCHIVES:
        return "dependency_archive"
    if special and suffix in TEXT:
        return None
    if suffix in PROGRAM:
        return "program"
    if not special and (parts & DEPENDENCIES or path.name == "beep.wav"):
        return "dependency"
    return None


def encoding(raw: bytes) -> str:
    if raw.startswith((b"\xff\xfe", b"\xfe\xff")):
        return "utf-16"
    if len(raw) >= 4 and (raw[0:4:2] == bytes(2) or raw[1:4:2] == bytes(2)):
        return "utf-16-be" if raw.startswith(b"\x00") else "utf-16-le"
    return "utf-8-sig"


class Inspection:
    def __init__(self, source: str, name: str) -> None:
        self.path = PurePosixPath(unicodedata.normalize("NFKC", name).casefold())
        self.suffix = self.path.suffix
        self.special = builtin(source, "/" + str(self.path), self.suffix)
        self.blocked = exclusion(self.path, self.special)
        self.flags: set[str] = set()
        self._match(str(self.path), "name")
        if set(self.path.parts) & {"private", "personal", "portraits", "私人素材", "私人", "个人素材"}:
            self.flags.add("personal_name")
        self._head = b""
        self._data = bytearray()
        self._tail = ""

    def _match(self, text: str, where: str) -> None:
        if where == "body" and "\\u" in text:
            text = re.sub(r"\\u([0-9a-fA-F]{4})", lambda m: chr(int(m[1], 16)), text)
        if where == "body" and self.suffix in TEXT and "\x00" in text:
            self.flags.add("encoding")
        normalized = unicodedata.normalize("NFKC", text)
        for rule, label in (
            (SECRET, "credential"),
            (LOCAL, "local"),
            (PERSONAL, "personal"),
            (DOUBT, "permission"),
        ):
            if not (where == "name" and label == "local") and rule.search(normalized):
                self.flags.add(label + "_" + where)

    def feed(self, data: bytes) -> None:
        self._head += data[: 8 - len(self._head)]
        if self.blocked or self.suffix == ".zip":
            return
        if self.suffix in MEDIA and self._head.startswith(
            (
                b"\xff\xd8\xff",
                b"\x89PNG",
                b"RIFF",
                b"GIF8",
                b"ID3",
                b"\x00\x00",
                b"OggS",
                b"fLaC",
                b"glTF",
                b"\x1aE\xdf\xa3",
            )
        ):
            return
        if (
            self.suffix not in TEXT | MEDIA
            and b"\0" in self._head
            and not self._head.startswith((b"\xff\xfe", b"\xfe\xff"))
        ):
            return
        if len(self._data) + len(data) > TEXT_LIMIT or "large_text" in self.flags:
            if "large_text" not in self.flags:
                self._decoder = codecs.getincrementaldecoder(encoding(self._head))(errors="replace")
                self._inspect_chunk(bytes(self._data))
                self._data.clear()
                self.flags.add("large_text")
            self._inspect_chunk(data)
        else:
            self._data.extend(data)

    def _inspect_chunk(self, data: bytes) -> None:
        text = self._tail + self._decoder.decode(data)
        self._match(text, "body")
        self._tail = text[-256:]

    def _text(self) -> None:
        try:
            text = self._data.decode(encoding(self._head))
        except UnicodeError:
            if self.suffix in TEXT:
                self.flags.add("encoding")
            text = self._data.decode("utf8", errors="replace")
        self._match(text, "body")
        if self.suffix == ".json":
            try:
                # Decode JSON escapes in keys and values, including duplicate keys.
                json.loads(text, object_pairs_hook=self._pairs)
            except (ValueError, RecursionError):
                self.flags.add("invalid_json")

    def _pairs(self, pairs: list[tuple[str, object]]) -> None:
        for key, value in pairs:
            self._match(key, "key")
            if key.casefold() in {"private", "personal", "isprivate", "is_private"} and value is True:
                self.flags.add("personal_key")
            if isinstance(value, str):
                self._match(value, "value")

    def result(self) -> tuple[str, tuple[str, ...]]:
        if self._head.startswith((b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08")):
            require(self.suffix == ".zip" or self.suffix in ARCHIVES | MODEL, "hidden_archive")
        if self._head.startswith((b"MZ", b"\x7fELF", b"#!")):
            self.blocked = "program"
        if not self.blocked and self.suffix != ".zip" and "large_text" not in self.flags:
            self._text()
        if self.special:
            self.flags.add(self.special)
        if self.blocked:
            self.flags.add(self.blocked)
        return self._classification()

    def _classification(self) -> tuple[str, tuple[str, ...]]:
        if self.blocked or any(f.startswith("credential_") for f in self.flags):
            category = "excluded"
        elif any(f.startswith("personal_") for f in self.flags):
            category = (
                "review"
                if self.special and not self.flags & {"personal_name", "personal_key"}
                else "personal"
            )
        else:
            if self.suffix in STATIC:
                self.flags.add("static_only")
            elif self.suffix == ".zip":
                self.flags.add("container")
            elif self.suffix not in TEXT | MEDIA:
                self.flags.add("unknown_type")
            category = "review" if self.flags else "shared"
        return category, tuple(sorted(self.flags)) or ("business",)
