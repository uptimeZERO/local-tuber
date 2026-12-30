import { useEffect, useState, useRef, ViewTransition } from "react";
import { Backup } from "./Backup";
import { listen } from "@tauri-apps/api/event";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { ActionBuilder } from "./ActionBuilder";
import { Integrations, type Access } from "./Integrations";
import { Carousel, Segments, navigate, Reveal, useConfirmation } from "./Interface";
import {
  presetChoices as choices,
  useLibrary,
  type Library,
  type Binding,
  type View,
} from "./Library";
import css from "./Settings.module.css";

export function SettingsButton({ report }: { report: (message: string) => void }) {
  const [problem, set] = useState("");
  useEffect(() => {
    void invoke<string | null>("hotkey_status").then((message) => set(message ?? ""));
  }, []);
  return (
    <button
      className={css.gear}
      title={problem || "Settings"}
      aria-label="Settings"
      onClick={() => {
        set("");
        void invoke("open_settings").catch((e) => report(String(e)));
      }}
    >
      <svg
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
        width="22"
        height="22"
        viewBox="0 0 24 24"
      >
        <path d="M10 2h4l.7 2.6 2.2 1.3 2.6-.7 2 3.5-1.9 2v2.6l1.9 2-2 3.5-2.6-.7-2.2 1.3L14 22h-4l-.7-2.6-2.2-1.3-2.6.7-2-3.5 1.9-2v-2.6l-1.9-2 2-3.5 2.6.7 2.2-1.3Z" />
        <circle cx="12" cy="12" r="3.5" />
      </svg>
      {problem && <span aria-label={problem} />}
    </button>
  );
}
const kinds = { global: "Global", character: "Character", effect: "Effect" };
const modes = { press: "Press", hold: "Hold", toggle: "Toggle", timed: "Timed" };
const descriptions = {
  press: "Switches your saved selection. Any temporary action continues.",
  hold: "Applies until you release the main key.",
  toggle: "Press once to apply and again to restore.",
  timed: "Runs a temporary action for the selected duration.",
};
const modifiers = ["Ctrl", "Alt", "Shift", "Super"];
const superLabel = navigator.platform.startsWith("Mac")
  ? "Command"
  : navigator.platform.startsWith("Win")
    ? "Win"
    : "Super";
const keys = [
  ...Array.from({ length: 24 }, (_, i) => "F" + (i + 1)),
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
  ...Array.from({ length: 10 }, (_, i) => "Numpad" + i),
];

function SettingsFooter() {
  const [version, setVersion] = useState("");
  const [scale, setScale] = useState<[number, number]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function apply(percent?: number) {
    setBusy(true);
    try {
      setScale(await invoke<[number, number]>("ui_scale", { percent: percent ?? null }));
      setError("");
    } catch {
      setError("Could not apply the UI scale.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void apply();
    void getVersion()
      .then(setVersion)
      .catch(() => setError("Version unavailable."));
  }, []);
  return (
    <footer className={css.scale}>
      <div className={css.credit}>
        <strong>Local Tuber {version && "v" + version}</strong>
        <a
          href="https://github.com/uptimeZERO/local-tuber"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Developed by uptimeZERO_ (open Local Tuber on GitHub)"
          onClick={(event) => {
            event.preventDefault();
            void invoke("open_project").catch(() => setError("Could not open GitHub."));
          }}
        >
          Developed by uptimeZERO_
          <svg
            width="13"
            height="13"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            aria-hidden="true"
          >
            <path d="M4 12 13 3M5 3h8v8" />
          </svg>
        </a>
      </div>
      <span role="status">
        {error || (scale && scale[0] !== scale[1] ? "Main window fits at " + scale[1] + "%" : "")}
      </span>
      <label>
        UI scale
        <select
          aria-label="UI scale"
          disabled={busy}
          value={scale?.[0] ?? 100}
          onChange={(e) => void apply(+e.target.value)}
        >
          {[70, 80, 90, 100, 110, 120, 130, 140, 150].map((size) => (
            <option key={size} value={size}>
              {size}%
            </option>
          ))}
        </select>
      </label>
    </footer>
  );
}
export function Settings() {
  const [page, setPage] = useState(location.hash === "#settings-backup" ? 3 : 0);
  useEffect(() => {
    const stop = listen("open-backup", () => {
      if (page !== 3) navigate(() => setPage(3), 3 - page);
    });
    return () => {
      void stop.then((fn) => fn());
    };
  }, [page]);
  // Have the actual content ready when the carousel captures its incoming view.
  const library = useLibrary();
  const [access, setAccess] = useState<Access>();
  const [problem, report] = useState("");
  useEffect(() => {
    void invoke<Access>("integrations", { change: { type: "read" } })
      .then(setAccess)
      .catch((e) => report(String(e)));
  }, []);
  return (
    <main className={css.settings}>
      <Segments
        items={["Hotkeys", "Integrations", "Action builder", "Backups"]}
        index={page}
        select={(index) => navigate(() => setPage(index), index - page)}
      />
      <Carousel>
        <section key={page}>
          {page === 0 ? (
            <Hotkeys library={library} />
          ) : page === 3 ? (
            <Backup />
          ) : !access ? (
            <p role="status">{problem || "Loading clients..."}</p>
          ) : page === 1 ? (
            <Integrations access={access} update={setAccess} />
          ) : (
            <ActionBuilder access={access} library={library} />
          )}
        </section>
      </Carousel>
      <SettingsFooter />
    </main>
  );
}

function Hotkeys({ library }: { library: Library }) {
  const { view, error, report, accept } = library;
  const [busy, setBusy] = useState(false);
  const [editing, edit] = useState<{ original?: string; value: Binding }>();
  const [problem, warn] = useState("");
  const confirm = useConfirmation(error, () => report(""));
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    void invoke<string | null>("hotkey_status").then((message) => warn(message ?? ""));
  }, []);
  useEffect(() => {
    if (error) document.getElementById("hotkey-error")?.scrollIntoView({ block: "nearest" });
  }, [error]);
  useEffect(() => {
    heading.current?.focus();
  }, [!!editing]);
  if (!view) return <p role="status">{error || "Loading hotkeys…"}</p>;
  const config = view.hotkeys;
  const { enabled, bindings } = config;
  function show(next?: typeof editing) {
    report("");
    navigate(() => edit(next));
  }
  async function save(next: View["hotkeys"]) {
    setBusy(true);
    try {
      const result = await invoke<View>("save_hotkeys", { config: next });
      warn("");
      report("");
      navigate(() => {
        accept(result);
        edit(undefined);
      });
      return true;
    } catch (e) {
      report(String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const draft = editing?.value;
  const parts = draft?.shortcut.split("+") ?? [];
  const key = parts.at(-1) ?? "";
  function change(patch: Partial<Binding>) {
    if (editing) {
      report("");
      edit({ ...editing, value: { ...editing.value, ...patch } });
    }
  }
  const options = draft ? choices(view, draft.target.kind) : [];
  const missing = draft && !options.some((p) => p.id === draft.target.id);
  const gone = editing?.original && !bindings.some((b) => b.shortcut === editing.original);
  return (
    <>
      <div className={css.heading}>
        <h1>Global hotkeys</h1>
        <label className={css.enable}>
          <input
            type="checkbox"
            checked={enabled}
            disabled={busy || !!draft}
            onChange={(e) => void save({ ...config, enabled: e.target.checked })}
          />
          Enable hotkeys
        </label>
      </div>
      <p>Use shortcuts while Local Tuber is minimised or another app has focus.</p>
      <Reveal show={!!problem}>
        <p role="alert">{problem}</p>
      </Reveal>
      <ViewTransition name="settings">
        <div>
          <div className={css.heading}>
            <h2 tabIndex={-1} ref={heading}>
              {draft ? (editing.original ? "Edit hotkey" : "New hotkey") : "Shortcuts"}
            </h2>
            {!draft && (
              <button
                disabled={busy}
                onClick={() =>
                  show({
                    value: {
                      shortcut:
                        keys
                          .map((k) => "Ctrl+Alt+" + k)
                          .find((s) => !bindings.some((b) => b.shortcut === s)) ?? "Ctrl+Alt+F1",
                      target: { kind: "global", id: view.globals[view.active].id },
                      mode: "press",
                      overlap: "pause",
                      seconds: 10,
                      replace: false,
                    },
                  })
                }
              >
                + Add hotkey
              </button>
            )}
          </div>
          {draft ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (gone || missing || busy) return;
                const updated = editing.original
                  ? bindings.map((b) => (b.shortcut === editing.original ? draft : b))
                  : [...bindings, draft];
                void save({ ...config, bindings: updated });
              }}
            >
              <fieldset>
                <legend>Key combination</legend>
                <div className={css.combo}>
                  {modifiers.map((mod) => (
                    <button
                      type="button"
                      key={mod}
                      aria-pressed={parts.includes(mod)}
                      onClick={() =>
                        change({
                          shortcut: [
                            ...modifiers.filter((m) =>
                              m === mod ? !parts.includes(m) : parts.includes(m),
                            ),
                            key,
                          ].join("+"),
                        })
                      }
                    >
                      {mod === "Super" ? superLabel : mod}
                    </button>
                  ))}
                  <span>+</span>
                  <select
                    aria-label="Main key"
                    value={key}
                    onChange={(e) =>
                      change({ shortcut: [...parts.slice(0, -1), e.target.value].join("+") })
                    }
                  >
                    {keys.map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </div>
                <p>
                  Use Ctrl, Alt or {superLabel} with letters or numbers. Function keys can be used
                  alone.
                </p>
              </fieldset>
              <div className={css.fields}>
                <label>
                  Preset type
                  <select
                    value={draft.target.kind}
                    onChange={(e) => {
                      const kind = e.target.value as Binding["target"]["kind"];
                      change({ target: { kind, id: choices(view, kind)[0].id }, replace: false });
                    }}
                  >
                    {Object.entries(kinds).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Preset
                  <select
                    value={draft.target.id ?? ""}
                    onChange={(e) =>
                      change({ target: { ...draft.target, id: e.target.value || null } })
                    }
                  >
                    {missing && (
                      <option disabled value={draft.target.id ?? ""}>
                        Preset removed
                      </option>
                    )}
                    {options.map((p) => (
                      <option value={p.id ?? ""} key={p.id ?? ""}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <fieldset>
                <legend>Behaviour</legend>
                <div className={css.modes}>
                  {(Object.keys(modes) as Binding["mode"][]).map((mode) => (
                    <button
                      type="button"
                      key={mode}
                      aria-pressed={draft.mode === mode}
                      onClick={() => {
                        if (mode !== draft.mode)
                          change({ mode, overlap: mode === "timed" ? "queue" : "pause" });
                      }}
                    >
                      {modes[mode]}
                    </button>
                  ))}
                </div>
                <p>{descriptions[draft.mode]}</p>
              </fieldset>
              <Reveal show={draft.mode === "timed"}>
                <div className={css.fields}>
                  <label>
                    Seconds
                    <input
                      type="number"
                      required
                      min={1}
                      max={3600}
                      disabled={draft.mode !== "timed"}
                      value={draft.seconds || ""}
                      onChange={(e) => change({ seconds: Number(e.target.value) })}
                    />
                  </label>
                  <label>
                    When busy
                    <select
                      value={draft.overlap}
                      onChange={(e) => change({ overlap: e.target.value as Binding["overlap"] })}
                    >
                      <option value="queue">Queue</option>
                      <option value="pause">Pause &amp; resume</option>
                      <option value="interrupt">Interrupt</option>
                    </select>
                  </label>
                </div>
              </Reveal>
              <Reveal show={draft.mode === "hold" || draft.mode === "toggle"}>
                <label className={css.check}>
                  <input
                    type="checkbox"
                    checked={draft.overlap === "interrupt"}
                    onChange={(e) => change({ overlap: e.target.checked ? "interrupt" : "pause" })}
                  />
                  Discard the current action instead of pausing it
                </label>
              </Reveal>
              <Reveal show={draft.mode !== "press" && draft.target.kind === "effect"}>
                <label className={css.check}>
                  <input
                    type="checkbox"
                    checked={draft.replace}
                    onChange={(e) => change({ replace: e.target.checked })}
                  />
                  Replace all effects
                </label>
              </Reveal>
              <Reveal show={!!gone}>
                <p role="alert">This shortcut was removed. Cancel to return to your list.</p>
              </Reveal>
              <div className={css.buttons}>
                <button type="button" disabled={busy} onClick={() => show()}>
                  Cancel
                </button>
                <button disabled={busy || !!missing || !!gone}>Save hotkey</button>
              </div>
            </form>
          ) : (
            <>
              {bindings.length === 0 ? (
                <div className={css.empty}>
                  No shortcuts yet. Add a hotkey to switch presets or run a temporary action.
                </div>
              ) : (
                <ul>
                  {bindings.map((b) => {
                    const name = choices(view, b.target.kind).find(
                      (p) => p.id === b.target.id,
                    )?.name;
                    return (
                      <li key={b.shortcut}>
                        <div>
                          <kbd>{b.shortcut.split("+").join(" + ")}</kbd>
                          <strong>{name}</strong>
                          <p>
                            {kinds[b.target.kind]} · {modes[b.mode]}
                            {b.mode === "timed" ? " · " + b.seconds + "s" : ""}
                          </p>
                        </div>
                        <button
                          disabled={busy}
                          onClick={() => show({ original: b.shortcut, value: b })}
                        >
                          Edit
                        </button>
                        <button
                          className={css.remove}
                          disabled={busy}
                          onClick={() =>
                            confirm.ask({
                              title: "Remove " + b.shortcut + "?",
                              message: "Your saved preset will stay in the library.",
                              action: "Remove",
                              apply: () =>
                                save({
                                  ...config,
                                  bindings: bindings.filter((item) => item !== b),
                                }),
                            })
                          }
                        >
                          Remove
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {bindings.length > 0 && !enabled && (
                <p>Shortcuts are saved. Enable hotkeys to use them.</p>
              )}
            </>
          )}
        </div>
      </ViewTransition>
      <Reveal show={!!error}>
        <p id="hotkey-error" role="alert">
          {error}
        </p>
      </Reveal>
      {confirm.dialog}
    </>
  );
}
