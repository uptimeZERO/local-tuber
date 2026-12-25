# Local Tuber

Local Tuber adds a transparent avatar to your stream without a webcam. Add it as a browser source once, then control the avatar from your desktop. Only the avatar appears on stream.

<p align="center">
  <img src="src/idle.svg" width="180" alt="Local Tuber's cat wearing a headset, idle">
  <img src="src/speaking.svg" width="180" alt="The same cat speaking">
</p>

**Windows x64 preview · 0.2.1**

The cat opens its mouth when you speak and returns to idle during pauses. Use a physical microphone, a virtual input such as VoiceMeeter, or an OBS Studio audio source. The preview includes the two poses shown above.

## Get started

1. Run `Local Tuber_0.2.1_x64-setup.exe` and open **Local Tuber** from your desktop. The preview installer is unsigned.
2. Select **Microphone**, choose your input and click **Start capture**. Allow microphone access if prompted. Speak and check that the meter moves.
3. When you see **Server online**, select **Copy overlay URL**.
4. In your streaming software, add a browser source and paste the URL. In OBS Studio, choose **Sources → + → Browser** and leave **Local file** unchecked.
5. Set the source to **800 × 800** and place it above your game or camera layer.

Keep Local Tuber running while streaming. You can minimise it. On launch it restores the last input mode, selected devices and detection settings. If capture was running when you closed the app, it starts again. Choose **Stop capture** or **Disconnect** before closing to keep it off.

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

Local Tuber measures volume on your computer. It does not record or transmit microphone audio. The overlay at `http://127.0.0.1:17831/overlay` receives only the speaking state and a revision number. Other apps on the same computer can read the overlay. No cloud account is required.

## Troubleshooting

| Problem                             | What to do                                                                                                           |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| The avatar is missing               | Wait for **Server online**, then refresh the browser source. This also works if you opened the streaming app first.  |
| Local Tuber says **Server offline** | Free port `17831` and select **Retry server**.                                                                       |
| The microphone is missing           | Check system microphone permissions, reconnect the device and click **Refresh**.                                     |
| OBS won’t connect                   | Check the server port and password. After an authentication error, correct the password and click **Connect** again. |
| The avatar reacts to gameplay       | Choose a mic-only input and check your mixer routing.                                                                |
| The controls appear on stream       | Replace the window capture with a browser source using the copied URL.                                               |

## Building from source

See the [development guide](CONTRIBUTING.md) for prerequisites, build commands and tests. The Windows build writes the installer to `src-tauri/target/release/bundle/nsis/`.
