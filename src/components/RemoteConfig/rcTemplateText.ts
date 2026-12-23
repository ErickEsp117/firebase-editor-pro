import { isContainer, isScalarList, parseJsonTree, type JsonNode } from "./rcJsonTree";

/**
 * Remote Config stores a JSON value as a string, so the raw template shows it as one long escaped line.
 * The JSON view shows those values as real JSON and turns them back into strings on every edit.
 */

const child = (node: JsonNode | undefined, key: string) => node?.children.filter((c) => c.seg === key).at(-1)?.node;

/** Every `value` of the parameters of type JSON, by its position in the template. */
function jsonValues(root: JsonNode): Map<string, JsonNode> {
  const out = new Map<string, JsonNode>();
  const collect = (params: JsonNode | undefined, at: string) => {
    for (const { seg, node: param } of params?.children ?? []) {
      if (child(param, "valueType")?.text !== "JSON") continue;
      const add = (holder: JsonNode | undefined, name: string | null) => {
        const value = child(holder, "value");
        if (value) out.set(JSON.stringify([at, seg, name]), value);
      };
      add(child(param, "defaultValue"), null);
      for (const c of child(param, "conditionalValues")?.children ?? []) add(c.node, String(c.seg));
    }
  };
  collect(child(root, "parameters"), "parameters");
  for (const g of child(root, "parameterGroups")?.children ?? []) collect(child(g.node, "parameters"), `group:${g.seg}`);
  return out;
}

const LINE = 100;

/** Re-indents without touching any value; a map of string nodes to the JSON they hold is written in their place. */
function print(node: JsonNode, source: string, indent: string, nested: Map<JsonNode, { tree: JsonNode; text: string }> | null): string {
  const inner = nested?.get(node);
  if (inner) return print(inner.tree, inner.text, indent, null);
  if (!isContainer(node)) return source.slice(node.start, node.end);
  const [open, close] = node.kind === "map" ? "{}" : "[]";
  if (node.children.length === 0) return open + close;
  const deeper = `${indent}  `;
  const items = node.children.map((c) => (node.kind === "map" ? `${JSON.stringify(c.seg)}: ` : "") + print(c.node, source, deeper, nested));
  // Lists of numbers inside a value fill each line: thousands of ids would otherwise take a line each.
  if (!nested && isScalarList(node) && node.children.every((c) => c.node.kind === "number")) {
    const lines: string[] = [];
    let line = "";
    for (const item of items) {
      if (line && line.length + item.length > LINE) {
        lines.push(line);
        line = "";
      }
      line += (line ? ", " : "") + item;
    }
    lines.push(line);
    return lines.length === 1 ? `[${line}]` : `[\n${deeper}${lines.join(`,\n${deeper}`)}\n${indent}]`;
  }
  return `${open}\n${deeper}${items.join(`,\n${deeper}`)}\n${indent}${close}`;
}

const minify = (node: JsonNode, source: string): string =>
  !isContainer(node)
    ? source.slice(node.start, node.end)
    : node.kind === "map"
      ? `{${node.children.map((c) => `${JSON.stringify(c.seg)}:${minify(c.node, source)}`).join()}}`
      : `[${node.children.map((c) => minify(c.node, source)).join()}]`;

/** The template formatted, with JSON values as real JSON. Text that is not valid JSON is returned as it is. */
export function expandTemplate(text: string): string {
  const root = parseJsonTree(text);
  if (!root) return text;
  const nested = new Map<JsonNode, { tree: JsonNode; text: string }>();
  for (const node of jsonValues(root).values()) {
    const tree = node.kind === "string" ? parseJsonTree(node.text) : null;
    // A simple value stays a string: "1" and 1 could not be told apart afterwards.
    if (tree && isContainer(tree)) nested.set(node, { tree, text: node.text });
  }
  return print(root, text, "", nested);
}

/**
 * The template to publish for an expanded text. A value with the same content as in `baseText` keeps its
 * original string, so looking at the template or formatting it is not a change.
 */
export function collapseTemplate(expanded: string, baseText: string): string {
  const root = parseJsonTree(expanded);
  if (!root) return expanded;
  const base = parseJsonTree(baseText);
  const originals = base ? jsonValues(base) : new Map<string, JsonNode>();
  const values = [...jsonValues(root)].filter(([, n]) => isContainer(n)).sort(([, a], [, b]) => a.start - b.start);
  let out = "";
  let from = 0;
  for (const [id, node] of values) {
    let value = minify(node, expanded);
    const original = originals.get(id);
    const tree = original?.kind === "string" ? parseJsonTree(original.text) : null;
    if (original && tree && minify(tree, original.text) === value) value = original.text;
    out += expanded.slice(from, node.start) + JSON.stringify(value);
    from = node.end;
  }
  return out + expanded.slice(from);
}
