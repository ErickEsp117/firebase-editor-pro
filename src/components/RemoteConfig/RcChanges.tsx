import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { EntryChange } from "./rcExplorerModel";
import { isContainer, pathLabel, type JsonChange, type JsonNode } from "./rcJsonTree";

const TONE = { added: "text-success", removed: "text-danger", changed: "text-warning", list: "text-warning" } as const;
const MAX_ITEMS = 60;

function Side({ node, text, removed }: { node?: JsonNode; text?: string; removed: boolean }) {
  const { t } = useTranslation();
  const shown = text ?? (node && (isContainer(node) ? t("rc.explorer.valueCount", { count: node.leaves }) : node.text));
  return (
    <span className={`block min-w-0 whitespace-pre-wrap break-words rounded px-2 py-1 font-mono text-xs ${removed ? "bg-danger/10" : "bg-success/10"}`}>
      <span aria-hidden="true">{removed ? "− " : "+ "}</span>
      <span className="sr-only">{t(removed ? "rc.explorer.before" : "rc.explorer.after")}: </span>
      {shown === "" ? t("rc.visual.emptyValue") : shown}
    </span>
  );
}

/** One changed field: its path, what happened, and both values. */
export function ChangeRow({ change }: { change: JsonChange }) {
  const { t } = useTranslation();
  const items = (list: string[]) => list.slice(0, MAX_ITEMS).join(", ") + (list.length > MAX_ITEMS ? `… (${list.length})` : "");
  return (
    <li data-testid="rc-change" data-kind={change.kind} className="grid gap-1.5 py-2 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <span className="min-w-0 break-words text-sm">
        <span className="font-mono">{pathLabel(change.path) || "—"}</span>
        <span className={`ml-2 text-xs ${TONE[change.kind]}`}>{t(`rc.explorer.kinds.${change.kind}`)}</span>
      </span>
      <span className="grid min-w-0 gap-1">
        {change.kind === "list" ? (
          <>
            {change.removed.length > 0 && <Side text={items(change.removed)} removed />}
            {change.added.length > 0 && <Side text={items(change.added)} removed={false} />}
            {change.removed.length + change.added.length === 0 && <span className="text-sm text-fg-muted">{t("rc.explorer.onlyOrder")}</span>}
          </>
        ) : (
          <>
            {"before" in change && <Side node={change.before} removed />}
            {"after" in change && <Side node={change.after} removed={false} />}
          </>
        )}
      </span>
    </li>
  );
}

const PAGE = 100;

export function ChangeList({ changes, pageSize = PAGE }: { changes: JsonChange[]; pageSize?: number }) {
  const { t } = useTranslation();
  const [limit, setLimit] = useState(pageSize);
  return (
    <>
      <ul className="divide-y divide-line">
        {changes.slice(0, limit).map((c, i) => (
          <ChangeRow key={i} change={c} />
        ))}
      </ul>
      {changes.length > limit && (
        <button type="button" className="btn" data-testid="rc-changes-more" onClick={() => setLimit(limit + PAGE)}>
          {t("rc.explorer.showMore", { count: changes.length - limit })}
        </button>
      )}
    </>
  );
}

/** What is about to be published, so the confirmation is an informed one. */
export function RcChangeSummary({ entries }: { entries: EntryChange[] }) {
  const { t } = useTranslation();
  if (entries.length === 0) return <p data-testid="rc-publish-changes" className="text-sm text-warning">{t("rc.explorer.nothingToPublish")}</p>;
  return (
    <section data-testid="rc-publish-changes" className="space-y-2" aria-labelledby="rc-publish-changes-title">
      <h4 id="rc-publish-changes-title" className="text-sm font-medium">{t("rc.explorer.changesTitle", { count: entries.length })}</h4>
      <ul className="max-h-[40vh] space-y-2 overflow-auto rounded-md border border-line p-3">
        {entries.map((e) => (
          <li key={`${e.type}/${e.name}`} className="text-sm">
            <span className="text-fg-muted">{t(`rc.explorer.entries.${e.type}`)}</span> <span className="break-all font-mono font-medium">{e.name}</span>{" "}
            <span className={`text-xs ${TONE[e.kind]}`}>{t(`rc.explorer.kinds.${e.kind}`)}</span>
            {e.fields.map((f) => (
              <div key={f.condition ?? ""} className="mt-1 border-l-2 border-line pl-3">
                <span className="text-xs text-fg-muted">{f.condition ?? t("rc.table.colDefault")}</span>
                <ChangeList changes={f.changes} pageSize={8} />
              </div>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}
