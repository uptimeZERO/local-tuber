import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { Avatar, type Snapshot } from "./Avatar";
import css from "./Panel.module.css";

type Status = [string, string | null, Snapshot];
function Panel() {
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot>({ revision: 0, speaking: false });
  const [copy, setCopy] = useState("Copy OBS URL");
  function refresh(retry = false) {
    invoke<Status>("status", { retry })
      .then(([address, problem, current]) => {
        setUrl(address);
        setError(problem);
        setSnapshot(current);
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
    setTimeout(() => setCopy("Copy OBS URL"), 2500);
  }
  return (
    <main>
      <header>
        <div className={css.logo} aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
        <h1>Local Tuber</h1>
        <span role="status" className={error ? css.error : css.status}>
          {error ? "Server offline" : url ? "Server online" : "Starting…"}
        </span>
        <button disabled={!url || !!error} onClick={copyUrl}>
          {copy}
        </button>
      </header>
      <section>
        <div className={css.stage}>
          <Avatar {...snapshot} />
          <span className={css.tag}>{snapshot.speaking ? "Speaking" : "Idle"}</span>
        </div>
        <aside>
          <small>AVATAR PREVIEW</small>
          <h2>Manual test</h2>
          <p>Switch the avatar here and in every connected OBS source.</p>
          <label>
            Speaking
            <button
              className={css.toggle}
              role="switch"
              aria-label="Speaking"
              aria-checked={snapshot.speaking}
              disabled={!url}
              onClick={() => invoke<Snapshot>("toggle").then(setSnapshot)}
            />
          </label>
          <hr />
          <h3>OBS Browser Source</h3>
          <input
            readOnly
            aria-label="Overlay URL"
            value={url}
            onFocus={(event) => event.target.select()}
          />
          {error ? (
            <>
              <p role="alert" className={css.error}>
                {error}
              </p>
              <button onClick={() => refresh(true)}>Retry server</button>
            </>
          ) : (
            <p>Leave Local file unchecked. Paste the URL and set both dimensions to 800 px.</p>
          )}
        </aside>
      </section>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Panel />);
