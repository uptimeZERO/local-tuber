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
stream.onmessage = (event) => render(JSON.parse(event.data));
stream.onerror = () => render({ speaking: false, revision: 0 });
