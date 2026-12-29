import { Carousel, Segments, navigate, Reveal } from "./Interface";
import { useContext, useEffect, useState } from "react";
import { DesktopMinimized } from "./visibility";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import css from "./Panel.module.css";
type Input = { id: string; name: string };
export type Thresholds = { start: number; stop: number; hold: number };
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
  | { type: "mute" | "stop" | "refresh" };
function send(action: Action) {
  return invoke("audio_action", { action });
}

export function useAudio() {
  const [audio, set] = useState<PanelState>();
  useEffect(() => {
    let disposed = false;
    let received = false;
    let mode: Mode | undefined;
    const sub = listen<PanelState>("audio", (e) => {
      received = true;
      if (disposed) return;
      if (mode && mode !== e.payload.settings.mode)
        navigate(() => set(e.payload), e.payload.settings.mode === "direct" ? -1 : 1);
      else set(e.payload);
      mode = e.payload.settings.mode;
    });
    void sub
      .then(() => invoke<PanelState>("audio_state"))
      .then((data) => {
        if (!received && !disposed) {
          mode = data.settings.mode;
          set(data);
        }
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
function usePeak(listening: boolean) {
  const minimized = useContext(DesktopMinimized);
  const active = listening && !minimized;
  const [level, set] = useState(-120);
  useEffect(() => {
    if (!active) {
      set(-120);
      return;
    }
    let done = false;
    const subscription = listen<number>("meter", (event) => {
      if (!done) set(event.payload);
    });
    return () => {
      done = true;
      void subscription.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [active]);
  return active ? level : -120;
}

export function MicrophoneIcon({ audio }: { audio?: PanelState }) {
  const listening = !!audio?.active && !audio.muted;
  const peak = usePeak(listening);
  // Give ordinary speech most of the capsule, leaving headroom for loud peaks.
  const fill = Math.min(1, Math.max(0, (peak + 60) / 60));
  return (
    <>
      <defs>
        <clipPath id="mic-capsule">
          <rect x="8" y="2" width="8" height="13" rx="4" />
        </clipPath>
      </defs>
      <g clipPath="url(#mic-capsule)" stroke="none">
        <rect x="8" y="2" width="8" height="13" fill="#183f4b" />
        {listening && <rect x="8" y={15 - 13 * fill} width="8" height="13" fill="var(--cyan)" />}
      </g>
      <rect x="8" y="2" width="8" height="13" rx="4" strokeWidth="1.5" />
      <path d="M4.5 11a7.5 7.5 0 0 0 15 0M12 18.5V22m-3.5 0h7" />
      {!listening && (
        <>
          <path d="M2.5 2.5l19 19" stroke="#141b24" strokeWidth="5" />
          <path d="M2.5 2.5l19 19" strokeWidth="2.3" />
        </>
      )}
    </>
  );
}

function Meter({ limits, active }: { limits: Thresholds; active: boolean }) {
  const level = usePeak(active);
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

type Controls = {
  audio: PanelState;
  limits: Thresholds;
  onThresholds: (value: Thresholds) => void;
};
function Detection({ audio, limits, onThresholds }: Controls) {
  const [value, setValue] = useState(limits);
  const [draft, setDraft] = useState<{ key: keyof Thresholds; value: string }>();
  useEffect(() => {
    setValue(limits);
  }, [limits.start, limits.stop, limits.hold]);
  function apply(next: Thresholds) {
    setValue(next);
    onThresholds(next);
  }
  return (
    <>
      <div data-target="calibrate">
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
              <Reveal show={!valid(raw)}>
                <div className={css.error}>
                  Enter a whole number from {min} to {max}.
                </div>
              </Reveal>
            </div>
          );
        })}
      </div>
      <button className={css.link} onClick={() => apply(defaults)}>
        Reset detection
      </button>
    </>
  );
}
export function AudioControls({ audio, limits, onThresholds }: Controls) {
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
    <div>
      <Segments
        items={["Microphone", "OBS WebSocket"]}
        targets={[undefined, "obs"]}
        index={direct ? 0 : 1}
        select={(i) => {
          setPassword(null);
          void send({ type: "mode", mode: i === 0 ? "direct" : "obs" });
        }}
      />
      <Carousel>
        <div key={s.mode}>
          <Reveal show={!direct && !running}>
            <div data-target="connection" className={css.connection}>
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
          </Reveal>
          <Reveal show={direct || audio.active}>
            <div className={css.row}>
              <select
                data-target="source"
                aria-label={direct ? "Microphone" : "OBS input"}
                value={selected}
                onChange={(e) =>
                  void send({ type: "select", input: audio.inputs[+e.target.value] })
                }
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
                <button
                  data-target="refresh"
                  className={css.secondary}
                  onClick={() => void send({ type: "refresh" })}
                >
                  Refresh
                </button>
              )}
            </div>
          </Reveal>
          <p role="status">{audio.status}</p>
          <Reveal show={!!audio.warning}>
            <p role="alert" className={css.error}>
              {audio.warning}
            </p>
          </Reveal>
          <div className={css.actions}>
            {running ? (
              <button onClick={() => void send({ type: "stop" })}>
                {direct ? "Stop capture" : "Disconnect"}
              </button>
            ) : (
              <button
                data-target="capture"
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
                data-target="capture"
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
                  data-target="mute"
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
        </div>
        <hr />
        <Detection audio={audio} limits={limits} onThresholds={onThresholds} />
      </Carousel>
    </div>
  );
}
