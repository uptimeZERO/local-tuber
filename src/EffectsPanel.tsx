import { useEffect, useRef, useState } from "react";
import type { Library } from "./Library";
import { amount, defaults, type Control, type Effects, type Group, Signal } from "./motion";
import css from "./Effects.module.css";

const groups: Record<Group, string> = {
  idle: "Idle",
  active: "Active",
  enter: "Idle → Active",
  exit: "Active → Idle",
};
type Range = { name: string; min?: number; max?: number; unit?: string };
const poses = {
  brightness: { name: "Brightness", max: 200 },
  opacity: { name: "Opacity" },
  scale: { name: "Scale", min: 50, max: 130 },
  shake: { name: "Camera shake" },
  breath: { name: "Breathing" },
  float: { name: "Float" },
  rotation: { name: "Rotation" },
  speed: { name: "Movement speed", min: 25, max: 250 },
  glow: { name: "Glow" },
  blend: { name: "Colour mix" },
};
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
        <label htmlFor={id}>{name}</label>
        <input
          id={id}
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
      {control.enabled && (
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
      )}
    </div>
  );
}

function EffectPresets({ library }: { library: Library }) {
  const { view, profile, edit, error, report } = library;
  const [mode, setMode] = useState<"Copy" | "Rename" | "Delete">("Copy");
  const [name, setName] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  async function submit() {
    const ok = await edit(
      mode === "Delete"
        ? { type: "deleteEffect" }
        : { type: mode === "Rename" ? "renameEffect" : "copyEffect", name },
    );
    if (ok) dialog.current?.close();
  }
  const count = view?.presets.filter((p) => p.effect === profile?.id).length ?? 0;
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
        {(["Copy", "Rename", "Delete"] as const).map((action) => (
          <button
            key={action}
            aria-label={action + " effect preset"}
            disabled={!profile && action !== "Copy"}
            onClick={() => {
              report("");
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
            ? "Shared by " +
              count +
              " characters. Copy before editing to change only this character."
            : "Changes save to this effect preset."
          : "Editing Default creates a new Custom effect preset."}
      </p>
      <dialog ref={dialog} aria-labelledby="effect-heading" onClose={() => report("")}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <h2 id="effect-heading">{mode} effect preset</h2>
          {mode === "Delete" ? (
            <p>
              Delete “{profile?.name}”? Every character using it will return to Default effects.
            </p>
          ) : (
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
          )}
          {error && <p role="alert">{error}</p>}
          <div className={css.presets}>
            <button type="button" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <button disabled={mode !== "Delete" && !name.trim()}>{mode}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}

export function EffectsPanel({ library, signal }: { library: Library; signal: Signal }) {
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
  const patch = (delta: Partial<Effects["idle"]> | Partial<Effects["enter"]>) =>
    change({ [group]: { ...part, ...delta } });
  const panel = "brightness" in part;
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
        <button onClick={() => change({ [group]: defaults[group] })}>Reset state</button>
      </div>
      {!local.motion && (
        <p>Motion, fades and mic influence are paused. Base appearance settings still apply.</p>
      )}
      <div className={css.groups}>
        {(Object.keys(groups) as Group[]).map((g) => (
          <button key={g} aria-pressed={g === group} onClick={() => set(g)}>
            {groups[g]}
          </button>
        ))}
      </div>
      <div key={group}>
        {panel ? (
          <>
            {(Object.keys(poses) as (keyof typeof poses)[]).map((k) => (
              <Strength
                key={k}
                range={poses[k]}
                control={part[k]}
                change={(v) => patch({ [k]: v })}
                signal={local.motion ? signal : still}
              />
            ))}
            <div className={css.colours}>
              <label>
                Glow colour
                <input
                  type="color"
                  value={part.colour}
                  onChange={(e) => patch({ colour: e.target.value })}
                />
              </label>
              <label>
                Mix colour
                <input
                  type="color"
                  value={part.tint}
                  onChange={(e) => patch({ tint: e.target.value })}
                />
              </label>
            </div>
          </>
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
            {(Object.keys(transitions) as (keyof typeof transitions)[]).map((k) =>
              k === "duration" && !part.fade ? null : (
                <Strength
                  key={k}
                  range={transitions[k]}
                  control={part[k]}
                  change={(v) => patch({ [k]: v })}
                  signal={local.motion ? signal : still}
                />
              ),
            )}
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
    </div>
  );
}
