import { json } from "@codemirror/lang-json";
import { foldable } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { jsonEditor } from "../jsonEditor";

const foldOf = (doc: string, line: number, extensions: ReturnType<typeof jsonEditor> | ReturnType<typeof json> = jsonEditor()) => {
  const state = EditorState.create({ doc, extensions });
  const { from, to } = state.doc.line(line);
  const fold = foldable(state, from, to);
  return fold && doc.slice(fold.from - 1, fold.to + 1);
};

describe("jsonEditor folding", () => {
  it("folds the outer levels of a document longer than what the editor parses", () => {
    const inner = { "2.9": { list: Array.from({ length: 20000 }, (_, i) => `value ${i}`) } };
    const doc = JSON.stringify({ data: inner }, null, 2);
    expect(foldOf(doc, 2, json())).toBeNull();
    expect(foldOf(doc, 1)).toBe(doc);
    expect(JSON.parse(foldOf(doc, 2)!)).toEqual(inner);
    expect(JSON.parse(foldOf(doc, 3)!)).toEqual(inner["2.9"]);
    expect(foldOf(doc, 5)).toBeNull();
  });

  it("ignores brackets inside strings and lines that close what they open", () => {
    const doc = '{\n  "a}\\"{": "[ \\\\",\n  "b": [1, {}],\n  "c": [{\n    "d": "}]"\n  }]\n}';
    expect(foldOf(doc, 1)).toBe(doc);
    expect(foldOf(doc, 2)).toBeNull();
    expect(foldOf(doc, 3)).toBeNull();
    expect(JSON.parse(foldOf(doc, 4)!)).toEqual([{ d: "}]" }]);
  });

  it("keeps the right ends while the text is broken", () => {
    const doc = '{\n  "a": {\n    "x": "open\n  },\n  "b": ]\n}';
    expect(foldOf(doc, 1)).toBe(doc);
    expect(foldOf(doc, 2)).toBe('{\n    "x": "open\n  }');
  });
});
