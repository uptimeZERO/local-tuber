import { useState } from "react";
import { cat, Pose, source, type Art } from "./Media";
import styles from "./Avatar.module.css";
export type Snapshot = { revision: number; speaking: boolean; art?: Art };

export function Avatar({
  speaking,
  art = cat,
  resolve,
}: Snapshot & { resolve?: (url: string) => string }) {
  const [missing, setMissing] = useState(false);
  const showSpeech = speaking && !!art.speaking && !missing;
  return (
    <div className={styles.avatar} aria-label={speaking ? "Speaking" : "Idle"} role="img">
      <Pose url={art.idle && source(art.idle, resolve)} visible={!showSpeech} />
      <Pose
        url={art.speaking && source(art.speaking, resolve)}
        visible={showSpeech}
        failed={setMissing}
      />
    </div>
  );
}
