import { createRoot } from "react-dom/client";
import { Avatar, type Snapshot } from "./Avatar";
import { Signal } from "./motion";

const root = createRoot(document.getElementById("root")!);
const stream = new EventSource("/events");
const signal = new Signal();
let last: Snapshot | undefined;
let session = 0;
function render(snapshot: Snapshot) {
  root.render(
    <div style={{ width: "100vw", height: "100vh" }}>
      <Avatar {...snapshot} session={session} signal={signal} />
    </div>,
  );
}
stream.addEventListener("drive", (event) => signal.set(Number(event.data)));
stream.onmessage = (event) => {
  const next = JSON.parse(event.data) as Snapshot;
  signal.set(next.drive ?? 0);
  if (
    !last ||
    next.revision !== last.revision ||
    next.speaking !== last.speaking ||
    next.drive === undefined
  )
    render(next);
  last = next;
};
stream.onerror = () => {
  signal.set(0);
  if (last) {
    session++;
    render({ ...last, speaking: false });
    last = undefined;
  }
};
stream.onopen = () => {
  session++;
  last = undefined;
};
