import { useEffect, useRef, useState, ViewTransition } from "react";
import { invoke } from "@tauri-apps/api/core";
import { navigate, Reveal, useConfirmation } from "./Interface";
import css from "./Settings.module.css";

type Conflict = { key: string; kind: string; name: string; detail: string; alternative: string };
type Review = {
  id: string;
  characters: number;
  effects: number;
  globals: number;
  active: string;
  hotkeys: number;
  port: number;
  scale: number;
  clients: { name: string; audio: boolean }[];
  audio: { mode: string; mic: string; port: number; obs?: { name: string } };
  thresholds: { start: number; stop: number; hold: number };
  conflicts: Conflict[];
};
type Choices = Record<string, boolean>;
function request<T>(type: string, id?: string, choices?: Choices) {
  return invoke<T>("backup", { operation: { type, id, choices } });
}

export function Backup() {
  const [review, setReview] = useState<Review>();
  const [choices, setChoices] = useState<Choices>({});
  const [busy, setBusy] = useState("");
  const [error, report] = useState("");
  const [saved, setSaved] = useState("");
  const [all, setAll] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const confirm = useConfirmation(error, () => report(""));
  const id = review?.id;
  useEffect(() => {
    heading.current?.focus();
    return () => {
      if (id) void request("cancel", id).catch(() => {});
    };
  }, [id]);
  async function run(label: string, task: () => Promise<void>) {
    setBusy(label);
    report("");
    setSaved("");
    try {
      await task();
      return true;
    } catch (e) {
      report(String(e));
      return false;
    } finally {
      setBusy("");
    }
  }
  function open(type: "folder" | "file") {
    void run("Checking settings and artwork…", async () => {
      const result = await request<Review | null>(type);
      if (result)
        navigate(() => {
          setChoices({});
          setAll(false);
          setReview(result);
        });
    });
  }
  function choose(item: Conflict, value: boolean) {
    if (!review) return;
    const next = { ...choices, [item.key]: value };
    for (const c of review.conflicts) {
      if (item.kind !== "Shortcut" && c.kind === "Shortcut") delete next[c.key];
      if (all && item.kind !== "Shortcut" && c.kind !== "Shortcut" && !(c.key in next))
        next[c.key] = value;
    }
    void run("Updating choices…", async () => {
      const result = await request<Review>("review", id, next);
      navigate(() => {
        setReview(result);
        setChoices(next);
      });
    });
  }
  const remaining = review?.conflicts.filter((c) => !(c.key in choices)).length;
  return (
    <div className={css.backup}>
      <ViewTransition name="settings">
        <div>
          <div className={css.heading}>
            <h1 tabIndex={-1} ref={heading}>
              {review ? "Review import" : "Backup & Restore"}
            </h1>
            {review && (
              <button
                disabled={!!busy}
                className={css.secondary}
                onClick={() =>
                  navigate(() => {
                    report("");
                    setReview(undefined);
                  })
                }
              >
                Cancel
              </button>
            )}
          </div>
          {!review ? (
            <>
              <p>Keep a copy of your setup or move between the installed and portable editions.</p>
              <div className={css.backupCard}>
                <h2>Save a complete backup</h2>
                <p>
                  Includes artwork, presets, audio settings, shortcuts, client permissions, overlay
                  port and UI scale. Passwords and access tokens stay out of the file.
                </p>
                <button
                  disabled={!!busy}
                  onClick={() =>
                    void run("Saving backup…", async () => {
                      const path = await request<string | null>("export");
                      if (path) setSaved(path);
                    })
                  }
                >
                  Export backup
                </button>
              </div>
              <div className={css.backupCard}>
                <h2>Bring your setup here</h2>
                <p>
                  Open a .ltbackup file or choose another installation’s data folder. You can review
                  changes and resolve duplicate names before restarting.
                </p>
                <div className={css.buttons}>
                  <button disabled={!!busy} onClick={() => open("file")}>
                    Restore backup
                  </button>
                  <button
                    className={css.secondary}
                    disabled={!!busy}
                    onClick={() => open("folder")}
                  >
                    Import from folder
                  </button>
                </div>
              </div>
              <p>
                Before an upgrade, Local Tuber saves a copy in the Backups folder inside your app
                data. Export manually before importing if you want a recovery copy.
              </p>
            </>
          ) : (
            <>
              <p>
                Characters {review.characters} · Effects {review.effects} · Global presets{" "}
                {review.globals} · Shortcuts {review.hotkeys}
              </p>
              <div className={css.backupCard}>
                <h2>Open with {review.active}</h2>
                <p>
                  {review.audio.mode === "obs"
                    ? "OBS " +
                      review.audio.port +
                      " · " +
                      (review.audio.obs?.name || "Choose source")
                    : review.audio.mic || "Default microphone"}{" "}
                  · Start {review.thresholds.start} dB · Stop {review.thresholds.stop} dB · Hold{" "}
                  {review.thresholds.hold} ms
                </p>
                <p>
                  Overlay port {review.port} · UI scale {review.scale}%
                </p>
                <p>
                  Restoring replaces your client list and invalidates its tokens.{" "}
                  {review.clients.length
                    ? review.clients.map((c) => c.name + (c.audio ? " (can mute)" : "")).join(", ")
                    : "No incoming clients."}
                </p>
              </div>
              <p>
                Other presets stay in your library. Identical matches are reused. Capture, hotkeys
                and integrations will be off. Check your input and create new client tokens after
                restart.
              </p>
              {review.conflicts.length > 0 && (
                <>
                  <h2>Resolve conflicts</h2>
                  {review.conflicts.filter((c) => c.kind !== "Shortcut").length > 1 && (
                    <label className={css.check}>
                      <input
                        type="checkbox"
                        checked={all}
                        onChange={(e) => setAll(e.target.checked)}
                      />
                      Apply the next choice to all undecided presets
                    </label>
                  )}
                  <ul>
                    {review.conflicts.map((c) => (
                      <li key={c.key}>
                        <div>
                          <strong>
                            {c.kind} · {c.name}
                          </strong>
                          {c.detail && <p>{c.detail}</p>}
                          {c.alternative && <p>Keep both to add “{c.alternative}”.</p>}
                        </div>
                        <select
                          aria-label={c.kind + " " + c.name}
                          disabled={!!busy}
                          value={c.key in choices ? String(choices[c.key]) : ""}
                          onChange={(e) => choose(c, e.target.value === "true")}
                        >
                          <option disabled value="">
                            Choose…
                          </option>
                          <option value="false">
                            {c.kind === "Shortcut" ? "Keep current" : "Keep both"}
                          </option>
                          <option value="true">
                            {c.kind === "Shortcut" ? "Use imported" : "Overwrite"}
                          </option>
                        </select>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <button
                disabled={!!busy || !!remaining}
                onClick={() =>
                  confirm.ask({
                    title: "Restore this setup and restart?",
                    message:
                      "This applies your choices, replaces app settings and client access, clears temporary actions and briefly interrupts the overlay. No automatic backup will be made.",
                    action: "Restore & restart",
                    apply: () =>
                      run("Restarting…", async () => {
                        await request("apply", id, choices);
                      }),
                  })
                }
              >
                Restore &amp; restart
              </button>
            </>
          )}
        </div>
      </ViewTransition>
      <Reveal show={!!saved || !!busy}>
        <p role="status">{busy || "Saved to " + saved}</p>
      </Reveal>
      <Reveal show={!!error}>
        <p role="alert">{error}</p>
      </Reveal>
      {confirm.dialog}
    </div>
  );
}
