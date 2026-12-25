import { AudioControls, useAudio } from "./Audio";
import { Artwork, Presets, useLibrary } from "./Library";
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
  const library = useLibrary();
  const [testing, test] = useState(false);
  const [copy, setCopy] = useState("Copy overlay URL");
  const [port, setPort] = useState("");
  const [changed, setChanged] = useState(false);
  function refresh(retry = false, requested?: number) {
    invoke<Status>("status", { retry, port: requested ?? null })
      .then(([address, problem]) => {
        setUrl(address);
        setError(problem);
        if (!retry) setPort(new URL(address).port);
        if (requested && !problem) setChanged(true);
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
      <Presets library={library} />
      {library.error && (
        <p className={css.error} role="alert">
          {library.error}
        </p>
      )}
      <section>
        <div>
          <div className={css.stage}>
            {library.current && (
              <Avatar
                revision={0}
                art={library.current.art}
                resolve={library.resolve}
                speaking={testing || !!audio?.speaking}
              />
            )}
            <span className={css.tag}>
              {testing ? "Testing" : audio?.speaking ? "Speaking" : "Idle"}
            </span>
            <button className={css.preview} aria-pressed={testing} onClick={() => test(!testing)}>
              {testing ? "End preview test" : "Test speaking · Preview only"}
            </button>
          </div>
          <Artwork key={library.current?.id} library={library} />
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
            <>
              <p role="alert" className={css.error}>
                {error}
              </p>
              <form
                className={css.address}
                onSubmit={(e) => {
                  e.preventDefault();
                  refresh(true, +port);
                }}
              >
                <label htmlFor="server-port">Overlay port</label>
                <input
                  id="server-port"
                  type="number"
                  min="1"
                  max="65535"
                  required
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                />
                <button>Save port and retry</button>
              </form>
            </>
          )}
          {changed && <p role="status">Copy the new overlay URL into your browser source.</p>}
        </div>
        {audio && library.current ? (
          <AudioControls
            key={audio.settings.mode}
            audio={audio}
            limits={library.current.thresholds}
            onThresholds={(value) => void library.edit({ type: "thresholds", value })}
          />
        ) : (
          <p>Opening audio controls…</p>
        )}
      </section>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Panel />);
