# Local Tuber

Local Tuber adds a transparent avatar to your stream without a webcam. Add it as a browser source once, then control the avatar from your desktop. Only the avatar appears on stream.

<p align="center">
  <img src="src/idle.svg" width="180" alt="Local Tuber's cat wearing a headset, idle">
  <img src="src/speaking.svg" width="180" alt="The same cat speaking">
</p>

**Windows x64 preview · 0.6.5**

Meet **Pixel**, Local Tuber’s headset-wearing cat and mascot. Use Pixel’s artwork or bring your own. Local Tuber switches between idle and speaking poses using a microphone, a virtual input such as VoiceMeeter, or an OBS Studio audio source.

Windows x64 is the tested preview. Experimental packages for macOS (Apple Silicon and Intel) and Linux x64 (Debian package and AppImage) are configured for [GitHub Actions](https://github.com/uptimeZERO/local-tuber/actions/workflows/checks.yml). See the [platform guide](CONTRIBUTING.md#native-packages) for dependencies, permissions and signing status.

## Why Local Tuber?

All I wanted was for my avatar to open its mouth when I spoke. When I started looking for PNGTuber software, I found plenty of options, but every one I looked at came with a catch. Some cost money. Others seemed abandoned. Some required a connection to Discord or another service, and some shared data with third parties.

That felt like a lot to ask for something so simple. So I built Local Tuber. I wanted a free, open source app that runs entirely on your PC and uses as little processing power and memory as possible. I also wanted you to have complete control over how your avatar works and what you share. Your microphone audio, artwork and settings should stay on your PC unless you choose to share them.

## Get started

On your first launch, the setup guide walks you through artwork, audio, speech detection and adding a browser source. Follow the glowing controls or choose **Skip guide**. Select **?** beside Settings to reopen it anytime. Upgrading keeps the guide closed.

1. Run `Local Tuber_0.6.5_x64-setup.exe` and open **Local Tuber** from your desktop. The preview installer is unsigned.
2. Select **Microphone**, choose your input and click **Start capture**. Allow microphone access if prompted. Speak and check that the meter moves.
3. Under the preview, choose **Replace** for each pose or keep the built-in cat. Select **Test speaking** to check the second pose.
4. When you see **Server online**, select **Copy overlay URL**.
5. In your streaming software, add a browser source and paste the URL. In OBS Studio, choose **Sources → + → Browser** and leave **Local file** unchecked.
6. Set the source to **800 × 800** and place it above your game or camera layer.

Keep Local Tuber running while streaming. You can minimise it. On launch it restores the last input mode, selected devices and detection settings. If capture was running when you closed the app, it starts again. Choose **Stop capture** or **Disconnect** before closing to keep it off.

If your browser source was open during the upgrade, refresh it once to load the new effects. After that, changes appear live.

The desktop controls respect your system’s reduced motion preference. You can adjust avatar motion separately under **Effects**.

Opening Local Tuber again brings the existing window forward. To change the size of both windows, open **Settings** and choose **UI scale** at the bottom. Choose 70% to 150% in 10% steps. The windows keep their proportions and scale down as needed to fit your display. Local Tuber remembers your choice and window positions. The browser source stays the same size. The Settings footer shows your installed version and links to the project on GitHub. If you close the main window while a browser source is connected, choose **Cancel** to keep the overlay running or **Quit** to disconnect it. This warning detects a connected overlay even when you are offline.

## Add your artwork

Use **Replace** or **Add** below the preview to import a file. Local Tuber copies it into app storage, so moving the original won’t break your preset. **Library** lets you reuse either cat pose or artwork already used by another slot. Keep your originals as backups. Local Tuber removes its managed copy when the last preset stops using it.

| Format       | Playback                                |
| ------------ | --------------------------------------- |
| PNG          | Static image with optional transparency |
| GIF and WebP | Static or animated                      |
| WebM         | Muted, looping VP8 or VP9 video         |

Each file can be up to 256 MiB. For consistent alignment, export both poses on the same transparent canvas with matching margins. The avatar fits inside the source and aligns to the bottom centre. Check transparent WebM against a coloured background in your streaming app, since alpha support varies by renderer.

**Clear** removes one pose. If Speaking is empty, the idle pose stays visible when you talk. Clearing both slots makes the overlay transparent.

## Save and switch presets

Use **Preset** in the header to switch your character and effects together. Open **…** beside it to create, duplicate, rename or delete a global preset. **+ New** starts with **Pixel (default)** and Default effects. **Duplicate** starts with the current pairing. Deleting a global preset keeps both items in your library.

Choose a **Character** above the preview and an effect preset under **Effects**. Both lists are available in every global preset. Local Tuber saves your selections automatically and reopens the last preset you used.

For example, duplicate your usual preset and call it “Quiet stream”. Keep the same character and choose a gentler effect preset. You can switch between the two without changing your artwork.

**Shared artwork.** Changes to a character appear in every preset using it. Choose **Duplicate** above the preview to make an independent copy, or **+ New** to start with the built-in cat.

**Audio settings.** Start, Stop and Hold apply across the app, along with your input, OBS connection and overlay URL. When upgrading from 0.4.1 or earlier, each saved character keeps its previous pairing as a global preset. The last active character’s detection settings become the app-wide values.

## Run a temporary action

Open **Actions** beside Audio and Effects, choose a character, effect or global preset, set the duration in seconds and select **Run action**. The action appears in the preview and **on your live overlay**. You can switch tabs or minimise Local Tuber. Click the countdown on the preview to reopen the queue.

For a quick reaction, create a character called “Pixel surprised” with its own idle and speaking artwork. Run it for five seconds to change expressions while keeping your usual effects. Choose a global preset to switch both artwork and effects together.

Temporary effects merge by default. For example, if you already use breathing and glow, running a preset with shake and glow keeps breathing, adds shake and uses the temporary glow settings. Idle and Active merge separately. Enabled fades and movement carry over from the temporary transitions. Your usual mic calibration stays in use. Select **Replace all effects** to use the entire temporary preset instead. Disabling motion on your usual preset takes priority.

Choose what happens **When busy** for each new action.

| Option         | Behaviour                                                                                    |
| -------------- | -------------------------------------------------------------------------------------------- |
| Queue          | Wait for earlier actions to finish. This is the default.                                     |
| Interrupt      | End the running action and start the new one immediately. Waiting actions keep their places. |
| Pause & resume | Pause the running action, play the new one, then resume the remaining time.                  |

Use **Skip** to advance, **Remove** to drop a waiting or paused action, or **Stop all** to return to your current selections. Changes you make to saved presets during an action still apply when it ends. Actions last 1–3,600 seconds, with up to 100 actions including the running one. The queue clears when you quit.

## Switch presets with global hotkeys

Open **Settings** with the gear in the header and choose **+ Add hotkey**. Select your modifiers and main key, then choose a global, character or effect preset. Use a function key alone or combine a letter or number with Ctrl, Alt or the system key. Select **Save hotkey**, then turn on **Enable hotkeys**. Hotkeys start disabled with no shortcuts assigned.

| Behaviour | What happens                                                                                        |
| --------- | --------------------------------------------------------------------------------------------------- |
| Press     | Changes your saved preset selection. A running temporary action continues until it finishes.        |
| Hold      | Applies the temporary preset while you hold the main key. Release it to restore the previous state. |
| Toggle    | Applies the temporary preset on the first press and restores the previous state on the next.        |
| Timed     | Runs for 1–3,600 seconds using the same queue options as the Actions tab.                           |

Hold and Toggle pause the current action and resume its remaining time afterwards. Check **Discard the current action** on an individual hotkey to end that action instead. Waiting actions keep their places. Temporary effects use the same merge and replacement options as the Actions tab. You can stop overrides from the queue.

Shortcuts keep working when you close Settings or minimise Local Tuber. Choose combinations you do not use in games or other apps. If a combination is unavailable, change it or release it in the other app. If registration fails at startup, open Settings to see the warning and turn hotkeys off and back on after resolving the conflict.

Renaming a preset keeps its shortcuts. Deleting it removes them after confirmation. Turning hotkeys off keeps the bindings and releases any held or toggled overrides. Windows is the tested platform. macOS and Linux desktop support still need verification.

## Connect a local automation app

Open **Settings → Integrations**. Give each app a name, click **Create token** and copy the token into the app’s private configuration. Local Tuber shows it once and saves only its hash. Turn on **Enable integrations** when you’re ready. This starts a separate control service on `127.0.0.1:17832`. The browser overlay stays read-only.

Each client can see preset names, selections, the queue and audio status. It can select existing presets, run temporary actions and cancel actions from any source. **Allow muting and unmuting** also lets that client mute or unmute active direct capture inside Local Tuber. Clients cannot start capture, change mixer settings, access raw audio or edit presets.

Keep tokens out of URLs, public scripts and streams. **Revoke** disconnects one client and invalidates its token. Turn integrations off to disconnect everyone and keep the tokens for later. Already accepted actions remain in the queue. Use **Stop all** on the Actions tab to clear them.

### Connect Streamer.bot

For example, you can make a channel point redemption switch to a surprised character for ten seconds.

1. In Streamer.bot, add a [Run a Program](https://docs.streamer.bot/api/sub-actions/core/system/run-a-program) sub-action to the action that handles the redemption.
2. In Local Tuber, open **Settings → Integrations** and create a client named **Streamer.bot**. In the sub-action’s **Environment Variables** table, add `LOCAL_TUBER_TOKEN` and paste the token as its value. Keep this value private when exporting or sharing actions.
3. Enable integrations and open **Settings → Action builder**. Choose **Streamer.bot** as the test client, **Temporary preset** as the action and **Character** as the preset type. Choose your surprised character and enter **10** seconds. Leave **When busy** on **Queue** to play redemptions in order.
4. Click **Test action** to try it on your live overlay. This runs inside Local Tuber with the chosen client’s permissions. It does not check the token you pasted into Streamer.bot.
5. Under **Streamer.bot**, copy **Command** and **Arguments** into the corresponding fields of **Run a Program**. Leave the working directory at its default. Set **Wait for Exit** to 5 seconds if you want the JSON result in `%output1%`.
6. Save the sub-action and test it from Streamer.bot with Local Tuber running. Watch the **Actions** tab for the countdown. If the built-in test works but Streamer.bot does nothing, check the executable path, token and **Enable integrations**.

Commands refer to presets by ID. Renaming a preset keeps the command working. If you delete and recreate it, copy the new arguments. **Switch saved preset** changes the saved selection, while **Temporary preset** restores it when the action finishes.

**Tested on Windows** with Streamer.bot 1.0.7 using its startup trigger and a temporary character change while Local Tuber was minimised. The test used a separate profile without connected streaming accounts. Windows PowerShell also passed the HTTP automation check.

### Use the executable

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

### Use HTTP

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

## Animate your avatar

Open **Effects** beside the preview. **Default** dims the idle pose to 70% brightness, crossfades for 100 ms in both directions and adds a gentle 250 ms bounce when you start speaking. Your first edit creates a **Custom** effect preset and leaves Default intact.

Choose **New** for a blank preset with no effects or transitions. In **Idle** or **Active**, select **Add effect** to open its controls. Click a heading to collapse or reopen it. You can keep several effects open at once. Each effect is available once per state. To remove one, select its bin icon and confirm.

**Breathing**, **Float**, **Rotation** and **Camera shake** have independent speed and starting phase controls. For Breathing, 0% starts fully exhaled and 50% starts fully inhaled. Phase only sets the starting point, then the animation runs through full cycles. Amount and speed each have their own **Mic** option.

Editing a custom effect preset updates every global preset that uses it. Choose **Copy** in Effects before editing if you want a separate version. Deleting an effect preset returns its users to Default effects.

| State                           | What you can adjust                                                                                                                                        |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Idle and Active                 | Set each pose’s brightness, opacity, scale, camera shake, breathing, float, rotation, movement speed and glow. Blend two glow colours with **Colour mix**. |
| Idle → Active and Active → Idle | Choose a cut or crossfade for each direction. Set the fade duration separately from bounce, squash and stretch, twist and their motion duration.           |

**Reset state** restores just the selected state. **Disable motion** stops movement, fades and mic influence while keeping the base appearance of each pose. Animated artwork continues playing.

### Make an effect respond to your voice

1. Choose **Active**, select **Camera shake** under **Add effect**, then set **Amount** to **20%**.
2. Tick **Mic** on that row and set **Influence** to **+20%**. Each slider has its own influence amount. Time controls add milliseconds.
3. Select **Test speaking** and move **Test mic level**. Shake rises from 20% at silence to 30% at half level and 40% at full level. Use **Test idle** and **Test active** to try both transitions. These test controls affect only the preview. Edits to effects still appear live.

Open **How mic influence works** in Effects for a quick example. Local Tuber adds the selected share of the input level to the base value, up to the control’s maximum. **Mic calibration** maps −60 dB to 0% and −10 dB to 100% by default. If you rarely reach full strength, lower the 100% setting to your usual loud speaking level. This works with either audio source and leaves speech detection unchanged.

Idle and Active follow the current level. The transition into Active uses the level when speech starts. The return to Idle uses the highest level reached during that speaking period, so the pause before returning to idle won’t erase the effect.

## Choose an audio source

### Microphone

Use this mode with any streaming app that supports a local browser source. OBS can stay closed. If you use VoiceMeeter, choose a bus that carries only your microphone. Game or music audio routed to the same bus can trigger the avatar.

**Mute** keeps the avatar idle without changing your mixer or stream audio. **Stop capture** releases the input. Muting a source inside OBS has no effect on direct capture.

### OBS WebSocket

Use this mode to follow an OBS input’s output level and mute state without giving Local Tuber direct microphone access.

1. In OBS Studio 28 or later, open **Tools → WebSocket Server Settings** and enable the server.
2. Select **OBS WebSocket** in Local Tuber. Enter your local server port (default `4455`) and password. Select **Save in system keychain** to reuse it across launches or leave the box unchecked for this session only.
3. Click **Connect** and select the microphone or Mic/Aux input. Check that muting it in OBS returns the avatar to idle.

Switching modes stops the previous input. Each mode remembers its own selection.

## Tune speech detection

Watch the peak meter while you sit quietly, then speak at your usual volume. Set **Start** above the room noise and below your quietest speech. Set **Stop** lower than **Start** so small changes in volume keep the mouth open.

| Control | Default | Effect                                    |
| ------- | ------- | ----------------------------------------- |
| Start   | −35 dB  | Opens the mouth at or above this level    |
| Stop    | −42 dB  | Starts the hold timer below this level    |
| Hold    | 200 ms  | Keeps the mouth open through short pauses |

Increase **Hold** if the avatar flickers between words. **Reset detection** restores the defaults. **Test speaking** changes only the desktop preview, so you can check the speaking pose without interrupting your stream.

## Privacy

Local Tuber measures volume on your computer. It does not record or transmit microphone audio. The overlay at `http://127.0.0.1:17831/overlay` receives the speaking state, artwork references, visual settings and a revision number. With mic influence enabled, it also receives a level from 0 to 100. Other apps on the same computer can read the overlay and request registered media by ID. No cloud account is required.

## Troubleshooting

**Settings reset at startup**

If Local Tuber cannot parse a settings file, it keeps the original with a unique `.invalid` extension in `%APPDATA%\app.localtuber.desktop`. The startup notice names the affected files. Close Local Tuber before restoring a known good backup under the original filename. Keep the backup private.

| Problem                             | What to do                                                                                                           |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| The avatar is missing               | Wait for **Server online**, then refresh the browser source. This also works if you opened the streaming app first.  |
| Local Tuber says **Server offline** | Free the port and select **Retry server**, or save another port and copy the new URL into your browser source.       |
| The microphone is missing           | Check system microphone permissions, reconnect the device and click **Refresh**.                                     |
| OBS won’t connect                   | Check the server port and password. After an authentication error, correct the password and click **Connect** again. |
| The avatar reacts to gameplay       | Choose a mic-only input and check your mixer routing.                                                                |
| The controls appear on stream       | Replace the window capture with a browser source using the copied URL.                                               |

### Recover an automation connection

- If commands stop working, check **Settings ? Integrations** and confirm port `17832` is available. Keep the overlay on a separate port.
- If you receive `401`, check the token for that client. A revoked token stays invalid after a restart. Create a new client token and update each place where the old one was used.
- If a mute request returns `403`, check the client?s microphone permission. Start direct capture in Local Tuber before using mute.
- If the event stream closes, reconnect and request status to recover the queue. Check the current queue before retrying a timed action so you don?t start it twice.

## Building from source

See the [development guide](CONTRIBUTING.md) for prerequisites, build commands and tests. Native packages are written to `src-tauri/target/release/bundle/`.
