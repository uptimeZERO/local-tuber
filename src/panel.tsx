import { AudioControls, useAudio } from "./Audio";
import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { Avatar, type Snapshot } from "./Avatar";
import css from "./Panel.module.css";

type Status = [string, string | null, Snapshot];
function Panel() {
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const audio = useAudio();
  const [testing, test] = useState(false);
  const [copy, setCopy] = useState("Copy overlay URL");
  function refresh(retry = false) {
    invoke<Status>("status", { retry })
      .then(([address, problem]) => {
        setUrl(address);
        setError(problem);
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
        <div>
          <div className={css.stage}>
            <Avatar revision={0} speaking={testing || !!audio?.speaking} />
            <span className={css.tag}>{audio?.speaking ? "Speaking" : "Idle"}</span>
            <button className={css.preview} aria-pressed={testing} onClick={() => test(!testing)}>
              {testing ? "End preview test" : "Test speaking · Preview only"}
            </button>
          </div>
          <div className={css.address}>
            <input
              readOnly
              aria-label="Overlay URL"
              value={url}
              onFocus={(event) => event.target.select()}
            />
            {error && <button onClick={() => refresh(true)}>Retry server</button>}
          </div>
          {error && (
            <p role="alert" className={css.error}>
              {error}
            </p>
          )}
        </div>
        {audio ? (
          <AudioControls key={audio.settings.mode} audio={audio} />
        ) : (
          <p>Opening audio controls…</p>
        )}
      </section>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Panel />);
