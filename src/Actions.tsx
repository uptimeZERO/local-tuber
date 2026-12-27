import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
  shortcut: string | null;
  paused: boolean;
};
type State = { items: Item[]; art?: Art | null; effects?: Effects | null };
type Kind = "character" | "effect" | "global";
const kinds = { character: "Character", effect: "Effect", global: "Global" };

export function useActions() {
  const [state, set] = useState<State & { received: number }>({ items: [], received: 0 });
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
  return state;
}
type Actions = ReturnType<typeof useActions>;

function Countdown({ item, received }: { item: Item; received: number }) {
  if (item.shortcut) return <>{item.shortcut}</>;
  return <Timer item={item} received={received} />;
}
function Timer({ item, received }: { item: Item; received: number }) {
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

export function ActiveAction({ actions, open }: { actions: Actions; open: () => void }) {
  const [last, remember] = useState(actions.items);
  const visible = actions.items.length > 0;
  useLayoutEffect(() => {
    if (visible) remember(actions.items);
  }, [actions.items, visible]);
  const items = visible ? actions.items : last;
  if (!items.length) return null;
  return (
    <button className={css.live} inert={!visible} onClick={open} title="Open action queue">
      <span>{label(items[0])}</span>
      <strong>{visible ? <Countdown item={items[0]} received={actions.received} /> : "0s"}</strong>
      {items.length > 1 && <strong>+{items.length - 1}</strong>}
    </button>
  );
}

type QueueRow = { item: Item; index: number; leaving: boolean; count: number };
function useQueueRows(items: Item[]) {
  const list = useRef<HTMLOListElement>(null);
  const [rows, setRows] = useState<QueueRow[]>([]);
  useLayoutEffect(() => {
    setRows((previous) => {
      const next = items.map((item, index) => ({
        item,
        index,
        leaving: false,
        count: items.length,
      }));
      const keys = new Set(items.map((item) => item.key));
      previous.forEach((row, index) => {
        if (!keys.has(row.item.key)) next.splice(index, 0, { ...row, leaving: true });
      });
      return next;
    });
  }, [items]);

  useLayoutEffect(() => {
    if (!rows.some((row) => row.leaving)) return;
    // Wait only for visual exits. Reduced motion has no animations and
    // changing preference or hiding the tab can cancel one in progress.
    const exits = Array.from(list.current!.querySelectorAll("li[inert]")).flatMap((row) =>
      row.getAnimations(),
    );
    const remove = () => setRows((current) => current.filter((row) => !row.leaving));
    if (!exits.length) {
      remove();
      return;
    }
    let stale = false;
    void Promise.allSettled(exits.map((exit) => exit.finished)).then(() => {
      if (!stale) remove();
    });
    return () => {
      stale = true;
    };
  }, [rows]);
  return { list, rows };
}

export function ActionsPanel({ actions, library }: { actions: Actions; library: Library }) {
  const { items, received } = actions;
  const { list, rows } = useQueueRows(items);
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
    <div className={css.panel}>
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
        <p>Runs on your overlay and preview without changing saved presets.</p>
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
        <h3 id="queue-heading" tabIndex={-1}>
          Action queue · {items.length}
        </h3>
        <button
          className={css.stop}
          inert={!items.length}
          onClick={() => void run({ type: "clear" })}
        >
          Stop all
        </button>
      </div>
      <Reveal show={!items.length}>
        <p>No actions running or waiting.</p>
      </Reveal>
      <ol ref={list}>
        {rows.map(({ item, index: i, leaving, count }) => (
          <li key={item.key} inert={leaving}>
            <div className={css.row}>
              <div>
                <strong>{label(item)}</strong>
                <div className={css.detail}>
                  {i === 0 ? (
                    <>
                      Running · <Countdown item={item} received={received} />
                    </>
                  ) : (
                    <>
                      {item.paused ? "Paused" : "Waiting"} ·{" "}
                      {item.shortcut ?? Math.ceil(item.remaining / 1000) + "s"}
                    </>
                  )}
                </div>
              </div>
              <button type="button" onClick={() => void run({ type: "cancel", key: item.key })}>
                {i ? "Remove" : count > 1 ? "Skip" : "Stop"}
              </button>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
