import { describe, expect, it } from "vitest";
import { cleanPaste, loadNotes, sanitize } from "./notesEditorDom";

describe("sanitize", () => {
  it("strips <script> and event handlers", () => {
    const dirty = '<p onclick="alert(1)">hi</p><script>alert(2)</script>';
    const clean = sanitize(dirty);
    expect(clean).not.toContain("script");
    expect(clean).not.toContain("onclick");
    expect(clean).toContain("hi");
  });

  it("strips javascript: URLs from <a href>", () => {
    const dirty = '<a href="javascript:alert(1)">x</a>';
    const clean = sanitize(dirty);
    expect(clean).not.toContain("javascript:");
  });

  it("keeps allowed tags and http(s)/mailto URLs", () => {
    const dirty =
      '<p>hi</p><ul><li><a href="https://example.com">e</a></li></ul>' +
      '<a href="mailto:a@b">m</a>';
    const clean = sanitize(dirty);
    expect(clean).toContain("<p>hi</p>");
    expect(clean).toContain("<ul>");
    expect(clean).toContain("<li>");
    expect(clean).toContain('href="https://example.com"');
    expect(clean).toContain('href="mailto:a@b"');
  });

  it("strips disallowed tags like img/iframe", () => {
    const clean = sanitize('<img src="x"><iframe src="y"></iframe>OK');
    expect(clean).not.toContain("<img");
    expect(clean).not.toContain("<iframe");
    expect(clean).toContain("OK");
  });

  it("handles empty / null input", () => {
    expect(sanitize("")).toBe("");
    // @ts-expect-error testing null tolerance
    expect(sanitize(null)).toBe("");
  });

  it("keeps the dir attribute so RTL/LTR persists", () => {
    const clean = sanitize('<div dir="rtl" style="text-align:right">שלום</div>');
    expect(clean).toContain('dir="rtl"');
    expect(clean).toContain("text-align:right");
  });

  it("keeps inline font-size", () => {
    const clean = sanitize('<span style="font-size:24px">big</span>');
    expect(clean).toContain("font-size:24px");
  });

  it("still strips data: URLs", () => {
    const clean = sanitize('<a href="data:text/html,<b>">x</a>');
    expect(clean).not.toContain("data:");
  });

  it("keeps color and highlight styles", () => {
    const clean = sanitize('<mark style="background-color:#ff0;color:red">hi</mark>');
    expect(clean).toContain("background-color:rgb(255, 255, 0)");
    expect(clean).toContain("color:red");
  });

  it("drops layout styles that could cover the app", () => {
    const clean = sanitize(
      '<div style="position:fixed;inset:0;z-index:9999;font-size:9999px;color:red">x</div>'
    );
    expect(clean).not.toContain("position");
    expect(clean).not.toContain("z-index");
    expect(clean).not.toContain("9999px");
    expect(clean).toContain("color:red");
  });

  it("removes style entirely when nothing allowed is left", () => {
    expect(sanitize('<span style="position:fixed">x</span>')).toBe("<span>x</span>");
  });

  it("keeps only editor-owned classes", () => {
    const clean = sanitize('<a class="ne-link modal-backdrop" href="https://x.y">x</a>');
    expect(clean).toContain('class="ne-link"');
    expect(clean).not.toContain("modal-backdrop");
  });

  it("keeps everything the editor can make", () => {
    const html =
      '<h3>a</h3><blockquote><p>b</p></blockquote><hr><pre><code>c</code></pre><ol start="3"><li><p>d</p></li></ol>' +
      '<ul data-type="taskList"><li data-checked="true" data-type="taskItem"><label><input type="checkbox" checked="checked"><span></span></label><div><p>e</p></div></li></ul>';
    expect(sanitize(html)).toBe(html);
  });

  it("drops any input that isn't a checkbox", () => {
    expect(sanitize('<p>a</p><input type="password"><input><p>b</p>')).toBe("<p>a</p><p>b</p>");
  });
});

describe("loadNotes", () => {
  it("drops the old default direction, so Hebrew reads from the right", () => {
    expect(loadNotes('<p dir="ltr">שלום</p><ul dir="ltr"><li dir="ltr"><p dir="ltr">hi</p></li></ul>')).toContain("<p>שלום</p>");
  });

  it("keeps a direction that was picked", () => {
    const old = '<p dir="ltr">שלום</p><p dir="rtl">hello</p>';
    expect(loadNotes(old)).toBe('<p>שלום</p><p dir="rtl">hello</p>');
    const later = '<p>hi</p><p dir="ltr">שלום</p>';
    expect(loadNotes(later)).toBe(later);
  });
});

describe("cleanPaste", () => {
  it("fits Word's text in: pixels, no black, no fixed direction", () => {
    const clean = cleanPaste('<p class="MsoNormal" dir="RTL"><span style="font-size:18.0pt;color:black;mso-x:y">שלום</span></p>');
    expect(clean).toContain("font-size: 24px");
    expect(clean).not.toMatch(/black|dir=|Mso/);
  });
});
