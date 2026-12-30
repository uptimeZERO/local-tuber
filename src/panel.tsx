import { navigate, Reveal, useConfirmation } from "./Interface";
import { AudioControls, MicrophoneIcon, useAudio } from "./Audio";
import { EffectsPanel } from "./EffectsPanel";
import { ActionsPanel, ActiveAction, useActions } from "./Actions";
import { Signal } from "./motion";
import { listen } from "@tauri-apps/api/event";
import { Artwork, Presets, useLibrary } from "./Library";
import {
  Activity,
  ViewTransition,
  useContext,
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { Avatar, type Snapshot } from "./Avatar";
import css from "./Panel.module.css";
import { SetupGuide } from "./SetupGuide";
import { Settings, SettingsButton } from "./Settings";
import { DesktopMinimized, useMinimized } from "./visibility";

type Status = [string, string | null, Snapshot];
const tabs = ["audio", "effects", "actions"] as const;
function dismissSplash() {
  const splash = document.getElementById("splash");
  if (!splash || splash.classList.contains("ready")) return;
  splash.classList.add("ready");
  const finish = () => {
    splash.remove();
    document.getElementById("root")!.inert = false;
    document.querySelector<HTMLElement>("#setup > :not([inert]) h2")?.focus();
  };
  // Only wait for the splash fade. Its child waveform loops independently.
  const fade = splash.getAnimations();
  if (fade.length) void Promise.allSettled(fade.map((a) => a.finished)).then(finish);
  else finish();
}
function Lifecycle({ setGuide }: { setGuide: (show: boolean) => void }) {
  const [error, setError] = useState("");
  const [recovered, setRecovered] = useState<string[]>([]);
  const { ask, dialog } = useConfirmation(error, () => setError(""));
  useEffect(() => {
    const sub = listen("confirm-quit", () =>
      ask({
        title: "Quit Local Tuber?",
        message:
          "An overlay is connected. Quitting will interrupt it. Minimise Local Tuber to keep your avatar running.",
        action: "Quit",
        apply: async () => {
          try {
            await invoke("quit");
            return true;
          } catch {
            setError("Could not close Local Tuber. Please try again.");
            return false;
          }
        },
      }),
    );
    void invoke<[string[], boolean]>("startup_notices").then(([files, fresh]) => {
      setRecovered(files);
      if (fresh) setGuide(true);
    });
    return () => {
      void sub.then((stop) => stop());
    };
  }, [ask, setGuide]);
  return (
    <>
      {dialog}
      <Reveal show={recovered.length > 0}>
        <div className={css.recovery} role="alert">
          <span>
            Restored defaults for {recovered.join(", ")}. The original files were saved with an
            .invalid extension in the app data folder.
          </span>
          <button onClick={() => setRecovered([])}>Dismiss</button>
        </div>
      </Reveal>
    </>
  );
}
function Desktop() {
  const minimized = useMinimized();
  return (
    <DesktopMinimized value={minimized}>
      <Panel />
    </DesktopMinimized>
  );
}
function Panel() {
  const minimized = useContext(DesktopMinimized);
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const audio = useAudio();
  const library = useLibrary();
  const actions = useActions();
  useEffect(() => {
    if (library.view || library.error || error) dismissSplash();
  }, [library.view, library.error, error]);
  useEffect(() => {
    // Keep desktop recovery controls reachable if an initial request stalls.
    const fallback = window.setTimeout(dismissSplash, 4000);
    return () => window.clearTimeout(fallback);
  }, []);
  const [testing, test] = useState(false);
  const [testActive, setTestActive] = useState(true);
  const [speaking, setSpeaking] = useState(false);
  type Page = (typeof tabs)[number];
  const [{ page, backward }, select] = useState<{ page: Page; backward: boolean }>({
    page: "audio",
    backward: false,
  });
  function setPage(next: Page) {
    select((prev) =>
      prev.page === next
        ? prev
        : { page: next, backward: tabs.indexOf(next) < tabs.indexOf(prev.page) },
    );
  }
  const [guide, setGuide] = useState(false);
  const [step, setStep] = useState(0);
  const help = useRef<HTMLButtonElement>(null);
  function changeStep(next: number | null) {
    if (next === null) {
      setGuide(false);
      help.current?.focus();
      return;
    }
    setStep(next);
    setGuide(true);
    if (next === 1 || next === 2) setPage("audio");
  }
  const queueRequested = useRef(false);
  function focusQueue() {
    const heading = document.getElementById("queue-heading");
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: "nearest" });
  }
  useLayoutEffect(() => {
    if (page === "actions" && queueRequested.current) {
      queueRequested.current = false;
      focusQueue();
    }
  }, [page]);
  const [level, setLevel] = useState(100);
  const [live] = useState(() => new Signal());
  const [simulated] = useState(() => new Signal());
  const signal = testing ? simulated : live;
  useEffect(() => {
    let received = false;
    const sub = listen<[boolean, number]>("effect-frame", ({ payload: [active, value] }) => {
      received = true;
      live.set(value);
      setSpeaking(active);
    });
    void sub
      .then(() => invoke<Status>("status", { retry: false }))
      .then(([, , initial]) => {
        if (!received) {
          live.set(initial.drive ?? 0);
          setSpeaking(initial.speaking);
        }
      })
      .catch(() => {});
    return () => {
      void sub.then((stop) => stop());
    };
  }, [live]);
  const [copy, setCopy] = useState("Copy overlay URL");
  const [port, setPort] = useState("");
  const [changed, setChanged] = useState(false);
  const overlayField = useRef<HTMLInputElement>(null);
  const recovery = useRef<HTMLFormElement>(null);
  function refresh(retry = false, requested?: number) {
    invoke<Status>("status", { retry, port: requested ?? null })
      .then(([address, problem]) => {
        setUrl(address);
        setError(problem);
        if (!retry) setPort(new URL(address).port);
        if (retry && !problem) {
          setChanged(!!requested && address !== url);
          if (recovery.current?.contains(document.activeElement)) {
            requestAnimationFrame(() => overlayField.current?.focus());
          }
        }
      })
      .catch(() => setError("Can't reach the desktop app. Open Local Tuber to try again."));
  }
  useEffect(() => {
    refresh();
  }, []);
  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(url);
      setCopy("Copied!");
    } catch {
      setCopy("Select the URL to copy manually");
    }
    setTimeout(() => setCopy("Copy overlay URL"), 2500);
  }
  return (
    <main className={css.desktop}>
      <header>
        <div className={css.logo} aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
        <h1>Local Tuber</h1>
        <Presets library={library} global />
        <span role="status" className={error ? css.error : css.status}>
          {error ? "Server offline" : url ? "Server online" : "Starting…"}
        </span>
        <button data-target="copy" disabled={!url || !!error} onClick={copyUrl}>
          {copy}
        </button>
        <button
          ref={help}
          className={css.guideButton}
          title="Setup guide"
          aria-label="Setup guide"
          aria-expanded={guide}
          aria-controls="setup"
          onClick={() => changeStep(guide ? null : 0)}
        >
          <svg
            aria-hidden="true"
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          >
            <circle cx="12" cy="12" r="9.5" />
            <path d="M9 9a3 3 0 1 1 4.5 2.6Q12 12.4 12 14m0 3v.1" />
          </svg>
        </button>
        <SettingsButton report={library.report} />
      </header>
      <Lifecycle setGuide={setGuide} />
      <SetupGuide
        open={guide}
        audioVisible={page === "audio"}
        character={library.current?.id}
        step={step}
        change={changeStep}
        testing={testing}
        audio={audio}
        offline={!!error}
      />
      <Reveal show={!!library.error}>
        <p className={css.error} role="alert">
          {library.error}
        </p>
      </Reveal>
      <section>
        <div>
          <Presets library={library} />
          <div className={css.stage}>
            {library.current && !minimized && (
              <Avatar
                revision={0}
                art={actions.art ?? library.current.art}
                resolve={library.resolve}
                signal={signal}
                effects={actions.effects ?? library.profile?.settings}
                speaking={testing ? testActive : speaking}
              />
            )}
            <span className={css.tag}>
              {testing
                ? testActive
                  ? "Test · Active"
                  : "Test · Idle"
                : speaking
                  ? "Speaking"
                  : "Idle"}
            </span>
            <ActiveAction
              actions={actions}
              open={() => {
                if (page === "actions") focusQueue();
                else {
                  queueRequested.current = true;
                  navigate(() => setPage("actions"));
                }
              }}
            />
            <button
              data-target="preview"
              className={css.preview}
              aria-pressed={testing}
              onClick={() => {
                simulated.set(level);
                setTestActive(true);
                test(!testing);
              }}
            >
              {testing ? "End preview test" : "Test speaking · Preview only"}
            </button>
          </div>
          <Reveal show={testing}>
            <div className={css.simulation}>
              <button className={css.secondary} onClick={() => setTestActive(!testActive)}>
                {testActive ? "Test idle" : "Test active"}
              </button>
              <label htmlFor="test-level">Test mic level</label>
              <input
                id="test-level"
                type="range"
                min="0"
                max="100"
                value={level}
                onChange={(e) => {
                  setLevel(+e.target.value);
                  simulated.set(+e.target.value);
                }}
              />
              {level}%
            </div>
          </Reveal>
          <Artwork key={library.current?.id} library={library} />
          <Reveal show={!!url && !error}>
            <div className={css.address}>
              <input
                ref={overlayField}
                readOnly
                aria-label="Overlay URL"
                value={error ? "" : url}
                onFocus={(event) => event.target.select()}
              />
            </div>
          </Reveal>
          <Reveal show={!!error}>
            <form
              ref={recovery}
              className={css.portRecovery}
              aria-label="Restore overlay server"
              onSubmit={(e) => {
                e.preventDefault();
                refresh(true, +port);
              }}
            >
              <p role="alert">{error}</p>
              <div>
                <label htmlFor="server-port">Overlay port</label>
                <input
                  data-target="retry"
                  id="server-port"
                  type="number"
                  min="1"
                  max="65535"
                  required
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                />
                <button
                  type="button"
                  className={css.secondary}
                  data-target="retry"
                  onClick={() => refresh(true)}
                >
                  Retry server
                </button>
                <button data-target="retry">Save port and retry</button>
              </div>
            </form>
          </Reveal>
          <Reveal show={changed}>
            <p role="status">Copy the new overlay URL into your browser source.</p>
          </Reveal>
        </div>
        <aside className={css.settings} data-page={page} data-backward={backward}>
          <div role="tablist" aria-label="Settings" className={css.pageTabs}>
            {tabs.map((id, index) => (
              <button
                key={id}
                role="tab"
                id={id + "-tab"}
                aria-controls={id + "-panel"}
                title={id === "audio" ? audio?.status : undefined}
                aria-description={id === "audio" ? audio?.status : undefined}
                aria-selected={page === id}
                tabIndex={page === id ? 0 : -1}
                onClick={() => navigate(() => setPage(id))}
                onKeyDown={(event) => {
                  const key = event.key;
                  if (!["Home", "End", "ArrowLeft", "ArrowRight"].includes(key)) return;
                  event.preventDefault();
                  const step = key === "ArrowLeft" ? -1 : 1;
                  const next =
                    key === "Home"
                      ? tabs[0]
                      : key === "End"
                        ? tabs[tabs.length - 1]
                        : tabs[(index + step + tabs.length) % tabs.length];
                  navigate(() => setPage(next));
                  document.getElementById(next + "-tab")?.focus();
                }}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  width={id === "audio" ? 24 : 20}
                  height={id === "audio" ? 24 : 20}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  {id === "audio" ? (
                    <MicrophoneIcon audio={audio} />
                  ) : id === "actions" ? (
                    <path d="M13.5 2 4 14h7l-.5 8L20 10h-7z" />
                  ) : (
                    <path d="M10 4c1 6 2 7 8 8-6 1-7 2-8 8-1-6-2-7-8-8 6-1 7-2 8-8ZM19 2v5m-2.5-2.5h5M19 17v4m-2-2h4" />
                  )}
                </svg>
                {id === "audio" ? "Audio" : id === "effects" ? "Effects" : "Actions"}
              </button>
            ))}
          </div>
          <ViewTransition
            name="settings"
            // Keep the panel attached to its live tab strip when the guide changes height.
            default={{ default: "auto", forward: "none", backward: "none", guide: "none" }}
          >
            <div className={css.pages}>
              <div
                role="tabpanel"
                id="effects-panel"
                aria-labelledby="effects-tab"
                hidden={page !== "effects"}
                className={css.page}
              >
                <Activity mode={page === "effects" ? "visible" : "hidden"}>
                  <EffectsPanel library={library} signal={signal} />
                </Activity>
              </div>
              <div
                role="tabpanel"
                id="audio-panel"
                aria-labelledby="audio-tab"
                hidden={page !== "audio"}
                className={css.page}
              >
                <Activity mode={page === "audio" ? "visible" : "hidden"}>
                  {audio && library.view ? (
                    <AudioControls
                      audio={audio}
                      limits={library.view.thresholds}
                      onThresholds={(value) => void library.edit({ type: "thresholds", value })}
                    />
                  ) : (
                    <p>Opening audio controls…</p>
                  )}
                </Activity>
              </div>
              <div
                role="tabpanel"
                id="actions-panel"
                aria-labelledby="actions-tab"
                hidden={page !== "actions"}
                className={css.page}
              >
                <Activity mode={page === "actions" ? "visible" : "hidden"}>
                  <ActionsPanel actions={actions} library={library} />
                </Activity>
              </div>
            </div>
          </ViewTransition>
        </aside>
      </section>
    </main>
  );
}
const settings = location.hash === "#settings" || location.hash === "#settings-backup";
if (settings) {
  document.getElementById("splash")?.remove();
  document.getElementById("root")!.inert = false;
}
createRoot(document.getElementById("root")!).render(settings ? <Settings /> : <Desktop />);
