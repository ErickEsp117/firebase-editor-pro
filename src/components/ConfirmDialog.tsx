import { Modal } from "./Firestore/crud/Modal";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

interface ConfirmDialogProps {
  /** Test ids are derived: `${testId}-dialog`, `${testId}-cancel`, `${testId}-confirm`. */
  testId: string;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  /** For questions about cancelling, where "Cancel" would be ambiguous. */
  cancelLabel?: string;
  danger?: boolean;
  onCancel(): void;
  onConfirm(): void;
}

/** Shared localized confirmation dialog for destructive or draft-discarding account actions. */
export function ConfirmDialog({ testId, title, children, confirmLabel, cancelLabel, danger, onCancel, onConfirm }: ConfirmDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal titleId={`${testId}-title`} testId={`${testId}-dialog`} title={title} onClose={onCancel} role="dialog">
        <div className="space-y-2 text-sm">{children}</div>
        <div className="flex justify-end gap-2">
          <button type="button" data-testid={`${testId}-cancel`} className="btn px-3 py-1 text-sm" onClick={onCancel}>
            {cancelLabel ?? t("connection.cancel")}
          </button>
          <button
            type="button"
            data-testid={`${testId}-confirm`}
            className={danger ? "btn border-danger bg-danger/10 px-3 py-1 text-sm text-danger" : "btn-primary"}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
    </Modal>
  );
}

/** Asked before closing an editing dialog with edits that were not applied. */
export function DiscardEditsDialog({ testId, onKeep, onDiscard }: { testId: string; onKeep(): void; onDiscard(): void }) {
  const { t } = useTranslation();
  return (
    <ConfirmDialog testId={testId} title={t("rc.visual.discardTitle")} cancelLabel={t("rc.visual.keepEditing")} confirmLabel={t("editor.discard")} danger onCancel={onKeep} onConfirm={onDiscard}>
      <p>{t("rc.visual.discardBody")}</p>
    </ConfirmDialog>
  );
}

/** Highlighted line shown inside a confirmation dialog when unsaved drafts would be discarded. */
export function UnsavedWarning() {
  const { t } = useTranslation();
  return (
    <p data-testid="unsaved-warning" className="text-warning ">
      {t("accounts.unsavedWarning")}
    </p>
  );
}
