import DOMPurify from "dompurify";

// Allow only the tags/attrs this editor itself produces. Strips <script>,
// event handlers, javascript:/data: URLs, etc. before anything reaches the
// DOM. We deliberately do NOT set ALLOWED_URI_REGEXP: in this DOMPurify
// version that option also drops the `dir` attribute (breaking saved
// RTL/LTR direction). DOMPurify's default URI policy already blocks the
// dangerous schemes (javascript:, data:), and the editor only ever emits
// http(s)/mailto links anyway.
const SANITIZE_CFG = {
  ALLOWED_TAGS: ["b", "strong", "i", "em", "u", "s", "mark", "br", "div", "p", "span", "a", "ul", "ol", "li", "h1", "h2", "h3", "blockquote", "hr", "code", "pre", "label", "input"],
  ALLOWED_ATTR: ["href", "target", "rel", "dir", "style", "class", "start", "type", "checked"],
};

// Inline styles and classes are narrowed to what the toolbar emits (color,
// highlight, size, alignment; editor-owned classes). A pasted
// `position:fixed` overlay or an app class like a modal backdrop would
// otherwise survive and could cover the app.
const STYLE_RULES: Record<string, RegExp> = {
  color: /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]+)$/i,
  "background-color": /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]+)$/i,
  "font-size": /^\d{1,2}(\.\d+)?px$/,
  "text-align": /^(left|right|center|justify|start|end)$/,
};
const CLASS_RE = /^(ne-[\w-]+|mention)$/;

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (!(node instanceof HTMLElement)) return;
  // The only input notes have is a checklist's box.
  if (node instanceof HTMLInputElement && node.type !== "checkbox") {
    node.remove();
    return;
  }
  if (node.hasAttribute("style")) {
    const kept = Object.entries(STYLE_RULES).flatMap(([prop, re]) => {
      const value = node.style.getPropertyValue(prop).trim();
      return value && re.test(value) ? [`${prop}:${value}`] : [];
    });
    if (kept.length > 0) node.setAttribute("style", kept.join(";"));
    else node.removeAttribute("style");
  }
  if (node.hasAttribute("class")) {
    const kept = Array.from(node.classList).filter((c) => CLASS_RE.test(c));
    if (kept.length > 0) node.setAttribute("class", kept.join(" "));
    else node.removeAttribute("class");
  }
});

export const sanitize = (html: string): string =>
  DOMPurify.sanitize(html || "", SANITIZE_CFG);

const HEBREW_FIRST = /^\P{L}*[\u0590-\u05FF]/u;

// Notes saved before paragraphs found their own direction have dir="ltr" on
// every one, Hebrew too, because that was the default and not a choice. Drop
// it, and a dir="rtl" the text already implies. Later notes only carry a dir
// that was picked, so some block without one marks them as such.
const dropDefaultDirection = (html: string): string => {
  if (!html.includes("dir=")) return html;
  const { body } = new DOMParser().parseFromString(html, "text/html");
  const blocks = Array.from(body.querySelectorAll<HTMLElement>("p, h1, h2, h3, div"));
  if (blocks.some((b) => !b.hasAttribute("dir"))) return html;
  for (const b of blocks) {
    const ltr = b.getAttribute("dir") === "ltr";
    if (!ltr && !HEBREW_FIRST.test(b.textContent ?? "")) continue;
    b.removeAttribute("dir");
    if (b.style.textAlign === (ltr ? "left" : "right")) b.style.removeProperty("text-align");
  }
  return body.innerHTML;
};

// Stored notes, ready for the editor.
export const loadNotes = (html: string): string => sanitize(dropDefaultDirection(html));

const PLAIN_COLORS = /^(black|windowtext|#000(000)?|rgb\(0, 0, 0\))$/i;

// What's pasted from Word or a web page: point sizes become pixels, and the
// page's own black-on-white and direction go, so the text fits in here in
// either theme.
export const cleanPaste = (html: string): string => {
  // Copied from this editor: already right.
  if (html.includes("data-pm-slice")) return html;
  const inPixels = html.replace(/font-size:\s*([\d.]+)pt/gi, (_, pt: string) => `font-size:${Math.round((+pt * 4) / 3)}px`);
  const { body } = new DOMParser().parseFromString(sanitize(inPixels), "text/html");
  body.querySelectorAll<HTMLElement>("[dir], [style]").forEach((el) => {
    el.removeAttribute("dir");
    if (PLAIN_COLORS.test(el.style.color)) el.style.removeProperty("color");
    if (el.tagName !== "MARK") el.style.removeProperty("background-color");
  });
  return body.innerHTML;
};
