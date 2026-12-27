import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Library } from "./Library";
import type { Art } from "./Media";
import type { Effects } from "./motion";
import { Reveal } from "./Interface";
import css from "./Actions.module.css";

type Item = {
  key: number;
  kind: string;
  name: string;
  remaining: number;
  paused: boolean;
};
type State = { items: Item[]; art?: Art | null; effects?: Effects | null };
type Kind = "character" | "effect" | "global";
const kinds = { character: "Character", effect: "Effect", global: "Global" };

export function useActions() {
  const [state, set] = useState<State & { received: number }>({ items: [], received: 0 });
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    let disposed = false;
    let received = false;
    function apply(data: State) {
      if (!disposed && data) set({ ...data, received: performance.now() });
    }
    const sub = listen<State>("actions", ({ payload }) => {
      received = true;
      apply(payload);
    });
    void sub
      .then(() => invoke<State>("action_state"))
      .then((data) => {
        if (!received) apply(data);
      });
    return () => {
      disposed = true;
      void sub.then((stop) => stop());
    };
  }, []);
  return { state, dialog, open: () => dialog.current?.showModal() };
}
type Actions = ReturnType<typeof useActions>;

function Countdown({ item, received }: { item: Item; received: number }) {
  const [now, set] = useState(() => performance.now());
  useEffect(() => {
    const interval = setInterval(() => set(performance.now()), 250);
    return () => clearInterval(interval);
  }, []);
  return <>{Math.ceil(Math.max(0, item.remaining - Math.max(0, now - received)) / 1000)}s</>;
}

function label(item: Item) {
  const name =
    item.kind === "Character" && item.name.toLowerCase() === "default"
      ? "Pixel (default)"
      : item.name;
  return item.kind + " · " + name;
}

export function ActiveAction({ actions }: { actions: Actions }) {
  const { items, received } = actions.state;
  return (
    <button className={css.live} onClick={actions.open} title="Open action queue">
      <span>{label(items[0])}</span>
      <strong>
        <Countdown item={items[0]} received={received} />
      </strong>
      {items.length > 1 && <strong>+{items.length - 1}</strong>}
    </button>
  );
}

export function Settings({ actions, library }: { actions: Actions; library: Library }) {
  const { items, received } = actions.state;
  const [kind, choose] = useState<Kind>("effect");
  const [id, select] = useState("");
  const [replace, setReplace] = useState(false);
  const [error, report] = useState("");
  const { view } = library;
  const options =
    kind === "effect"
      ? [{ id: "", name: "Default" }, ...(view?.effects ?? [])]
      : kind === "global"
        ? (view?.globals ?? [])
        : (view?.presets ?? []);
  const selected = options.find((p) => p.id === id) ?? options[0];
  async function run(command: object) {
    try {
      await invoke("run_action", { command });
      report("");
    } catch (e) {
      report(String(e));
    }
  }
  return (
    <>
      <button
        className={css.gear}
        title="Settings"
        aria-label="Settings"
        aria-haspopup="dialog"
        onClick={actions.open}
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        >
          <path d="M10 2h4l.7 2.6 2.2 1.3 2.6-.7 2 3.5-1.9 2v2.6l1.9 2-2 3.5-2.6-.7-2.2 1.3L14 22h-4l-.7-2.6-2.2-1.3-2.6.7-2-3.5 1.9-2v-2.6l-1.9-2 2-3.5 2.6.7 2.2-1.3Z" />
          <circle cx="12" cy="12" r="3.5" />
        </svg>
      </button>
      <dialog
        className={css.dialog}
        ref={actions.dialog}
        aria-labelledby="settings-title"
        onClose={() => report("")}
      >
        <div className={css.row}>
          <h2 id="settings-title">Settings</h2>
          <button
            className={css.close}
            aria-label="Close settings"
            onClick={() => actions.dialog.current?.close()}
          >
            ×
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            void run({
              type: "start",
              target: { kind, id: selected.id || null },
              seconds: Number(data.get("seconds")),
              overlap: data.get("overlap"),
              replace: kind === "effect" && replace,
            });
          }}
        >
          <h3>Temporary action</h3>
          <p>Runs on the live overlay and preview. Your saved presets stay unchanged.</p>
          <div className={css.fields}>
            <label>
              Preset type
              <select
                value={kind}
                onChange={(e) => {
                  choose(e.target.value as Kind);
                  select("");
                }}
              >
                {Object.entries(kinds).map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Preset
              <select value={selected?.id ?? ""} onChange={(e) => select(e.target.value)}>
                {options.map((p) => (
                  <option key={p.id} value={p.id}>
                    {kind === "character" && p.name.toLowerCase() === "default"
                      ? "Pixel (default)"
                      : p.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Seconds
              <input name="seconds" type="number" min="1" max="3600" required defaultValue="10" />
            </label>
            <label>
              When busy
              <select name="overlap" defaultValue="queue">
                <option value="queue">Queue</option>
                <option value="interrupt">Interrupt</option>
                <option value="pause">Pause &amp; resume</option>
              </select>
            </label>
          </div>
          <Reveal show={kind === "effect"}>
            <label className={css.check}>
              <input
                type="checkbox"
                checked={replace}
                onChange={(e) => setReplace(e.target.checked)}
              />
              Replace all effects
            </label>
            <p>
              {replace
                ? "Uses the entire temporary effect preset."
                : "Adds new effects and overrides matching ones."}
            </p>
          </Reveal>
          <button className={css.start} disabled={!selected || !view}>
            Run action
          </button>
        </form>
        {error && <p role="alert">{error}</p>}
        <div className={css.row}>
          <h3>Action queue · {items.length}</h3>
          {!!items.length && (
            <button className={css.stop} onClick={() => void run({ type: "clear" })}>
              Stop all
            </button>
          )}
        </div>
        {!items.length ? (
          <p>No actions running or waiting.</p>
        ) : (
          <ol>
            {items.map((item, i) => (
              <li key={item.key} className={css.row}>
                <div>
                  <strong>{label(item)}</strong>
                  <div className={css.detail}>
                    {i === 0 ? (
                      <>
                        Running · <Countdown item={item} received={received} />
                      </>
                    ) : (
                      <>
                        {item.paused ? "Paused" : "Waiting"} · {Math.ceil(item.remaining / 1000)}s
                      </>
                    )}
                  </div>
                </div>
                <button type="button" onClick={() => void run({ type: "cancel", key: item.key })}>
                  {i ? "Remove" : items.length > 1 ? "Skip" : "Stop"}
                </button>
              </li>
            ))}
          </ol>
        )}
      </dialog>
    </>
  );
}
