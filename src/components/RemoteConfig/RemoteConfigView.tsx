import { useShortcutActions, withShortcut } from "../../hooks/shortcuts";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { RemoteConfigTemplate, RemoteConfigVersion } from "../../core";
import { useConnection } from "../../store/connection";
import { hasPendingInputs, usePendingIn } from "../../store/pendingInputs";
import { useSettings } from "../../store/settings";
import { AreaHeader } from "../Firestore/DocumentView";
import { RcChangeSummary } from "./RcChanges";
import { templateChanges } from "./rcExplorerModel";
import { RcVisualEditor } from "./RcVisualEditor";
import { isObj } from "./rcTableModel";
import { useRcEditor } from "../../store/rcEditor";
import { ErrorNotice } from "../errors/ErrorNotice";
import { ioErrorMessage } from "../Firestore/crud/ioErrors";
import { PublishDialog, RcConfirmDialog, RcConflictDialog } from "./dialogs";
import { countEntries, templateToText } from "./rcModel";
import { ErrorMessage, FailureBody, IssueList, rejectionText, type RcFailure } from "./rcErrors";
import { TemplateEditor } from "./TemplateEditor";
import { useRcController, type RcNotice } from "./useRemoteConfig";
import { VersionsPanel } from "./VersionsPanel";

type Dialog =
  | { kind: "publish" }
  | { kind: "conflict" }
  | { kind: "reload" }
  | { kind: "rollback"; version: RemoteConfigVersion };

const BTN = "btn";

export function RemoteConfigView() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const rc = useRcController();
  const projectId = useConnection((s) => s.connection?.projectId);
  const view = useSettings((s) => s.rcView);
  // Uncommitted table cells are unpublished changes too.
  const pendingCells = usePendingIn("rc");
  const unsaved = rc.dirty || pendingCells;
  const setView = useSettings((s) => s.setRcView);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [description, setDescription] = useState("");
  const [dialogError, setDialogError] = useState<RcFailure | null>(null);

  // Disconnecting unmounts this view; the next connection must start from a fresh download.
  useEffect(
    () => () => {
      useRcEditor.getState().reset();
      queryClient.removeQueries({ queryKey: ["rc"] });
    },
    [queryClient],
  );

  const baseText = rc.session?.baseText;
  const base = useMemo(() => (baseText ? (JSON.parse(baseText) as RemoteConfigTemplate) : null), [baseText]);
  const draftTemplate = rc.draft.ok ? rc.draft.template : null;
  const reviewing = dialog?.kind === "publish";
  const changes = useMemo(() => (reviewing && base && draftTemplate ? templateChanges(base, draftTemplate) : []), [reviewing, base, draftTemplate]);

  const close = () => {
    setDialog(null);
    setDialogError(null);
  };
  const working = rc.busy !== null;

  const publish = async (desc: string, force: boolean) => {
    setDescription(desc);
    setDialogError(null);
    const outcome = await rc.publish(desc, force);
    if (outcome.kind === "ok") {
      setDescription("");
      return close();
    }
    if (outcome.kind === "conflict") return setDialog({ kind: "conflict" });
    if (outcome.kind === "invalid") {
      return setDialogError(outcome.error !== undefined ? { kind: "rejected", error: outcome.error } : { kind: "issues", issues: outcome.issues });
    }
    setDialogError({ kind: "publishFailed", error: outcome.error });
  };

  // ⌘/Ctrl+S only ever opens the publish confirmation; publishing always needs its explicit button.
  // Format is registered by the template editor so the shortcut and its button share one code path.
  useShortcutActions("remoteConfig", {
    save: () => { if (rc.session && !working && rc.draft.ok) { setDialogError(null); setDialog({ kind: "publish" }); } },
    reload: () => {
      if (working) return;
      // Without a loaded template there is nothing to discard: retry the download instead of queuing a dialog.
      if (!rc.session) {
        if (rc.loadError) rc.retryLoad();
        return;
      }
      if (rc.dirty || hasPendingInputs("rc")) setDialog({ kind: "reload" });
      else void rc.reload(false);
    },
  });
  const session = rc.session;
  const header = (
    <AreaHeader title={t("nav.remoteConfig")} subtitle={projectId ? `${projectId} · ${t("layout.template")}` : t("layout.template")}>
      <div role="tablist" aria-label={t("rc.table.viewMode")} className="segmented">
        {(["json", "table"] as const).map((v) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} data-testid={`rc-view-${v}`} onClick={() => setView(v)}>
            {v === "json" ? t("editor.viewJson") : t("rc.visual.viewLabel")}
          </button>
        ))}
      </div>
    </AreaHeader>
  );
  if (rc.loadError) {
    return (
      <>
        {header}
        <div className="panel-body">
          <ErrorNotice testId="rc-load-error" error={rc.loadError.error} summary={t("rc.loadError")} onRetry={rc.retryLoad} retryTestId="rc-retry" />
        </div>
      </>
    );
  }
  if (rc.loading || !session) {
    return (
      <>
        {header}
        <p role="status" data-testid="rc-loading" className="panel-body">
          {t("rc.loading")}
        </p>
      </>
    );
  }

  const failureView = (testId: string) => dialogError && <FailureBody failure={dialogError} testId={testId} />;
  const counts = rc.draft.ok ? countEntries(rc.draft.template) : null;

  // The table edits the same draft text as the JSON editor, always on top of the latest text.
  const editTemplate = (update: (current: RemoteConfigTemplate) => RemoteConfigTemplate) => {
    // A reload or rollback in flight replaces the draft when it lands, which would drop this edit.
    if (working) return;
    const latest = useRcEditor.getState().session?.text;
    if (latest === undefined) return;
    let current: unknown;
    try {
      current = JSON.parse(latest);
    } catch {
      return;
    }
    if (isObj(current)) rc.setText(templateToText(update(current)));
  };
  const tableTemplate = (() => {
    if (rc.draft.ok) return rc.draft.template;
    try {
      const parsed: unknown = JSON.parse(rc.text);
      return isObj(parsed) ? parsed : null;
    } catch {
      return null;
    }
  })();

  const versions = (
    <VersionsPanel
      api={rc.api}
      currentVersion={session.versionNumber}
      busy={working}
      onRollback={(version) => {
        setDialogError(null);
        setDialog({ kind: "rollback", version });
      }}
    />
  );

  return (
    <>
    {header}
    <div data-testid="rc-view" className="panel-body space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted ">
        <span data-testid="rc-etag" className="font-mono">
          {t("rc.etag", { etag: session.etag })}
        </span>
        <span data-testid="rc-version">
          {session.versionNumber ? t("rc.version", { version: session.versionNumber }) : t("rc.noVersion")}
        </span>
        {counts && (
          <span data-testid="rc-counts">
            {t("rc.parameterCount", { count: counts.parameters })} · {t("rc.conditionCount", { count: counts.conditions })}
          </span>
        )}
        {unsaved && (
          <span data-testid="rc-dirty" className="text-warning ">
            {t("rc.unpublished")}
          </span>
        )}
      </div>
      {counts && counts.parameters === 0 && (
        <p data-testid="rc-empty-hint" className="text-sm text-fg-muted ">
          {t("rc.emptyHint")}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" data-testid="rc-validate" className={BTN} disabled={working} onClick={() => void rc.validate()}>
          {rc.busy === "validate" ? t("rc.validating") : t("rc.validate")}
        </button>
        <button
          type="button"
          data-testid="rc-publish"
          title={withShortcut(t("rc.publish"), "save")}
          className="btn-primary"
          disabled={working || !rc.draft.ok}
          onClick={() => {
            setDialogError(null);
            setDialog({ kind: "publish" });
          }}
        >
          {t("rc.publish")}
        </button>
        <button
          type="button"
          data-testid="rc-reload"
          title={withShortcut(t("rc.reloadTemplate"), "reload")}
          className={BTN}
          disabled={working}
          onClick={() => (unsaved ? setDialog({ kind: "reload" }) : void rc.reload(false))}
        >
          {rc.busy === "reload" ? t("rc.reloading") : t("rc.reloadTemplate")}
        </button>
        <button type="button" data-testid="rc-defaults" className={BTN} disabled={working} onClick={() => void rc.downloadDefaults()}>
          {t("rc.downloadDefaults")}
        </button>
        {/* Beside its button: a line of its own would push the tabs down. */}
        {rc.validation?.kind === "valid" && (
          <p role="status" data-testid="rc-validation-ok" className="text-sm text-success ">
            {t("rc.validationOk")}
          </p>
        )}
      </div>

      {!rc.draft.ok && (
        <div role="alert" data-testid="rc-draft-error" className="text-sm text-danger ">
          <p>{t("rc.publishBlocked")}</p>
          <IssueList issues={rc.draft.issues} testId="rc-draft-error" />
        </div>
      )}
      <ValidationError validation={rc.validation} />
      {rc.notice && <Notice notice={rc.notice} onDismiss={rc.dismissNotice} />}
      {rc.actionError && (
        <div role="alert" data-testid="rc-action-error" className="text-sm text-danger ">
          <ErrorMessage text={t("rc.actionError", { message: ioErrorMessage(t, rc.actionError.error) })} error={rc.actionError.error} testId="rc-action-error" />
        </div>
      )}

      {view === "json" ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
          <TemplateEditor text={rc.text} baseText={session.baseText} onChange={rc.setText} />
          {versions}
        </div>
      ) : tableTemplate ? (
        <RcVisualEditor template={tableTemplate} base={base} onChange={editTemplate} versions={versions} busy={working} />
      ) : (
        <p data-testid="rc-table-unavailable" className="text-sm text-fg-muted">{t("rc.table.needsValidJson")}</p>
      )}

      {dialog?.kind === "publish" && (
        <PublishDialog
          busy={rc.busy === "publish"}
          error={failureView("rc-publish-error")}
          initial={description}
          changes={<RcChangeSummary entries={changes} />}
          onPublish={(desc) => void publish(desc, false)}
          onCancel={close}
        />
      )}
      {dialog?.kind === "conflict" && (
        <RcConflictDialog
          busy={working}
          error={failureView("rc-conflict-error")}
          onCancel={close}
          onReload={async () => {
            setDialogError(null);
            if (await rc.reload(true)) close();
          }}
          onForce={() => void publish(description, true)}
        />
      )}
      {dialog?.kind === "reload" && (
        <RcConfirmDialog
          testId="rc-reload-dialog"
          title={t("rc.reloadConfirmTitle")}
          confirmLabel={t("rc.reloadDiscard")}
          busy={working}
          danger
          onCancel={close}
          onConfirm={async () => {
            if (await rc.reload(false)) close();
          }}
        >
          <p className="text-sm">{t("rc.reloadConfirmBody")}</p>
        </RcConfirmDialog>
      )}
      {dialog?.kind === "rollback" && (
        <RcConfirmDialog
          testId="rc-rollback-dialog"
          title={t("rc.rollbackTitle", { version: dialog.version.versionNumber })}
          confirmLabel={rc.busy === "rollback" ? t("rc.rollingBack") : t("rc.rollbackConfirm", { version: dialog.version.versionNumber })}
          busy={working}
          danger
          onCancel={close}
          onConfirm={async () => {
            if (await rc.rollback(dialog.version.versionNumber)) close();
          }}
        >
          <p className="text-sm">{t("rc.rollbackBody", { version: dialog.version.versionNumber })}</p>
          {unsaved && (
            <p role="alert" data-testid="rc-rollback-dirty" className="text-sm text-warning ">
              {t("rc.rollbackDirty")}
            </p>
          )}
          {rc.actionError && (
            <div role="alert" className="text-sm text-danger ">
              <ErrorMessage text={t("rc.actionError", { message: ioErrorMessage(t, rc.actionError.error) })} error={rc.actionError.error} testId="rc-rollback-error" />
            </div>
          )}
        </RcConfirmDialog>
      )}
    </div>
    </>
  );
}

function ValidationError({ validation }: { validation: ReturnType<typeof useRcController>["validation"] }) {
  const { t } = useTranslation();
  if (!validation || validation.kind === "valid") return null;
  return (
    <div role="alert" data-testid="rc-validation-error" className="text-sm text-danger ">
      {validation.kind === "local" && (
        <>
          <p>{t("rc.validationLocal")}</p>
          <IssueList issues={validation.issues} testId="rc-validation-error" />
        </>
      )}
      {validation.kind === "server" && <ErrorMessage text={rejectionText(t, validation.error)} error={validation.error} testId="rc-validation-error" />}
      {validation.kind === "conflict" && <p>{t("rc.validationConflict")}</p>}
    </div>
  );
}

function Notice({ notice, onDismiss }: { notice: RcNotice; onDismiss(): void }) {
  const { t } = useTranslation();
  let text: string;
  switch (notice.kind) {
    case "published":
      text = t("rc.published", { version: notice.version ?? "?" });
      break;
    case "rolledBack":
      text = t("rc.rolledBack", { version: notice.version ?? "?" });
      break;
    case "reloaded":
      text = t("rc.reloaded");
      break;
    case "reapplied":
      text = t("rc.reapplied", { count: notice.applied.length });
      break;
    case "defaultsSaved":
      text = t("rc.defaultsSaved", { name: notice.name });
      break;
    case "defaultsCancelled":
      text = t("rc.defaultsCancelled");
      break;
  }
  return (
    <div role="status" data-testid="rc-notice" data-kind={notice.kind} className="flex flex-wrap items-center gap-2 text-sm text-success ">
      <span>{text}</span>
      {notice.kind === "reapplied" && notice.overridden.length > 0 && (
        <span role="alert" data-testid="rc-overridden" className="text-warning ">
          {t("rc.overridden", { names: notice.overridden.join(", ") })}
        </span>
      )}
      <button type="button" data-testid="rc-notice-dismiss" className="text-xs underline" onClick={onDismiss}>
        {t("connection.dismiss")}
      </button>
    </div>
  );
}
