import { useEffect, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Thresholds } from "./Audio";
import type { Effects, Profile } from "./motion";
import { Media, source, checkMedia, type Art } from "./Media";
import css from "./Panel.module.css";

type Preset = { name: string; id: string; art: Art; thresholds: Thresholds; effect: string | null };
type View = { presets: Preset[]; active: number; folder: string; effects: Profile[] };
type Command = "Create" | "Duplicate" | "Rename" | "Delete";
type Edit =
  | { type: "effects"; settings: Effects }
  | { type: "chooseEffect"; id: string | null }
  | { type: "copyEffect" | "renameEffect"; name: string }
  | { type: "deleteEffect" }
  | { type: "create" | "duplicate" | "rename"; name: string }
  | { type: "delete" }
  | { type: "switch"; id: string }
  | { type: "thresholds"; value: Thresholds }
  | { type: "set"; slot: keyof Art; url: string | null };
type Candidate = { url: string; alpha: boolean | null };

export function useLibrary() {
  const [view, setView] = useState<View>();
  const [error, report] = useState("");
  const counter = useRef(0);
  useEffect(() => {
    void invoke<View>("library_state")
      .then(setView)
      .catch((e) => report(String(e)));
    const sub = listen<string>("library-error", (e) => report(e.payload));
    return () => {
      void sub.then((stop) => stop());
    };
  }, []);
  const current = view?.presets[view.active];
  const profile = view?.effects.find((p) => p.id === current?.effect);
  const resolve = (url: string) => convertFileSrc(view!.folder + "/" + url.slice("/media/".length));
  async function edit(edit: Edit) {
    const ticket = ++counter.current;
    try {
      const updated = await invoke<View>("edit_preset", { active: current?.id, edit });
      if (ticket === counter.current) {
        setView(updated);
        report("");
      }
      return true;
    } catch (e) {
      report(String(e));
      return false;
    }
  }
  return { current, view, edit, error, report, resolve, profile };
}
export type Library = ReturnType<typeof useLibrary>;

export function Presets({ library }: { library: Library }) {
  const { view, current, edit, report, error } = library;
  const [dialog, setDialog] = useState<Command>("Create");
  const [name, setName] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  if (!view || !current) return null;
  function open(action: Command) {
    report("");
    setDialog(action);
    setName(
      action === "Rename" ? current!.name : action === "Duplicate" ? current!.name + " copy" : "",
    );
    modal.current?.showModal();
  }
  async function submit() {
    const command: Edit =
      dialog === "Delete"
        ? { type: "delete" }
        : {
            type: dialog === "Create" ? "create" : dialog === "Duplicate" ? "duplicate" : "rename",
            name,
          };
    if (await edit(command)) modal.current?.close();
  }
  return (
    <div className={css.presets}>
      <label htmlFor="preset">Character</label>
      <select
        id="preset"
        value={current.id}
        onChange={(e) => void edit({ type: "switch", id: e.target.value })}
      >
        {view.presets.map((p) => (
          <option value={p.id} key={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      {(["Create", "Duplicate", "Rename", "Delete"] as const).map((action) => (
        <button
          key={action}
          className={action === "Delete" ? css.danger : css.secondary}
          disabled={action === "Delete" && view.presets.length === 1}
          onClick={() => open(action)}
        >
          {action === "Create" ? "+ New" : action}
        </button>
      ))}
      <dialog ref={modal} aria-labelledby="preset-title" onClose={() => report("")}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <h2 id="preset-title">{dialog} preset</h2>
          {dialog === "Delete" ? (
            <p>Delete “{current.name}” and its settings? This cannot be undone.</p>
          ) : (
            <label>
              Preset name
              <input
                autoFocus
                required
                maxLength={48}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          {dialog === "Create" && (
            <p>Starts with the built-in cat and default detection settings.</p>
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
            <button disabled={dialog !== "Delete" && !name.trim()}>{dialog}</button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

export function Artwork({ library }: { library: Library }) {
  const { current, edit, report, resolve } = library;
  const [busy, setBusy] = useState<keyof Art>();
  const [note, setNote] = useState("");
  const [choosing, choose] = useState<keyof Art>();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (choosing) dialog.current?.showModal();
  }, [choosing]);
  const artwork = new Map([
    ["cat-idle", "Cat · Idle"],
    ["cat-speaking", "Cat · Speaking"],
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
                {url ? (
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
                  <Media url={source(url, resolve)} />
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
