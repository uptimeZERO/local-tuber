import { Carousel, Segments, navigate, Reveal, useConfirmation } from "./Interface";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import type { Library } from "./Library";
import {
  poseKinds,
  createEffect,
  labels,
  type Effect,
  type Kind,
  amount,
  defaults,
  type Control,
  type Effects,
  type Group,
  Signal,
} from "./motion";
import css from "./Effects.module.css";

const groups: Record<Group, string> = {
  idle: "Idle",
  active: "Active",
  enter: "Idle → Active",
  exit: "Active → Idle",
};
const states = Object.keys(groups) as Group[];
type Range = { label?: string; name: string; min?: number; max?: number; unit?: string };
const transitions = {
  duration: { name: "Fade duration", max: 2000, unit: "ms" },
  bounce: { name: "Bounce height" },
  squash: { name: "Squash & stretch" },
  twist: { name: "Twist" },
  time: { name: "Motion duration", max: 2000, unit: "ms" },
};

function NumberBox({
  name,
  value,
  min,
  max,
  change,
}: {
  name: string;
  value: number;
  min: number;
  max: number;
  change: (n: number) => void;
}) {
  const [draft, set] = useState<string>();
  const text = draft ?? String(value);
  const valid = text !== "" && Number.isInteger(+text) && +text >= min && +text <= max;
  return (
    <input
      aria-label={name}
      type="number"
      min={min}
      max={max}
      value={text}
      aria-invalid={!valid}
      title={min + " to " + max}
      onBlur={() => set(undefined)}
      onChange={(e) => {
        const s = e.target.value;
        set(s);
        if (s !== "" && Number.isInteger(+s) && +s >= min && +s <= max) change(+s);
      }}
    />
  );
}

function Strength({
  control,
  range,
  change,
  signal,
}: {
  control: Control;
  range: Range;
  change: (next: Control) => void;
  signal: Signal;
}) {
  const { name, min = 0, max = 100, unit = "%" } = range;
  const id = name.replaceAll(" ", "-");
  const live = useRef<HTMLOutputElement>(null);
  useEffect(() => {
    if (!control.enabled) return;
    return signal.subscribe((level) => {
      if (live.current) live.current.value = Math.round(amount(control, level, max)) + unit;
    });
  }, [control, signal, max, unit]);
  const setBase = (base: number) => change({ ...control, base });
  return (
    <div className={css.setting}>
      <div className={css.line}>
        <label htmlFor={id}>{range.label ?? name}</label>
        <input
          id={id}
          aria-label={name}
          type="range"
          min={min}
          max={max}
          value={control.base}
          onChange={(e) => setBase(+e.target.value)}
        />
        <NumberBox
          name={name + " value"}
          min={min}
          max={max}
          value={control.base}
          change={setBase}
        />
        <span>{unit}</span>
        <label className={css.toggle}>
          <input
            type="checkbox"
            aria-label={name + " mic influence"}
            checked={control.enabled}
            onChange={(e) => change({ ...control, enabled: e.target.checked })}
          />
          Mic
        </label>
      </div>
      <Reveal show={control.enabled}>
        <div className={css.influence}>
          <label htmlFor={id + "-mix"}>Influence</label>
          <input
            id={id + "-mix"}
            type="range"
            aria-label={name + " influence"}
            min={0}
            max={unit === "ms" ? max : 100}
            value={control.influence}
            onChange={(e) => change({ ...control, influence: +e.target.value })}
          />
          <span>
            +{control.influence}
            {unit}
          </span>
          <output aria-live="off" ref={live} aria-label={name + " result"} />
        </div>
      </Reveal>
    </div>
  );
}

function EffectRack({
  rows,
  change,
  signal,
}: {
  rows: Effect[];
  change: (next: Effect[]) => void;
  signal: Signal;
}) {
  const confirmation = useConfirmation();
  const add = useRef<HTMLSelectElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const added = useRef<Kind>(undefined);
  const available = poseKinds.filter((kind) => !rows.some((row) => row.kind === kind));
  useLayoutEffect(() => {
    if (!added.current) return;
    const drawer = root.current?.querySelector<HTMLDetailsElement>(
      '[data-kind="' + added.current + '"]',
    );
    added.current = undefined;
    if (drawer) {
      drawer.open = true;
      drawer.querySelector("summary")?.focus({ preventScroll: true });
      drawer.scrollIntoView({ block: "nearest" });
    }
  }, [rows]);
  function append(kind: Kind) {
    if (!available.includes(kind)) return;
    added.current = kind;
    change([...rows, createEffect(kind)]);
  }
  return (
    <div ref={root}>
      {rows.map((row) => {
        const { kind } = row;
        const title = labels[kind];
        const set = (next: Effect) =>
          change(rows.map((other) => (other.kind === kind ? next : other)));
        const range =
          kind === "scale" ? { min: 50, max: 130 } : kind === "brightness" ? { max: 200 } : {};
        return (
          <div className={css.drawer} key={kind}>
            <details data-kind={kind}>
              <summary>
                {title}
                <span>
                  {row.amount.base}%{row.amount.enabled ? " + Mic" : ""}
                </span>
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                  <path
                    d="m3 6 5 5 5-5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </summary>
              <div className={css.controls}>
                <Strength
                  control={row.amount}
                  range={{ name: title + " amount", label: "Amount", ...range }}
                  signal={signal}
                  change={(amount) => set({ ...row, amount })}
                />
                {"speed" in row && (
                  <>
                    <Strength
                      control={row.speed}
                      range={{ name: title + " speed", label: "Speed", min: 25, max: 250 }}
                      signal={signal}
                      change={(speed) => set({ ...row, speed })}
                    />
                    <div className={css.line}>
                      <label htmlFor={kind + "-phase"}>Phase</label>
                      <input
                        id={kind + "-phase"}
                        aria-label={title + " phase"}
                        type="range"
                        min="0"
                        max="100"
                        value={row.phase}
                        onChange={(e) => set({ ...row, phase: +e.target.value })}
                      />
                      <NumberBox
                        name={title + " phase value"}
                        min={0}
                        max={100}
                        value={row.phase}
                        change={(phase) => set({ ...row, phase })}
                      />
                      <span>%</span>
                    </div>
                    <p className={css.hint}>
                      {kind === "breath"
                        ? "Start fully exhaled at 0% or fully inhaled at 50%."
                        : "Phase sets where the first cycle starts."}
                    </p>
                  </>
                )}
                {kind === "glow" && (
                  <>
                    <div className={css.colours}>
                      <label>
                        Glow colour
                        <input
                          type="color"
                          value={row.colour}
                          onChange={(e) => set({ ...row, colour: e.target.value })}
                        />
                      </label>
                      <label>
                        Mix colour
                        <input
                          type="color"
                          value={row.tint}
                          onChange={(e) => set({ ...row, tint: e.target.value })}
                        />
                      </label>
                    </div>
                    <Strength
                      control={row.blend}
                      range={{ name: "Colour mix" }}
                      signal={signal}
                      change={(blend) => set({ ...row, blend })}
                    />
                  </>
                )}
              </div>
            </details>
            <button
              className={css.remove}
              aria-label={"Remove " + title}
              title={"Remove " + title}
              onClick={() => {
                confirmation.ask({
                  title: "Remove " + title + "?",
                  message:
                    "This removes the effect and its settings from this state for every character using this effect preset.",
                  action: "Remove",
                  apply: () => {
                    navigate(() => change(rows.filter((other) => other.kind !== kind)));
                    requestAnimationFrame(() => add.current?.focus());
                  },
                });
              }}
            >
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M3 5h14M7 5V2h6v3M5 5l1 12h8l1-12M8.5 8v6m3-6v6" />
              </svg>
            </button>
          </div>
        );
      })}
      {available.length > 0 && (
        <div className={css.add}>
          <span aria-hidden="true">+</span>
          <select
            ref={add}
            value=""
            aria-label="Add effect"
            onChange={(e) => append(e.target.value as Kind)}
          >
            <option disabled value="">
              Add effect
            </option>
            {available.map((kind) => (
              <option key={kind} value={kind}>
                {labels[kind]}
              </option>
            ))}
          </select>
        </div>
      )}
      {confirmation.dialog}
    </div>
  );
}

function EffectPresets({ library }: { library: Library }) {
  const { view, profile, edit, error, report } = library;
  const confirmation = useConfirmation(error, () => report(""));
  const [mode, setMode] = useState<"New" | "Copy" | "Rename">("Copy");
  const [name, setName] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  async function submit() {
    const ok = await edit({
      type: mode === "New" ? "createEffect" : mode === "Rename" ? "renameEffect" : "copyEffect",
      name,
    });
    if (ok) dialog.current?.close();
  }
  const count = view?.globals.filter((p) => p.effect === profile?.id).length ?? 0;
  return (
    <>
      <div className={css.presets}>
        <select
          aria-label="Effect preset"
          value={profile?.id ?? ""}
          onChange={(e) => void edit({ type: "chooseEffect", id: e.target.value || null })}
        >
          <option value="">Default</option>
          {view?.effects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        {(["New", "Copy", "Rename", "Delete"] as const).map((action) => (
          <button
            key={action}
            aria-label={action + " effect preset"}
            disabled={!profile && action !== "Copy" && action !== "New"}
            onClick={() => {
              report("");
              if (action === "Delete") {
                confirmation.ask({
                  title: "Delete effect preset “" + profile!.name + "”?",
                  message:
                    "Every preset using it will return to Default effects. This cannot be undone." +
                    library.shortcutWarning("effect", profile!.id),
                  action: "Delete",
                  apply: () => edit({ type: "deleteEffect" }),
                });
                return;
              }
              setMode(action);
              setName(action === "Rename" ? profile!.name : "");
              dialog.current?.showModal();
            }}
          >
            {action}
          </button>
        ))}
      </div>
      <p>
        {profile
          ? count > 1
            ? "Shared by " + count + " presets. Copy before editing to change only this preset."
            : "Changes save to this effect preset."
          : "Editing Default creates a new Custom effect preset."}
      </p>
      {confirmation.dialog}
      <dialog ref={dialog} aria-labelledby="effect-heading" onClose={() => report("")}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <h2 id="effect-heading">{mode} effect preset</h2>
          <label>
            Effect preset name
            <input
              required
              maxLength={48}
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {mode === "New" && <p>Starts with no effects or transitions in any state.</p>}
          {error && <p role="alert">{error}</p>}
          <div className={css.presets}>
            <button type="button" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <button disabled={!name.trim()}>{mode}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}

export function EffectsPanel({ library, signal }: { library: Library; signal: Signal }) {
  const reset = useConfirmation();
  const [group, set] = useState<Group>("idle");
  const settings = library.profile?.settings ?? defaults;
  const [local, update] = useState(settings);
  useEffect(() => update(settings), [settings]);
  const change = (next: Partial<Effects>) => {
    const value = { ...local, ...next };
    update(value);
    void library.edit({ type: "effects", settings: value });
  };
  const [still] = useState(() => new Signal());
  const part = local[group];
  const patch = (delta: Partial<Effects["enter"]>) => change({ [group]: { ...part, ...delta } });
  return (
    <div className={css.editor}>
      <EffectPresets library={library} />
      <div className={css.options}>
        <label>
          <input
            type="checkbox"
            checked={!local.motion}
            onChange={(e) => change({ motion: !e.target.checked })}
          />
          Disable motion
        </label>
        <button
          onClick={() => {
            if (Array.isArray(part) && part.length)
              reset.ask({
                title: "Reset " + groups[group] + "?",
                message: "Replace the effects in this state with the Default settings?",
                action: "Reset",
                apply: () => change({ [group]: defaults[group] }),
              });
            else change({ [group]: defaults[group] });
          }}
        >
          Reset state
        </button>
      </div>
      <details className={css.explainer}>
        <summary>How mic influence works</summary>
        <p>
          Tick <b>Mic</b> beside a control to add a boost as your voice gets louder. The influence
          slider sets the largest boost. Each control has its own limit.
        </p>
        <p>
          For example, start with <b>20% shake</b> and add <b>20% influence</b>.
        </p>
        <dl>
          <div>
            <dt>Quiet</dt>
            <dd>20%</dd>
          </div>
          <div>
            <dt>Half level</dt>
            <dd>30%</dd>
          </div>
          <div>
            <dt>Loud</dt>
            <dd>40%</dd>
          </div>
        </dl>
        <p>
          Set quiet and loud in <b>Mic calibration</b> below. Use <b>Test speaking</b> and move the
          test mic slider to try it privately.
        </p>
      </details>
      {reset.dialog}
      <Reveal show={!local.motion}>
        <p>Motion, fades and mic influence are paused. Base appearance settings still apply.</p>
      </Reveal>
      <Segments
        items={Object.values(groups)}
        index={states.indexOf(group)}
        select={(i) => navigate(() => set(states[i]), i - states.indexOf(group))}
      />
      <Carousel>
        <div key={group}>
          {Array.isArray(part) ? (
            <EffectRack
              rows={part}
              change={(rows) => change({ [group]: rows })}
              signal={local.motion ? signal : still}
            />
          ) : (
            <>
              <label className={css.fade}>
                <input
                  type="checkbox"
                  checked={part.fade}
                  onChange={(e) => patch({ fade: e.target.checked })}
                />
                Crossfade artwork
              </label>
              {(Object.keys(transitions) as (keyof typeof transitions)[]).map((k) => (
                <Reveal key={k} show={k !== "duration" || part.fade}>
                  <Strength
                    range={transitions[k]}
                    control={part[k]}
                    change={(v) => patch({ [k]: v })}
                    signal={local.motion ? signal : still}
                  />
                </Reveal>
              ))}
              <p>
                Use zero for an instant change.{" "}
                {group === "enter"
                  ? "Mic influence uses the level when speech starts."
                  : "Mic influence uses the peak of the last speaking period."}
              </p>
            </>
          )}
        </div>
        <details className={css.calibration}>
          <summary>
            Mic calibration · {local.quiet} to {local.loud} dB
          </summary>
          <p>
            At 0%, only the base value applies. At 100%, the full influence is added, up to the
            control’s maximum.
          </p>
          <div className={css.options}>
            <label>
              0%
              <NumberBox
                name="Quiet level"
                value={local.quiet}
                min={-120}
                max={local.loud - 1}
                change={(quiet) => change({ quiet })}
              />
              dB
            </label>
            <label>
              100%
              <NumberBox
                name="Loud level"
                value={local.loud}
                min={local.quiet + 1}
                max={0}
                change={(loud) => change({ loud })}
              />
              dB
            </label>
          </div>
        </details>
      </Carousel>
    </div>
  );
}
