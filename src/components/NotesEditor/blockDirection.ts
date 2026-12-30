import { Extension } from "@tiptap/react";
import type { Node as DocNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export type Dir = "ltr" | "rtl";

const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;

// The direction of the first letter. Digits and punctuation don't decide.
export const firstLetterDir = (text: string): Dir | null => {
  const letter = text.match(/\p{L}/u)?.[0];
  return letter ? (RTL_LETTER.test(letter) ? "rtl" : "ltr") : null;
};

const key = new PluginKey<DecorationSet>("blockDirection");

// Each paragraph reads in the direction it was given, or else its first
// letter's, or else (still empty) the one before it: Enter after a Hebrew line
// starts on the right. A list or a quote goes by its first line, so its
// bullets sit on that side.
const directions = (doc: DocNode): DecorationSet => {
  const found: Decoration[] = [];
  let last: Dir = "ltr";
  const walk = (node: DocNode, pos: number): Dir | null => {
    if (node.type.name === "codeBlock") return "ltr";
    let dir: Dir | null = null;
    if (node.isTextblock) {
      dir = (node.attrs.dir as Dir | null) ?? firstLetterDir(node.textContent) ?? last;
      last = dir;
    } else {
      node.forEach((child, offset) => {
        const d = walk(child, pos + 1 + offset);
        dir ??= d;
      });
    }
    if (dir) found.push(Decoration.node(pos, pos + node.nodeSize, { dir }));
    return dir;
  };
  doc.forEach((child, offset) => walk(child, offset));
  return DecorationSet.create(doc, found);
};

// Only a direction picked by hand is stored with the notes; the rest is worked
// out as they're shown. Picked with TipTap's own setTextDirection command.
export const BlockDirection = Extension.create({
  name: "blockDirection",

  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading"],
        attributes: {
          dir: {
            default: null,
            parseHTML: (el: HTMLElement) => {
              const dir = el.getAttribute("dir");
              return dir === "ltr" || dir === "rtl" ? dir : null;
            },
            renderHTML: ({ dir }: { dir?: Dir | null }) => (dir ? { dir } : {}),
          },
        },
      },
    ];
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_, { doc }) => directions(doc),
          apply: (tr, prev) => (tr.docChanged ? directions(tr.doc) : prev),
        },
        props: { decorations: (state) => key.getState(state) },
      }),
    ];
  },
});
