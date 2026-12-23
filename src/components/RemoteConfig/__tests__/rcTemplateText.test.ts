import { describe, expect, it } from "vitest";
import { collapseTemplate, expandTemplate } from "../rcTemplateText";

const JSON_VALUE = '{ "n": 1.0, "u": "\\u00e9", "big": 9007199254740993, "empty": {}, "tags": ["a", "b"] }';
const template = (value: unknown, valueType = "JSON") => ({
  conditions: [{ name: "c", expression: "true" }],
  parameters: { p: { defaultValue: { value }, conditionalValues: { c: { value } }, valueType } },
  parameterGroups: { g: { parameters: { q: { defaultValue: { value }, valueType } } } },
});
const text = (value: unknown, type?: string) => JSON.stringify(template(value, type), null, 2);

describe("rcTemplateText", () => {
  it("writes JSON values as JSON and gives back the exact template", () => {
    const base = text(JSON_VALUE);
    const shown = expandTemplate(base);
    expect(shown.match(/"n": 1\.0/g)).toHaveLength(3);
    expect(shown).toContain('"u": "\\u00e9"');
    expect(shown).not.toContain('\\"');
    expect(collapseTemplate(shown, base)).toBe(base);
    expect(collapseTemplate(expandTemplate(shown), base)).toBe(base);
  });

  it("only rewrites the value that changed", () => {
    const base = text(JSON_VALUE);
    const edited = JSON.parse(collapseTemplate(expandTemplate(base).replace('"n": 1.0', '"n": 2.0'), base)) as ReturnType<typeof template>;
    expect(edited.parameters.p.defaultValue.value).toBe('{"n":2.0,"u":"\\u00e9","big":9007199254740993,"empty":{},"tags":["a","b"]}');
    expect(edited.parameters.p.conditionalValues.c.value).toBe(JSON_VALUE);
  });

  it("fills lines with long lists of numbers", () => {
    const list = Array.from({ length: 200 }, (_, i) => 1000 + i);
    const base = text(JSON.stringify({ list }));
    const shown = expandTemplate(base);
    expect(shown.split("\n").length).toBeLessThan(80);
    expect(Math.max(...shown.split("\n").map((l) => l.length))).toBeLessThan(125);
    expect(collapseTemplate(shown, base)).toBe(base);
  });

  it("leaves other types, simple values and broken text alone", () => {
    for (const base of [text('{"a":1}', "STRING"), text("1"), text('"x"'), text(""), text("{ broken"), "{ broken", "[]"]) {
      expect(expandTemplate(base)).toBe(base);
      expect(collapseTemplate(base, base)).toBe(base);
    }
  });
});
