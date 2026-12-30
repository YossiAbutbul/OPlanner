import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import { Link2 } from "lucide-react";
import { usePopover } from "../../hooks/usePopover";

const POP_WIDTH = 280;

// Adds a link to the selected text, or changes the one at the caret.
const LinkPicker: React.FC<{ editor: Editor }> = ({ editor }) => {
  const { open, setOpen, pos, wrapRef, popRef } = usePopover(90, (rect) => ({
    left: Math.max(8, Math.min(rect.left, window.innerWidth - POP_WIDTH - 8)),
    width: POP_WIDTH,
  }));
  const [url, setUrl] = useState("");
  const active = editor.isActive("link");

  const show = () => {
    setUrl((editor.getAttributes("link").href as string | undefined) ?? "");
    setOpen(true);
  };

  useEffect(() => {
    const dom = editor.view.dom;
    const onKey = (e: KeyboardEvent) => {
      // The physical key, so it works in a Hebrew layout too.
      if (!(e.ctrlKey || e.metaKey) || e.code !== "KeyK") return;
      e.preventDefault();
      setUrl((editor.getAttributes("link").href as string | undefined) ?? "");
      setOpen(true);
    };
    dom.addEventListener("keydown", onKey);
    return () => dom.removeEventListener("keydown", onKey);
  }, [editor, setOpen]);

  const close = () => {
    setOpen(false);
    editor.commands.focus();
  };

  const apply = () => {
    const typed = url.trim();
    if (!typed) return;
    const href = /^(https?:|mailto:)/i.test(typed) ? typed : `https://${typed}`;
    const chain = editor.chain().focus();
    if (editor.state.selection.empty && !active) {
      chain.insertContent({ type: "text", text: typed, marks: [{ type: "link", attrs: { href } }] }).run();
    } else {
      chain.extendMarkRange("link").setLink({ href }).run();
    }
    setOpen(false);
  };

  return (
    <div className="ne-hl-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`ne-btn ${active ? "ne-btn-active" : ""}`}
        title="Link (Ctrl+K)"
        aria-label="Link"
        aria-pressed={active}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => (open ? setOpen(false) : show())}
      >
        <Link2 size={15} strokeWidth={2.2} />
      </button>
      {open &&
        pos &&
        createPortal(
          <div ref={popRef} className="ne-link-pop" style={pos}>
            <input
              type="text"
              inputMode="url"
              dir="ltr"
              autoFocus
              placeholder="Paste a link"
              aria-label="Link address"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  apply();
                } else if (e.key === "Escape") {
                  // Closes this, not the dialog behind it.
                  e.stopPropagation();
                  e.nativeEvent.stopImmediatePropagation();
                  close();
                }
              }}
            />
            {active && (
              <button
                type="button"
                className="ne-link-btn"
                onClick={() => {
                  editor.chain().focus().extendMarkRange("link").unsetLink().run();
                  setOpen(false);
                }}
              >
                Remove
              </button>
            )}
            <button type="button" className="ne-link-btn is-primary" disabled={!url.trim()} onClick={apply}>
              {active ? "Change" : "Add"}
            </button>
          </div>,
          document.body
        )}
    </div>
  );
};

export default LinkPicker;
