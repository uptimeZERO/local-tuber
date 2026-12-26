import settings from "./effects.json";

export type Control = { base: number; enabled: boolean; influence: number };
export type LoopKind = "breath" | "shake" | "float" | "rotation";
export type Loop = { kind: LoopKind; amount: Control; speed: Control; phase: number };
export type Effect =
  | Loop
  | { kind: "brightness" | "opacity" | "scale"; amount: Control }
  | { kind: "glow"; amount: Control; colour: string; tint: string; blend: Control };
export type Kind = Effect["kind"];
export type Group = "idle" | "active" | "enter" | "exit";
export type Effects = {
  idle: Effect[];
  active: Effect[];
  enter: typeof settings.enter;
  exit: typeof settings.exit;
} & { motion: boolean; quiet: number; loud: number };
export const defaults = settings as Effects;
export const poseKinds = [
  "brightness",
  "opacity",
  "scale",
  "breath",
  "float",
  "rotation",
  "shake",
  "glow",
] as const;
export const labels: Record<Kind, string> = {
  brightness: "Brightness",
  opacity: "Opacity",
  scale: "Scale",
  breath: "Breathing",
  float: "Float",
  rotation: "Rotation",
  shake: "Camera shake",
  glow: "Glow",
};
const control = (base: number): Control => ({ base, enabled: false, influence: 20 });
export function createEffect(kind: Kind): Effect {
  switch (kind) {
    case "brightness":
    case "opacity":
    case "scale":
      return { kind, amount: control(100) };
    case "glow":
      return { kind, amount: control(25), colour: "#bbaaff", tint: "#78ffd6", blend: control(0) };
    default:
      return { kind, amount: control(kind === "shake" ? 10 : 30), speed: control(100), phase: 0 };
  }
}
export type Profile = { id: string; name: string; settings: Effects };

export function amount(control: Control, level: number, max = 100) {
  return Math.min(
    max,
    control.base +
      (control.enabled ? (control.influence * Math.min(100, Math.max(0, level))) / 100 : 0),
  );
}

// Keep level updates out of React and the media lifecycle.
export class Signal {
  level = 0;
  private listeners = new Set<(value: number) => void>();
  set(value: number) {
    if (this.level === value) return;
    this.level = value;
    for (const listener of this.listeners) listener(value);
  }
  subscribe(listener: (value: number) => void) {
    this.listeners.add(listener);
    listener(this.level);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

function mix(a: string, b: string, t: number) {
  const parts = [1, 3, 5].map((i) => {
    const start = Number.parseInt(a.slice(i, i + 2), 16);
    return Math.round(start + (Number.parseInt(b.slice(i, i + 2), 16) - start) * t);
  });
  return "rgb(" + parts.join(",") + ")";
}

// Animation identity survives ordinary settings and meter updates. Seek once on
// starting a loop or editing its phase, then let the browser run full cycles.
const phases = new WeakMap<Animation, number>();

export function bindPose(node: HTMLElement, rows: Effect[], motion: boolean, restart: boolean) {
  const find = (kind: Kind) => rows.find((row) => row.kind === kind);
  const loops = rows.flatMap((row) => {
    if (!motion || !("speed" in row)) return [];
    const layer = node.querySelector<HTMLElement>('[data-loop="' + row.kind + '"]');
    const animation = layer?.getAnimations().find((a) => a instanceof CSSAnimation);
    if (!animation) return [];
    if (restart || phases.get(animation) !== row.phase) {
      const duration = Number(animation.effect?.getComputedTiming().duration);
      animation.currentTime = (duration * row.phase) / 100;
      phases.set(animation, row.phase);
    }
    return [{ animation, speed: row.speed, rate: NaN }];
  });
  const variable = (key: string, value: string) => {
    if (node.style.getPropertyValue(key) !== value) node.style.setProperty(key, value);
  };
  const brightness = find("brightness"),
    opacity = find("opacity"),
    scale = find("scale");
  const glow = rows.find((row) => row.kind === "glow");
  const breath = find("breath"),
    float = find("float"),
    rotation = find("rotation"),
    shake = find("shake");
  return (level: number) => {
    const v = (row: Effect | undefined, fallback = 0, max = 100) =>
      row ? amount(row.amount, level, max) : fallback;
    const strength = v(glow);
    const shadow =
      glow && strength
        ? " drop-shadow(0 0 " +
          strength * 0.19 +
          "px " +
          mix(glow.colour, glow.tint, amount(glow.blend, level) / 100) +
          ")"
        : "";
    variable("--lighting", "brightness(" + v(brightness, 100, 200) + "%)" + shadow);
    variable("--opacity", String(v(opacity, 100) / 100));
    variable("--zoom", String(v(scale, 100, 130) / 100));
    if (!motion) return;
    variable("--breath", String(1 + v(breath) * 0.00065));
    variable("--float", -v(float) * 0.07 + "%");
    variable("--angle", v(rotation) * 0.12 + "deg");
    variable("--shake", v(shake) * 0.035 + "%");
    for (const loop of loops) {
      const rate = amount(loop.speed, level, 250) / 100;
      if (loop.rate !== rate) {
        loop.animation.updatePlaybackRate(rate);
        loop.rate = rate;
      }
    }
  };
}
export function accent(node: HTMLElement, transition: Effects["enter"], level: number) {
  const time = amount(transition.time, level, 2000);
  const height = amount(transition.bounce, level) * 0.12;
  const squash = amount(transition.squash, level) * 0.002;
  const tilt = amount(transition.twist, level) * 0.2;
  if (!time || !(height || squash || tilt)) return;
  const frame = (offset: number, y: number, k: number, r: number) => ({
    offset,
    transform:
      "translateY(" +
      -height * y +
      "%) rotate(" +
      tilt * r +
      "deg) scale(" +
      (1 + squash * k) +
      "," +
      (1 - squash * k) +
      ")",
  });
  return node.animate(
    [
      frame(0, 0, 0, 0),
      frame(0.12, 0.2, 1, -0.25),
      frame(0.43, 1, -0.8, 1),
      frame(0.84, 0, 0.45, -0.15),
      frame(1, 0, 0, 0),
    ],
    { duration: time, easing: "ease-in-out" },
  );
}
