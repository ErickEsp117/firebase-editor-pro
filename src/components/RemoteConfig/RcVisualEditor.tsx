import { ArrowDown, ArrowUp, ListTree, Pencil, Plus, Search } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { RemoteConfigTemplate } from "../../core";
import { IconButton } from "../IconButton";
import { ConditionChip, RcParameterDialog } from "./RcParameterDialog";
import { RcConditionDialog } from "./RcConditionDialog";
import { jsonSlots, slotId, type JsonSlot, type RcSlot } from "./rcExplorerModel";
import { RcJsonExplorer } from "./RcJsonExplorer";
import {
  conditionUsage,
  deleteParameter,
  editableSections,
  isObj,
  listConditions,
  listParameters,
  moveCondition,
  valueKind,
  valueText,
  type ParamRow,
} from "./rcTableModel";

type Obj = Record<string, unknown>;
type Update = (update: (current: RemoteConfigTemplate) => RemoteConfigTemplate) => void;
type Tab = "parameters" | "conditions" | "versions";

interface Props {
  template: RemoteConfigTemplate;
  /** The published template, to show what the draft changes. */
  base?: RemoteConfigTemplate | null;
  onChange: Update;
  /** The versions panel, shown in its own tab. */
  versions: ReactNode;
  /** A validate, publish, reload or rollback is running: editing is paused so nothing is lost when it lands. */
  busy?: boolean;
}

/**
 * Readable Remote Config editor: parameters and conditions as cards with their full values, edited in
 * roomy dialogs. Every edit goes to the same draft as the JSON view, so validate and publish are unchanged.
 */
export function RcVisualEditor({ template, base = null, onChange, versions, busy = false }: Props) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>("parameters");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<{ kind: "param"; row: ParamRow | null } | { kind: "cond"; condition: Obj | null } | null>(null);
  /** The value open in the explorer; null for the list; undefined until the user picks either. */
  const [exploring, setExploring] = useState<RcSlot | null | undefined>(undefined);
  const [focusExplorer, setFocusExplorer] = useState(false);
  const params = listParameters(template);
  const slots = useMemo(() => jsonSlots(template), [template]);
  // The value may be gone after a reload, a rename or an edit as text; the list is shown again then.
  const explored = exploring === undefined ? firstToShow(slots, params.length) : exploring && slots.find((s) => slotId(s) === slotId(exploring));
  const exploredRow = explored && params.find((r) => r.key === explored.key && r.group === explored.group);
  const conditions = listConditions(template);
  const conditionNames = conditions.map((c) => c.name as string);
  const editable = editableSections(template);

  const q = query.trim().toLowerCase();
  const shown = q
    ? params.filter(({ key, param }) => {
        const values = [param.defaultValue, ...(isObj(param.conditionalValues) ? Object.values(param.conditionalValues) : [])];
        return (
          key.toLowerCase().includes(q) ||
          (typeof param.description === "string" && param.description.toLowerCase().includes(q)) ||
          values.some((v) => valueText(v).toLowerCase().includes(q))
        );
      })
    : params;

  const tabButton = (id: Tab, label: string) => (
    <button key={id} type="button" role="tab" aria-selected={tab === id} aria-controls={`rc-tab-${id}`} data-testid={`rc-tab-${id}`} onClick={() => { setTab(id); setFocusExplorer(false); }}>
      {label}
    </button>
  );

  return (
    <div data-testid="rc-table-view" className="min-w-0 space-y-4">
      <div role="tablist" aria-label={t("rc.table.viewMode")} className="segmented w-fit">
        {tabButton("parameters", t("rc.visual.parametersTab", { count: params.length }))}
        {tabButton("conditions", t("rc.visual.conditionsTab", { count: conditions.length }))}
        {tabButton("versions", t("rc.versions"))}
      </div>

      {tab === "parameters" && explored && exploredRow && (
        <RcJsonExplorer
          template={template}
          base={base}
          slot={explored}
          focusOnOpen={focusExplorer}
          description={typeof exploredRow.param.description === "string" ? exploredRow.param.description : undefined}
          busy={busy}
          onChange={onChange}
          onSelect={setExploring}
          onEditJson={() => setEditing({ kind: "param", row: exploredRow })}
          onClose={() => {
            const id = explored.group ? `${explored.group}/${explored.key}` : explored.key;
            setExploring(null);
            // The list is rendered again by then: focus goes back to the button that opened the explorer.
            requestAnimationFrame(() => Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="rc-param-explore:"]')).find((el) => el.dataset.testid === `rc-param-explore:${id}`)?.focus());
          }}
        />
      )}
      {tab === "parameters" && !explored && (
        <section id="rc-tab-parameters" role="tabpanel" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-[16rem] flex-1">
              <span className="sr-only">{t("rc.visual.search")}</span>
              <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-muted" />
              <input
                type="search"
                data-testid="rc-param-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("rc.visual.search")}
                className="w-full rounded-md border border-line bg-surface py-2 pl-9 pr-3"
              />
            </label>
            <button type="button" data-testid="rc-param-new" className="btn-primary flex items-center gap-1.5" disabled={!editable.parameters || busy} onClick={() => setEditing({ kind: "param", row: null })}>
              <Plus size={16} aria-hidden="true" />
              {t("rc.visual.newParameter")}
            </button>
          </div>
          {!editable.parameters && <p role="note" className="text-sm text-warning">{t("rc.table.fixInJson")}</p>}
          {params.length === 0 && <p data-testid="rc-table-no-params" className="rounded-lg border border-dashed border-line p-6 text-center text-fg-muted">{t("rc.table.noParameters")}</p>}
          {params.length > 0 && shown.length === 0 && <p className="text-fg-muted">{t("rc.visual.noMatches")}</p>}
          <ul className="space-y-2">
            {shown.map((row) => (
              <ParameterCard key={`${row.group ?? ""}/${row.key}`} row={row} conditions={conditions} disabled={busy} onOpen={() => setEditing({ kind: "param", row })}
                slots={slots.filter((s) => s.key === row.key && s.group === row.group)} onExplore={(slot) => { setExploring(slot); setFocusExplorer(true); }} />
            ))}
          </ul>
        </section>
      )}

      {tab === "conditions" && (
        <section id="rc-tab-conditions" role="tabpanel" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="mr-auto text-sm text-fg-muted">{t("rc.table.conditionOrderHint")}</p>
            <button type="button" data-testid="rc-cond-new" className="btn-primary flex items-center gap-1.5" disabled={!editable.conditions || busy} onClick={() => setEditing({ kind: "cond", condition: null })}>
              <Plus size={16} aria-hidden="true" />
              {t("rc.visual.newCondition")}
            </button>
          </div>
          {!editable.conditions && <p role="note" className="text-sm text-warning">{t("rc.table.fixInJson")}</p>}
          {conditions.length === 0 && <p data-testid="rc-table-no-conditions" className="rounded-lg border border-dashed border-line p-6 text-center text-fg-muted">{t("rc.table.noConditions")}</p>}
          <ol className="space-y-2">
            {conditions.map((c, i) => {
              const name = c.name as string;
              const usage = conditionUsage(template, name);
              return (
                <li key={name} data-testid={`rc-condition:${name}`} className="rounded-lg border border-line bg-surface p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-6 text-sm text-fg-muted">{i + 1}</span>
                    <ConditionChip name={name} color={typeof c.tagColor === "string" ? c.tagColor : undefined} />
                    <span className="text-xs text-fg-muted">{t("rc.visual.usedBy", { count: usage })}</span>
                    <div className="ml-auto flex items-center">
                      <IconButton data-testid={`rc-cond-up:${name}`} label={t("rc.table.moveUp", { name })} disabled={busy || i === 0} onClick={() => onChange((cur) => moveCondition(cur, name, -1))}>
                        <ArrowUp size={16} aria-hidden="true" />
                      </IconButton>
                      <IconButton data-testid={`rc-cond-down:${name}`} label={t("rc.table.moveDown", { name })} disabled={busy || i === conditions.length - 1} onClick={() => onChange((cur) => moveCondition(cur, name, 1))}>
                        <ArrowDown size={16} aria-hidden="true" />
                      </IconButton>
                      <IconButton data-testid={`rc-cond-edit:${name}`} label={t("rc.visual.editCondition", { name })} disabled={busy} onClick={() => setEditing({ kind: "cond", condition: c })}>
                        <Pencil size={16} aria-hidden="true" />
                      </IconButton>
                    </div>
                  </div>
                  <pre data-testid={`rc-cond-expr:${name}`} className="mt-2 whitespace-pre-wrap break-all rounded-md bg-hover px-3 py-2 font-mono text-sm">{typeof c.expression === "string" ? c.expression : ""}</pre>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {tab === "versions" && (
        <section id="rc-tab-versions" role="tabpanel">
          {versions}
        </section>
      )}

      {editing?.kind === "param" && (
        <RcParameterDialog
          template={template}
          row={editing.row}
          conditions={conditions}
          onChange={onChange}
          onDelete={editing.row ? () => onChange((cur) => deleteParameter(cur, { key: editing.row!.key, group: editing.row!.group })) : undefined}
          onClose={() => setEditing(null)}
        />
      )}
      {editing?.kind === "cond" && (
        <RcConditionDialog
          condition={editing.condition}
          existingNames={conditionNames}
          danglingNames={[...new Set(params.flatMap(({ param }) => (isObj(param.conditionalValues) ? Object.keys(param.conditionalValues) : [])))].filter((n) => !conditionNames.includes(n))}
          usage={editing.condition ? conditionUsage(template, editing.condition.name as string) : 0}
          onChange={onChange}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

/** JSON longer than this is read in the explorer: a cut line of raw text says nothing about it. */
const RAW_PREVIEW = 400;
const isLarge = (slot: JsonSlot) => slot.text.length > RAW_PREVIEW;

/** A template made mostly of large JSON opens on its content, at the last name ("v2_10" goes after "v2_9"). */
function firstToShow(slots: JsonSlot[], parameters: number): JsonSlot | undefined {
  const large = slots.filter(isLarge);
  if (new Set(large.map((s) => JSON.stringify([s.group, s.key]))).size * 2 < parameters) return undefined;
  return large.reduce<JsonSlot | undefined>((best, s) => (!best || s.key.localeCompare(best.key, "en", { numeric: true }) > 0 ? s : best), undefined);
}

function ParameterCard({ row, conditions, disabled, onOpen, slots, onExplore }: { row: ParamRow; conditions: Obj[]; disabled: boolean; onOpen(): void; slots: JsonSlot[]; onExplore(slot: RcSlot): void }) {
  const { t } = useTranslation();
  const { key, group, param } = row;
  const id = group ? `${group}/${key}` : key;
  const type = typeof param.valueType === "string" ? param.valueType : undefined;
  const values = isObj(param.conditionalValues) ? param.conditionalValues : {};
  const names = conditions.map((c) => c.name as string);
  const used = [...names.filter((n) => Object.prototype.hasOwnProperty.call(values, n)), ...Object.keys(values).filter((n) => !names.includes(n))];
  // The card opens what the parameter is best read in; the other way in is the button below it.
  const large = slots.some(isLarge);
  const explore = { "data-testid": `rc-param-explore:${id}`, "aria-label": t("rc.explorer.exploreParameter", { name: key }), onClick: () => onExplore(slots[0]) };
  const open = { "data-testid": `rc-param-open:${id}`, "aria-label": t("rc.visual.editParameter", { name: key }), onClick: onOpen, disabled };
  const Icon = large ? ListTree : Pencil;
  return (
    <li data-testid={`rc-param:${id}`} className={`rounded-lg border border-line bg-surface ${disabled ? "" : "hover:border-accent focus-within:border-accent"}`}>
      <button
        type="button"
        {...(large ? explore : open)}
        className="block w-full space-y-2 rounded-lg p-3 text-left disabled:cursor-wait"
      >
        <span className="flex flex-wrap items-center gap-2">
          <span className="break-all font-mono font-semibold">{key}</span>
          <span className="rounded bg-hover px-1.5 py-0.5 text-xs text-fg-muted">{type ? t(`rc.table.types.${type}`, { defaultValue: type }) : t("rc.table.typeUnspecified")}</span>
          {group && <span className="rounded border border-line px-1.5 py-0.5 text-xs text-fg-muted">{t("rc.table.group", { group })}</span>}
          <Icon size={14} aria-hidden="true" className="ml-auto text-fg-muted" />
        </span>
        {typeof param.description === "string" && param.description && (
          <span className="block whitespace-pre-wrap text-sm text-fg-muted">{param.description}</span>
        )}
        <span className="grid gap-1.5 text-sm sm:grid-cols-[10rem_1fr]">
          <span className="text-fg-muted">{t("rc.table.colDefault")}</span>
          <ValuePreview value={param.defaultValue} slot={slots.find((s) => s.condition === null)} testId={`rc-param-default-preview:${id}`} />
          {used.map((name) => {
            const cond = conditions.find((c) => c.name === name);
            return (
              <span key={name} className="contents">
                <span className="min-w-0"><ConditionChip name={name} color={typeof cond?.tagColor === "string" ? cond.tagColor : undefined} missing={!cond} /></span>
                <ValuePreview value={values[name]} slot={slots.find((s) => s.condition === name)} testId={`rc-param-cond-preview:${id}:${name}`} />
              </span>
            );
          })}
        </span>
      </button>
      {slots.length > 0 && (
        <button type="button" {...(large ? open : explore)} className="btn mx-3 mb-3 inline-flex items-center gap-1.5">
          {large ? <Pencil size={14} aria-hidden="true" /> : <ListTree size={14} aria-hidden="true" />}
          {t(large ? "rc.explorer.editParameter" : "rc.explorer.explore")}
        </button>
      )}
    </li>
  );
}

function ValuePreview({ value, testId, slot }: { value: unknown; testId: string; slot?: JsonSlot }) {
  const { t } = useTranslation();
  const kind = valueKind(value);
  if (kind === "inAppDefault") return <span data-testid={testId} className="italic text-fg-muted">{t("rc.visual.inAppDefault")}</span>;
  if (kind === "none") return <span data-testid={testId} className="italic text-fg-muted">{t("rc.table.modeNone")}</span>;
  if (kind === "special") return <span data-testid={testId} className="italic text-fg-muted">{t("rc.visual.specialShort")}</span>;
  const text = valueText(value);
  if (text === "") return <span data-testid={testId} className="italic text-fg-muted">{t("rc.visual.emptyValue")}</span>;
  if (slot && isLarge(slot)) {
    const names = slot.tree.kind === "map" ? slot.tree.children.map((c) => String(c.seg)) : [];
    return (
      <span data-testid={testId} className="block min-w-0 rounded bg-hover px-2 py-1">
        {t("rc.explorer.valueCount", { count: slot.tree.leaves })}
        {names.length > 0 && <span className="line-clamp-2 break-words font-mono text-xs text-fg-muted">{names.join(", ")}</span>}
      </span>
    );
  }
  return (
    <span className="block min-w-0 rounded bg-hover px-2 py-1">
      <span data-testid={testId} className="line-clamp-3 whitespace-pre-wrap break-all font-mono text-xs">
        {text}
      </span>
    </span>
  );
}
