import { describe, expect, it } from "vitest";
import { appendItems, diffTrees, nodeAt, parseJsonTree, pathLabel, rawFor, removeItem, replaceAt, searchTree, type JsonChange } from "../rcJsonTree";

const tree = (v: unknown) => parseJsonTree(typeof v === "string" ? v : JSON.stringify(v))!;
const diff = (a: unknown, b: unknown) => diffTrees(tree(a), tree(b));
const paths = (changes: JsonChange[]) => changes.map((c) => `${c.kind} ${pathLabel(c.path)}`);

// Everything a re-serialization would alter: number text, escapes, integer-like key order, spaces.
const EXACT = '{ "b": 1.0, "1": 9007199254740993,"u":"\\u00e9 \\"{[,:" ,"list":[1, 2, 3],"empty":{},"o":{"a.b":true,"n":null}}';

describe("rcJsonTree", () => {
  it("reads every kind of value with its exact position and source text", () => {
    const root = tree(EXACT);
    expect(root.children.map((c) => c.seg)).toEqual(["b", "1", "u", "list", "empty", "o"]);
    expect(nodeAt(root, ["b"])!.text).toBe("1.0");
    expect(nodeAt(root, ["1"])!.text).toBe("9007199254740993");
    expect(nodeAt(root, ["u"])!.text).toBe('é "{[,:');
    expect(root.leaves).toBe(9);
    for (const { node } of root.children) expect(() => JSON.parse(EXACT.slice(node.start, node.end)) as unknown).not.toThrow();
    expect(parseJsonTree("{ broken")).toBeNull();
    expect(parseJsonTree("")).toBeNull();
    expect(tree(" [ ] ").children).toEqual([]);
    expect(nodeAt(tree('{"a":1,"a":2}'), ["a"])!.text).toBe("2");
  });

  it("changes only the edited characters", () => {
    expect(replaceAt(EXACT, ["o", "a.b"], "false")).toBe(EXACT.replace("true", "false"));
    expect(replaceAt(EXACT, ["missing"], "1")).toBe(EXACT);
    expect(removeItem(EXACT, ["list"], 0)).toBe(EXACT.replace("[1, 2, 3]", "[2, 3]"));
    expect(removeItem(EXACT, ["list"], 2)).toBe(EXACT.replace("[1, 2, 3]", "[1, 2]"));
    expect(removeItem("[1]", [], 0)).toBe("[]");
    expect(appendItems(EXACT, ["list"], ["4", "5"])).toBe(EXACT.replace("[1, 2, 3]", "[1, 2, 3, 4, 5]"));
    expect(appendItems("[1]", [], ["2"])).toBe("[1,2]");
    expect(appendItems("[]", [], ["1", "2"])).toBe("[1,2]");
  });

  it("keeps the kind of the value that is edited", () => {
    const [int, dec, text] = tree('[1,1.5,"x"]').children.map((c) => c.node);
    expect(rawFor(int, "7")).toBe("7");
    expect(rawFor(int, "7.5")).toBeNull();
    expect(rawFor(int, "007")).toBeNull();
    expect(rawFor(dec, "2")).toBe("2.0");
    expect(rawFor(text, 'a"b')).toBe('"a\\"b"');
  });

  it("finds values by key path or content, not by list position", () => {
    const root = tree({ home: { banner: { title: "Hola" }, ids: [10, 20] }, other: { x: 1 } });
    const count = (q: string) => searchTree(root, q).count.get(root);
    expect(count("BANNER")).toBe(1);
    expect(count("home.banner")).toBe(1);
    expect(count("hol")).toBe(1);
    expect(count("ids")).toBe(2);
    expect(count("0")).toBe(2);
    expect(count("zzz")).toBe(0);
  });

  it("lists differences by field, ignoring key order and spaces", () => {
    expect(diff('{"a":1,"b":[1,2]}', '{ "b": [1, 2], "a": 1 }')).toEqual([]);
    expect(paths(diff('{"a":1}', '{"a":1.0}'))).toEqual(["changed a"]);
    expect(paths(diff({ a: { x: 1, y: 2 } }, { a: { x: 3, z: 4 } }))).toEqual(["changed a › x", "added a › z", "removed a › y"]);
    expect(diff({ ids: [1, 2, 2, 3] }, { ids: [2, 3, 4] })).toEqual([{ kind: "list", path: ["ids"], added: ["4"], removed: ["1", "2"] }]);
    expect(diff([1, 2], [2, 1])).toEqual([{ kind: "list", path: [], added: [], removed: [] }]);
  });

  it("does not mark the items that follow an inserted or removed one", () => {
    const items = [{ n: "a" }, { n: "b" }, { n: "c" }];
    expect(paths(diff(items, [{ n: "new" }, ...items]))).toEqual(["added [1]"]);
    expect(paths(diff(items, [items[0], items[2]]))).toEqual(["removed [2]"]);
    expect(paths(diff(items, [items[0], { n: "z" }, items[2]]))).toEqual(["changed [2] › n"]);
  });
});
