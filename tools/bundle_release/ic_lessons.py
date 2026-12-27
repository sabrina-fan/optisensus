"""Only inert text from the four reviewed lesson pages. Never load external resources."""

from __future__ import annotations

from html.parser import HTMLParser
from pathlib import PurePosixPath

from tools.bundle_scan import Bundle, Member
from tools.bundle_scan.policy import Inspection

from .prepare import Item

PAGES = {
    "00-先看这里.html",
    "漫剧制作与深度捕捉规则.html",
    "分镜与续接提示词-可复制版.html",
    "漫剧制作复盘.html",
}


class Text(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.lines: list[str] = []
        self.hidden: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in {"script", "style", "svg", "template", "iframe", "object", "noscript", "head"}:
            self.hidden.append(tag)

    def handle_endtag(self, tag: str) -> None:
        if self.hidden and tag == self.hidden[-1]:
            self.hidden.pop()

    def handle_data(self, data: str) -> None:
        if not self.hidden and data.strip():
            self.lines.append(data.strip())


def lesson_text(bundle: Bundle, m: Member) -> Item | None:
    name = PurePosixPath(m.name[0]).name
    if m.reasons != ("static_only",) or name not in PAGES:
        return None
    parser = Text()
    parser.feed(bundle.read(m.name).decode("utf-8-sig"))
    parser.close()
    body = "\n".join(parser.lines)
    inspection = Inspection("tutorial", "lesson.txt")
    inspection.feed(body.encode())
    if not body or inspection.result()[0] != "shared":
        return None
    return Item(
        m.id, "ic-lesson", name + " · 纯文字", {"documents": {"教学摘录": body}}, (m,), reviewed=(m.id,)
    )
