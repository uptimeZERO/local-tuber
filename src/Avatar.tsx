import { useLayoutEffect, useRef, useState } from "react";
import { cat, Pose, source, type Art } from "./Media";
import { accent, amount, defaults, Signal, bindPose, type Effects, type LoopKind } from "./motion";
import styles from "./Avatar.module.css";

export type Snapshot = {
  revision: number;
  speaking: boolean;
  art?: Art;
  effects?: Effects;
  drive?: number;
};
type Props = Snapshot & { resolve?: (url: string) => string; signal?: Signal; session?: number };

export function Avatar({
  speaking,
  art = cat,
  resolve,
  signal,
  session = 0,
  effects = defaults,
}: Props) {
  const [missing, setMissing] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const bounce = useRef<HTMLDivElement>(null);
  const previous = useRef({ speaking, session });
  const peak = useRef(0);
  const animation = useRef<Animation | undefined>(undefined);
  const showSpeech = speaking && !!art.speaking && !missing;
  const look = speaking ? effects.active : effects.idle;
  const runs = (kind: LoopKind) => effects.motion && look.some((row) => row.kind === kind);
  useLayoutEffect(() => {
    const node = root.current!;
    const old = previous.current;
    const reset = old.session !== session;
    const edge = !reset && old.speaking !== speaking;
    previous.current = { speaking, session };
    if (reset || edge || !effects.motion) {
      animation.current?.cancel();
      node.style.setProperty("--fade", "0ms");
    }
    if (reset) {
      peak.current = 0;
      for (const item of node.getAnimations({ subtree: true })) {
        if (item instanceof CSSTransition) item.cancel();
      }
    }
    if (edge && effects.motion) {
      const t = speaking ? effects.enter : effects.exit;
      const level = speaking ? (signal?.level ?? 0) : peak.current;
      const fade = t.fade ? amount(t.duration, level, 2000) : 0;
      node.style.setProperty("--fade", fade + "ms");
      animation.current = accent(bounce.current!, t, level);
    }
    if (!speaking) peak.current = 0;
    const render = bindPose(node, look, effects.motion, edge || reset);
    const apply = (level: number) => {
      if (speaking) peak.current = Math.max(peak.current, level);
      render(level);
    };
    if (signal && effects.motion) return signal.subscribe(apply);
    apply(0);
  }, [effects, look, session, signal, speaking]);

  return (
    <div
      ref={root}
      className={styles.avatar}
      data-motion={effects.motion}
      aria-label={speaking ? "Speaking" : "Idle"}
      role="img"
    >
      <div ref={bounce} className={styles.accent}>
        <div data-loop="shake" className={runs("shake") ? styles.shake : undefined}>
          <div data-loop="float" className={runs("float") ? styles.float : undefined}>
            <div data-loop="rotation" className={runs("rotation") ? styles.rotate : undefined}>
              <div data-loop="breath" className={runs("breath") ? styles.breathe : undefined}>
                <div className={styles.look}>
                  <div className={styles.pose} data-visible={!showSpeech}>
                    <Pose url={art.idle && source(art.idle, resolve)} visible />
                  </div>
                  <div className={styles.pose} data-visible={showSpeech}>
                    <Pose
                      url={art.speaking && source(art.speaking, resolve)}
                      visible
                      failed={setMissing}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
