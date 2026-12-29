import { useConfirmation } from "./Interface";
import { useContext, useEffect, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Thresholds } from "./Audio";
import type { Effects, Profile } from "./motion";
import { Media, source, checkMedia, type Art } from "./Media";
import css from "./Panel.module.css";
import { DesktopMinimized } from "./visibility";

type Preset = { name: string; id: string; art: Art };
type GlobalPreset = { name: string; id: string; character: string; effect: string | null };
export type Binding = {
  shortcut: string;
  target: { kind: "character" | "effect" | "global"; id: string | null };
  mode: "press" | "hold" | "toggle" | "timed";
  seconds: number;
  replace: boolean;
  overlap: "queue" | "pause" | "interrupt";
};
export type View = {
  generation: number;
  hotkeys: { enabled: boolean; bindings: Binding[] };
  globals: GlobalPreset[];
  thresholds: Thresholds;
  presets: Preset[];
  active: number;
  folder: string;
  effects: Profile[];
};
const operations = {
  Create: ["create", "createGlobal"],
  Duplicate: ["duplicate", "duplicateGlobal"],
  Rename: ["rename", "renameGlobal"],
  Delete: ["delete", "deleteGlobal"],
} as const;
type Command = keyof typeof operations;
type Edit =
  | { type: "createGlobal" | "duplicateGlobal" | "renameGlobal"; name: string }
  | { type: "deleteGlobal" }
  | { type: "switchGlobal"; id: string }
  | { type: "effects"; settings: Effects }
  | { type: "chooseEffect"; id: string | null }
  | { type: "createEffect" | "copyEffect" | "renameEffect"; name: string }
  | { type: "deleteEffect" }
  | { type: "create" | "duplicate" | "rename"; name: string }
  | { type: "delete" }
  | { type: "switch"; id: string }
  | { type: "thresholds"; value: Thresholds }
  | { type: "set"; slot: keyof Art; url: string | null };
type Candidate = { url: string; alpha: boolean | null };

export function presetChoices(view: View, kind: Binding["target"]["kind"]) {
  if (kind === "global") return view.globals;
  if (kind === "character")
    return view.presets.map((p) => ({
      ...p,
      name: p.name.toLowerCase() === "default" ? "Pixel (default)" : p.name,
    }));
  return [{ id: null, name: "Default" }, ...view.effects];
}

export function useLibrary() {
  const [view, setView] = useState<View>();
  const [error, report] = useState("");
  const counter = useRef(0);
  function accept(next: View) {
    setView((old) => (old && old.generation > next.generation ? old : next));
  }
  function shortcutWarning(kind: Binding["target"]["kind"], id: string) {
    const keys = view?.hotkeys?.bindings
      .filter((b) => b.target.kind === kind && b.target.id === id)
      .map((b) => b.shortcut);
    return keys?.length ? " Deleting this preset also removes " + keys.join(", ") + "." : "";
  }
  useEffect(() => {
    const changes = listen<View>("library-changed", ({ payload }) => accept(payload));
    void changes
      .then(() => invoke<View>("library_state"))
      .then(accept)
      .catch((e) => report(String(e)));
    const sub = listen<string>("library-error", (e) => report(e.payload));
    return () => {
      void changes.then((stop) => stop());
      void sub.then((stop) => stop());
    };
  }, []);
  const selection = view?.globals[view.active];
  const current = view?.presets.find((p) => p.id === selection?.character);
  const profile = view?.effects.find((p) => p.id === selection?.effect);
  const resolve = (url: string) => convertFileSrc(view!.folder + "/" + url.slice("/media/".length));
  async function edit(edit: Edit) {
    const ticket = ++counter.current;
    try {
      const updated = await invoke<View>("edit_preset", {
        active: current?.id,
        global: selection?.id,
        effect: selection?.effect,
        edit,
      });
      if (ticket === counter.current) {
        accept(updated);
        report("");
      }
      return true;
    } catch (e) {
      report(String(e));
      return false;
    }
  }
  return {
    selection,
    current,
    view,
    edit,
    error,
    report,
    resolve,
    profile,
    accept,
    shortcutWarning,
  };
}
export type Library = ReturnType<typeof useLibrary>;

// Keep the stored Default name used when creating global presets.
function characterLabel(name: string) {
  return name.toLowerCase() === "default" ? "Pixel (default)" : name;
}

export function Presets({ library, global = false }: { library: Library; global?: boolean }) {
  const { view, current, selection, edit, report, error } = library;
  const confirmation = useConfirmation(error, () => report(""));
  const [dialog, setDialog] = useState<Exclude<Command, "Delete">>("Create");
  const [name, setName] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  const actions = useRef<HTMLDetailsElement>(null);
  const selected = global ? selection : current;
  if (!view || !selected) return null;
  const choices = global ? view.globals : view.presets;
  const kind = global ? "global preset" : "character";
  const id = global ? "global-preset" : "character";
  const uses = view.globals.filter((g) => g.character === selected.id).length;
  const replacement = view.presets.find((p) => p.id !== selected.id);
  function closeActions() {
    if (actions.current?.open) {
      actions.current.open = false;
      actions.current.querySelector("summary")?.focus();
    }
  }
  function open(action: Command) {
    closeActions();
    report("");
    if (action === "Delete") {
      const title = global ? selected!.name : characterLabel(selected!.name);
      confirmation.ask({
        title: "Delete " + kind + " “" + title + "”?",
        message:
          (global
            ? "The character and effects will stay in your library. This preset cannot be restored."
            : "All presets using this character will switch to “" +
              characterLabel(replacement!.name) +
              "”. This cannot be undone.") +
          library.shortcutWarning(global ? "global" : "character", selected!.id),
        action: "Delete",
        apply: () => edit({ type: global ? "deleteGlobal" : "delete" }),
      });
      return;
    }
    setDialog(action);
    setName(
      action === "Rename"
        ? selected!.name
        : action === "Duplicate"
          ? Array.from(selected!.name).slice(0, 43).join("") + " copy"
          : "",
    );
    modal.current?.showModal();
  }
  async function submit() {
    const type = operations[dialog][global ? 1 : 0];
    if (await edit({ type, name })) modal.current?.close();
  }
  const buttons = (Object.keys(operations) as Command[]).map((action) => (
    <button
      key={action}
      className={action === "Delete" ? css.danger : css.secondary}
      disabled={action === "Delete" && choices.length === 1}
      onClick={() => open(action)}
    >
      {action === "Create" ? "+ New" : action}
    </button>
  ));
  return (
    <div className={global ? css.global : css.presets}>
      <label htmlFor={id}>{global ? "Preset" : "Character"}</label>
      <select
        id={id}
        aria-label={global ? "Global preset" : "Character"}
        value={selected.id}
        onChange={(e) =>
          void edit({ type: global ? "switchGlobal" : "switch", id: e.target.value })
        }
      >
        {choices.map((p) => (
          <option key={p.id} value={p.id}>
            {global ? p.name : characterLabel(p.name)}
          </option>
        ))}
      </select>
      {global ? (
        <details
          ref={actions}
          className={css.management}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") closeActions();
          }}
        >
          <summary aria-label="Manage global presets" title="Manage global presets">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
              <circle cx="4" cy="10" r="1.7" />
              <circle cx="10" cy="10" r="1.7" />
              <circle cx="16" cy="10" r="1.7" />
            </svg>
          </summary>
          <div>{buttons}</div>
        </details>
      ) : (
        buttons
      )}
      {!global && uses > 1 && (
        <small className={css.shared}>
          Shared by {uses} presets. Duplicate before editing to change only this preset.
        </small>
      )}
      {confirmation.dialog}
      <dialog ref={modal} aria-labelledby={id + "-title"} onClose={() => report("")}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <h2 id={id + "-title"}>
            {dialog} {kind}
          </h2>
          <label>
            {global ? "Preset name" : "Character name"}
            <input
              autoFocus
              required
              maxLength={48}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {dialog === "Create" && (
            <p>
              {global
                ? "Starts with Pixel (default) and Default effects."
                : "Starts with Pixel’s artwork. Your effects stay selected."}
            </p>
          )}
          {dialog === "Duplicate" && global && (
            <p>
              Uses the same character and effect preset. You can change either selection
              independently.
            </p>
          )}
          {error && (
            <p role="alert" className={css.error}>
              {error}
            </p>
          )}
          <div className={css.actions}>
            <button type="button" className={css.secondary} onClick={() => modal.current?.close()}>
              Cancel
            </button>
            <button disabled={!name.trim()}>{dialog}</button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

export function Artwork({ library }: { library: Library }) {
  const minimized = useContext(DesktopMinimized);
  const { current, edit, report, resolve } = library;
  const [busy, setBusy] = useState<keyof Art>();
  const [note, setNote] = useState("");
  const [choosing, choose] = useState<keyof Art>();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (choosing) dialog.current?.showModal();
  }, [choosing]);
  const artwork = new Map([
    ["cat-idle", "Pixel · Idle"],
    ["cat-speaking", "Pixel · Speaking"],
  ]);
  for (const p of library.view?.presets ?? []) {
    for (const [slot, url] of Object.entries(p.art)) {
      if (url && !artwork.has(url)) artwork.set(url, p.name + " · " + slot);
    }
  }
  async function pick(slot: keyof Art, reuse?: string) {
    setBusy(slot);
    setNote("");
    report("");
    try {
      const file = reuse
        ? { url: reuse, alpha: null }
        : await invoke<Candidate | null>("pick_media");
      if (!file) return;
      await checkMedia(source(file.url, resolve));
      if ((await edit({ type: "set", slot, url: file.url })) && file.alpha !== null) {
        setNote(
          file.alpha
            ? "This WebM declares transparency. Check the edges in your streaming app, as alpha support varies."
            : "This WebM has no alpha flag. Its background may appear opaque.",
        );
      }
    } catch (e) {
      report(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(undefined);
    }
  }
  if (!current) return null;
  return (
    <>
      <div className={css.artwork}>
        {(["idle", "speaking"] as const).map((slot) => {
          const url = current.art[slot];
          const label = slot === "idle" ? "Idle" : "Speaking";
          return (
            <div key={slot} className={css.slot}>
              <div className={css.thumb}>
                {minimized ? null : url ? (
                  <Media
                    key={url}
                    url={source(url, resolve)}
                    onError={() =>
                      report(
                        label +
                          " artwork could not load in the desktop preview. Replace the file or clear the slot.",
                      )
                    }
                  />
                ) : (
                  <span>+</span>
                )}
              </div>
              <div>
                <strong>{label}</strong>
                <div className={css.tools}>
                  <button
                    disabled={!!busy}
                    data-target="artwork"
                    aria-label={(url ? "Replace " : "Add ") + slot}
                    onClick={() => void pick(slot)}
                  >
                    {busy === slot ? "Loading…" : url ? "Replace" : "Add"}
                  </button>
                  <button
                    disabled={!!busy}
                    aria-label={"Library for " + slot}
                    onClick={() => choose(slot)}
                  >
                    Library
                  </button>
                  {url && (
                    <button
                      disabled={!!busy}
                      aria-label={"Clear " + slot}
                      onClick={() => {
                        setNote("");
                        void edit({ type: "set", slot, url: null });
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <dialog ref={dialog} aria-labelledby="library-title" onClose={() => choose(undefined)}>
        <h2 id="library-title">Choose {choosing} artwork</h2>
        {choosing && (
          <div className={css.gallery}>
            {Array.from(artwork, ([url, title]) => (
              <button
                key={url}
                className={css.secondary}
                onClick={() => {
                  dialog.current?.close();
                  void pick(choosing, url);
                }}
              >
                <span className={css.thumb}>
                  {!minimized && <Media url={source(url, resolve)} />}
                </span>
                {title}
              </button>
            ))}
          </div>
        )}
        <button onClick={() => dialog.current?.close()}>Cancel</button>
      </dialog>
      <p className={css.help}>{note || "PNG, GIF, WebP or WebM · Up to 256 MiB per file"}</p>
    </>
  );
}
