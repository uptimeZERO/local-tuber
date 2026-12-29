import { getCurrentWindow } from "@tauri-apps/api/window";
import { createContext, useEffect, useState } from "react";

export const DesktopMinimized = createContext(false);

// WebView2 can report a visible document while the native window is minimised.
// Losing focus alone (for example, switching to a game) must keep the preview live.
export function useMinimized() {
  const [minimized, setMinimized] = useState(false);
  useEffect(() => {
    const desktop = getCurrentWindow();
    let generation = 0;
    let disposed = false;
    const refresh = () => {
      const ticket = ++generation;
      void desktop
        .isMinimized()
        .catch(() => false)
        .then((value) => {
          if (!disposed && ticket === generation) setMinimized(value);
        });
    };
    const resized = desktop.onResized(refresh);
    void resized.then(refresh).catch(() => {});
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      void resized.then((stop) => stop()).catch(() => {});
    };
  }, []);
  return minimized;
}
