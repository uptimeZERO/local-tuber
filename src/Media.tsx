import { useEffect, useState } from "react";
import idle from "./idle.svg";
import speaking from "./speaking.svg";

export type Art = { idle: string | null; speaking: string | null };
export const cat: Art = { idle: "cat-idle", speaking: "cat-speaking" };

export function source(url: string, resolve?: (url: string) => string) {
  if (url === "cat-idle") return idle;
  if (url === "cat-speaking") return speaking;
  return resolve ? resolve(url) : url;
}

export function isVideo(url: string) {
  return url.endsWith(".webm");
}

export function Media({
  url,
  hidden = false,
  onReady,
  onError,
}: {
  url: string;
  hidden?: boolean;
  onReady?: () => void;
  onError?: () => void;
}) {
  return isVideo(url) ? (
    <video
      src={url}
      muted
      loop
      playsInline
      autoPlay
      preload="auto"
      aria-hidden="true"
      hidden={hidden}
      onLoadedData={onReady}
      onError={onError}
    />
  ) : (
    <img alt="" src={url} hidden={hidden} onLoad={onReady} onError={onError} />
  );
}

// Keep the decoded element mounted while its replacement loads. A failed
// replacement can leave the previous pose on screen without showing error UI.
export function Pose({
  url,
  visible,
  failed,
}: {
  url: string | null;
  visible: boolean;
  failed?: (missing: boolean) => void;
}) {
  const [ready, setReady] = useState<string | null>(url === idle || url === speaking ? url : null);
  const [bad, setBad] = useState<string | null>(null);
  useEffect(() => {
    if (!url) {
      setReady(null);
      setBad(null);
    }
  }, [url]);
  const usable = ready !== null && ready !== bad;
  useEffect(() => {
    failed?.(!usable);
  }, [failed, usable]);
  if (!url) return null;
  const list = usable && ready !== url ? [ready, url] : [url];
  return (
    <>
      {list.map((src) => (
        <Media
          key={src}
          url={src}
          hidden={!visible || src !== ready || src === bad}
          onReady={() => {
            if (src === url) {
              setReady(src);
              setBad(null);
            }
          }}
          onError={() => {
            if (src === ready) setReady(null);
            setBad(src);
          }}
        />
      ))}
    </>
  );
}

export async function checkMedia(url: string) {
  const el = isVideo(url) ? document.createElement("video") : new Image();
  let timer = 0;
  try {
    await Promise.race([
      new Promise<void>((resolve, reject) => {
        el.onerror = () =>
          reject(
            new Error(
              "The desktop preview could not decode this file. Your previous artwork is unchanged.",
            ),
          );
        if (el instanceof HTMLVideoElement) {
          el.muted = true;
          el.loop = true;
          el.playsInline = true;
          el.onloadeddata = () => {
            if (el.videoWidth && el.videoHeight) resolve();
            else reject(new Error("The desktop preview found no video frames."));
          };
          el.src = url;
          el.load();
        } else {
          el.src = url;
          el.decode().then(
            () => resolve(),
            () => reject(new Error("The desktop preview could not decode this image.")),
          );
        }
      }),
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(
          () => reject(new Error("The desktop preview timed out. Try a smaller file.")),
          15000,
        );
      }),
    ]);
  } finally {
    window.clearTimeout(timer);
    if (el instanceof HTMLVideoElement) {
      el.onerror = null;
      el.removeAttribute("src");
      el.load();
    }
  }
}
