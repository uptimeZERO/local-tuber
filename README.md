# Local Tuber

Local Tuber adds a transparent avatar to your stream without a webcam. Add it as a browser source once, then control the avatar from your desktop. Only the avatar appears on stream.

<p align="center">
  <img src="src/idle.svg" width="180" alt="Local Tuber's cat wearing a headset, idle">
  <img src="src/speaking.svg" width="180" alt="The same cat speaking">
</p>

**Windows x64 preview · 0.1.0**

The preview includes the cat shown above. You can switch between idle and speaking manually. Automatic speech detection and custom artwork are planned for a future release.

## Get started

1. Run `Local Tuber_0.1.0_x64-setup.exe` and open **Local Tuber** from your desktop. The preview installer is unsigned.
2. When you see **Server online**, select **Copy OBS URL**.
3. In your streaming software, add a browser source and paste the URL. In OBS Studio, choose **Sources → + → Browser** and leave **Local file** unchecked.
4. Set the width and height to **800 × 800** and place the source above your game or camera layer.
5. In Local Tuber, turn on **Speaking** under **Manual test**. The cat should open its mouth in both the preview and your scene.

You can minimise Local Tuber while streaming. Keep it running for the whole session. The avatar starts idle each time you open the app.

## How the overlay works

The overlay runs on the same computer as your streaming software at `http://127.0.0.1:17831/overlay`. You can use it without an account, OBS WebSocket or microphone access. Other apps on your computer can read the overlay. The manual switch updates every connected source.

OBS Studio is the tested streaming app for this preview. Other apps that support local browser sources can use the same URL.

## Troubleshooting

| Problem                             | What to do                                                                                                                                             |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The avatar is missing               | Check that Local Tuber says **Server online**, then refresh the browser source. This is especially useful if you opened your streaming software first. |
| Local Tuber says **Server offline** | Check whether another app is using port `17831`. Once the port is free, select **Retry server**.                                                       |
| The controls appear on stream       | Remove the window capture and add a browser source using the copied URL.                                                                               |
| The avatar stays idle when I speak  | Use the **Speaking** switch. This preview responds to manual changes only.                                                                             |

## What's next

Local Tuber will offer two ways to drive your avatar with your voice. **Direct microphone** will be the default and will work without OBS. **OBS WebSocket** will be optional for streamers who want the avatar to follow an OBS input and its mute state.

## Building from source

See the [development guide](CONTRIBUTING.md) for prerequisites, build commands and tests. The Windows build writes the installer to `src-tauri/target/release/bundle/nsis/`.
