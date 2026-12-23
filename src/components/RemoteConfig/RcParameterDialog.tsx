import { CircleAlert, Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { RemoteConfigTemplate } from "../../core";
import { DiscardEditsDialog } from "../ConfirmDialog";
import { BTN, BTN_DANGER, Modal } from "../Firestore/crud/Modal";
import { IconButton } from "../IconButton";
import { prettyJson, RcValueField } from "./RcValueField";
import {
  RC_VALUE_TYPES,
  TAG_COLOR_HEX,
  initialValue,
  isObj,
  parameterExists,
  replaceParameter,
  validValue,
  valueKind,
  valueText,
  type ParamRow,
  type RcValueType,
} from "./rcTableModel";

type Obj = Record<string, unknown>;
type Update = (update: (current: RemoteConfigTemplate) => RemoteConfigTemplate) => void;

interface Props {
  template: RemoteConfigTemplate;
  /** The parameter being edited, or null to create a top-level one. */
  row: ParamRow | null;
  conditions: Obj[];
  onChange: Update;
  onDelete?(): void;
  onClose(): void;
}

/** Remote Config accepts letters, digits and underscores, starting with a letter or an underscore. */
const KEY = /^[A-Za-z_][A-Za-z0-9_]{0,255}$/;

/**
 * Edits one parameter in a roomy dialog and applies everything at once. Fields the dialog does not
 * know (and personalization or rollout values) are carried over untouched.
 */
export function RcParameterDialog({ template, row, conditions, onChange, onDelete, onClose }: Props) {
  const { t } = useTranslation();
  const param: Obj = row ? row.param : {};
  const [key, setKey] = useState(row?.key ?? "");
  const [type, setType] = useState<string>(typeof param.valueType === "string" ? param.valueType : row ? "" : "STRING");
  const [description, setDescription] = useState(typeof param.description === "string" ? param.description : "");
  const [defaultValue, setDefaultValue] = useState<Obj | undefined>(
    row ? (isObj(param.defaultValue) ? param.defaultValue : undefined) : { value: "" },
  );
  const conditionNames = conditions.map((c) => c.name as string);
  const initialConditional = isObj(param.conditionalValues) ? param.conditionalValues : {};
  const [conditional, setConditional] = useState<[string, unknown][]>(() => {
    const known = conditionNames.filter((n) => Object.prototype.hasOwnProperty.call(initialConditional, n));
    const unknown = Object.keys(initialConditional).filter((n) => !conditionNames.includes(n));
    return [...known, ...unknown].map((n) => [n, initialConditional[n]]);
  });
  const [pick, setPick] = useState("");
  // JSON needs the height of the dialog, so its values are shown one at a time, starting with one that has content.
  const isJson = type === "JSON";
  const [picked, setPicked] = useState<string | null>(() => (valueText(defaultValue) ? null : (conditional.find(([, v]) => valueText(v))?.[0] ?? null)));
  const shown = conditional.some(([name]) => name === picked) ? picked : null;
  // Where focus goes on close when the card that opened the dialog is gone or never took focus (WebKit
  // does not focus a clicked button): the applied card, or New after a delete. Cancel leaves focus alone,
  // so the list keeps its scroll position.
  const closedBy = useRef<{ kind: "apply"; id: string } | { kind: "delete" } | null>(null);
  const returnFocus = () => {
    const done = closedBy.current;
    if (done?.kind === "apply") {
      // The search filter may hide the card after the edit; New keeps focus in the list then.
      return (
        Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="rc-param-open:"]')).find((el) => el.dataset.testid === `rc-param-open:${done.id}`) ??
        document.querySelector<HTMLElement>('[data-testid="rc-param-new"]')
      );
    }
    return done?.kind === "delete" ? document.querySelector<HTMLElement>('[data-testid="rc-param-new"]') : null;
  };
  const available = conditionNames.filter((n) => !conditional.some(([c]) => c === n));

  const trimmedKey = key.trim();
  const keyChanged = trimmedKey !== row?.key;
  const keyError = !trimmedKey
    ? t("rc.visual.keyRequired")
    : keyChanged && !KEY.test(trimmedKey)
      ? t("rc.visual.keyInvalid")
      : keyChanged && parameterExists(template, trimmedKey)
        ? t("rc.table.duplicateParameter")
        : null;
  const values = [defaultValue, ...conditional.map(([, v]) => v)];
  const valueOk = (v: unknown) => valueKind(v) !== "value" || validValue(type || undefined, valueText(v));
  const valuesOk = values.every(valueOk);
  const canApply = !keyError && valuesOk;

  // A JSON value that was only reformatted (or just viewed formatted) keeps its original text. Text and
  // number values are kept exactly as typed ("2.10" and "2.1" are different versions).
  const sameJson = (original: unknown, edited: Obj | undefined): Obj | undefined => {
    if (type !== "JSON" || !edited || valueKind(original) !== "value" || valueKind(edited) !== "value") return edited;
    const a = prettyJson(valueText(original));
    return a !== null && a === prettyJson(valueText(edited)) ? (original as Obj) : edited;
  };

  const apply = () => {
    if (!canApply) return;
    const next: Obj = { ...param };
    delete next.defaultValue;
    delete next.conditionalValues;
    delete next.valueType;
    delete next.description;
    if (defaultValue !== undefined) next.defaultValue = sameJson(param.defaultValue, defaultValue);
    if (conditional.length > 0) {
      next.conditionalValues = Object.fromEntries(
        conditional.map(([name, value]) => [name, sameJson(initialConditional[name], value as Obj | undefined)]),
      );
    }
    if (type) next.valueType = type;
    if (description.trim()) next.description = description;
    const ref = row ? { key: row.key, group: row.group } : { key: trimmedKey, group: null };
    closedBy.current = { kind: "apply", id: row?.group ? `${row.group}/${trimmedKey}` : trimmedKey };
    onChange((cur) => replaceParameter(cur, ref, trimmedKey, next));
    onClose();
  };

  // Compared when closing. Reformatted JSON is not an edit: applying it would keep the original text.
  const edits = () => JSON.stringify([key, type, description, sameJson(param.defaultValue, defaultValue), conditional.map(([n, v]) => [n, sameJson(initialConditional[n], v as Obj | undefined)])]);
  const [untouched] = useState(edits);
  const [confirming, setConfirming] = useState(false);
  const close = () => (edits() === untouched ? onClose() : setConfirming(true));

  const colorOf = (name: string) => {
    const color = conditions.find((c) => c.name === name)?.tagColor;
    return typeof color === "string" ? color : undefined;
  };
  const defaultField = (
    <RcValueField value={defaultValue} type={type || undefined} label={t("rc.table.valueOf", { name: trimmedKey || "…" })} testId="rc-param-default" onChange={setDefaultValue} allowNone={!!row && defaultValue === undefined} fill={isJson} />
  );
  const conditionalField = ([name, value]: [string, unknown], i: number) => (
    <RcValueField
      value={value}
      type={type || undefined}
      label={t("rc.table.conditionalValueOf", { name: trimmedKey || "…", condition: name })}
      testId={`rc-param-cond:${name}`}
      onChange={(next) => setConditional(conditional.map((entry, j) => (j === i ? [name, next ?? { value: "" }] : entry)))}
      fill={isJson}
      actions={
        <IconButton
          data-testid={`rc-param-cond-remove:${name}`}
          label={t("rc.table.removeConditional", { name: trimmedKey || "…", condition: name })}
          className="text-danger hover:bg-danger/10"
          onClick={() => setConditional(conditional.filter((_, j) => j !== i))}
        >
          <Trash2 size={16} aria-hidden="true" />
        </IconButton>
      }
    />
  );
  const addConditional = available.length > 0 && (
    <div className="flex flex-wrap items-center gap-2">
      <select
        data-testid="rc-param-add-cond"
        aria-label={t("rc.table.chooseCondition", { name: trimmedKey || "…" })}
        value={available.includes(pick) ? pick : ""}
        onChange={(e) => setPick(e.target.value)}
        className="rounded-md border border-line bg-surface px-3 py-2 text-sm"
      >
        <option value="">{t("rc.table.addConditionalPlaceholder")}</option>
        {available.map((n) => (
          <option key={n} value={n}>{n}</option>
        ))}
      </select>
      <button
        type="button"
        data-testid="rc-param-add-cond-button"
        disabled={!available.includes(pick)}
        className="btn flex items-center gap-1"
        onClick={() => {
          const seed = valueKind(defaultValue) === "value" ? { value: valueText(defaultValue) } : { value: initialValue(((type || "STRING") as RcValueType)) };
          const ordered = [...conditional, [pick, seed] as [string, unknown]].sort(
            (a, b) => conditionNames.indexOf(a[0]) - conditionNames.indexOf(b[0]),
          );
          setConditional(ordered);
          setPicked(pick);
          setPick("");
        }}
      >
        <Plus size={14} aria-hidden="true" />
        {t("rc.visual.addConditionalValue")}
      </button>
    </div>
  );

  const title = row ? t("rc.visual.editParameter", { name: row.key }) : t("rc.visual.newParameter");
  return (
    <>
    <Modal titleId="rc-param-dialog-title" testId="rc-param-dialog" title={title} onClose={close} role="dialog" size={isJson ? "tall" : "wide"} returnFocus={returnFocus}
      footer={<>
        {onDelete && (
          <button type="button" data-testid="rc-param-delete" className={BTN_DANGER} onClick={() => { closedBy.current = { kind: "delete" }; onDelete(); onClose(); }}>
            {t("rc.visual.deleteParameter")}
          </button>
        )}
        <p className="min-w-[12rem] flex-1 text-xs text-fg-muted">{t("rc.visual.applyHint")}</p>
        <button type="button" data-testid="rc-param-cancel" className={BTN} onClick={close}>
          {t("connection.cancel")}
        </button>
        <button type="button" data-testid="rc-param-apply" className="btn-primary" disabled={!canApply} onClick={apply}>
          {t("rc.visual.apply")}
        </button>
      </>}>
      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <label className="block space-y-1 text-sm">
          <span className="font-medium">{t("rc.table.colParameter")}</span>
          <input
            data-testid="rc-param-key"
            value={key}
            autoFocus={!row}
            onChange={(e) => setKey(e.target.value)}
            aria-invalid={!!keyError}
            className={`w-full rounded-md border bg-surface px-3 py-2 font-mono ${keyError ? "border-danger" : "border-line"}`}
          />
          {keyError && <span role="alert" className="block text-danger">{keyError}</span>}
          {row?.group && <span className="block text-xs text-fg-muted">{t("rc.table.group", { group: row.group })}</span>}
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">{t("rc.table.colType")}</span>
          <select data-testid="rc-param-type" value={type} onChange={(e) => setType(e.target.value)} className="w-full rounded-md border border-line bg-surface px-3 py-2">
            {!type && <option value="">{t("rc.table.typeUnspecified")}</option>}
            {type && !(RC_VALUE_TYPES as readonly string[]).includes(type) && <option value={type}>{type}</option>}
            {RC_VALUE_TYPES.map((v) => (
              <option key={v} value={v}>{t(`rc.table.types.${v}`)}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="block space-y-1 text-sm">
        <span className="font-medium">{t("rc.table.colDescription")}</span>
        <textarea
          data-testid="rc-param-description"
          value={description}
          rows={Math.min(6, Math.max(isJson ? 1 : 2, description.split("\n").length))}
          onChange={(e) => setDescription(e.target.value)}
          className="w-full rounded-md border border-line bg-surface px-3 py-2"
        />
      </label>

      {isJson ? (
        <section className="flex min-h-[20rem] flex-1 flex-col gap-3" aria-label={t("rc.visual.values")}>
          <div className="flex flex-wrap items-center gap-2">
            <div role="tablist" aria-label={t("rc.visual.values")} className="segmented max-w-full flex-wrap">
              {[null, ...conditional.map(([name]) => name)].map((name) => (
                <button
                  key={name ?? ""}
                  type="button"
                  role="tab"
                  aria-selected={shown === name}
                  data-testid={name === null ? "rc-param-tab-default" : `rc-param-tab:${name}`}
                  className="inline-flex items-center gap-1.5"
                  onClick={() => setPicked(name)}
                >
                  {name === null ? t("rc.table.colDefault") : <ConditionName name={name} color={colorOf(name)} />}
                  {!valueOk(name === null ? defaultValue : conditional.find(([n]) => n === name)?.[1]) && (
                    <CircleAlert size={14} role="img" aria-label={t("rc.visual.invalidTab")} className="shrink-0 text-danger" />
                  )}
                </button>
              ))}
            </div>
            {addConditional}
          </div>
          <div role="tabpanel" aria-label={t("rc.table.colDefault")} hidden={shown !== null} className="flex min-h-0 flex-1 flex-col">
            {defaultField}
          </div>
          {conditional.map((entry, i) => (
            <div key={entry[0]} role="tabpanel" aria-label={entry[0]} hidden={shown !== entry[0]} data-testid={`rc-param-cond-row:${entry[0]}`} className="flex min-h-0 flex-1 flex-col">
              {conditionalField(entry, i)}
            </div>
          ))}
        </section>
      ) : (
        <>
          <section className="space-y-2" aria-labelledby="rc-param-default-title">
            <h4 id="rc-param-default-title" className="text-sm font-medium">{t("rc.table.colDefault")}</h4>
            {defaultField}
          </section>
          <section className="space-y-3" aria-labelledby="rc-param-cond-title">
            <h4 id="rc-param-cond-title" className="text-sm font-medium">{t("rc.table.colConditional")}</h4>
            {conditional.length === 0 && <p className="text-sm text-fg-muted">{t("rc.visual.noConditionalValues")}</p>}
            {conditional.map((entry, i) => (
              <div key={entry[0]} data-testid={`rc-param-cond-row:${entry[0]}`} className="space-y-2 rounded-lg border border-line p-3">
                <ConditionChip name={entry[0]} color={colorOf(entry[0])} missing={!conditionNames.includes(entry[0])} />
                {conditionalField(entry, i)}
              </div>
            ))}
            {addConditional}
          </section>
        </>
      )}
    </Modal>
    {confirming && <DiscardEditsDialog testId="rc-param-discard" onKeep={() => setConfirming(false)} onDiscard={onClose} />}
    </>
  );
}

/** Condition name with its tag color, as in the Firebase console. */
export function ConditionChip({ name, color, missing = false }: { name: string; color?: string; missing?: boolean }) {
  return (
    <span className={`inline-flex min-w-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium ${missing ? "border-danger text-danger" : "border-line"}`}>
      <ConditionName name={name} color={color} />
    </span>
  );
}

function ConditionName({ name, color }: { name: string; color?: string }) {
  return (
    <>
      <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: (color && TAG_COLOR_HEX[color]) || "var(--text-secondary)" }} />
      <span className="truncate font-mono">{name}</span>
    </>
  );
}
