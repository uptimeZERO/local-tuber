import defaults from "./effects.json";
export { defaults };
export type Effects = typeof defaults;
export type Group = "idle" | "active" | "enter" | "exit";
export type Control = Effects["idle"]["shake"];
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

export function stylePose(
  node: HTMLElement,
  pose: Effects["idle"],
  level: number,
  motion: boolean,
) {
  const v = (c: Control, max = 100) => amount(c, level, max);
  const variable = (key: string, value: string) => {
    if (node.style.getPropertyValue(key) !== value) node.style.setProperty(key, value);
  };
  const glow = v(pose.glow);
  const colour = mix(pose.colour, pose.tint, v(pose.blend) / 100);
  variable(
    "--lighting",
    "brightness(" +
      v(pose.brightness, 200) +
      "%)" +
      (glow ? " drop-shadow(0 0 " + glow * 0.19 + "px " + colour + ")" : ""),
  );
  variable("--opacity", String(v(pose.opacity) / 100));
  variable("--zoom", String(v(pose.scale, 130) / 100));
  if (!motion) return;
  variable("--breath", String(1 + v(pose.breath) * 0.00065));
  variable("--float", -v(pose.float) * 0.07 + "%");
  variable("--angle", v(pose.rotation) * 0.12 + "deg");
  variable("--shake", v(pose.shake) * 0.035 + "%");
  const speed = v(pose.speed, 250) / 100;
  if (node.dataset.speed !== String(speed)) {
    node.dataset.speed = String(speed);
    for (const animation of node.getAnimations({ subtree: true })) {
      if (animation instanceof CSSAnimation) animation.updatePlaybackRate(speed);
    }
  }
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
