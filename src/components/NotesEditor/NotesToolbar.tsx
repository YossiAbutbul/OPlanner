import React from "react";
import type { Editor } from "@tiptap/react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  List,
  ListIndentDecrease,
  ListIndentIncrease,
  ListOrdered,
  ListTodo,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Underline,
  Undo2,
} from "lucide-react";
import HighlightPicker from "./HighlightPicker";
import LinkPicker from "./LinkPicker";
import TextColorPicker from "./TextColorPicker";
import ToolbarSelect from "./ToolbarSelect";
import type { Dir } from "./blockDirection";

interface Props {
  editor: Editor | null;
}

const STYLES = [
  { value: "text", label: "Normal text" },
  { value: "h1", label: "Heading 1", className: "ne-style-h1" },
  { value: "h2", label: "Heading 2", className: "ne-style-h2" },
  { value: "h3", label: "Heading 3", className: "ne-style-h3" },
  { value: "quote", label: "Quote", className: "ne-style-quote" },
] as const;
type StyleId = (typeof STYLES)[number]["value"];

const SIZES = [10, 11, 12, 14, 16, 18, 20, 24, 28, 32].map((n) => ({ value: n, label: String(n) }));

const ALIGNS = [
  { value: "left", title: "Align left (Ctrl+Shift+L)", Icon: AlignLeft },
  { value: "center", title: "Center (Ctrl+Shift+E)", Icon: AlignCenter },
  { value: "right", title: "Align right (Ctrl+Shift+R)", Icon: AlignRight },
  { value: "justify", title: "Justify (Ctrl+Shift+J)", Icon: AlignJustify },
] as const;

// Word-style paragraph-direction glyphs: stacked text lines + a baseline arrow
// pointing the writing direction (right = LTR, left = RTL).
const LtrIcon: React.FC = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="3" y1="5" x2="21" y2="5" />
    <line x1="3" y1="10" x2="13" y2="10" />
    <line x1="3" y1="18" x2="17" y2="18" />
    <polyline points="15 16 18 18 15 20" />
  </svg>
);

const RtlIcon: React.FC = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="3" y1="5" x2="21" y2="5" />
    <line x1="11" y1="10" x2="21" y2="10" />
    <line x1="7" y1="18" x2="21" y2="18" />
    <polyline points="9 16 6 18 9 20" />
  </svg>
);

const activeStyle = (editor: Editor): StyleId => {
  for (const level of [1, 2, 3] as const) if (editor.isActive("heading", { level })) return `h${level}`;
  return editor.isActive("blockquote") ? "quote" : "text";
};

const applyStyle = (editor: Editor, style: StyleId) => {
  const chain = editor.chain().focus();
  if (editor.isActive("blockquote") && style !== "quote") chain.lift("blockquote");
  if (style === "quote") chain.setParagraph().setBlockquote();
  else if (style === "text") chain.setParagraph();
  else chain.setHeading({ level: Number(style[1]) as 1 | 2 | 3 });
  chain.run();
};

// How the text at the caret really looks: its size, whatever sets it, and the
// side its paragraph starts on.
const lookAtCaret = (editor: Editor): { size: number; dir: Dir } => {
  const at = editor.view.domAtPos(editor.state.selection.from).node;
  const el = at instanceof HTMLElement ? at : at.parentElement;
  // A size just picked, with nothing typed in it yet.
  const picked = parseFloat(editor.getAttributes("textStyle").fontSize as string);
  return {
    size: Math.round(picked || (el && parseFloat(getComputedStyle(el).fontSize)) || 16),
    dir: el?.closest("[dir]")?.getAttribute("dir") === "rtl" ? "rtl" : "ltr",
  };
};

// A single toolbar button. mousedown is prevented so clicking never steals the
// editor selection before the command runs.
const Btn: React.FC<{
  active?: boolean;
  disabled?: boolean;
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ active, disabled, title, onClick, children }) => (
  <button
    type="button"
    className={`ne-btn ${active ? "ne-btn-active" : ""}`}
    title={title}
    aria-label={title.replace(/ \(.*/, "")}
    aria-pressed={active}
    disabled={disabled}
    onMouseDown={(e) => e.preventDefault()}
    onClick={onClick}
  >
    {children}
  </button>
);

const NotesToolbar: React.FC<Props> = ({ editor }) => {
  if (!editor) return <div className="ne-toolbar" />;

  const { size, dir } = lookAtCaret(editor);
  const align =
    ((editor.getAttributes("heading").textAlign ?? editor.getAttributes("paragraph").textAlign) as string | null) ??
    (dir === "rtl" ? "right" : "left");
  const run = () => editor.chain().focus();
  const item = editor.isActive("taskItem") ? "taskItem" : "listItem";

  const setDir = (next: Dir) => {
    const chain = run().setTextDirection(next);
    // The text goes to the side it now starts on, unless it's centered.
    if (align === "left" || align === "right") chain.unsetTextAlign();
    chain.run();
  };

  return (
    <div className="ne-toolbar" role="toolbar" aria-label="Formatting">
      <Btn title="Undo (Ctrl+Z)" disabled={!editor.can().undo()} onClick={() => run().undo().run()}>
        <Undo2 size={14} strokeWidth={2.5} />
      </Btn>
      <Btn title="Redo (Ctrl+Y)" disabled={!editor.can().redo()} onClick={() => run().redo().run()}>
        <Redo2 size={14} strokeWidth={2.5} />
      </Btn>

      <span className="ne-sep" />

      <ToolbarSelect title="Text style" value={activeStyle(editor)} options={STYLES} onChange={(s) => applyStyle(editor, s)} />
      <ToolbarSelect
        title="Font size"
        value={size}
        text={String(size)}
        options={SIZES}
        onChange={(px) => run().setFontSize(`${px}px`).run()}
      />

      <span className="ne-sep" />

      <Btn title="Bold (Ctrl+B)" active={editor.isActive("bold")} onClick={() => run().toggleBold().run()}>
        <Bold size={14} strokeWidth={2.5} />
      </Btn>
      <Btn title="Italic (Ctrl+I)" active={editor.isActive("italic")} onClick={() => run().toggleItalic().run()}>
        <Italic size={14} strokeWidth={2.5} />
      </Btn>
      <Btn title="Underline (Ctrl+U)" active={editor.isActive("underline")} onClick={() => run().toggleUnderline().run()}>
        <Underline size={14} strokeWidth={2} />
      </Btn>
      <Btn title="Strikethrough (Ctrl+Shift+S)" active={editor.isActive("strike")} onClick={() => run().toggleStrike().run()}>
        <Strikethrough size={14} strokeWidth={2.5} />
      </Btn>
      <TextColorPicker
        value={editor.getAttributes("textStyle").color as string | undefined}
        onPick={(c) => (c === "default" ? run().unsetColor() : run().setColor(c)).run()}
      />
      <HighlightPicker
        onPick={(c) => (c === "transparent" ? run().unsetHighlight() : run().setHighlight({ color: c })).run()}
      />

      <span className="ne-sep" />

      <Btn title="Left-to-right" active={dir === "ltr"} onClick={() => setDir("ltr")}>
        <LtrIcon />
      </Btn>
      <Btn title="Right-to-left" active={dir === "rtl"} onClick={() => setDir("rtl")}>
        <RtlIcon />
      </Btn>
      {ALIGNS.map(({ value, title, Icon }) => (
        <Btn key={value} title={title} active={align === value} onClick={() => run().setTextAlign(value).run()}>
          <Icon size={15} strokeWidth={2.2} />
        </Btn>
      ))}

      <span className="ne-sep" />

      <Btn title="Bullet list" active={editor.isActive("bulletList")} onClick={() => run().toggleBulletList().run()}>
        <List size={15} strokeWidth={2.5} />
      </Btn>
      <Btn title="Numbered list" active={editor.isActive("orderedList")} onClick={() => run().toggleOrderedList().run()}>
        <ListOrdered size={15} strokeWidth={2.5} />
      </Btn>
      <Btn title="Checklist" active={editor.isActive("taskList")} onClick={() => run().toggleTaskList().run()}>
        <ListTodo size={15} strokeWidth={2.2} />
      </Btn>
      <Btn title="Indent less (Shift+Tab)" disabled={!editor.can().liftListItem(item)} onClick={() => run().liftListItem(item).run()}>
        <ListIndentDecrease className={dir === "rtl" ? "ne-flip" : undefined} size={15} strokeWidth={2.2} />
      </Btn>
      <Btn title="Indent more (Tab)" disabled={!editor.can().sinkListItem(item)} onClick={() => run().sinkListItem(item).run()}>
        <ListIndentIncrease className={dir === "rtl" ? "ne-flip" : undefined} size={15} strokeWidth={2.2} />
      </Btn>

      <span className="ne-sep" />

      <LinkPicker editor={editor} />
      <Btn title="Clear formatting" onClick={() => run().unsetAllMarks().clearNodes().unsetTextAlign().unsetTextDirection().run()}>
        <RemoveFormatting size={15} strokeWidth={2.2} />
      </Btn>
    </div>
  );
};

export default NotesToolbar;
