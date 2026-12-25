import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import css from "./Panel.module.css";
type Input = { id: string; name: string };
type Thresholds = { start: number; stop: number; hold: number };
type Mode = "direct" | "obs";
export type PanelState = {
  settings: {
    mode: Mode;
    mic: string;
    obs: Input | null;
    port: number;
    remember: boolean;
    enabled: boolean;
    mute: boolean;
    thresholds: Thresholds;
  };
  inputs: Input[];
  status: string;
  warning: string;
  active: boolean;
  muted: boolean;
  speaking: boolean;
};
type Action =
  | { type: "mode"; mode: Mode }
  | { type: "start"; port: number; password: string | null; remember: boolean }
  | { type: "select"; input: Input }
  | { type: "thresholds"; value: Thresholds }
  | { type: "mute" | "stop" | "refresh" };
function send(action: Action) {
  return invoke("audio_action", { action });
}

export function useAudio() {
  const [audio, set] = useState<PanelState>();
  useEffect(() => {
    let disposed = false;
    let received = false;
    const sub = listen<PanelState>("audio", (e) => {
      received = true;
      if (!disposed) set(e.payload);
    });
    void sub
      .then(() => invoke<PanelState>("audio_state"))
      .then((data) => {
        if (!received && !disposed) set(data);
      })
      .catch(() => {});
    return () => {
      disposed = true;
      void sub.then((unlisten) => unlisten()).catch(() => {});
    };
  }, []);
  return audio;
}
const defaults = { start: -35, stop: -42, hold: 200 };
const percent = (db: number) => 100 + (Math.min(0, Math.max(-120, db)) * 100) / 120 + "%";
function Meter({ limits, active }: { limits: Thresholds; active: boolean }) {
  const [level, set] = useState(-120);
  useEffect(() => {
    if (!active) {
      set(-120);
      return;
    }
    let done = false;
    let timer: number;
    async function poll() {
      const db = await invoke<number>("level").catch(() => -120);
      if (!done) {
        set(db);
        timer = window.setTimeout(poll, 60);
      }
    }
    void poll();
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [active]);
  return (
    <div>
      <div className={css.row}>
        <strong>Peak level</strong>
        <span>{level.toFixed(1)} dB</span>
      </div>
      <div
        className={css.meter}
        role="meter"
        aria-label="Peak level in decibels"
        aria-valuemin={-120}
        aria-valuemax={0}
        aria-valuenow={Math.min(level, 0)}
      >
        <div style={{ width: percent(level) }} />
        <b title={"Stop " + limits.stop + " dB"} style={{ left: percent(limits.stop) }} />
        <b title={"Start " + limits.start + " dB"} style={{ left: percent(limits.start) }} />
      </div>
    </div>
  );
}

function Detection({ audio }: { audio: PanelState }) {
  const limits = audio.settings.thresholds;
  const [value, setValue] = useState(limits);
  const [draft, setDraft] = useState<{ key: keyof Thresholds; value: string }>();
  useEffect(() => {
    setValue(limits);
  }, [limits.start, limits.stop, limits.hold]);
  function apply(next: Thresholds) {
    setValue(next);
    void send({ type: "thresholds", value: next });
  }
  return (
    <>
      <Meter limits={value} active={audio.active && !audio.muted} />
      {(["start", "stop", "hold"] as const).map((key) => {
        const ms = key === "hold";
        const label = { start: "Start", stop: "Stop", hold: "Hold" }[key];
        const min = ms ? 0 : key === "start" ? value.stop + 1 : -120;
        const max = ms ? 2000 : key === "stop" ? value.start - 1 : 0;
        const valid = (raw: string) =>
          raw !== "" && Number.isInteger(+raw) && +raw >= min && +raw <= max;
        const raw = draft?.key === key ? draft.value : String(value[key]);
        return (
          <div key={key}>
            <div className={css.control}>
              <label htmlFor={key}>{label}</label>
              <input
                type="range"
                aria-label={label + " slider"}
                min={ms ? 0 : -120}
                max={ms ? 2000 : 0}
                value={value[key]}
                onChange={(e) =>
                  apply({ ...value, [key]: Math.min(max, Math.max(min, +e.target.value)) })
                }
              />
              <input
                id={key}
                type="number"
                min={min}
                max={max}
                value={raw}
                aria-invalid={!valid(raw)}
                onBlur={() => setDraft(undefined)}
                onChange={(e) => {
                  const raw = e.target.value;
                  setDraft({ key, value: raw });
                  if (valid(raw)) apply({ ...value, [key]: +raw });
                }}
              />
              <span>{ms ? "ms" : "dB"}</span>
            </div>
            {!valid(raw) && (
              <div className={css.error}>
                Enter a whole number from {min} to {max}.
              </div>
            )}
          </div>
        );
      })}
      <button className={css.link} onClick={() => apply(defaults)}>
        Reset detection
      </button>
    </>
  );
}
export function AudioControls({ audio }: { audio: PanelState }) {
  const s = audio.settings;
  const direct = s.mode === "direct";
  const [password, setPassword] = useState<string | null>(null);
  const [remember, setRemember] = useState(s.remember);
  const [port, setPort] = useState(String(s.port));
  const selected = audio.inputs.findIndex((i) =>
    direct ? i.id === s.mic : s.obs?.id ? i.id === s.obs.id : i.name === s.obs?.name,
  );
  const validPort = Number.isInteger(+port) && +port > 0 && +port < 65536;
  const running = audio.active || (!direct && s.enabled);
  return (
    <aside>
      <div className={css.tabs}>
        {(["direct", "obs"] as const).map((mode) => (
          <button
            key={mode}
            aria-pressed={s.mode === mode}
            onClick={() => {
              if (mode !== s.mode) {
                setPassword(null);
                void send({ type: "mode", mode });
              }
            }}
          >
            {mode === "obs" ? "OBS WebSocket" : "Microphone"}
          </button>
        ))}
      </div>
      {!direct && !running && (
        <div className={css.connection}>
          <label>
            Port
            <input
              type="number"
              min="1"
              max="65535"
              value={port}
              onChange={(e) => setPort(e.target.value)}
            />
          </label>
          <label>
            OBS password
            <input
              type="password"
              autoComplete="off"
              value={password ?? ""}
              placeholder={s.remember ? "Use saved password" : "If required"}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />{" "}
            Save in system keychain
          </label>
        </div>
      )}
      {(direct || audio.active) && (
        <div className={css.row}>
          <select
            aria-label={direct ? "Microphone" : "OBS input"}
            value={selected}
            onChange={(e) => void send({ type: "select", input: audio.inputs[+e.target.value] })}
          >
            <option value={-1} disabled>
              {(direct ? s.mic : s.obs) ? "Selected input unavailable" : "Choose an input"}
            </option>
            {audio.inputs.map((input, i) => (
              <option key={input.id || input.name} value={i}>
                {input.name}
              </option>
            ))}
          </select>
          {direct && (
            <button className={css.secondary} onClick={() => void send({ type: "refresh" })}>
              Refresh
            </button>
          )}
        </div>
      )}
      <p role="status">{audio.status}</p>
      {audio.warning && (
        <p role="alert" className={css.error}>
          {audio.warning}
        </p>
      )}
      <div className={css.actions}>
        {running ? (
          <button onClick={() => void send({ type: "stop" })}>
            {direct ? "Stop capture" : "Disconnect"}
          </button>
        ) : (
          <button
            disabled={direct ? selected < 0 : !validPort}
            onClick={() => {
              void send({ type: "start", password, port: direct ? s.port : +port, remember });
              setPassword(null);
            }}
          >
            {direct ? (s.enabled ? "Retry capture" : "Start capture") : "Connect"}
          </button>
        )}
        {!direct && running && !audio.active && (
          <button
            className={css.secondary}
            onClick={() =>
              void send({ type: "start", password: null, port: s.port, remember: s.remember })
            }
          >
            Retry now
          </button>
        )}
        {direct &&
          (s.enabled && !audio.active ? (
            <button className={css.secondary} onClick={() => void send({ type: "stop" })}>
              Stop capture
            </button>
          ) : (
            <button
              className={css.secondary}
              aria-pressed={s.mute}
              onClick={() => void send({ type: "mute" })}
            >
              {s.mute ? "Unmute" : "Mute"}
            </button>
          ))}
      </div>
      <p>
        {direct
          ? "Use a mic-only input. Muting in OBS won’t mute Local Tuber."
          : "Enable WebSocket in OBS and select a mic-only source."}
      </p>
      <hr />
      <Detection audio={audio} />
    </aside>
  );
}
