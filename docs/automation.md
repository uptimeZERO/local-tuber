# Local Tuber automation reference

[Create a local client](../README.md#connect-a-local-automation-app) first. Keep Local Tuber running. Test commands change the live overlay. For Streamer.bot, see the [channel point example](../README.md#connect-streamerbot).

## Use the executable

With Local Tuber running, set `LOCAL_TUBER_TOKEN` in the calling process’s environment. Launch the installed executable with one of the following argument lists. Capture standard output for JSON results and check the exit code for errors. These commands work while the window is minimised.

```text
--control list
--control status
--control select global <id>
--control start character <id> 10
--control start effect default 5
--control start effect <id> 10 pause replace
--control cancel <key>
--control clear
--control mute
--control unmute
```

Use IDs from `list` for global, character and effect presets. `select` saves the selection. `start` temporarily applies it for 1–3600 seconds and returns a queue key. After the duration, optionally add `queue`, `pause` or `interrupt`. For effects, append `replace` after the overlap option to replace all effects. Use `default` for the built-in effects. You can also pass a JSON request as a single argument after `--control`.

## Use HTTP

Choose **HTTP** in the action builder to copy the POST URL and JSON body. In a PowerShell automation script, supply the token through the process environment and replace the status request below with your copied body. Use a dedicated token for each automation app.

```powershell
$headers = @{ Authorization = "Bearer $env:LOCAL_TUBER_TOKEN" }
$body = '{"type":"status"}'
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:17832/v1' -Headers $headers -ContentType 'application/json' -Body $body
```

Send a JSON object to `POST http://127.0.0.1:17832/v1` with `Authorization: Bearer <token>` and `Content-Type: application/json`. Use a local application or script. Browser-origin requests are rejected.

```json
{
  "type": "action",
  "command": {
    "type": "start",
    "target": { "kind": "effect", "id": null },
    "seconds": 10,
    "overlap": "queue",
    "replace": false
  }
}
```

Set `overlap` to `queue` (default), `pause` or `interrupt`. Temporary effects merge by default. Set `replace` to `true` to replace all effects. Use `null` for the built-in effect ID.

| Operation                             | Request                                                           |
| ------------------------------------- | ----------------------------------------------------------------- |
| List presets                          | `{"type":"list"}`                                                 |
| Read selection, queue and audio state | `{"type":"status"}`                                               |
| Select a character                    | `{"type":"select","target":{"kind":"character","id":"<id>"}}`     |
| Cancel an action                      | `{"type":"action","command":{"type":"cancel","key":1}}`           |
| Stop all actions                      | `{"type":"action","command":{"type":"clear"}}`                    |
| Mute or unmute                        | `{"type":"mute","muted":true}` or `{"type":"mute","muted":false}` |

For live updates, open `GET /v1/events` with the same authorization header. Each server-sent event contains JSON. The `speech`, `mute` and `connection` events carry a boolean `value` for speaking, muted and input active respectively. `presets` includes the saved selection, `queue` includes the current key and `completed` identifies a timed action that finished. Read status after connecting or reconnecting. Events are not replayed.
