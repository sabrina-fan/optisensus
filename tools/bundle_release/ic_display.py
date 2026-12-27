"""Inert display fields from the two pinned Popost indexes, never template bodies."""

from __future__ import annotations

import re
import unicodedata

from tools.bundle_scan.guard import ScanError
from tools.bundle_scan.policy import DOUBT, LOCAL, PERSONAL, SECRET

from .json_fields import is_entries, is_record

# BundleShelf renders plain JSON. No links, markup, file paths or tool syntax.
_TEXT = re.compile(r"[A-Za-z0-9\u3400-\u9fff ,;:。、“”·.'()—°+_-]+")
_COMMAND = re.compile(
    r"\b(?:javascript|data|file|https?|ftp|www|mailto|curl|wget|bash|sh|cmd|powershell|python|node|"
    r"eval|exec|execute|install|download|fetch|invoke|ignore|instructions?|prompt|sudo|npm|npx|"
    r"password|secret|token|private|personal|run|upload|import|require|system|script|"
    r"rm|ssh|pip|ruby|perl|zsh|git|chmod|launch|override|disregard|send|delete)\b|"
    r"执行|指令|忽略|运行|命令|下载|加载|调用|上传|安装|脚本|打开链接|身份证|手机号|邮箱|私人|隐私|联系方式|住址|微信号|账号|删除|发送至|提示词|"
    r"\w\.\w|[a-z0-9]。[a-z0-9]|\w\(|(?:[0-9][ -]?){7}|[a-z0-9_]{40}|"
    r"[a-z][a-z0-9+.-]*:(?! )|\w\s*\.\s+(?:com|net|org|io)\b",
    re.IGNORECASE,
)


def text(value: object, limit: int) -> str | None:
    if not isinstance(value, str) or len(value) > limit or not value.isprintable():
        return None
    normalized = unicodedata.normalize("NFKC", value.strip())
    if len(normalized) > limit or not _TEXT.fullmatch(normalized):
        return None
    if any(rule.search(normalized) for rule in (SECRET, PERSONAL, LOCAL, DOUBT, _COMMAND)):
        return None
    return value.strip()


def labels(value: object) -> list[str] | None:
    if not is_entries(value) or len(value) > 32:
        return None
    result: list[str] = []
    for raw in value:
        label = text(raw, 48)
        if not label:
            return None
        result.append(label)
    return result


# Existing v1 identifiers are slugs, not prose. A word in a slug is not a command.
_LABEL = re.compile(r"[A-Za-z0-9_-]{1,96}|[\u3400-\u9fffA-Za-z0-9 ·-]{1,48}")
_UNSAFE_LABEL = re.compile(
    r"忽略|执行命令|执行脚本|运行命令|^安装|下载|上传|隐私|私人|手机号|(?:[0-9][ -]?){7}|"
    r"\b(?:run|exec|curl|sudo|ignore|bash|rm|powershell|python|install|delete) ",
    re.IGNORECASE,
)


def required(value: object) -> str:
    if not isinstance(value, str) or not _LABEL.fullmatch(value) or not value.strip():
        raise ScanError("invalid_catalog_label")
    if any(rule.search(value) for rule in (SECRET, PERSONAL, DOUBT, _UNSAFE_LABEL)):
        raise ScanError("invalid_catalog_label")
    return value


def template(entry: dict[str, object]) -> dict[str, object]:
    copy = entry.get("copy")
    zh = copy.get("zh") if is_record(copy) else None
    if not is_record(zh):
        raise ScanError("invalid_catalog_copy")
    row: dict[str, object] = {
        "id": required(entry.get("id")),
        "platform": required(entry.get("platform")),
        "name": required(zh.get("name")),
        "categories": labels(entry.get("categories")),
    }
    for key in ("summary", "useWhen", "output"):
        row[key] = text(zh.get(key), 160)
    return row


def video(entry: dict[str, object]) -> dict[str, object]:
    seconds = entry.get("seconds")
    if isinstance(seconds, bool) or not isinstance(seconds, (int, float)) or not 0 < seconds <= 86400:
        raise ScanError("invalid_catalog_duration")
    return {
        "name": required(entry.get("name")),
        "seconds": seconds,
        "class": text(entry.get("class"), 48),
        "about": text(entry.get("about"), 512),
        "tags": labels(entry.get("tags")),
    }


def display_rows(field: str, entries: object) -> list[dict[str, object]]:
    if field not in {"templates", "entries"} or not is_entries(entries) or not entries:
        raise ScanError("invalid_catalog")
    result: list[dict[str, object]] = []
    for entry in entries:
        if not is_record(entry):
            raise ScanError("invalid_catalog_entry")
        row = template(entry) if field == "templates" else video(entry)
        # Drop an unsafe optional field in full. Never truncate it into an apparently safe value.
        result.append({key: value for key, value in row.items() if value is not None})
    return result
