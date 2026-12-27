# @scriptechn/react-native-nitro-webrtc

Chromium's WebRTC for React Native 0.85+ (New Architecture, stable [Nitro Modules](https://nitro.margelo.com) `0.37.2+`): peer connections, camera and microphone capture, DataChannels and audio routing as native modules, with the media kept off the UI thread.

[![npm](https://img.shields.io/npm/v/@scriptechn/react-native-nitro-webrtc.svg)](https://www.npmjs.com/package/@scriptechn/react-native-nitro-webrtc)
![stability: beta](https://img.shields.io/badge/stability-beta-2563eb.svg)
![engine: Chromium M159](https://img.shields.io/badge/engine-Chromium%20M159-2563eb.svg)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/scriptechn/react-native-nitro-webrtc/blob/main/LICENSE)

> **Stability: Beta.** The API is settled for the `0.x` line. Breaking changes are still possible in a minor release and will be called out in the changelog.

This is the headless core. It has no UI and does not need React. Add [`@scriptechn/react-native-nitro-webrtc-view`](https://www.npmjs.com/package/@scriptechn/react-native-nitro-webrtc-view) when you want to draw video.

## Why

- **The JavaScript thread stays free.** Signaling, capture, audio and rendering each run on their own native thread, and state such as `pc.connectionState` is a cached read that never waits on them.
- **Native objects, not strings.** A camera is a `VideoTrack` you pass to a view. Binary DataChannel messages are `ArrayBuffer`s. There are no stream URLs and no Base64.
- **A current engine.** It ships Chromium WebRTC M159 (`159.8154.3` on Android, `159.8154.2` on iOS) as a prebuilt binary, so there is nothing to compile.

## Installation

```bash
bun add react-native-nitro-modules @scriptechn/react-native-nitro-webrtc
```

React Native's autolinking does the rest. iOS builds through `NitroWebRTC.podspec` (CocoaPods `pod install`), and Android through Gradle with the engine initialized by `androidx.startup`. The engine binary (`WebRTC.xcframework` / `libwebrtc.aar`) is fetched, SHA-256 verified, and cached on the first native build.

| Requirement | Version |
| --- | --- |
| React Native | `0.85` or newer, New Architecture |
| `react-native-nitro-modules` (peer dependency) | `>=0.37.2 <1.0.0` |
| `react` (optional peer dependency) | `>=19.0.0`, only for `@scriptechn/react-native-nitro-webrtc/hooks` |
| iOS | 16.0 or newer, CocoaPods autolinking (`NitroWebRTC.podspec`) |
| Android | `minSdk 24`, `compileSdk 36`, NDK `29.0.14206865` |

### Permissions

iOS, in `Info.plist`:

```xml
<key>NSCameraUsageDescription</key>
<string>The camera is used for video calls.</string>
<key>NSMicrophoneUsageDescription</key>
<string>The microphone is used for calls.</string>
```

Android, in `AndroidManifest.xml`:

```xml
<uses-permission android:name="android.permission.CAMERA" />
<uses-permission android:name="android.permission.RECORD_AUDIO" />
<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
```

`INTERNET`, `ACCESS_NETWORK_STATE` and `MODIFY_AUDIO_SETTINGS` are merged from this library's manifest.

## Example

`signaling` below stands for your own transport, such as a WebSocket. WebRTC does not define one.

```ts
import { AudioSession, MediaDevices, PeerConnection, type VideoTrack } from '@scriptechn/react-native-nitro-webrtc'

// Ask first. getUserMedia() never shows the permission prompt by itself.
await MediaDevices.requestPermissions(true, true)

const { audioTrack, videoTrack } = await MediaDevices.getUserMedia({
  enableAudio: true,
  enableVideo: true,
  video: { facing: 'front', width: 1280, height: 720, fps: 30 },
})

await AudioSession.configure({ mode: 'video-chat', defaultToSpeaker: true, allowBluetooth: true })
await AudioSession.setActive(true)

const pc = new PeerConnection({
  iceServers: [{ urls: ['stun:stun.l.google.com:19302'] }],
})

if (audioTrack) pc.addTrack(audioTrack, ['call'])
if (videoTrack) pc.addTrack(videoTrack, ['call'])

pc.addOnIceCandidateListener((candidate) => {
  // `undefined` means gathering has finished.
  if (candidate) signaling.send({ type: 'candidate', candidate })
})

pc.addOnTrackListener((event) => {
  if (event.track.kind === 'video') showRemoteVideo(event.track as VideoTrack)
})

const offer = await pc.createOffer()
await pc.setLocalDescription(offer)
signaling.send({ type: 'offer', description: offer })

// When the answer and the remote candidates arrive:
//   await pc.setRemoteDescription(answer)
//   await pc.addIceCandidate(candidate)
```

Clean up when the call ends. Native capture and connections live until you close them:

```ts
pc.close()
audioTrack?.stop()
videoTrack?.stop()
await AudioSession.setActive(false)
```

### DataChannels

```ts
const channel = pc.createDataChannel('chat', { ordered: true })

channel.addOnStateChangeListener((state) => {
  if (state === 'open') channel.sendText('hello')
})
channel.addOnTextMessageListener((text) => console.log(text))
channel.addOnBinaryMessageListener((data: ArrayBuffer) => console.log(data.byteLength))

channel.sendBinary(new Uint8Array([1, 2, 3]).buffer)
```

### React hooks

```tsx
import { useUserMedia, usePeerConnectionState } from '@scriptechn/react-native-nitro-webrtc/hooks'

const media = useUserMedia({ constraints: { enableAudio: true, enableVideo: true } })
const { connectionState, remoteTracks } = usePeerConnectionState(pc)
```

`useUserMedia` requests permissions itself and stops its tracks when the component unmounts.

## API summary

| Export | What it is |
| --- | --- |
| `PeerConnection` | `createOffer`, `createAnswer`, `setLocalDescription`, `setRemoteDescription`, `addIceCandidate`, `setConfiguration`, `restartIce`, `getStats`, `addTrack`, `removeTrack`, `addTransceiver`, `getSenders`, `getReceivers`, `getTransceivers`, `createDataChannel`, `close`, and `addOn…Listener` methods for ICE candidates, tracks, data channels, negotiation, and each state. Unified Plan only. |
| `MediaDevices` | Static `enumerateDevices`, `checkPermissions`, `requestPermissions(camera, microphone)`, `getUserMedia(constraints)`, and `getVideoTrack(trackId)` for tracks created natively, such as a screen capture. |
| `VideoTrack` | `getSettings`, `switchCamera`, `setZoom`, `setTorch`, `applyConstraints`, `isLocal`, plus everything on `MediaStreamTrack`. |
| `AudioTrack` | `volume` and `addOnAudioLevelListener(intervalMs, listener)`, plus everything on `MediaStreamTrack`. |
| `MediaStreamTrack` | `id`, `kind`, `label`, `muted`, `readyState`, settable `enabled`, `stop`, `addOnEndedListener`, `addOnMuteChangeListener`. |
| `DataChannel` | `sendText`, `sendBinary`, `bufferedAmount`, `bufferedAmountLowThreshold`, `readyState`, `close`, and listeners for text, binary, state and buffered-amount-low. |
| `RtpSender` / `RtpReceiver` | `replaceTrack`, `getParameters`, `setParameters`, `getStats`, and the native frame encryption and frame transform hooks used by plugins. |
| `RtpTransceiver` | `mid`, `direction`, `currentDirection`, `setCodecPreferences`, `stop`, and static `getSenderCapabilities`, `getReceiverCapabilities`, `getCapabilities`. |
| `AudioSession` | Static `configure`, `setActive`, `getAvailableRoutes`, `selectRoute`, `selectRouteById`, `addOnRouteChangeListener`. For audio plugins, static `isNativeAudioProcessingSupported()` and `setNativeAudioBridge(handle)`. |
| `WebRTCDebug` | Static `getStats()`: engine milestone, which native hooks the engine has (`supportsNativeFrameEncryption`, `supportsNativeAudioProcessing`), and live counts of peer connections, tracks, data channels and video views. |
| `createSimulcastEncodings(preset)` | Send encodings for `'low-bandwidth'`, `'hd'` (default), `'fhd'` or `'svc-l3t3'`. |
| `prioritizeCodecs(capabilities, mimeTypes)` | Reorders codec capabilities for `setCodecPreferences`. |
| `@scriptechn/react-native-nitro-webrtc/hooks` | `useUserMedia`, `usePeerConnectionState`, `useConnectionStats`, `useAudioLevel`, `useAudioRoute`. |

Every `addOn…Listener` method returns a subscription with `remove()`.

### Configuration

```ts
const pc = new PeerConnection({
  iceServers: [
    { urls: ['stun:stun.example.com:3478'] },
    { urls: ['turn:turn.example.com:3478'], username: 'user', credential: 'secret' },
  ],
  iceTransportPolicy: 'all', // or 'relay' to force TURN
  bundlePolicy: 'max-bundle',
  continualGatheringPolicy: 'gather-continually',
})
```

`requireFrameEncryption: true` is for end-to-end encrypted calls with a frame-cryptor plugin built on `NitroWebRTCSPI` (`NWC1`). Set it on both peers and attach cryptors to every sender and receiver before media flows.

## Behavior worth knowing

- **Early events are kept.** ICE candidates, track events, incoming data channels and channel messages that arrive before you attach a listener are buffered and delivered, in order, to the first listener.
- **Promises resolve off the UI thread.** `createOffer`, `setLocalDescription` and the other negotiation calls run on the signaling thread and resolve when it is done.
- **One wrapper per native object.** While a native track, sender or channel is alive you get the same JavaScript object for it every time, so `===` comparisons work.
- **Senders keep capture alive.** A `PeerConnection` holds its active senders and their tracks, so sending continues even if your code drops its own references.
- **Errors say what happened.** `getUserMedia()` rejects with messages prefixed `PERMISSION_DENIED:` or `HARDWARE_UNAVAILABLE:`.

## Platform notes and limits

- **iOS Simulator.** There is no camera, so `getUserMedia()` returns a live video track that carries no frames. Use a device for video.
- **Audio levels.** `addOnAudioLevelListener` reports real levels for local and remote tracks on both platforms once the track is part of a `PeerConnection`. Before that, Android reports the local microphone and iOS reports `0`. Levels are read from the engine's statistics about twelve times a second, and only while a listener is registered.
- **Audio processing hooks.** `AudioSession.setNativeAudioBridge(handle)` attaches a native audio plugin, such as [`@scriptechn/react-native-nitro-webrtc-noise-suppression`](https://www.npmjs.com/package/@scriptechn/react-native-nitro-webrtc-noise-suppression), after echo cancellation. The pinned `159.8154.2` engine ships with these hooks enabled (`isNativeAudioProcessingSupported()` returns `true`). Passing `0n` detaches.
- **The camera keeps running in multitasking on iOS.** Where the system supports it, capture continues in Split View, Slide Over and Picture-in-Picture instead of being interrupted.
- **Android camera zoom and torch.** `setZoom()` above `1.0` is rejected on Android, and `setTorch()` fails while WebRTC's capture session holds the camera.
- **CallKit and Telecom.** Pass `manualAudioSession: true` to `AudioSession.configure()` when the system owns the audio session. A native CallKit plugin can then hand the activated session to the engine directly through `NitroWebRTCSPI`.
- **Background audio on iOS.** Add `audio` (and `voip` if you use it) to `UIBackgroundModes` to keep a call alive in the background.
- **Android R8.** Keep rules for the engine ship with the package and are merged automatically.

## Extending it

Native plugins attach to the core through `NitroWebRTCSPI`, a small C ABI with Swift and Kotlin facades: video sinks, pre-encode frame processors, external video sources, frame cryptors, encoded frame transformers and audio processing bridges. It also lets native code list and toggle live tracks, count open connections, and hand the system audio session to the engine, which is what a CallKit, Telecom or Picture-in-Picture plugin needs. See [Native plugins and CallKit](https://github.com/scriptechn/react-native-nitro-webrtc#native-plugins-and-callkit-nitrowebrtcspi) and [ARCHITECTURE.md](https://github.com/scriptechn/react-native-nitro-webrtc/blob/main/ARCHITECTURE.md). On iOS, plugins depend on the `NitroWebRTC` CocoaPod (`s.dependency "NitroWebRTC"`) and `import NitroWebRTC`. On Android, they use the Kotlin facade and link the shared `libNitroWebRTCSPI.so` through Prefab.

## Related packages

| Package | What it adds |
| --- | --- |
| [`@scriptechn/react-native-nitro-webrtc-view`](https://www.npmjs.com/package/@scriptechn/react-native-nitro-webrtc-view) | `<RTCVideoView />` and snapshots |
| [`@scriptechn/react-native-nitro-webrtc-web-compat`](https://www.npmjs.com/package/@scriptechn/react-native-nitro-webrtc-web-compat) | Browser-shaped `RTCPeerConnection` API for web SDKs |
| [`@scriptechn/react-native-nitro-webrtc-noise-suppression`](https://www.npmjs.com/package/@scriptechn/react-native-nitro-webrtc-noise-suppression) | Neural noise suppression on the microphone (experimental) |

## Learn more

- [Repository README](https://github.com/scriptechn/react-native-nitro-webrtc#readme): installation, mediasoup-client, noise suppression and CallKit
- [Architecture](https://github.com/scriptechn/react-native-nitro-webrtc/blob/main/ARCHITECTURE.md)
- [Engine](https://github.com/scriptechn/react-native-nitro-webrtc/blob/main/engine/README.md): where the Chromium binary comes from
- [Changelog](https://github.com/scriptechn/react-native-nitro-webrtc/blob/main/packages/react-native-nitro-webrtc/CHANGELOG.md)

## License

MIT
