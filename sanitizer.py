import html
import re
from html.parser import HTMLParser

ALLOWED_TAGS = {
    "b",
    "strong",
    "i",
    "em",
    "u",
    "s",
    "strike",
    "del",
    "br",
    "p",
    "div",
    "span",
    "font",
    "h1",
    "h2",
    "h3",
    "blockquote",
}
VOID_TAGS = {"br"}
HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
RGB_COLOR_RE = re.compile(r"^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$")
FONT_SIZE_RE = re.compile(r"^(\d{1,2})(px|pt)$")
FONT_SIZE_MAP = {
    "1": "10px",
    "2": "12px",
    "3": "14px",
    "4": "18px",
    "5": "24px",
    "6": "30px",
    "7": "36px",
}

ALLOWED_FONT_FAMILIES = {
    'Consolas, "Lucida Console", monospace',
    '"Lucida Console", Monaco, monospace',
    '"Courier New", Courier, monospace',
    '"Segoe UI", system-ui, sans-serif',
    'Georgia, "Times New Roman", serif',
    '"Times New Roman", Times, serif',
    '"Comic Sans MS", cursive, sans-serif',
}

ALLOWED_TEXT_ALIGNS = {"left", "center", "right", "justify"}


def validate_hex_color(value: str, default: str) -> str:
    """Validate a #RRGGBB hex color string, returning default if invalid."""
    if not isinstance(value, str):
        return default
    cleaned = value.strip()
    if HEX_COLOR_RE.match(cleaned):
        return cleaned.upper()
    return default


def validate_font_family(value: str, default: str = 'Consolas, "Lucida Console", monospace') -> str:
    """Validate font family against the safe allowlist."""
    if not isinstance(value, str):
        return default
    cleaned = value.strip()
    if cleaned in ALLOWED_FONT_FAMILIES:
        return cleaned
    return default


def validate_text_align(value: str, default: str = "left") -> str:
    """Validate text-align value against safe options."""
    if not isinstance(value, str):
        return default
    cleaned = value.strip().lower()
    return cleaned if cleaned in ALLOWED_TEXT_ALIGNS else default


def clamp_int(value, minimum: int, maximum: int, default: int) -> int:
    """Parse an integer and clamp it within [minimum, maximum]."""
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return default
    return max(minimum, min(maximum, parsed))


def clamp_float(value, minimum: float, maximum: float, default: float) -> float:
    """Parse a float and clamp it within [minimum, maximum]."""
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return default
    return round(max(minimum, min(maximum, parsed)), 2)


def _sanitize_style(style_value: str) -> str:
    """Filter inline CSS declarations down to safe Notepad typography properties."""
    safe_parts = []
    for decl in style_value.split(";"):
        if ":" not in decl:
            continue
        prop, val = decl.split(":", 1)
        prop = prop.strip().lower()
        val = val.strip()
        if prop in ("color", "background-color"):
            if HEX_COLOR_RE.match(val) or RGB_COLOR_RE.match(val):
                safe_parts.append(f"{prop}: {val}")
        elif prop == "font-size":
            match = FONT_SIZE_RE.match(val)
            if match:
                num = int(match.group(1))
                unit = match.group(2)
                if 8 <= num <= 72:
                    safe_parts.append(f"font-size: {num}{unit}")
        elif prop == "font-weight":
            if val in ("normal", "bold", "400", "600", "700"):
                safe_parts.append(f"font-weight: {val}")
        elif prop == "text-decoration":
            if val in ("none", "underline", "line-through", "underline line-through"):
                safe_parts.append(f"text-decoration: {val}")
        elif prop == "font-style":
            if val in ("normal", "italic"):
                safe_parts.append(f"font-style: {val}")
        elif prop == "text-align":
            if val.lower() in ALLOWED_TEXT_ALIGNS:
                safe_parts.append(f"text-align: {val.lower()}")
        elif prop == "font-family":
            if val in ALLOWED_FONT_FAMILIES:
                safe_parts.append(f"font-family: {val}")
    return "; ".join(safe_parts)


class _SafeHTMLSanitizer(HTMLParser):
    """Allowlist-based HTML sanitizer for rich text journal entries."""

    SKIP_CONTENT_TAGS = {"script", "style"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self.chunks: list[str] = []
        self.text_chunks: list[str] = []
        self.tag_stack: list[str] = []
        self._skip_depth: int = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_l = tag.lower()
        if tag_l in self.SKIP_CONTENT_TAGS:
            self._skip_depth += 1
            return
        if self._skip_depth > 0 or tag_l not in ALLOWED_TAGS:
            return

        attr_dict = {k.lower(): (v or "") for k, v in attrs}
        out_tag = "span" if tag_l == "font" else tag_l
        style_parts: list[str] = []

        if tag_l == "font":
            color_val = attr_dict.get("color", "").strip()
            if HEX_COLOR_RE.match(color_val) or RGB_COLOR_RE.match(color_val):
                style_parts.append(f"color: {color_val}")
            size_val = attr_dict.get("size", "").strip()
            if size_val in FONT_SIZE_MAP:
                style_parts.append(f"font-size: {FONT_SIZE_MAP[size_val]}")

        raw_style = attr_dict.get("style", "")
        if raw_style:
            sanitized = _sanitize_style(raw_style)
            if sanitized:
                style_parts.append(sanitized)

        style_attr = f' style="{html.escape("; ".join(style_parts), quote=True)}"' if style_parts else ""

        if out_tag in VOID_TAGS:
            self.chunks.append("<br>")
            self.text_chunks.append("\n")
        else:
            self.chunks.append(f"<{out_tag}{style_attr}>")
            self.tag_stack.append(out_tag)
            if out_tag in ("p", "div", "h1", "h2", "h3", "blockquote") and self.text_chunks and not self.text_chunks[-1].endswith("\n"):
                self.text_chunks.append("\n")

    def handle_endtag(self, tag: str) -> None:
        tag_l = tag.lower()
        if tag_l in self.SKIP_CONTENT_TAGS:
            if self._skip_depth > 0:
                self._skip_depth -= 1
            return
        if self._skip_depth > 0 or tag_l not in ALLOWED_TAGS or tag_l in VOID_TAGS:
            return
        out_tag = "span" if tag_l == "font" else tag_l
        if out_tag in self.tag_stack:
            while self.tag_stack:
                top = self.tag_stack.pop()
                self.chunks.append(f"</{top}>")
                if top == out_tag:
                    break

    def handle_data(self, data: str) -> None:
        if self._skip_depth > 0:
            return
        if data:
            self.chunks.append(html.escape(data))
            self.text_chunks.append(data)

    def handle_entityref(self, name: str) -> None:
        if self._skip_depth > 0:
            return
        unescaped = html.unescape(f"&{name};")
        self.chunks.append(html.escape(unescaped))
        self.text_chunks.append(unescaped)

    def handle_charref(self, name: str) -> None:
        if self._skip_depth > 0:
            return
        unescaped = html.unescape(f"&#{name};")
        self.chunks.append(html.escape(unescaped))
        self.text_chunks.append(unescaped)

    def get_result(self) -> tuple[str, str]:
        while self.tag_stack:
            top = self.tag_stack.pop()
            self.chunks.append(f"</{top}>")
        safe_html = "".join(self.chunks).strip()
        plain_text = "".join(self.text_chunks).strip()
        return safe_html, plain_text


def sanitize_journal_html(raw_html: str) -> tuple[str, str]:
    """Return (sanitized_html, plain_text) from Notepad editor HTML."""
    if not raw_html or not isinstance(raw_html, str):
        return "", ""
    parser = _SafeHTMLSanitizer()
    parser.feed(raw_html)
    parser.close()
    return parser.get_result()
