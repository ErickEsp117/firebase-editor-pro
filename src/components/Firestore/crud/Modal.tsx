import { X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { IconButton } from "../../IconButton";

interface Props {
  titleId: string;
  testId: string;
  title: string;
  children: ReactNode;
  onClose(): void;
  busy?: boolean;
  role?: "dialog" | "alertdialog";
  /** Where focus goes on close when the opener is gone or was disabled (e.g. the Save button while saving). */
  returnFocus?(): HTMLElement | null;
  /** "wide" for editors that need room; "tall" also takes the window's height, for long JSON. */
  size?: "default" | "wide" | "tall";
  /** Actions of a dialog with long content: they and the title, with its close button, stay in view while the body scrolls. */
  footer?: ReactNode;
}

/** Open dialogs, bottom first. Only the topmost one handles Escape, Tab and focus containment. */
const stack: HTMLElement[] = [];
/** The control that opened each open dialog, so a dialog that replaces another can return focus there. */
const openers = new WeakMap<HTMLElement, HTMLElement | null>();

const FOCUSABLE =
  'summary, button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

function focusableIn(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE))
    .filter((element) => {
      if (element.closest("[hidden], [inert]")) return false;
      // Content of a collapsed <details> cannot take focus; its own <summary> can.
      const closed = element.closest("details:not([open])");
      return !closed || (element.tagName === "SUMMARY" && element.parentElement === closed);
    })
    // Tab order is document order; not every DOM returns a selector list in that order.
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}

/** Where focus starts: the first control of the content, not the close button before it. */
const initialFocus = (panel: HTMLElement) => focusableIn(panel).find((el) => !el.hasAttribute("data-modal-close")) ?? panel;

const WIDTH = { default: "max-w-lg", wide: "max-w-3xl", tall: "h-[90vh] max-w-5xl" };

/** Shared modal: keep focus inside it and restore the invoking control on dismissal. */
export function Modal({ titleId, testId, title, children, onClose, busy = false, role = "alertdialog", returnFocus, size = "default", footer }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  // Read while rendering, before React applies autoFocus to a field inside the dialog. When this dialog
  // replaces one that is still open (publish -> conflict), that dialog's opener is the fallback.
  const [{ opener, inherited }] = useState(() => {
    const active = document.activeElement;
    const own = active instanceof HTMLElement && active !== document.body ? active : null;
    const host = own ? stack.find((panel) => panel.contains(own)) : undefined;
    return { opener: own, inherited: host ? (openers.get(host) ?? null) : null };
  });
  const current = useRef({ onClose, busy, returnFocus });
  useEffect(() => { current.current = { onClose, busy, returnFocus }; }, [onClose, busy, returnFocus]);
  useEffect(() => {
    const panel = ref.current!;
    stack.push(panel);
    openers.set(panel, inherited ?? opener);
    const isTop = () => stack.at(-1) === panel;
    if (!panel.contains(document.activeElement)) initialFocus(panel).focus();
    const keydown = (event: KeyboardEvent) => {
      if (!isTop()) return;
      if (event.key === "Escape") {
        // CodeMirror panels that close on Escape get it first, keeping the dialog and its edits: an open search
        // panel (from the text or anywhere in the panel), the lint list and the go-to-line form. The lint and
        // go-to-line close buttons have no Escape handler, so Escape there still closes the dialog.
        const target = event.target instanceof Element ? event.target : null;
        const searchOpen = !!target?.closest(".cm-editor")?.querySelector(".cm-search") && !!target?.closest(".cm-content, .cm-search");
        if (searchOpen || target?.closest(".cm-panel-lint > ul, .cm-dialog form")) return;
        event.preventDefault(); event.stopImmediatePropagation();
        if (!current.current.busy) current.current.onClose();
      } else if (event.key === "Tab") {
        const items = focusableIn(panel);
        const first = items[0] ?? panel;
        const last = items.at(-1) ?? panel;
        if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === panel)) {
          event.preventDefault(); first.focus();
        }
      }
    };
    const contain = (event: FocusEvent) => {
      if (isTop() && !panel.contains(event.target as Node)) initialFocus(panel).focus();
    };
    document.addEventListener("keydown", keydown, true);
    document.addEventListener("focusin", contain);
    return () => {
      document.removeEventListener("keydown", keydown, true);
      document.removeEventListener("focusin", contain);
      stack.splice(stack.indexOf(panel), 1);
      const usable = [opener, inherited].find((el) => el?.isConnected && !(el as HTMLButtonElement).disabled) ?? null;
      (usable ?? current.current.returnFocus?.())?.focus();
    };
  }, [opener, inherited]);
  return createPortal(
    <div role="presentation" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div ref={ref} tabIndex={-1} role={role} aria-modal="true" aria-labelledby={titleId}
        data-testid={testId} className={`max-h-[90vh] w-full ${WIDTH[size]} ${footer ? "flex flex-col overflow-hidden" : "space-y-4 overflow-auto p-5"} rounded-xl border border-line bg-surface text-fg shadow-xl`}>
        {footer ? (
          <>
            <div className="flex items-center gap-3 border-b border-line py-3 pl-5 pr-3">
              <h3 id={titleId} className="min-w-0 flex-1 break-words text-base font-semibold">{title}</h3>
              <CloseButton testId={testId} disabled={busy} onClick={onClose} />
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-5 *:shrink-0">{children}</div>
            <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">{footer}</div>
          </>
        ) : (
          <>
            <h3 id={titleId} className="text-base font-semibold">{title}</h3>
            {children}
          </>
        )}
      </div>
    </div>, document.body,
  );
}

function CloseButton({ testId, disabled, onClick }: { testId: string; disabled: boolean; onClick(): void }) {
  const { t } = useTranslation();
  return (
    <IconButton data-testid={`${testId}-close`} data-modal-close="" label={t("io.close")} title={`${t("io.close")} (Esc)`} disabled={disabled} onClick={onClick}>
      <X size={18} aria-hidden="true" />
    </IconButton>
  );
}

export const BTN = "btn px-3 py-1.5 text-sm";
export const BTN_DANGER = "btn border-danger bg-danger/10 px-3 py-1.5 text-sm text-danger";
