# Local Tuber

[![Development status · Beta](https://img.shields.io/badge/status-beta-ff0066)](#installation)
[![Version 0.7.0](https://img.shields.io/badge/version-0.7.0-00ffff)](CHANGELOG.md)
[![Licence · MIT](https://img.shields.io/badge/licence-MIT-555b70)](LICENSE)
[![GitHub Actions checks](https://github.com/uptimeZERO/local-tuber/actions/workflows/checks.yml/badge.svg?branch=main)](https://github.com/uptimeZERO/local-tuber/actions/workflows/checks.yml)

**Give your stream a face without turning on a camera.** Local Tuber is a free, open-source PNGTuber app. Pick two pictures and a microphone, and your avatar talks when you do. No artwork yet? **Pixel**, the headset-wearing cat, is ready for your first stream.

![Local Tuber showing Pixel speaking with a cyan glow. The Effects panel shows how a louder voice increases the glow from 24% to 40%.](docs/local-tuber.png)

Let your character breathe gently between sentences and glow brighter as you raise your voice. Connect a channel point reward to a surprised expression that lasts five seconds, then watch your usual look return automatically. **It all happens in one transparent browser source.**

- **Make it yours.** Bring PNGs, animated GIFs, WebP or looping WebM. Mix characters and effects, then switch the whole look with a hotkey.
- **Try it before chat sees it.** Simulate a whisper or a shout with the private preview slider. Your audience keeps seeing the live avatar.
- **Keep your setup simple.** Use a microphone or virtual mixer with your preferred streaming app, or follow an OBS source’s level and mute state. Minimise Local Tuber to stop rendering the desktop preview while the overlay keeps playing.
- **Stay in control.** Audio processing runs on your computer. No webcam, account, Discord connection or subscription is required. Streamer.bot and other local integrations are optional.

[**Install the preview**](#installation) · [Get Pixel talking](#get-pixel-talking) · [Try a voice-reactive effect](#make-an-effect-respond-to-your-voice)

## Why Local Tuber?

All I wanted was for my avatar to open its mouth when I spoke. When I went looking for PNGTuber software, I found plenty of options. Some cost money, some looked abandoned, and others wanted me to connect Discord or share data with third parties.

I wanted something I could run alongside a game and a stream without giving up privacy or a big chunk of my PC’s resources. So I built Local Tuber. It’s free, it runs locally, and you decide what your audience sees.

## Contents

1. [Installation](#installation)
2. [Get Pixel talking](#get-pixel-talking) · [Microphone](#microphone) · [OBS WebSocket](#obs-websocket) · [Speech detection](#tune-speech-detection)
3. [Add the overlay to your stream](#add-the-overlay-to-your-stream)
4. [Add your artwork](#add-your-artwork)
5. [Animate your avatar](#animate-your-avatar) · [Mic influence](#make-an-effect-respond-to-your-voice)
6. [Save and switch presets](#save-and-switch-presets)
7. [Run a temporary action](#run-a-temporary-action)
8. [Switch presets with global hotkeys](#switch-presets-with-global-hotkeys)
9. [Connect a local automation app](#connect-a-local-automation-app) · [Streamer.bot](#connect-streamerbot) · [CLI and HTTP](docs/automation.md)
10. [Desktop settings and updates](#desktop-settings-and-updates)
11. [Privacy](#privacy)
12. [Troubleshooting](#troubleshooting) · [Backup and recovery](#backup-and-recovery)
13. [Building from source](#building-from-source)
14. [Licence and using Pixel](#licence-and-using-pixel)

## Installation

**Trying the beta?** [Pick a short test and share feedback](docs/beta.md). We’re especially interested in upgrading an existing setup and moving between the installed and portable editions.

**Windows x64 is the beta target.** macOS and Linux packages are experimental. Local Tuber and your streaming software need to run on the same computer.

Look for the 0.7.0 pre-release on [GitHub Releases](https://github.com/uptimeZERO/local-tuber/releases). If there’s no release for your platform yet, sign in to GitHub, open [Checks](https://github.com/uptimeZERO/local-tuber/actions/workflows/checks.yml), choose a successful **main** run for the version you want and download the matching ZIP under **Artifacts**. Verify the ZIP against the matching checksum file before extracting it. These test downloads expire after 14 days. You can also [build from source](#building-from-source).

| System                        | Package                                               | How to install                                                                                                                                                                                                                                 |
| ----------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows x64, installed        | `Local-Tuber_0.7.0_x64-unsigned-installer.zip`        | Extract the ZIP and run the setup EXE, then open **Local Tuber** from the Start menu.                                                                                                                                                          |
| Windows x64, portable         | `Local-Tuber_0.7.0_x64-portable.zip`                  | Extract everything into a writable folder and run `local-tuber.exe`. Keep `LocalTuber.portable` beside it.                                                                                                                                     |
| macOS, Apple Silicon or Intel | `macOS-arm64-dmg.zip` or `macOS-x64-dmg.zip` (suffix) | Check **About This Mac** for your chip, extract the ZIP, open the matching disk image and drag **Local Tuber** into Applications. Preview builds use ad hoc signing. If macOS blocks the app, wait for a notarised build or build from source. |
| Linux x64, Debian or Ubuntu   | `Linux-x64-debian.zip` (suffix)                       | Extract the ZIP and open the `.deb` in your software installer so it can install dependencies. The reference build uses Ubuntu 24.04.                                                                                                          |
| Linux x64, AppImage           | `Linux-x64-appimage.zip` (suffix)                     | Extract the ZIP. In the AppImage file properties, allow execution as a program, then launch it. On Ubuntu 24.04 you may need `libfuse2t64`.                                                                                                    |

Both Windows downloads are unsigned and require Microsoft Edge WebView2. Windows may show an unknown publisher warning. Close one edition before opening the other. The portable copy starts with its own profile. To [bring your existing setup across](#backup-and-recovery), choose **Import settings** on the first screen or open **Settings → Backups** anytime.

Check the [package hashes](docs/release.md#verify-the-download) and [platform requirements](CONTRIBUTING.md#native-packages) before installing. If a build fails verification, discard it and download a fresh copy.

## Get Pixel talking

On first launch, follow the glowing controls or select **Skip guide**. The **?** beside Settings reopens the guide anytime. Keep Pixel selected for a quick sound check. Choose **one** of the two inputs in **Audio**.

### Microphone

1. Select **Microphone**, then choose your mic or virtual input. In VoiceMeeter, use a bus carrying only your voice. Game audio on that bus will also move your avatar.
2. Click **Start capture** and allow microphone access if prompted.
3. Speak normally. Watch the **Peak level** meter move and Pixel switch from Idle to Speaking.

**Mute** keeps Pixel idle without changing your mixer or stream audio. **Stop capture** releases the input. OBS can stay closed. Muting inside OBS won’t affect direct capture.

### OBS WebSocket

Use this mode to follow an OBS input’s output level and mute state without giving Local Tuber direct microphone access.

1. In OBS Studio 28 or later, open **Tools → WebSocket Server Settings** and enable the server.
2. Select **OBS WebSocket** in Local Tuber. Enter your local server port (default `4455`) and password. Select **Save in system keychain** to reuse it across launches or leave the box unchecked for this session only.
3. Click **Connect** and select the microphone or Mic/Aux input. Check that muting it in OBS returns the avatar to idle.

Switching modes stops the previous input. Each mode remembers its own selection.

### Tune speech detection

Watch the peak meter while you sit quietly, then speak at your usual volume. Set **Start** above the room noise and below your quietest speech. Set **Stop** lower than **Start** so small changes in volume keep the mouth open.

| Control | Default | Effect                                    |
| ------- | ------- | ----------------------------------------- |
| Start   | −35 dB  | Opens the mouth at or above this level    |
| Stop    | −42 dB  | Starts the hold timer below this level    |
| Hold    | 200 ms  | Keeps the mouth open through short pauses |

Increase **Hold** if the avatar flickers between words. **Reset detection** restores the defaults. **Test speaking** changes only the desktop preview, so you can check the speaking pose without interrupting your stream.

## Add the overlay to your stream

1. When you see **Server online**, click **Copy overlay URL**. Use the address from your app, since the port can vary.
2. Add a browser source to your scene. In OBS Studio choose **Sources → + → Browser** and leave **Local file** unchecked.
3. Paste the URL, set the source to **800 × 800** and place it above your game or camera. Resize it in the scene to suit your layout.
4. Speak into the selected input. Only the avatar should appear. Keep Local Tuber running, even when minimised.

**Test speaking** and **Test mic level** only simulate speech in your desktop preview. To check the live source, use your real input. Artwork changes, effect edits and actions go live immediately.

## Add your artwork

Use **Replace** or **Add** below the preview to import a file. Local Tuber copies it into app storage, so moving the original won’t break your preset. **Library** lets you reuse either cat pose or artwork already used by another slot. Keep your originals as backups. Local Tuber removes its managed copy when the last preset stops using it.

| Format       | Playback                                |
| ------------ | --------------------------------------- |
| PNG          | Static image with optional transparency |
| GIF and WebP | Static or animated                      |
| WebM         | Muted, looping VP8 or VP9 video         |

Each file can be up to 256 MiB. For consistent alignment, export both poses on the same transparent canvas with matching margins. The avatar fits inside the source and aligns to the bottom centre. Check transparent WebM against a coloured background in your streaming app, since alpha support varies by renderer.

**Clear** removes one pose. If Speaking is empty, the idle pose stays visible when you talk. Clearing both slots makes the overlay transparent.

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

### Other automation tools

Use **Settings → Action builder** to copy a command or request body for your own tools. The [automation reference](docs/automation.md) covers the executable, HTTP requests and live events.

## Desktop settings and updates

- **Window size.** Open **Settings** and choose **UI scale** in the footer. Both desktop windows scale from 70% to 150% in 10% steps, within your display’s limits. The overlay size stays the same. Local Tuber remembers window positions and brings the existing window forward on a second launch.
- **Motion.** Desktop controls follow the system’s reduced motion preference. **Disable motion** in Effects controls avatar animation separately.
- **Minimising.** The desktop preview, thumbnails and meter displays stop updating. Your audio input, live overlay, hotkeys and automation keep running. Preview animations restart when you restore the window.
- **Quitting.** If an overlay is connected, choose **Cancel** to stay running or **Quit** to disconnect it. Capture resumes on launch if it was running at shutdown. Choose **Stop capture** or **Disconnect** before quitting to leave it off.
- **Portable updates.** Close the app and extract the new ZIP into the same folder. Keep `Data` when replacing files or moving to another PC. Check the selected audio device after moving. The portable edition saves remembered OBS passwords separately in Windows Credential Manager on that PC.
- **Updating.** Check your version in the Settings footer. [Back up your data](#backup-and-recovery), close the app and install the new build. Refresh any browser source left open during the update once to load the new renderer.

## Privacy

Local Tuber measures volume on your computer. It does not record or transmit microphone audio. The overlay at `http://127.0.0.1:17831/overlay` receives the speaking state, artwork references, visual settings and a revision number. With mic influence enabled, it also receives a level from 0 to 100. Other apps on the same computer can read the overlay and request registered media by ID. No cloud account is required.

## Troubleshooting

| Problem                             | What to do                                                                                                           |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| The avatar is missing               | Wait for **Server online**, then refresh the browser source. This also works if you opened the streaming app first.  |
| Local Tuber says **Server offline** | Free the port and select **Retry server**, or save another port and copy the new URL into your browser source.       |
| The microphone is missing           | Check system microphone permissions, reconnect the device and click **Refresh**.                                     |
| OBS won’t connect                   | Check the server port and password. After an authentication error, correct the password and click **Connect** again. |
| The avatar reacts to gameplay       | Choose a mic-only input and check your mixer routing.                                                                |
| The controls appear on stream       | Replace the window capture with a browser source using the copied URL.                                               |

### Recover an automation connection

- If commands stop working, check **Settings → Integrations** and confirm port `17832` is available. Keep the overlay on a separate port.
- If you receive `401`, check the token for that client. A revoked token stays invalid after a restart. Create a new client token and update each place where the old one was used.
- If a mute request returns `403`, check the client’s microphone permission. Start direct capture in Local Tuber before using mute.
- If the event stream closes, reconnect and request status to recover the queue. Check the current queue before retrying a timed action so you don’t start it twice.

### Backup and recovery

Choose **Settings → Backups → Export backup** to save a single `.ltbackup` file. It contains your artwork, preset libraries, active selection, audio and detection settings, shortcuts, overlay port, UI scale and client permissions. Keep it private. The archive is unencrypted. Passwords, tokens, token hashes, window positions and temporary actions stay out of it.

**Moving from portable to installed?** Close the portable app. Open the installed app and choose **Import settings** in the setup guide or **Settings → Backups → Import from folder**. Select the portable `Data` folder. You can go the other way by selecting the installed data folder listed below. To move between computers, copy your exported file and choose **Restore backup**.

1. Review the incoming settings. Matching presets with identical content are reused. Other presets in your library stay available.
2. For a name conflict, **Overwrite** updates the existing preset wherever it’s used. **Keep both** adds a copy such as **Glow (imported)**. Imported globals and hotkeys follow the copy. For a shortcut conflict, choose which binding to keep.
3. Choose **Restore & restart** to apply the changes. This briefly interrupts the overlay and clears temporary actions. The incoming app settings and client list replace yours. Export first if you want a recovery copy.
4. Check your input device, reconnect OBS if needed and enable capture, hotkeys and integrations when ready. Existing client tokens stop working. Use **Create token** beside each imported client in **Settings → Integrations** and update your automation apps.

Local Tuber saves an automatic backup in `Backups` under the data folder before upgrading an existing profile. Normal launches, imports, edits and deletions don’t trigger automatic backups. Close the app before copying raw data files.

| System           | App data folder                                                                    |
| ---------------- | ---------------------------------------------------------------------------------- |
| Windows portable | `Data` beside `local-tuber.exe`. You can omit the `WebView2` cache from backups.   |
| Windows          | `%APPDATA%\app.localtuber.desktop`                                                 |
| macOS            | `~/Library/Application Support/app.localtuber.desktop`                             |
| Linux            | `$XDG_DATA_HOME/app.localtuber.desktop` or `~/.local/share/app.localtuber.desktop` |

If a settings file is damaged, Local Tuber preserves the original with a unique `.invalid` extension. The startup notice names the affected files. Close the app, keep a copy of the current folder, then reopen Local Tuber and use **Restore backup** with a known good archive. Check artwork, input selection and hotkeys before going live.

## Building from source

See the [development guide](CONTRIBUTING.md) for prerequisites, build commands and tests. Native packages are written to `src-tauri/target/release/bundle/`.

## Licence and using Pixel

Local Tuber is released under the [MIT licence](LICENSE). **Pixel is free to use**, including on monetised streams and in videos. You can adapt the artwork and you don’t need to put a credit on screen. See [Pixel’s permission](PIXEL.md) for details or download the [idle](src/idle.svg) and [speaking](src/speaking.svg) SVGs. To import edited SVGs, export them to a [supported format](#add-your-artwork).

Third-party components keep their own licences. See [acknowledgements](src-tauri/notices/README.txt).
