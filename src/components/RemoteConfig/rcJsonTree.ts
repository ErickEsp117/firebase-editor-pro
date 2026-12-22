/**
 * Position-aware JSON model behind the Remote Config explorer. Edits replace only the characters of the
 * edited value, so every other number, escape, key order and space of the stored text stays as it was.
 */
export type JsonKind = "string" | "number" | "boolean" | "null" | "array" | "map";
export type JsonPath = (string | number)[];

export interface JsonNode {
  kind: JsonKind;
  start: number;
  end: number;
  /** Decoded text of a scalar; numbers keep their exact source text. */
  text: string;
  children: { seg: string | number; node: JsonNode }[];
  /** Scalars inside (an empty container counts as one). */
  leaves: number;
}

const WS = /[ \t\n\r]*/y;
const NUMBER = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const STRING = /"(?:[^"\\]|\\.)*"/y;

/** Null when the text is not valid JSON. */
export function parseJsonTree(text: string): JsonNode | null {
  try {
    JSON.parse(text);
  } catch {
    return null;
  }
  // The text is valid from here on, so the scanner never has to report errors.
  let i = 0;
  const take = (re: RegExp) => {
    re.lastIndex = i;
    const m = re.exec(text)?.[0] ?? "";
    i += m.length;
    return m;
  };
  const value = (): JsonNode => {
    take(WS);
    const start = i;
    const c = text[i];
    const scalar = (kind: JsonKind, shown: string): JsonNode => ({ kind, start, end: i, text: shown, children: [], leaves: 1 });
    if (c === '"') return scalar("string", JSON.parse(take(STRING)) as string);
    if (c === "t" || c === "f" || c === "n") {
      const word = c === "f" ? "false" : c === "t" ? "true" : "null";
      i += word.length;
      return scalar(c === "n" ? "null" : "boolean", word);
    }
    if (c !== "{" && c !== "[") return scalar("number", take(NUMBER));
    const map = c === "{";
    const children: JsonNode["children"] = [];
    i++;
    take(WS);
    while (text[i] !== "}" && text[i] !== "]") {
      let seg: string | number = children.length;
      if (map) {
        seg = JSON.parse(take(STRING)) as string;
        take(WS);
        i++; // ":"
      }
      children.push({ seg, node: value() });
      take(WS);
      if (text[i] === ",") i++;
      take(WS);
    }
    i++;
    return { kind: map ? "map" : "array", start, end: i, text: "", children, leaves: children.reduce((n, x) => n + x.node.leaves, 0) || 1 };
  };
  return value();
}

export const isContainer = (n: JsonNode) => n.kind === "map" || n.kind === "array";
/** A list with only simple values, shown as compact chips. */
export const isScalarList = (n: JsonNode) => n.kind === "array" && n.children.length > 0 && n.children.every((c) => !isContainer(c.node));

export function nodeAt(root: JsonNode, path: JsonPath): JsonNode | null {
  let cur: JsonNode | undefined = root;
  // A repeated key resolves to its last value, like JSON.parse.
  for (const seg of path) cur = cur?.children.filter((c) => c.seg === seg).at(-1)?.node;
  return cur ?? null;
}

/** Identifies a path unambiguously, even when keys contain dots. */
export const pathId = (path: JsonPath) => JSON.stringify(path);
export const pathLabel = (path: JsonPath) => path.map((s) => (typeof s === "number" ? `[${s + 1}]` : s)).join(" › ");

const splice = (text: string, start: number, end: number, raw: string) => text.slice(0, start) + raw + text.slice(end);

function edit(text: string, path: JsonPath, change: (node: JsonNode) => string): string {
  const root = parseJsonTree(text);
  const node = root && nodeAt(root, path);
  return node ? change(node) : text;
}

/** Replaces the value at `path` with `raw` (JSON text). An unknown path leaves the text alone. */
export const replaceAt = (text: string, path: JsonPath, raw: string) => edit(text, path, (n) => splice(text, n.start, n.end, raw));

export const removeItem = (text: string, path: JsonPath, index: number) =>
  edit(text, path, ({ children }) => {
    const item = children[index]?.node;
    if (!item) return text;
    const next = children[index + 1]?.node;
    if (next) return splice(text, item.start, next.start, "");
    return splice(text, children[index - 1]?.node.end ?? item.start, item.end, "");
  });

export const appendItems = (text: string, path: JsonPath, raws: string[]) =>
  edit(text, path, (list) => {
    const [a, b] = list.children.slice(-2).map((c) => c.node);
    if (!a) return splice(text, list.start, list.end, `[${raws.join(",")}]`);
    const last = b ?? a;
    const separator = b ? text.slice(a.end, b.start) : ",";
    return splice(text, last.end, last.end, raws.map((r) => separator + r).join(""));
  });

const JSON_NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;
const isWhole = (s: string) => /^-?\d+$/.test(s);

/**
 * JSON text for a value typed by the user, keeping the kind of the value it replaces; null when it does not
 * fit. Whole and decimal numbers stay so ("1.0" edited to "2" is "2.0"): typed clients read them differently.
 */
export function rawFor(like: JsonNode, typed: string): string | null {
  if (like.kind === "string") return JSON.stringify(typed);
  if (like.kind === "boolean") return typed === "true" || typed === "false" ? typed : null;
  if (like.kind !== "number") return null;
  const s = typed.trim();
  if (!JSON_NUMBER.test(s)) return null;
  if (isWhole(like.text)) return isWhole(s) ? s : null;
  return isWhole(s) ? `${s}.0` : s;
}

export interface Matches {
  /** Matching scalars and every container above them. */
  nodes: Set<JsonNode>;
  /** Matching scalars below each node. */
  count: Map<JsonNode, number>;
}

/** Scalars whose key path or value contains `query`. List positions are not part of the searched path. */
export function searchTree(root: JsonNode, query: string): Matches {
  const q = query.trim().toLowerCase();
  const out: Matches = { nodes: new Set(), count: new Map() };
  const visit = (node: JsonNode, path: string): number => {
    const n =
      node.children.length > 0
        ? node.children.reduce((sum, c) => sum + visit(c.node, typeof c.seg === "number" ? path : path ? `${path}.${c.seg}` : c.seg), 0)
        : Number(path.toLowerCase().includes(q) || node.text.toLowerCase().includes(q));
    if (n > 0) out.nodes.add(node);
    out.count.set(node, n);
    return n;
  };
  visit(root, "");
  return out;
}

export type JsonChange = { path: JsonPath } & (
  | { kind: "added"; after: JsonNode }
  | { kind: "removed"; before: JsonNode }
  | { kind: "changed"; before: JsonNode; after: JsonNode }
  /** A list of simple values; both empty when only the order changed. */
  | { kind: "list"; added: string[]; removed: string[] }
);

const signatures = new WeakMap<JsonNode, string>();
/** Equal for equal content: spaces and key order do not count, "1" and "1.0" are different. */
function signature(n: JsonNode): string {
  let s = signatures.get(n);
  if (s === undefined) {
    if (n.kind === "map") s = `{${n.children.map((c) => `${JSON.stringify(c.seg)}:${signature(c.node)}`).sort().join()}}`;
    else if (n.kind === "array") s = `[${n.children.map((c) => signature(c.node)).join()}]`;
    else s = n.kind === "string" ? JSON.stringify(n.text) : n.text;
    signatures.set(n, s);
  }
  return s;
}

/** Items of `a` that `b` does not have, counting repetitions. */
function missingFrom(a: JsonNode, b: JsonNode): string[] {
  const left = new Map<string, number>();
  for (const { node } of b.children) left.set(signature(node), (left.get(signature(node)) ?? 0) + 1);
  return a.children.flatMap(({ node }) => {
    const n = left.get(signature(node)) ?? 0;
    if (n === 0) return [node.text];
    left.set(signature(node), n - 1);
    return [];
  });
}

/** Differences from `before` to `after`, one per field. */
export function diffTrees(before: JsonNode, after: JsonNode, path: JsonPath = []): JsonChange[] {
  if (signature(before) === signature(after)) return [];
  if (before.kind === "map" && after.kind === "map") {
    const old = new Map(before.children.map((c) => [c.seg, c.node]));
    const now = new Map(after.children.map((c) => [c.seg, c.node]));
    return [
      ...[...now].flatMap(([seg, node]): JsonChange[] => {
        const was = old.get(seg);
        return was ? diffTrees(was, node, [...path, seg]) : [{ kind: "added", path: [...path, seg], after: node }];
      }),
      ...[...old].filter(([seg]) => !now.has(seg)).map(([seg, node]): JsonChange => ({ kind: "removed", path: [...path, seg], before: node })),
    ];
  }
  if (before.kind === "array" && after.kind === "array") {
    const simple = (n: JsonNode) => n.children.length === 0 || isScalarList(n);
    if (simple(before) && simple(after)) return [{ kind: "list", path, added: missingFrom(after, before), removed: missingFrom(before, after) }];
    // Equal items at both ends are skipped, so inserting one item does not mark all the following ones.
    const a = before.children.map((c) => c.node);
    const b = after.children.map((c) => c.node);
    let head = 0;
    while (head < a.length && head < b.length && signature(a[head]) === signature(b[head])) head++;
    let tail = 0;
    while (tail < a.length - head && tail < b.length - head && signature(a[a.length - 1 - tail]) === signature(b[b.length - 1 - tail])) tail++;
    const out: JsonChange[] = [];
    for (let i = head; i < Math.max(a.length, b.length) - tail; i++) {
      const was = i < a.length - tail ? a[i] : undefined;
      const now = i < b.length - tail ? b[i] : undefined;
      if (was && now) out.push(...diffTrees(was, now, [...path, i]));
      else if (now) out.push({ kind: "added", path: [...path, i], after: now });
      else if (was) out.push({ kind: "removed", path: [...path, i], before: was });
    }
    return out;
  }
  return [{ kind: "changed", path, before, after }];
}
