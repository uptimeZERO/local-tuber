import { invoke } from "@tauri-apps/api/core";
import { useLayoutEffect, useRef, ViewTransition } from "react";
import type { PanelState } from "./Audio";
import { navigate, Reveal } from "./Interface";
import css from "./SetupGuide.module.css";

const titles = [
  "Choose your artwork",
  "Connect your voice",
  "Tune speech detection",
  "Add your overlay",
];

function Instructions({
  step,
  audio,
  testing,
  offline,
}: {
  step: number;
  audio?: PanelState;
  testing: boolean;
  offline: boolean;
}) {
  const obs = audio?.settings.mode === "obs";
  switch (step) {
    case 0:
      return (
        <>
          Keep Pixel or use <b>Replace</b> below the preview to choose Idle and Speaking artwork.
          Try <b>Test speaking</b> privately. Replacing artwork updates your live overlay. Already
          set up?{" "}
          <button
            className={css.restore}
            onClick={() => void invoke("open_settings", { backup: true })}
          >
            Import settings
          </button>
        </>
      );
    case 1:
      if (audio?.active)
        return (
          <>
            Your {obs ? "OBS connection" : "microphone capture"} is active. Choose a mic-only{" "}
            {obs ? "source" : "input"} in <b>Audio</b>, then speak and check the meter.
          </>
        );
      if (obs)
        return (
          <>
            In OBS, enable the WebSocket server under <b>Tools</b>. Match the port and password in
            Audio, select <b>Connect</b>, then choose a mic-only source. Keep OBS running for this
            mode.
          </>
        );
      return (
        <>
          In <b>Audio</b>, choose a microphone or mic-only virtual input and select{" "}
          <b>Start capture</b>. Allow microphone access if prompted. If blocked, check system
          permissions and refresh. <b>OBS WebSocket</b> is optional.
        </>
      );
    case 2:
      if (testing)
        return (
          <>
            Select <b>End preview test</b> so the avatar can respond to your voice. Then watch{" "}
            <b>Peak level</b> in Audio as you pause and speak.
          </>
        );
      if (!audio?.active)
        return (
          <>
            Open <b>Audio</b> and{" "}
            {obs
              ? "connect to OBS and choose a mic-only source"
              : "choose an input and start capture"}{" "}
            to check your levels. You can continue without audio and reopen this guide later.
          </>
        );
      if (audio.muted)
        return (
          <>
            Your input is muted. When you’re ready, unmute {obs ? "the source in OBS" : "in Audio"}{" "}
            to test speech. This can affect your live stream.
          </>
        );
      return (
        <>
          Watch <b>Peak level</b> in Audio. Set <b>Start</b> above room noise and below normal
          speech. Set <b>Stop</b> a few dB lower, still above noise. Increase <b>Hold</b> if the
          mouth flickers between words.
        </>
      );
    default:
      if (offline)
        return (
          <>
            The overlay server is offline. Use <b>Retry server</b> below the preview or save another
            port. Once online, copy the new URL into your browser source.
          </>
        );
      return (
        <>
          Start Local Tuber first and keep it running, even minimised. Select{" "}
          <b>Copy overlay URL</b> and paste it into a <b>Browser Source</b> (800 × 800). In OBS,
          leave <b>Local file</b> unchecked. Never capture this window.
        </>
      );
  }
}

type Props = {
  open: boolean;
  step: number;
  audio?: PanelState;
  testing: boolean;
  offline: boolean;
  audioVisible: boolean;
  character?: string;
  change: (step: number | null) => void;
};

function targets(
  step: number,
  { testing, offline, audio }: Pick<Props, "testing" | "offline" | "audio">,
) {
  if (step === 0) return "preview artwork";
  if (step === 3) return offline ? "retry" : "copy";
  const obs = audio?.settings.mode === "obs";
  if (step === 2) {
    if (testing) return "preview";
    if (audio?.active) return audio.muted ? (obs ? "source" : "mute") : "calibrate";
  }
  if (audio?.active) return "source";
  return obs ? "connection capture" : step === 1 ? "source capture refresh obs" : "source capture";
}

export function SetupGuide({
  open,
  step: current,
  change,
  audioVisible,
  character,
  ...props
}: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const last = current === titles.length - 1;
  const hints = targets(current, props);
  useLayoutEffect(() => {
    if (!open) return;
    const main = frame.current!.closest("main")!;
    const selector = hints
      .split(" ")
      .map((name) => '[data-target="' + name + '"]')
      .join(",");
    const controls = Array.from(main.querySelectorAll<HTMLElement>(selector)).filter(
      (el) => !el.closest("[inert]:not(#root),[hidden]"),
    );
    for (const el of controls) el.dataset.guided = "";
    // Scroll the component only. Keyboard focus stays on the step heading.
    const lastControl = controls.at(-1);
    lastControl?.scrollIntoView({ block: "nearest", inline: "nearest" });
    return () => {
      for (const el of controls) delete el.dataset.guided;
    };
  }, [
    open,
    current,
    hints,
    audioVisible,
    character,
    props.audio?.settings.mode,
    props.audio?.settings.enabled,
  ]);
  useLayoutEffect(() => {
    if (open) heading.current?.focus();
  }, [open, current]);
  function move(next: number) {
    navigate(() => change(next), "guide");
  }
  return (
    <div id="setup" className={css.frame} ref={frame}>
      <Reveal show={open}>
        <div className={css.guide} role="region" aria-label="Setup guide">
          <ViewTransition name="guide">
            <div className={css.body}>
              <h2 ref={heading} tabIndex={-1} aria-describedby="guide-text">
                <span>
                  Setup {current + 1} of {titles.length}
                </span>{" "}
                {titles[current]}
              </h2>
              <p id="guide-text">
                <Instructions step={current} {...props} />
              </p>
            </div>
          </ViewTransition>
          <div className={css.buttons}>
            <button className={css.skip} onClick={() => change(null)}>
              Skip guide
            </button>
            <button className={css.back} disabled={!current} onClick={() => move(current - 1)}>
              Back
            </button>
            <button onClick={() => (last ? change(null) : move(current + 1))}>
              {last ? "Finish" : "Next"}
            </button>
          </div>
        </div>
      </Reveal>
    </div>
  );
}
