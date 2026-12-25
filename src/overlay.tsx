import { createRoot } from "react-dom/client";
import { Avatar, type Snapshot } from "./Avatar";
const root = createRoot(document.getElementById("root")!);
const stream = new EventSource("/events");
function render(snapshot: Snapshot) {
  root.render(
    <div style={{ width: "100vw", height: "100vh" }}>
      <Avatar {...snapshot} />
    </div>,
  );
}
let last: Snapshot | undefined;
stream.onmessage = (event) => {
  last = JSON.parse(event.data) as Snapshot;
  render(last);
};
stream.onerror = () => {
  if (last) render({ ...last, speaking: false });
};
