import type { RemoteConfigTemplate } from "../../core";
import { diffTrees, isContainer, parseJsonTree, type JsonChange, type JsonNode } from "./rcJsonTree";
import { isObj, listConditions, listParameters, setConditionalValue, setDefaultValue, valueKind, valueText, type ParamRef } from "./rcTableModel";

/** One value of a parameter: its default (`condition: null`) or the one for a condition. */
export interface RcSlot extends ParamRef {
  condition: string | null;
}

export interface JsonSlot extends RcSlot {
  text: string;
  tree: JsonNode;
}

export const slotId = (s: RcSlot) => JSON.stringify([s.group, s.key, s.condition]);

/** The last trees read, by text: a template is read again on every render and its values are large. */
const cache = new Map<string, JsonNode | null>();
function treeOf(text: string): JsonNode | null {
  let tree = cache.get(text);
  if (tree === undefined) {
    tree = parseJsonTree(text);
    if (cache.size >= 16) cache.delete(cache.keys().next().value!);
    cache.set(text, tree);
  }
  return tree;
}

/** The values of JSON parameters that hold an object or a list with content. */
export function jsonSlots(template: RemoteConfigTemplate): JsonSlot[] {
  return listParameters(template).flatMap(({ key, group, param }) => {
    if (param.valueType !== "JSON") return [];
    const values: [string | null, unknown][] = [[null, param.defaultValue], ...(isObj(param.conditionalValues) ? Object.entries(param.conditionalValues) : [])];
    return values.flatMap(([condition, value]) => {
      const text = valueKind(value) === "value" ? valueText(value) : "";
      const tree = text ? treeOf(text) : null;
      return tree && isContainer(tree) && tree.children.length > 0 ? [{ key, group, condition, text, tree }] : [];
    });
  });
}

/** Rewrites the text of one value, always from the latest template. */
export function editSlot(template: RemoteConfigTemplate, slot: RcSlot, update: (text: string) => string): RemoteConfigTemplate {
  const row = listParameters(template).find((r) => r.key === slot.key && r.group === slot.group);
  if (!row) return template;
  const values = isObj(row.param.conditionalValues) ? row.param.conditionalValues : {};
  const current = slot.condition === null ? row.param.defaultValue : values[slot.condition];
  if (valueKind(current) !== "value") return template;
  const value = { value: update(valueText(current)) };
  return slot.condition === null ? setDefaultValue(template, slot, value) : setConditionalValue(template, slot, slot.condition, value);
}

export interface EntryChange {
  type: "parameter" | "condition" | "order" | "other";
  name: string;
  kind: "added" | "removed" | "changed";
  /** Field-level changes of JSON values, with the condition each belongs to. */
  fields: { condition: string | null; changes: JsonChange[] }[];
}

const same = (a: unknown, b: unknown): boolean => {
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isObj(a)) return a === b;
  return isObj(b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => k in b && same(a[k], b[k]));
};

/** What publishing `draft` over `base` changes, for the review before publishing. */
export function templateChanges(base: RemoteConfigTemplate, draft: RemoteConfigTemplate): EntryChange[] {
  const out: EntryChange[] = [];
  const compare = (type: "parameter" | "condition", before: Map<string, unknown>, after: Map<string, unknown>, fields: (id: string) => EntryChange["fields"]) => {
    for (const [name, value] of after) {
      if (!before.has(name)) out.push({ type, name, kind: "added", fields: [] });
      else if (!same(before.get(name), value)) out.push({ type, name, kind: "changed", fields: fields(name) });
    }
    for (const name of before.keys()) if (!after.has(name)) out.push({ type, name, kind: "removed", fields: [] });
  };
  const nameOf = (r: ParamRef) => (r.group === null ? r.key : `${r.group}/${r.key}`);
  const params = (t: RemoteConfigTemplate) => new Map(listParameters(t).map((r) => [nameOf(r), r.param]));
  const oldSlots = new Map(jsonSlots(base).map((s) => [slotId(s), s]));
  const newSlots = jsonSlots(draft);
  compare("parameter", params(base), params(draft), (name) =>
    newSlots.filter((s) => nameOf(s) === name).flatMap((s) => {
      const was = oldSlots.get(slotId(s));
      const changes = was ? diffTrees(was.tree, s.tree) : [];
      return changes.length > 0 ? [{ condition: s.condition, changes }] : [];
    }),
  );
  const conditions = (t: RemoteConfigTemplate) => new Map(listConditions(t).map((c) => [c.name as string, c]));
  const before = conditions(base);
  const after = conditions(draft);
  compare("condition", before, after, () => []);
  const shared = (a: Map<string, unknown>, b: Map<string, unknown>) => [...a.keys()].filter((n) => b.has(n));
  if (!same(shared(before, after), shared(after, before))) out.push({ type: "order", name: "", kind: "changed", fields: [] });
  // Anything else (group descriptions, fields this app does not know) is still published, so it is named.
  const groups = (t: RemoteConfigTemplate) =>
    isObj(t.parameterGroups) ? Object.fromEntries(Object.entries(t.parameterGroups).map(([k, g]) => [k, isObj(g) ? { ...g, parameters: null } : g])) : {};
  if (!same(groups(base), groups(draft))) out.push({ type: "other", name: "parameterGroups", kind: "changed", fields: [] });
  const known = new Set(["parameters", "parameterGroups", "conditions", "version"]);
  for (const k of new Set([...Object.keys(base), ...Object.keys(draft)])) {
    if (!known.has(k) && !same(base[k], draft[k])) out.push({ type: "other", name: k, kind: k in base ? (k in draft ? "changed" : "removed") : "added", fields: [] });
  }
  return out;
}
