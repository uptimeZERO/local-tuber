import idle from "./idle.svg";
import talking from "./speaking.svg";
import styles from "./Avatar.module.css";

export type Snapshot = { revision: number; speaking: boolean };

export function Avatar({ speaking }: Snapshot) {
  return (
    <div className={styles.avatar} aria-label={speaking ? "Speaking" : "Idle"} role="img">
      <img alt="" src={idle} hidden={speaking} />
      <img alt="" src={talking} hidden={!speaking} />
    </div>
  );
}
