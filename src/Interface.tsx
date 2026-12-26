import { flushSync } from "react-dom";
import { startTransition, useId, useRef, useState, type ReactNode } from "react";
import css from "./Interface.module.css";

// Limit view transitions to explicit navigation. Meter events and slider changes
// must stay synchronous so the preview keeps responding to audio.
export function navigate(update: () => void) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) update();
  else startTransition(update);
}

export function Reveal({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <div className={css.reveal} inert={!show} aria-hidden={!show}>
      <div>{children}</div>
    </div>
  );
}

type Confirmation = {
  title: string;
  message: string;
  action: "Remove" | "Delete" | "Reset";
  apply: () => void | Promise<boolean>;
};

export function useConfirmation(error?: string, clear?: () => void) {
  const [request, setRequest] = useState<Confirmation>();
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  function ask(next: Confirmation) {
    // Commit the title and action before native focus moves. Only a user
    // action can open the dialog, including after an Activity resumes.
    flushSync(() => setRequest(next));
    ref.current?.showModal();
  }
  async function accept() {
    if (!request || busy) return;
    setBusy(true);
    try {
      if ((await request.apply()) !== false) ref.current?.close();
    } finally {
      setBusy(false);
    }
  }
  const dialog = (
    <dialog
      ref={ref}
      className={css.warning}
      aria-labelledby={id}
      aria-describedby={id + "-message"}
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
      onClose={clear}
    >
      <div className={css.heading}>
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="1.8"
        >
          <path d="M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3Z M12 9v4m0 3.5v.2" />
        </svg>
        <h2 id={id}>{request?.title}</h2>
      </div>
      <p id={id + "-message"}>{request?.message}</p>
      {error && <p role="alert">{error}</p>}
      <div className={css.buttons}>
        <button type="button" autoFocus disabled={busy} onClick={() => ref.current?.close()}>
          Cancel
        </button>
        <button type="button" disabled={busy} onClick={() => void accept()}>
          {request?.action}
        </button>
      </div>
    </dialog>
  );
  return { ask, dialog };
}
