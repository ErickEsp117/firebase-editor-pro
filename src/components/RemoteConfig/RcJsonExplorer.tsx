import { ArrowLeft, ChevronRight, Search, X } from "lucide-react";
import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { RemoteConfigTemplate } from "../../core";
import { CommitInput } from "../DocumentEditor/CommitInput";
import { ChangeList } from "./RcChanges";
import { editSlot, jsonSlots, slotId, type JsonSlot, type RcSlot } from "./rcExplorerModel";
import {
  appendItems, diffTrees, isContainer, isScalarList, pathId, rawFor, removeItem, replaceAt, searchTree,
  type JsonChange, type JsonNode, type JsonPath, type Matches,
} from "./rcJsonTree";

type Update = (update: (current: RemoteConfigTemplate) => RemoteConfigTemplate) => void;

interface Props {
  template: RemoteConfigTemplate;
  /** The published template, to mark and compare changes. */
  base: RemoteConfigTemplate | null;
  slot: RcSlot;
  description?: string;
  busy: boolean;
  /** Moves the focus here when the user opened it, not when it is the first thing shown. */
  focusOnOpen: boolean;
  onChange: Update;
  onSelect(slot: RcSlot): void;
  /** Opens the parameter dialog, where the whole JSON is editable as text. */
  onEditJson(): void;
  onClose(): void;
}

/** Containers with more values than this start collapsed. */
const AUTO_OPEN = 12;
/** Lists up to this length are edited value by value; longer ones as chips. */
const ROW_LIST = 50;
const CHIP_PAGE = 60;
const LONG_TEXT = 280;
const PUBLISHED = "published";

interface Section {
  id: string;
  label: string | null;
  path: JsonPath;
  nodes: JsonNode["children"];
}

/** Top-level objects and lists are sections; loose top-level values share one. A list is a single section. */
function sectionsOf(root: JsonNode): Section[] {
  if (root.kind === "array") return [{ id: "", label: null, path: [], nodes: root.children }];
  const loose = root.children.filter((c) => !isContainer(c.node));
  return [
    ...(loose.length > 0 ? [{ id: "", label: null, path: [], nodes: loose }] : []),
    ...root.children.filter((c) => isContainer(c.node)).map((c) => ({ id: pathId([c.seg]), label: String(c.seg), path: [c.seg], nodes: [c] })),
  ];
}

/** Paths of the changed fields and of every container above them. */
function touchedPaths(changes: JsonChange[]): Set<string> {
  const out = new Set<string>();
  for (const { path } of changes) for (let i = 1; i <= path.length; i++) out.add(pathId(path.slice(0, i)));
  return out;
}

interface RowContext {
  query: string;
  matches: Matches | null;
  touched: Set<string>;
  editing: boolean;
  isOpen(path: JsonPath, node: JsonNode): boolean;
  toggle(path: JsonPath, node: JsonNode): void;
  edit(update: (text: string) => string): void;
}

/** Reads one JSON parameter by sections, with search, typed editing and comparison against another value. */
export function RcJsonExplorer({ template, base, slot, description, busy, focusOnOpen, onChange, onSelect, onEditJson, onClose }: Props) {
  const { t } = useTranslation();
  const [input, setInput] = useState("");
  const query = useDeferredValue(input.trim());
  const [picked, setPicked] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [against, setAgainst] = useState("");
  /** "Expand all" or "Collapse all", until the search changes: new results are always shown. */
  const [allOpen, setAllOpen] = useState<{ query: string; open: boolean } | null>(null);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  const slots = useMemo(() => jsonSlots(template), [template]);
  const published = useMemo(() => (base ? jsonSlots(base).find((s) => slotId(s) === slotId(slot)) : undefined), [base, slot]);
  const current = slots.find((s) => slotId(s) === slotId(slot))!;
  const root = current.tree;
  const matches = useMemo(() => (query ? searchTree(root, query) : null), [root, query]);
  const unpublished = useMemo(() => (published ? diffTrees(published.tree, root) : []), [published, root]);
  const touched = useMemo(() => touchedPaths(unpublished), [unpublished]);

  const others = slots.filter((s) => s !== current);
  const other: JsonSlot | undefined = against === PUBLISHED ? published : others.find((s) => slotId(s) === against);
  const slotLabel = (s: RcSlot) => `${s.key} · ${s.condition ?? t("rc.table.colDefault")}`;

  const sections = useMemo(() => sectionsOf(root), [root]);
  const countOf = (s: Section) => s.nodes.reduce((n, c) => n + (matches ? (matches.count.get(c.node) ?? 0) : c.node.leaves), 0);
  const total = matches ? (matches.count.get(root) ?? 0) : root.leaves;
  // A search moves to the first section with results unless the chosen one has some.
  const chosen = sections.find((s) => s.id === picked) ?? sections[0];
  const active = matches && countOf(chosen) === 0 ? (sections.find((s) => countOf(s) > 0) ?? chosen) : chosen;

  const toggleKey = (path: JsonPath) => `${query}\n${pathId(path)}`;
  const ctx: RowContext = {
    query,
    matches,
    touched,
    editing: editing && !busy,
    isOpen: (path, node) => toggled[toggleKey(path)] ?? (allOpen?.query === query ? allOpen.open : null) ?? (matches !== null || path.length === 1 || node.leaves <= AUTO_OPEN),
    toggle: (path, node) => setToggled({ ...toggled, [toggleKey(path)]: !ctx.isOpen(path, node) }),
    edit: (update) => onChange((cur) => editSlot(cur, slot, update)),
  };
  const setAll = (open: boolean) => {
    setAllOpen({ query, open });
    setToggled({});
  };
  const label = (s: Section) => s.label ?? t(root.kind === "array" ? "rc.explorer.list" : "rc.explorer.general");

  return (
    <section data-testid="rc-explorer" aria-labelledby="rc-explorer-title" className="space-y-3">
      <div className="flex flex-wrap items-start gap-3">
        <button type="button" data-testid="rc-explorer-back" className="btn inline-flex items-center gap-1.5" autoFocus={focusOnOpen} onClick={onClose}>
          <ArrowLeft size={14} aria-hidden="true" />
          {t("rc.explorer.back")}
        </button>
        <div className="min-w-[14rem] flex-1">
          <h3 id="rc-explorer-title" className="break-all font-mono text-lg font-semibold">{slot.key}</h3>
          {description && <p className="whitespace-pre-wrap text-sm text-fg-muted">{description}</p>}
        </div>
        <button type="button" data-testid="rc-explorer-json" className="btn" disabled={busy} onClick={onEditJson}>{t("rc.explorer.editJson")}</button>
        <button type="button" data-testid="rc-explorer-edit" aria-pressed={editing} className={editing ? "btn-primary" : "btn"} disabled={busy} onClick={() => setEditing(!editing)}>
          {t(editing ? "rc.explorer.doneEditing" : "rc.explorer.edit")}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {slots.length > 1 && (
          <select data-testid="rc-explorer-slot" aria-label={t("rc.explorer.valueShown")} title={t("rc.explorer.valueShown")} value={slotId(slot)} className="max-w-full rounded-md border border-line bg-surface px-3 py-2 text-sm font-medium"
            onChange={(e) => onSelect(slots.find((s) => slotId(s) === e.target.value)!)}>
            {slots.map((s) => <option key={slotId(s)} value={slotId(s)}>{slotLabel(s)}</option>)}
          </select>
        )}
        <label className="relative min-w-[16rem] flex-1">
          <span className="sr-only">{t("rc.explorer.search")}</span>
          <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-muted" />
          <input type="search" data-testid="rc-explorer-search" value={input} onChange={(e) => setInput(e.target.value)} placeholder={t("rc.explorer.search")}
            className="w-full rounded-md border border-line bg-surface py-2 pl-9 pr-3" />
        </label>
        {(published || others.length > 0) && (
          <select data-testid="rc-explorer-compare" aria-label={t("rc.explorer.compare")} value={other ? against : ""} className="max-w-full rounded-md border border-line bg-surface px-3 py-2 text-sm"
            onChange={(e) => setAgainst(e.target.value)}>
            <option value="">{t("rc.explorer.compare")}</option>
            {published && <option value={PUBLISHED}>{t("rc.explorer.published")}</option>}
            {others.map((s) => <option key={slotId(s)} value={slotId(s)}>{slotLabel(s)}</option>)}
          </select>
        )}
      </div>

      {other ? (
        <Comparison key={slotId(other) + against} before={other} after={current} query={query} title={against === PUBLISHED ? t("rc.explorer.published") : slotLabel(other)} onClose={() => setAgainst("")} />
      ) : (
        <>
          <p role="status" data-testid="rc-explorer-status" className="text-xs text-fg-muted">
            {matches ? t("rc.explorer.matchCount", { count: total }) : t("rc.explorer.valueCount", { count: total })}
            {unpublished.length > 0 && <span className="text-warning"> · {t("rc.explorer.changedCount", { count: unpublished.length })}</span>}
          </p>
          {matches && total === 0 ? null : (
            <div key={slotId(slot)} className="grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
              <nav aria-label={t("rc.explorer.sections")} className="rc-sections">
                {sections.map((s) => {
                  const count = countOf(s);
                  return (
                    <button key={s.id} type="button" data-testid={`rc-section:${s.label ?? ""}`} aria-current={s === active} disabled={count === 0} onClick={() => setPicked(s.id)}>
                      <span className="min-w-0 truncate" title={label(s)}>{label(s)}</span>
                      {s.nodes.some((c) => touched.has(pathId([c.seg]))) && <span role="img" aria-label={t("rc.explorer.modified")} className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />}
                      <span className="ml-auto text-xs tabular-nums text-fg-muted">{count}</span>
                    </button>
                  );
                })}
              </nav>
              <div className="min-w-0 rounded-lg border border-line bg-surface">
                <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
                  <h4 className="mr-auto min-w-0 break-words text-base font-semibold">{label(active)}</h4>
                  <button type="button" data-testid="rc-explorer-expand" className="btn" onClick={() => setAll(true)}>{t("rc.explorer.expandAll")}</button>
                  <button type="button" data-testid="rc-explorer-collapse" className="btn" onClick={() => setAll(false)}>{t("rc.explorer.collapseAll")}</button>
                </div>
                <div className="px-3 py-1">
                  {/* A section shows its content directly; only loose values and list items are rows of their own. */}
                  {active.label !== null
                    ? <Content node={active.nodes[0].node} path={active.path} ctx={ctx} />
                    : <Rows items={active.nodes} path={active.path} ctx={ctx} />}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Comparison({ before, after, query, title, onClose }: { before: JsonSlot; after: JsonSlot; query: string; title: string; onClose(): void }) {
  const { t } = useTranslation();
  const all = useMemo(() => diffTrees(before.tree, after.tree), [before.tree, after.tree]);
  const q = query.toLowerCase();
  const texts = (c: JsonChange) => (c.kind === "list" ? [...c.added, ...c.removed] : [("before" in c && c.before.text) || "", ("after" in c && c.after.text) || ""]);
  const shown = q ? all.filter((c) => c.path.filter((s) => typeof s === "string").join(".").toLowerCase().includes(q) || texts(c).some((x) => x.toLowerCase().includes(q))) : all;
  return (
    <div data-testid="rc-comparison" className="space-y-2 rounded-lg border border-line bg-surface p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="mr-auto text-sm">
          <span className="font-medium">{t("rc.explorer.differences", { count: shown.length })}</span>{" "}
          <span className="text-fg-muted">{t("rc.explorer.comparedWith", { name: title })}</span>
        </p>
        <button type="button" data-testid="rc-comparison-close" className="btn" onClick={onClose}>{t("rc.explorer.closeComparison")}</button>
      </div>
      <ChangeList key={query} changes={shown} />
    </div>
  );
}

function Rows({ items, path, ctx }: { items: JsonNode["children"]; path: JsonPath; ctx: RowContext }) {
  const visible = ctx.matches ? items.filter((c) => ctx.matches!.nodes.has(c.node)) : items;
  return (
    <ul className="rc-rows">
      {visible.map((c, i) => <Row key={`${i}/${c.seg}`} seg={c.seg} node={c.node} path={[...path, c.seg]} ctx={ctx} />)}
    </ul>
  );
}

function Content({ node, path, ctx }: { node: JsonNode; path: JsonPath; ctx: RowContext }) {
  const { t } = useTranslation();
  if (node.children.length === 0) return <p className="py-2 text-sm italic text-fg-muted">{t("rc.visual.emptyValue")}</p>;
  if (isScalarList(node) && !(ctx.editing && node.children.length <= ROW_LIST)) return <Chips node={node} path={path} ctx={ctx} />;
  return (
    <>
      <Rows items={node.children} path={path} ctx={ctx} />
      {ctx.editing && isScalarList(node) && <AddItems node={node} path={path} ctx={ctx} />}
    </>
  );
}

/** A short text that tells the items of a list apart, such as their name. */
const hint = (node: JsonNode) => node.children.find((c) => c.node.kind === "string" && c.node.text !== "" && c.node.text.length <= 60)?.node.text;

function Row({ seg, node, path, ctx }: { seg: string | number; node: JsonNode; path: JsonPath; ctx: RowContext }) {
  const { t } = useTranslation();
  const name = typeof seg === "number" ? String(seg + 1) : seg;
  const id = path.join(".");
  const changed = ctx.touched.has(pathId(path));
  const title = <Highlight text={name} query={typeof seg === "number" ? "" : ctx.query} />;
  const mark = changed && <span className="sr-only">{t("rc.explorer.modified")}</span>;
  if (!isContainer(node)) {
    return (
      <li data-testid={`rc-row:${id}`} data-changed={changed} className="rc-row grid gap-x-4 gap-y-1 py-2 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <span className="min-w-0 break-words font-mono text-sm text-fg-muted">{title}{mark}</span>
        <span className="flex min-w-0 items-start gap-2">
          <Scalar node={node} name={name} path={path} ctx={ctx} />
          {ctx.editing && typeof seg === "number" && <RemoveItem value={node.text} onClick={() => ctx.edit((text) => removeItem(text, path.slice(0, -1), seg))} />}
        </span>
      </li>
    );
  }
  const open = ctx.isOpen(path, node);
  const about = typeof seg === "number" ? hint(node) : undefined;
  return (
    <li data-testid={`rc-row:${id}`} data-changed={changed} className="rc-row py-1">
      <button type="button" aria-expanded={open} data-testid={`rc-row-toggle:${id}`} className="flex w-full items-center gap-1.5 rounded py-1 text-left hover:bg-hover" onClick={() => ctx.toggle(path, node)}>
        <ChevronRight size={14} aria-hidden="true" className={`shrink-0 text-fg-muted ${open ? "rotate-90" : ""}`} />
        <span className="min-w-0 break-words font-mono text-sm font-semibold">{title}{mark}</span>
        {about && <span className="min-w-0 truncate text-sm text-fg-muted">{about}</span>}
        <span className="ml-auto shrink-0 text-xs text-fg-muted">
          {t(node.kind === "array" ? "editor.itemCount" : "editor.fieldCount", { count: node.children.length })}
        </span>
      </button>
      {open && <div className="ml-1.5 border-l border-line pl-4"><Content node={node} path={path} ctx={ctx} /></div>}
    </li>
  );
}

const COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

function Scalar({ node, name, path, ctx }: { node: JsonNode; name: string; path: JsonPath; ctx: RowContext }) {
  const { t } = useTranslation();
  const [full, setFull] = useState(false);
  const save = (typed: string) => {
    const raw = rawFor(node, typed);
    if (raw !== null) ctx.edit((text) => replaceAt(text, path, raw));
  };
  const label = t("editor.valueOf", { name });
  if (node.kind === "null") return <span className="font-mono text-sm italic text-fg-muted">null</span>;
  if (node.kind === "boolean") {
    if (ctx.editing) {
      return (
        <label className="inline-flex items-center gap-2 font-mono text-sm">
          <input type="checkbox" aria-label={label} data-testid={`rc-value:${path.join(".")}`} checked={node.text === "true"} onChange={(e) => save(String(e.target.checked))} />
          {node.text}
        </label>
      );
    }
    return <span className={`rounded-full px-2 py-0.5 font-mono text-xs font-medium ${node.text === "true" ? "bg-success/10 text-success" : "bg-hover text-fg-muted"}`}>{node.text}</span>;
  }
  if (ctx.editing) {
    return (
      <CommitInput scope="rc" value={node.text} label={label} testId={`rc-value:${path.join(".")}`} onCommit={save}
        validate={(s) => rawFor(node, s) !== null} multiline={node.text.length > 80} className={node.kind === "string" ? "w-full" : ""} />
    );
  }
  if (node.text === "") return <span className="text-sm italic text-fg-muted">{t("rc.visual.emptyValue")}</span>;
  const long = node.text.length > LONG_TEXT;
  // A match inside the hidden part of a long text would look like a wrong result.
  const matchAt = ctx.query ? node.text.toLowerCase().indexOf(ctx.query.toLowerCase()) : -1;
  const expanded = full || matchAt + ctx.query.length > LONG_TEXT;
  return (
    <span className={`min-w-0 text-sm ${node.kind === "number" ? "font-mono tabular-nums" : ""}`}>
      {COLOR.test(node.text) && <span aria-hidden="true" className="mr-2 inline-block h-3 w-3 rounded border border-line align-middle" style={{ background: node.text }} />}
      <span className="whitespace-pre-wrap [overflow-wrap:anywhere]"><Highlight text={long && !expanded ? `${node.text.slice(0, LONG_TEXT)}…` : node.text} query={ctx.query} /></span>
      {long && (full || !expanded) && (
        <button type="button" aria-expanded={full} className="ml-2 text-xs text-accent underline" onClick={() => setFull(!full)}>{t(full ? "rc.explorer.showLess" : "rc.explorer.showFull")}</button>
      )}
    </span>
  );
}

function Chips({ node, path, ctx }: { node: JsonNode; path: JsonPath; ctx: RowContext }) {
  const { t } = useTranslation();
  const [limit, setLimit] = useState(CHIP_PAGE);
  const items = ctx.matches ? node.children.filter((c) => ctx.matches!.nodes.has(c.node)) : node.children;
  return (
    <div data-testid={`rc-chips:${path.join(".")}`} className="space-y-2 py-2">
      <ul className="flex flex-wrap gap-1.5">
        {items.slice(0, limit).map(({ seg, node: item }) => (
          <li key={seg} className="inline-flex min-w-0 items-center gap-1 rounded bg-hover px-2 py-0.5 font-mono text-xs [overflow-wrap:anywhere]">
            {item.text === "" ? t("rc.visual.emptyValue") : <Highlight text={item.text} query={ctx.query} />}
            {ctx.editing && <RemoveItem value={item.text} onClick={() => ctx.edit((text) => removeItem(text, path, seg as number))} />}
          </li>
        ))}
      </ul>
      {items.length > limit && (
        <button type="button" data-testid={`rc-chips-more:${path.join(".")}`} className="btn" onClick={() => setLimit(limit + 500)}>
          {t("rc.explorer.showMore", { count: items.length - limit })}
        </button>
      )}
      {ctx.editing && <AddItems node={node} path={path} ctx={ctx} />}
    </div>
  );
}

function RemoveItem({ value, onClick }: { value: string; onClick(): void }) {
  const { t } = useTranslation();
  const label = t("editor.deleteEntry", { name: value });
  return (
    <button type="button" aria-label={label} title={label} className="shrink-0 rounded p-0.5 text-fg-muted hover:text-danger" onClick={onClick}>
      <X size={12} aria-hidden="true" />
    </button>
  );
}

/** Adds values like the ones in the list; several numbers can be pasted at once. */
function AddItems({ node, path, ctx }: { node: JsonNode; path: JsonPath; ctx: RowContext }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");
  const like = node.children[0].node;
  if (node.children.some((c) => c.node.kind !== like.kind) || like.kind === "null") return null;
  const typed = like.kind === "string" ? [draft] : draft.split(/[\s,;]+/).filter(Boolean);
  const raws = typed.map((s) => rawFor(like, s));
  const valid = draft.trim() !== "" && raws.every((r) => r !== null);
  return (
    <form className="flex flex-wrap items-center gap-2 py-2" onSubmit={(e) => {
      e.preventDefault();
      if (!valid) return;
      ctx.edit((text) => appendItems(text, path, raws as string[]));
      setDraft("");
    }}>
      <input data-testid={`rc-add:${path.join(".")}`} aria-label={t("editor.addItem")} value={draft} onChange={(e) => setDraft(e.target.value)} aria-invalid={draft.trim() !== "" && !valid}
        placeholder={t(like.kind === "number" ? "rc.explorer.addNumbers" : "editor.addItem")} className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1 font-mono text-sm" />
      <button type="submit" className="btn" disabled={!valid}>{t("editor.addItem")}</button>
    </form>
  );
}

function Highlight({ text, query }: { text: string; query: string }): ReactNode {
  const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (at < 0) return text;
  const end = at + query.length;
  return <>{text.slice(0, at)}<mark className="rounded-sm bg-warning/30 text-inherit">{text.slice(at, end)}</mark>{text.slice(end)}</>;
}
