const ALLOWED_TAGS = new Set([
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
]);

const SKIP_CONTENT_TAGS = new Set(["script", "style"]);
const VOID_TAGS = new Set(["br"]);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const RGB_COLOR_RE = /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/;
const FONT_SIZE_RE = /^(\d{1,2})(px|pt)$/;

const FONT_SIZE_MAP = {
  "1": "10px",
  "2": "12px",
  "3": "14px",
  "4": "18px",
  "5": "24px",
  "6": "30px",
  "7": "36px",
};

const ALLOWED_FONT_FAMILIES = new Set([
  'Consolas, "Lucida Console", monospace',
  '"Lucida Console", Monaco, monospace',
  '"Courier New", Courier, monospace',
  '"Segoe UI", system-ui, sans-serif',
  'Georgia, "Times New Roman", serif',
  '"Times New Roman", Times, serif',
  '"Comic Sans MS", cursive, sans-serif',
]);

const ALLOWED_TEXT_ALIGNS = new Set(["left", "center", "right", "justify"]);

export function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function unescapeBasicEntities(str) {
  return String(str)
    .replaceAll("&nbsp;", " ")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");
}

export function validateHexColor(value, fallback) {
  if (typeof value !== "string") return fallback;
  const cleaned = value.trim();
  return HEX_COLOR_RE.test(cleaned) ? cleaned.toUpperCase() : fallback;
}

export function validateFontFamily(
  value,
  fallback = 'Consolas, "Lucida Console", monospace'
) {
  if (typeof value !== "string") return fallback;
  const cleaned = value.trim();
  return ALLOWED_FONT_FAMILIES.has(cleaned) ? cleaned : fallback;
}

export function validateTextAlign(value, fallback = "left") {
  if (typeof value !== "string") return fallback;
  const cleaned = value.trim().toLowerCase();
  return ALLOWED_TEXT_ALIGNS.has(cleaned) ? cleaned : fallback;
}

export function countWords(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function clampInt(value, min, max, fallback) {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

export function clampFloat(value, min, max, fallback) {
  const parsed = Number.parseFloat(value);
  if (Number.isNaN(parsed)) return fallback;
  return Math.round(Math.max(min, Math.min(max, parsed)) * 100) / 100;
}

function sanitizeStyle(styleValue) {
  const safeParts = [];
  for (const decl of String(styleValue || "").split(";")) {
    const colonIdx = decl.indexOf(":");
    if (colonIdx === -1) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();

    if (prop === "color" || prop === "background-color") {
      if (HEX_COLOR_RE.test(val) || RGB_COLOR_RE.test(val)) {
        safeParts.push(`${prop}: ${val}`);
      }
    } else if (prop === "font-size") {
      const m = FONT_SIZE_RE.exec(val);
      if (m) {
        const num = Number.parseInt(m[1], 10);
        if (num >= 8 && num <= 72) {
          safeParts.push(`font-size: ${num}${m[2]}`);
        }
      }
    } else if (prop === "font-weight") {
      if (["normal", "bold", "400", "600", "700"].includes(val)) {
        safeParts.push(`font-weight: ${val}`);
      }
    } else if (prop === "text-decoration") {
      if (
        ["none", "underline", "line-through", "underline line-through"].includes(
          val
        )
      ) {
        safeParts.push(`text-decoration: ${val}`);
      }
    } else if (prop === "font-style") {
      if (val === "normal" || val === "italic") {
        safeParts.push(`font-style: ${val}`);
      }
    } else if (prop === "text-align") {
      const lower = val.toLowerCase();
      if (ALLOWED_TEXT_ALIGNS.has(lower)) {
        safeParts.push(`text-align: ${lower}`);
      }
    } else if (prop === "font-family") {
      const normalized = unescapeBasicEntities(val);
      if (ALLOWED_FONT_FAMILIES.has(normalized)) {
        safeParts.push(`font-family: ${normalized}`);
      }
    }
  }
  return safeParts.join("; ");
}

function parseAttributes(rawAttrs) {
  const attrs = {};
  const attrRe = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = attrRe.exec(rawAttrs)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? "";
    attrs[key] = unescapeBasicEntities(val);
  }
  return attrs;
}

export function sanitizeJournalHtml(rawHtml) {
  if (!rawHtml || typeof rawHtml !== "string") {
    return { safeHtml: "", plainText: "" };
  }

  const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>|([^<]+)/g;
  const chunks = [];
  const textChunks = [];
  const tagStack = [];
  let skipDepth = 0;

  let m;
  while ((m = tokenRe.exec(rawHtml)) !== null) {
    if (m[4] !== undefined) {
      if (skipDepth > 0) continue;
      const decoded = unescapeBasicEntities(m[4]);
      chunks.push(escapeHtml(decoded));
      textChunks.push(decoded);
      continue;
    }

    const isClosing = m[1] === "/";
    const tagL = m[2].toLowerCase();
    const rawAttrs = m[3] || "";

    if (!isClosing) {
      if (SKIP_CONTENT_TAGS.has(tagL)) {
        skipDepth += 1;
        continue;
      }
      if (skipDepth > 0 || !ALLOWED_TAGS.has(tagL)) {
        continue;
      }

      const outTag = tagL === "font" ? "span" : tagL;
      if (VOID_TAGS.has(outTag)) {
        chunks.push("<br>");
        textChunks.push("\n");
        continue;
      }

      const attrs = parseAttributes(rawAttrs);
      const styleParts = [];
      if (tagL === "font") {
        const colorVal = (attrs.color || "").trim();
        if (HEX_COLOR_RE.test(colorVal) || RGB_COLOR_RE.test(colorVal)) {
          styleParts.push(`color: ${colorVal}`);
        }
        const sizeVal = (attrs.size || "").trim();
        if (FONT_SIZE_MAP[sizeVal]) {
          styleParts.push(`font-size: ${FONT_SIZE_MAP[sizeVal]}`);
        }
      }
      if (attrs.style) {
        const cleanedStyle = sanitizeStyle(attrs.style);
        if (cleanedStyle) styleParts.push(cleanedStyle);
      }

      const styleAttr = styleParts.length
        ? ` style="${escapeHtml(styleParts.join("; "))}"`
        : "";
      chunks.push(`<${outTag}${styleAttr}>`);

      const selfClosing = rawAttrs.trim().endsWith("/");
      if (selfClosing) {
        chunks.push(`</${outTag}>`);
      } else {
        tagStack.push(outTag);
        if (
          ["p", "div", "h1", "h2", "h3", "blockquote"].includes(outTag) &&
          textChunks.length > 0 &&
          !textChunks[textChunks.length - 1].endsWith("\n")
        ) {
          textChunks.push("\n");
        }
      }
    } else {
      if (SKIP_CONTENT_TAGS.has(tagL)) {
        if (skipDepth > 0) skipDepth -= 1;
        continue;
      }
      if (skipDepth > 0 || !ALLOWED_TAGS.has(tagL) || VOID_TAGS.has(tagL)) {
        continue;
      }
      const outTag = tagL === "font" ? "span" : tagL;
      if (tagStack.includes(outTag)) {
        while (tagStack.length > 0) {
          const top = tagStack.pop();
          chunks.push(`</${top}>`);
          if (top === outTag) break;
        }
      }
    }
  }

  while (tagStack.length > 0) {
    chunks.push(`</${tagStack.pop()}>`);
  }

  return {
    safeHtml: chunks.join("").trim(),
    plainText: textChunks.join("").trim(),
  };
}
