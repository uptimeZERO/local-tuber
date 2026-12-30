import { useEffect, useRef, useState, ViewTransition } from "react";
import { invoke } from "@tauri-apps/api/core";
import { navigate, Reveal, useConfirmation } from "./Interface";
import css from "./Settings.module.css";

type Client = { id: string; name: string; audio: boolean; pending?: boolean };
export type Access = {
  executable: string | null;
  enabled: boolean;
  clients: Client[];
  problem: string | null;
  token: string | null;
};

export function Integrations({
  access,
  update,
}: {
  access: Access;
  update: (value: Access) => void;
}) {
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, report] = useState("");
  const [copy, setCopy] = useState("Copy token");
  const dialog = useRef<HTMLDialogElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const confirm = useConfirmation(error, () => report(""));
  useEffect(() => {
    if (token) dialog.current?.showModal();
  }, [token]);
  async function change(change: Record<string, unknown>) {
    setBusy(true);
    try {
      const next = await invoke<Access>("integrations", { change });
      report("");
      navigate(() => {
        update({ ...next, token: null });
        setToken(next.token);
      });
      if (change.type === "revoke") name.current?.focus();
      return true;
    } catch (e) {
      report(String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className={css.heading}>
        <h1>Local control</h1>
        <label className={css.enable}>
          <input
            type="checkbox"
            checked={access.enabled}
            disabled={busy}
            onChange={(e) => void change({ type: "enable", enabled: e.target.checked })}
          />
          Enable integrations
        </label>
      </div>
      <p>
        Allow trusted apps on this PC to read status, switch presets and manage the action queue.
        Turning access off disconnects all clients and keeps their tokens.
      </p>
      <Reveal show={access.enabled}>
        <p>
          Listening on <code>http://127.0.0.1:17832/v1</code>
        </p>
      </Reveal>
      <Reveal show={!!error || !!access.problem}>
        <p role="alert">{error || access.problem}</p>
      </Reveal>
      <div>
        <div className={css.heading}>
          <h2 id="client-heading">Add a client</h2>
        </div>
        <form
          aria-labelledby="client-heading"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            const form = e.currentTarget;
            const data = new FormData(form);
            if (await change({ type: "add", name: data.get("name"), audio: data.has("audio") }))
              form.reset();
          }}
        >
          <label htmlFor="client-name">Client name</label>
          <input
            className={css.clientName}
            ref={name}
            id="client-name"
            name="name"
            required
            maxLength={48}
            autoComplete="off"
            placeholder="e.g. Streamer.bot"
          />
          <label className={css.check}>
            <input type="checkbox" name="audio" />
            Allow muting and unmuting the microphone in Local Tuber
          </label>
          <div className={css.buttons}>
            <button disabled={busy}>Create token</button>
          </div>
        </form>
      </div>
      <ViewTransition name="settings">
        <div className={css.clientList}>
          <h2>Clients ({access.clients.length})</h2>
          {access.clients.length === 0 ? (
            <p>No clients yet. Create a separate token for each app.</p>
          ) : (
            <ul>
              {access.clients.map((c) => (
                <li key={c.id}>
                  <div>
                    <strong>{c.name}</strong>
                    <p>Presets and actions{c.audio ? " · Microphone mute" : ""}</p>
                  </div>
                  {c.pending && (
                    <button
                      disabled={busy}
                      onClick={() => void change({ type: "issue", id: c.id })}
                    >
                      Create token
                    </button>
                  )}
                  <button
                    className={css.remove}
                    disabled={busy}
                    onClick={() =>
                      confirm.ask({
                        title: "Revoke access for " + c.name + "?",
                        message:
                          "This disconnects the client immediately. You’ll need a new token to reconnect.",
                        action: "Revoke",
                        apply: () => change({ type: "revoke", id: c.id }),
                      })
                    }
                  >
                    Revoke
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </ViewTransition>
      {confirm.dialog}
      <dialog
        ref={dialog}
        className={css.token}
        aria-labelledby="token-heading"
        onClose={() => {
          setToken(null);
          setCopy("Copy token");
          name.current?.focus();
        }}
      >
        <h2 id="token-heading">Save your token</h2>
        <p>
          Copy this token into your client now. You won’t see it again. Keep it private and out of
          stream overlays.
        </p>
        <label htmlFor="token">Access token</label>
        <input id="token" readOnly value={token ?? ""} onFocus={(e) => e.target.select()} />
        <div className={css.buttons}>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(token!);
                setCopy("Copied");
              } catch {
                setCopy("Select and copy manually");
              }
            }}
          >
            {copy}
          </button>
          <button onClick={() => dialog.current?.close()}>Done</button>
        </div>
      </dialog>
    </>
  );
}
