import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { presetChoices, useLibrary, type Binding } from "./Library";
import type { Access } from "./Integrations";
import { navigate, Reveal, Segments, useConfirmation } from "./Interface";
import css from "./Settings.module.css";

const operations = {
  start: "Temporary preset",
  select: "Switch saved preset",
  cancel: "Cancel by queue key",
  clear: "Stop all actions",
  mute: "Mute microphone",
  unmute: "Unmute microphone",
  status: "Read status",
  list: "List presets",
};
type Operation = keyof typeof operations;
type Kind = Binding["target"]["kind"];

function CopyField({ label, value }: { label: string; value: string }) {
  const [notice, set] = useState("");
  useEffect(() => set(""), [value]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      set("Copied");
    } catch {
      set("Select the text to copy it manually.");
    }
  }
  return (
    <div className={css.copyField}>
      <label>
        {label}
        <input readOnly value={value} onFocus={(e) => e.target.select()} />
      </label>
      <button
        type="button"
        aria-label={"Copy " + label}
        disabled={!value}
        onClick={() => void copy()}
      >
        Copy
      </button>
      <Reveal show={!!notice}>
        <p role="status">{notice}</p>
      </Reveal>
    </div>
  );
}

export function ActionBuilder() {
  const { view, error } = useLibrary();
  const [access, setAccess] = useState<Access>();
  const [problem, report] = useState("");
  const [clientId, chooseClient] = useState("");
  const [op, setOp] = useState<Operation>("start");
  const [kind, setKind] = useState<Kind>("character");
  const [id, choose] = useState<string>();
  const [seconds, duration] = useState("10");
  const [overlap, whenBusy] = useState("queue");
  const [replace, replaceAll] = useState(false);
  const [key, setKey] = useState("");
  const [format, setFormat] = useState(0);
  const [result, show] = useState("");
  const [busy, wait] = useState(false);
  const confirm = useConfirmation(problem);
  useEffect(() => {
    void invoke<Access>("integrations", { change: { type: "read" } })
      .then((a) => {
        setAccess(a);
        chooseClient(a.clients[0]?.id ?? "");
      })
      .catch((e) => report(String(e)));
  }, []);
  if (!access || !view) return <p role="status">{problem || error || "Loading action builder…"}</p>;
  const client = access.clients.find((c) => c.id === clientId);
  const presets = presetChoices(view, kind);
  const selected = id === undefined ? presets[0] : presets.find((p) => (p.id ?? "") === id);
  const target = { kind, id: selected?.id ?? null };
  const timed = op === "start";
  const preset = timed || op === "select";
  const audio = op === "mute" || op === "unmute";
  const replaceEffects = kind === "effect" && replace;
  const valid =
    (!preset || !!selected) &&
    (!timed || (Number.isInteger(+seconds) && +seconds >= 1 && +seconds <= 3600)) &&
    (op !== "cancel" || (Number.isSafeInteger(+key) && +key > 0));
  function build() {
    const pick = kind + " " + (target.id ?? "default");
    switch (op) {
      case "start":
        return {
          args:
            "start " +
            pick +
            " " +
            Number(seconds) +
            " " +
            overlap +
            (replaceEffects ? " replace" : ""),
          request: {
            type: "action",
            command: { type: "start", target, seconds: +seconds, overlap, replace: replaceEffects },
          },
        };
      case "select":
        return { args: "select " + pick, request: { type: op, target } };
      case "cancel":
        return {
          args: "cancel " + Number(key),
          request: { type: "action", command: { type: op, key: +key } },
        };
      case "clear":
        return { args: op, request: { type: "action", command: { type: op } } };
      case "mute":
      case "unmute":
        return { args: op, request: { type: "mute", muted: op === "mute" } };
      default:
        return { args: op, request: { type: op } };
    }
  }
  const { args, request } = build();
  const reason = !access.enabled
    ? "Enable integrations in Settings to test this action."
    : !client
      ? "Create a client under Integrations to run a test."
      : audio && !client.audio
        ? "Choose a client with microphone mute permission."
        : preset && !selected
          ? "That preset was deleted. Choose another."
          : "";
  async function test() {
    if (reason || busy || !valid) return false;
    wait(true);
    report("");
    show("");
    try {
      const response = await invoke<{ key?: number }>("test_control", { clientId, request });
      show(
        op === "status" || op === "list"
          ? JSON.stringify(response, null, 2)
          : response.key
            ? "Action submitted · Queue key " + response.key
            : "Action submitted",
      );
      return true;
    } catch (e) {
      report(String(e));
      return false;
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <h1>Action builder</h1>
      <p>
        Build a command for an automation app. Test runs it in Local Tuber using the selected
        client’s permissions.
      </p>
      <form
        className={css.builder}
        aria-label="Action builder"
        onChange={() => {
          show("");
          report("");
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (op === "clear" || op === "unmute" || op === "select") {
            confirm.ask({
              title: operations[op] + "?",
              message:
                op === "select"
                  ? "This test saves your new selection."
                  : op === "clear"
                    ? "This ends all current and waiting actions."
                    : "This lets microphone input animate your avatar again.",
              action: "Run test",
              apply: test,
            });
          } else void test();
        }}
      >
        <fieldset disabled={busy}>
          <div className={css.fields}>
            <label>
              Test client
              <select value={clientId} onChange={(e) => chooseClient(e.target.value)}>
                {access.clients.length ? (
                  access.clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))
                ) : (
                  <option value="">No clients</option>
                )}
              </select>
            </label>
            <label>
              Action
              <select value={op} onChange={(e) => setOp(e.target.value as Operation)}>
                {Object.entries(operations).map(([value, label]) => (
                  <option value={value} key={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <Reveal show={preset}>
            <div className={css.fields}>
              <label>
                Preset type
                <select
                  value={kind}
                  onChange={(e) => {
                    setKind(e.target.value as Kind);
                    choose(undefined);
                  }}
                >
                  <option value="character">Character</option>
                  <option value="global">Global</option>
                  <option value="effect">Effect</option>
                </select>
              </label>
              <label>
                Preset
                <select
                  value={selected ? (selected.id ?? "") : "missing"}
                  onChange={(e) => choose(e.target.value)}
                >
                  {!selected && (
                    <option disabled value="missing">
                      Choose a preset
                    </option>
                  )}
                  {presets.map((p) => (
                    <option key={p.id ?? ""} value={p.id ?? ""}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </Reveal>
          <Reveal show={timed}>
            <div className={css.fields}>
              <label>
                Seconds
                <input
                  disabled={!timed}
                  type="number"
                  required
                  min="1"
                  max="3600"
                  value={seconds}
                  onChange={(e) => duration(e.target.value)}
                />
              </label>
              <label>
                When busy
                <select value={overlap} onChange={(e) => whenBusy(e.target.value)}>
                  <option value="queue">Queue</option>
                  <option value="pause">Pause &amp; resume</option>
                  <option value="interrupt">Interrupt</option>
                </select>
              </label>
            </div>
          </Reveal>
          <Reveal show={timed && kind === "effect"}>
            <label className={css.check}>
              <input
                type="checkbox"
                checked={replace}
                onChange={(e) => replaceAll(e.target.checked)}
              />
              Replace all effects
            </label>
          </Reveal>
          <Reveal show={op === "cancel"}>
            <label>
              Queue key
              <input
                className={css.clientName}
                disabled={op !== "cancel"}
                required
                type="number"
                min="1"
                max={Number.MAX_SAFE_INTEGER}
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
            </label>
            <p>Use the key returned by a temporary action or Read status.</p>
          </Reveal>
          <div className={css.buttons}>
            <p>
              {reason ||
                (op === "status" || op === "list"
                  ? "Reads the current data."
                  : "Tests affect your live overlay.")}
            </p>
            <button disabled={!!reason} type="submit">
              Test action
            </button>
          </div>
        </fieldset>
        <Reveal show={!!result || !!problem}>
          <pre role="status" className={css.output}>
            {problem || result}
          </pre>
        </Reveal>
      </form>
      <Segments
        items={["Streamer.bot", "HTTP"]}
        index={format}
        select={(i) => navigate(() => setFormat(i))}
      />
      <Reveal show={format === 0}>
        <p>
          In Run a Program, set <code>LOCAL_TUBER_TOKEN</code> under Environment Variables to the
          client’s token.
        </p>
        <CopyField label="Command" value={access.executable ?? ""} />
        <CopyField label="Arguments" value={valid ? "--control " + args : ""} />
      </Reveal>
      <Reveal show={format === 1}>
        <p>
          Send JSON with the header <code>Authorization: Bearer &lt;token&gt;</code>.
        </p>
        <CopyField label="POST URL" value="http://127.0.0.1:17832/v1" />
        <CopyField label="JSON body" value={valid ? JSON.stringify(request) : ""} />
      </Reveal>
      {confirm.dialog}
    </>
  );
}
