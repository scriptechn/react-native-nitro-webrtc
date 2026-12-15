# React Native Nitro WebRTC

Chromium WebRTC M159 for React Native 0.88+, built on [Nitro Modules](https://nitro.margelo.com) v1. Peer connections, capture, DataChannels, audio routing, a Fabric video view, a browser-compatible API for web SDKs such as `mediasoup-client`, and DeepFilterNet3 noise suppression. Media stays native and never passes through JavaScript.

| Package | What it is |
| --- | --- |
| [`@scriptechn/react-native-nitro-webrtc`](packages/react-native-nitro-webrtc) | The engine: `PeerConnection`, `MediaDevices`, tracks, DataChannels, `AudioSession`, and the native `NitroWebRTCSPI` extension point for plugins. |
| [`@scriptechn/react-native-nitro-webrtc-view`](packages/react-native-nitro-webrtc-view) | `<RTCVideoView />`, a Fabric HybridView (`AVSampleBufferDisplayLayer` on iOS, EGL `TextureView`/`SurfaceView` on Android). |
| [`@scriptechn/react-native-nitro-webrtc-web-compat`](packages/react-native-nitro-webrtc-web-compat) | W3C `RTCPeerConnection`, `MediaStream`, `navigator.mediaDevices`, plus `mediasoup-client` setup. Pure TypeScript. |
| [`@scriptechn/react-native-nitro-webrtc-noise-suppression`](packages/react-native-nitro-webrtc-noise-suppression) | DeepFilterNet3 neural noise suppression inside Chromium's capture pipeline, after echo cancellation. |

## Requirements

| | Version |
| --- | --- |
| React Native | `0.88` or newer, New Architecture (Fabric, bridgeless) |
| `react-native-nitro-modules` | `1.0.0-alpha.nightly.138.g43e09c161101` or a newer v1 nightly |
| iOS | 16.0 or newer. React Native's **Swift Package Manager** integration, Xcode with a Swift 6.4 toolchain |
| Android | `minSdk 24`, `compileSdk 36`, NDK `29.0.14206865`, Android Gradle Plugin 9 |

CocoaPods builds are not supported. Each package ships a `Package.swift`. The `.podspec` files are only discovery metadata for the React Native CLI.

## Installation

```bash
bun add react-native-nitro-modules @scriptechn/react-native-nitro-webrtc
# Optional, as needed:
bun add @scriptechn/react-native-nitro-webrtc-view
bun add @scriptechn/react-native-nitro-webrtc-web-compat mediasoup-client
bun add @scriptechn/react-native-nitro-webrtc-noise-suppression
```

**iOS (SwiftPM).** No `pod install`. On the next iOS build, React Native's SwiftPM autolinking finds each package through the `swiftpmConfig` block in its `package.json`. It links the package at `ios/build/generated/autolinking/libs/<Name>`, using the names `NitroWebRTC`, `NitroWebRTCView` and `NitroWebRTCNoiseSuppression`. The binaries are fetched and verified by checksum on the first package resolution:

- Chromium WebRTC `159.8154.2`, as `WebRTC.xcframework`.
- DeepFilterNet3, as `DeepFilterNet.xcframework`.

**Android.** Gradle autolinking handles everything. The engine initializes itself through `androidx.startup`, so you need no code in `MainApplication`. The engine AAR and DeepFilterNet's `libdf.a` are downloaded and SHA-256 verified on the first build, then cached under `<gradle user home>/caches/`.

**Permissions.** iOS `Info.plist`: `NSCameraUsageDescription` and `NSMicrophoneUsageDescription`, plus `UIBackgroundModes` `audio` (and `voip`) for calls in the background. Android: `CAMERA`, `RECORD_AUDIO` and `BLUETOOTH_CONNECT` in your app manifest. `INTERNET`, `ACCESS_NETWORK_STATE` and `MODIFY_AUDIO_SETTINGS` are merged from the library.

### Expo CNG Config Plugins (`expo prebuild`)

Both the core engine and DeepFilterNet3 package ship zero-manual-config Expo config plugins (`app.plugin.js`) that configure iOS permissions/background modes/iOS 16.4 deployment target, Android manifest permissions + `android.buildFeatures.prefab=true` + `minSdkVersion >= 24`, and ProGuard/R8 rules idempotently:

```ts
// app.config.ts
export default {
  expo: {
    plugins: [
      ['@scriptechn/react-native-nitro-webrtc', {
        cameraPermission: 'Allow video consultations to access your camera.',
        microphonePermission: 'Allow video consultations to access your microphone.',
        enableVoipBackgroundMode: false, // set true only when using PushKit VoIP ringing
      }],
      '@scriptechn/react-native-nitro-webrtc-noise-suppression',
    ],
  },
}
```

## Quick start

```tsx
import { AudioSession, MediaDevices, PeerConnection, type VideoTrack } from '@scriptechn/react-native-nitro-webrtc'
import { RTCVideoView } from '@scriptechn/react-native-nitro-webrtc-view'

await MediaDevices.requestPermissions(true, true)
const { audioTrack, videoTrack } = await MediaDevices.getUserMedia({
  enableAudio: true,
  enableVideo: true,
  video: { facing: 'front', width: 1280, height: 720, fps: 30 },
})

await AudioSession.configure({ mode: 'video-chat', defaultToSpeaker: true, allowBluetooth: true })
await AudioSession.setActive(true)

const pc = new PeerConnection({ iceServers: [{ urls: ['stun:stun.l.google.com:19302'] }] })
if (audioTrack) pc.addTrack(audioTrack, ['call'])
if (videoTrack) pc.addTrack(videoTrack, ['call'])
pc.addOnTrackListener((event) => {
  if (event.track.kind === 'video') setRemoteVideo(event.track as VideoTrack)
})

// Any React Native view props (style, testID, accessibility...) work.
<RTCVideoView track={videoTrack} mirror objectFit="cover" style={{ width: 120, height: 160 }} />
<RTCVideoView track={remoteVideo} objectFit="contain" style={{ flex: 1 }} onFirstFrameRendered={hidePlaceholder} />
```

`RTCVideoView` also accepts `trackId`, `androidRenderMode` (`'texture'` or `'surface'`) and `onVideoSizeChanged`. It exposes `captureFrameToFile()` through its `ref`. When Fabric recycles or unmounts a view, its native video sink is detached.

## mediasoup-client

`@scriptechn/react-native-nitro-webrtc-web-compat` gives `mediasoup-client` the browser API it expects. The engine is Chromium M159, the same libwebrtc as desktop Chrome, so use mediasoup's **`Chrome111`** handler. That handler negotiates the **Dependency Descriptor** RTP header extension, sends `scalabilityMode` per simulcast layer (`L1T3`), and supports true **SVC** (`L3T3`, `L3T3_KEY`) with VP9 and AV1.

```ts
import { Device } from 'mediasoup-client'
import { createMediasoupHandlerConfig, mediaDevices } from '@scriptechn/react-native-nitro-webrtc-web-compat'

// Registers the W3C globals (keeping any that already exist) and returns { handlerName: 'Chrome111' }.
const device = new Device(createMediasoupHandlerConfig())
await device.load({ routerRtpCapabilities })

const sendTransport = device.createSendTransport(transportOptionsFromServer)
sendTransport.on('connect', ({ dtlsParameters }, callback, errback) => { /* signal, then callback() */ })
sendTransport.on('produce', ({ kind, rtpParameters }, callback, errback) => { /* signal, then callback({ id }) */ })

const stream = await mediaDevices.getUserMedia({ audio: true, video: { width: 1280, height: 720 } })
await sendTransport.produce({ track: stream.getAudioTracks()[0] })

// SVC: VP9 or AV1 with three spatial and three temporal layers, plus the Dependency Descriptor.
const vp9 = device.rtpCapabilities.codecs?.find((c) => c.mimeType.toLowerCase() === 'video/vp9')
await sendTransport.produce({ track: stream.getVideoTracks()[0], codec: vp9, encodings: [{ scalabilityMode: 'L3T3_KEY' }] })

// Or simulcast: Chrome111 assigns rids and sends L1T3 per layer.
// await sendTransport.produce({ track, encodings: [{ scaleResolutionDownBy: 4 }, { scaleResolutionDownBy: 2 }, {}] })

// Consumers return the shim's MediaStreamTrack. Its `id` is the native track id.
const consumer = await recvTransport.consume(consumerOptionsFromServer)
// <RTCVideoView track={consumer.track} />
```

You can also call `new Device()` with no options. mediasoup-client then auto-detects React Native and picks `ReactNative106`, which works too: the shim implements `MediaStream.release()`, and `RTCPeerConnection.sctp` reports `maxChannels` 65536 and `maxMessageSize` 262144. That handler targets `react-native-webrtc`'s older libwebrtc, though: it has no Dependency Descriptor and uses legacy multi-SSRC simulcast. For other web SDKs (OpenAI Realtime, LiveKit JS, PeerJS), call `registerWebRTCGlobals()` once at startup.

## Noise suppression (DeepFilterNet3)

```ts
import { AudioSession, MediaDevices } from '@scriptechn/react-native-nitro-webrtc'
import { NoiseSuppressor, attachNoiseSuppressor, isNativeNoiseSuppressionSupported } from '@scriptechn/react-native-nitro-webrtc-noise-suppression'

// Keep echo cancellation, and turn off Chromium's own suppressor so speech is not processed twice.
await MediaDevices.getUserMedia({ enableAudio: true, audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true } })

const suppressor = new NoiseSuppressor({ attenuationLimitDb: 24 })
if (isNativeNoiseSuppressionSupported(AudioSession) && suppressor.isReady) {
  const attachment = attachNoiseSuppressor(AudioSession, suppressor)
  suppressor.enabled = false // bypass without detaching
  // When the call ends: detach first, then dispose.
  attachment.detach()
  suppressor.dispose()
}
```

The processor is C++20, shared by iOS and Android. It runs at the engine's `DENOISE` audio stage. 8, 16, 24 and 32 kHz audio (Bluetooth HFP) is resampled to and from 48 kHz. On Android it links the core's **single** `libNitroWebRTCSPI.so` through Prefab, and on iOS the `NitroWebRTCSPI` SwiftPM product. There is never a second SPI registry. You can opt out at build time with `NITRO_DEEPFILTERNET_DISABLE=1` (iOS) or `-PnitroDeepFilterNetDisabled=true` (Android).

## Native plugins and CallKit: `NitroWebRTCSPI`

Native packages extend the engine through `NitroWebRTCSPI`. It is a stable C ABI (`NitroWebRTCSPIC`: the `NWA1` audio bridge, the `NWC1` frame cryptor and the `NWT1` frame transformer registries) with Swift and Kotlin facades. Through it, plugins can:

- attach video sinks and pre-encode frame processors, and create external video sources;
- list, observe and enable or disable live tracks, and count open peer connections;
- attach audio stages;
- take over the native audio session.

This is the integration point for `@scriptechn/meet-react-native-callkit`. In JavaScript, let the system own the audio session:

```ts
await AudioSession.configure({ mode: 'voice-chat', manualAudioSession: true })
```

On iOS, hand CallKit's activated session straight to Chromium's `RTCAudioSession`, synchronously and without a JavaScript round trip:

```swift
import AVFoundation
import CallKit
import NitroWebRTCSPI

final class CallProviderDelegate: NSObject, CXProviderDelegate {
  func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
    NitroWebRTCSPI.shared.notifyAudioSessionDidActivate(audioSession)
  }

  func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
    NitroWebRTCSPI.shared.notifyAudioSessionDidDeactivate(audioSession)
  }

  func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
    NitroWebRTCSPI.shared.setAllLocalAudioEnabled(!action.isMuted)
    action.fulfill()
  }

  func providerDidReset(_ provider: CXProvider) {}
}
```

The plugin's `Package.swift` depends on the core as React Native's autolinking lays it out. Its `package.json` lists `"@scriptechn/react-native-nitro-webrtc"` in `swiftpmConfig.dependencies`:

```swift
dependencies: [.package(name: "NitroWebRTC", path: "../NitroWebRTC")],
// target dependency:
.product(name: "NitroWebRTCSPI", package: "NitroWebRTC")
```

On Android, the Kotlin facade is `com.margelo.nitro.webrtc.spi.NitroWebRTCSPI`. It provides `listAudioTracks()`, `setAllLocalAudioEnabled()`, `setMicrophoneMute()`, `setSpeakerMute()`, `currentActivity` and more, through `implementation project(':scriptechn_react-native-nitro-webrtc')`. C/C++ plugins link the shared registry through Prefab:

```cmake
find_package(scriptechn_react-native-nitro-webrtc REQUIRED CONFIG)
target_link_libraries(my_plugin scriptechn_react-native-nitro-webrtc::NitroWebRTCSPI)
```

Plugins also need `buildFeatures { prefab true }`, and must exclude `**/libNitroWebRTCSPI.so` from their own packaging because the core ships it. Never compile `NitroWebRTCSPIC.c` into a plugin: a second copy is a second, empty registry. [`ARCHITECTURE.md`](ARCHITECTURE.md) has the details.

## Development

```bash
bun install
bun run specs        # nitrogen for every native package (also refreshes the Package.swift nitrogen sections)
bun run typecheck    # each package, then the tests (tsconfig.test.json)
bun run test         # JS tests, including mediasoup-client (Chrome111) against fake native HybridObjects
bun run test:native  # host C/C++ tests for the SPI registry and the noise suppressor (ASan/UBSan)
```

## License

MIT. DeepFilterNet is MIT/Apache-2.0. Include its notice if you ship it.
