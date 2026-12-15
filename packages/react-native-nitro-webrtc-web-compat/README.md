# @scriptechn/react-native-nitro-webrtc-web-compat

The browser WebRTC API (`RTCPeerConnection`, `MediaStream`, `navigator.mediaDevices`) on top of [`@scriptechn/react-native-nitro-webrtc`](https://www.npmjs.com/package/@scriptechn/react-native-nitro-webrtc), so code and SDKs written for the web, such as `mediasoup-client`, run in a React Native app.

[![npm](https://img.shields.io/npm/v/@scriptechn/react-native-nitro-webrtc-web-compat.svg)](https://www.npmjs.com/package/@scriptechn/react-native-nitro-webrtc-web-compat)
![stability: experimental](https://img.shields.io/badge/stability-experimental-f59e0b.svg)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/scriptechn/react-native-nitro-webrtc/blob/main/LICENSE)

> **Stability: Experimental.** It covers the part of the W3C API that calling SDKs use most. It is not a complete browser implementation, and its surface may change in any release. The differences are listed below.

It is plain TypeScript with no native code of its own. Every class wraps a native object from `@scriptechn/react-native-nitro-webrtc` and gives you a way back to it.

## Installation

```bash
bun add @scriptechn/react-native-nitro-webrtc @scriptechn/react-native-nitro-webrtc-web-compat
# for mediasoup:
bun add mediasoup-client
```

| Peer dependency | Version |
| --- | --- |
| `@scriptechn/react-native-nitro-webrtc` | `>=0.1.0 <1.0.0` |
| `mediasoup-client` (optional) | `>=3.7.0`, tested with `3.27.1` |

Camera and microphone permissions are described in the [`@scriptechn/react-native-nitro-webrtc` README](https://www.npmjs.com/package/@scriptechn/react-native-nitro-webrtc).

## Example

Import the classes directly when the code is yours:

```ts
import { MediaDevices, type VideoTrack } from '@scriptechn/react-native-nitro-webrtc'
import { RTCPeerConnection, mediaDevices } from '@scriptechn/react-native-nitro-webrtc-web-compat'

// The compat getUserMedia() does not show the permission prompt. Ask first.
await MediaDevices.requestPermissions(true, true)

const stream = await mediaDevices.getUserMedia({
  audio: true,
  video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
})

const pc = new RTCPeerConnection({
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
})

for (const track of stream.getTracks()) pc.addTrack(track, stream)

pc.onicecandidate = (event) => {
  if (event.candidate) signaling.send({ type: 'candidate', candidate: event.candidate })
}

pc.ontrack = (event) => {
  if (event.track.kind === 'video') {
    // There is no <video srcObject>. Hand the native track to <RTCVideoView />.
    showRemoteVideo(event.track.nativeTrack as VideoTrack)
  }
}

const offer = await pc.createOffer()
await pc.setLocalDescription(offer)
signaling.send({ type: 'offer', sdp: offer.sdp })
```

Register globals when a third-party SDK reaches for `RTCPeerConnection` or `navigator.mediaDevices` by name:

```ts
import { registerWebRTCGlobals } from '@scriptechn/react-native-nitro-webrtc-web-compat/globals'

// Call this once, before the SDK is imported or constructed.
registerWebRTCGlobals()
```

Nothing is installed on `globalThis` until you call it. `registerWebRTCGlobals({ overwrite: false })` keeps globals that already exist, such as another polyfill's.

## mediasoup-client

The engine is Chromium M159, the same libwebrtc as desktop Chrome, so use mediasoup's **`Chrome111`** handler. `createMediasoupHandlerConfig()` registers the globals that mediasoup's handlers construct (keeping existing ones) and returns `{ handlerName: 'Chrome111' }`:

```ts
import { Device } from 'mediasoup-client'
import { createMediasoupHandlerConfig, mediaDevices } from '@scriptechn/react-native-nitro-webrtc-web-compat'

const device = new Device(createMediasoupHandlerConfig())
await device.load({ routerRtpCapabilities })

const sendTransport = device.createSendTransport(transportOptionsFromServer)
// ...wire 'connect' and 'produce' to your signaling...

const stream = await mediaDevices.getUserMedia({ audio: true, video: { width: 1280, height: 720 } })

// SVC with the Dependency Descriptor (VP9 or AV1):
const vp9 = device.rtpCapabilities.codecs?.find((c) => c.mimeType.toLowerCase() === 'video/vp9')
await sendTransport.produce({ track: stream.getVideoTracks()[0], codec: vp9, encodings: [{ scalabilityMode: 'L3T3_KEY' }] })

// Simulcast: Chrome111 assigns rids and sends L1T3 per layer.
await sendTransport.produce({ track: stream.getVideoTracks()[0], encodings: [{ scaleResolutionDownBy: 4 }, { scaleResolutionDownBy: 2 }, {}] })
```

What `Chrome111` gives you on this engine:

- **The Dependency Descriptor** RTP header extension, which `Chrome111` probes for with `scalabilityMode: 'L3T3'`, for SFU layer switching without parsing the codec payload.
- **Simulcast** with `L1T{n}` temporal layers per encoding, and **true SVC** (`L3T3`, `L3T3_KEY`, and so on) with VP9 and AV1.
- **Data producers and consumers** over SCTP. `pc.sctp` reports `maxChannels: 65536` and `maxMessageSize: 262144`.

Auto-detection also works: `new Device()` on React Native picks `ReactNative106`. This shim supports what that handler calls, such as `MediaStream.release()`. That handler targets `react-native-webrtc`'s older libwebrtc, though, so it negotiates no Dependency Descriptor and falls back to legacy multi-SSRC simulcast. Prefer `Chrome111`.

Consumer tracks are this package's `MediaStreamTrack`. Their `id` is the native track id, so `<RTCVideoView track={consumer.track} />` works.

`test/mediasoup.test.ts` runs a real `mediasoup-client` `Device` with `Chrome111` through SDP and transceiver negotiation against mocked native HybridObjects. It covers loading, the Dependency Descriptor, audio, AV1 SVC, VP8 simulcast, data producers, consumers, `ReactNative106` auto-detection and `Device.factory()`.

## API summary

| Export | Notes |
| --- | --- |
| `RTCPeerConnection` | `createOffer`, `createAnswer`, `setLocalDescription` (also with no arguments), `setRemoteDescription`, `addIceCandidate`, `addTrack`, `removeTrack`, `addTransceiver`, `getSenders`, `getReceivers`, `getTransceivers`, `createDataChannel`, `getStats`, `getConfiguration`, `setConfiguration`, `restartIce`, `close`. State getters, `currentLocalDescription` / `pendingLocalDescription` and their remote counterparts, `canTrickleIceCandidates`. |
| `RTCDataChannel` | `send(string \| ArrayBuffer \| ArrayBufferView)`, `close`, `bufferedAmount`, `bufferedAmountLowThreshold`, `onopen`, `onmessage`, `onclosing`, `onclose`, `onerror`, `onbufferedamountlow`. |
| `RTCRtpSender`, `RTCRtpReceiver`, `RTCRtpTransceiver` | `replaceTrack`, `getParameters` / `setParameters` with `maxBitrate`, `getStats`, `getCapabilities`, `setCodecPreferences`, `direction`, `stop`. |
| `MediaStream`, `MediaStreamTrack` | `getTracks`, `getAudioTracks`, `getVideoTracks`, `addTrack`, `removeTrack`, `clone`, `release(releaseTracks?)` (React Native's stream release; stops the tracks only when passed `true`); `enabled`, `stop`, `getSettings`, `applyConstraints`, `onended`, `onmute`, `onunmute`. |
| `mediaDevices` | `getUserMedia(constraints)`, `enumerateDevices()`, `getSupportedConstraints()`. |
| `RTCSessionDescription`, `RTCIceCandidate` | Plain value classes. |
| `registerWebRTCGlobals(options?)` | Installs all of the above, plus `RTCSctpTransport`, on `globalThis` and sets `navigator.mediaDevices`. Pass `{ overwrite: false }` to keep existing globals. |
| `createMediasoupHandlerConfig(options?)`, `MEDIASOUP_RECOMMENDED_HANDLER` | `mediasoup-client` `Device` options for this engine (`{ handlerName: 'Chrome111' }`). Also exported from `@scriptechn/react-native-nitro-webrtc-web-compat/mediasoup`. |
| `RTCSctpTransport` | `pc.sctp`: `maxChannels`, `maxMessageSize` and `state`. |

Every event works through both `on…` properties and `addEventListener` / `removeEventListener`.

### Getting back to the native object

| Wrapper | Native object |
| --- | --- |
| `RTCPeerConnection` | `pc.nativePeerConnection` |
| `RTCDataChannel` | `channel.nativeChannel` |
| `MediaStreamTrack` | `track.nativeTrack` |
| `RTCRtpSender` / `RTCRtpReceiver` | `sender.nativeSender` / `receiver.nativeReceiver` |
| `RTCRtpTransceiver` | `transceiver.nativeTransceiver` |

Use these to render with [`<RTCVideoView />`](https://www.npmjs.com/package/@scriptechn/react-native-nitro-webrtc-view), apply filters, or attach end-to-end encryption. You can also wrap a native connection you already have: `new RTCPeerConnection(undefined, nativePeerConnection)`.

## Differences from a browser

**Rendering and capture**

- There is no `<video>` element and no `srcObject`. Render with `<RTCVideoView track={track.nativeTrack} />`.
- `getUserMedia()` does not show the permission prompt. Call `MediaDevices.requestPermissions()` from `@scriptechn/react-native-nitro-webrtc` first.
- There is no `getDisplayMedia()`. Screen capture comes from a native plugin that creates a track through `NitroWebRTCSPI`, which `MediaDevices.getVideoTrack(trackId)` then returns.
- `enumerateDevices()` returns `deviceId`, `kind`, `label` and `facing`. There is no `groupId`, and `devicechange` is never fired.
- `MediaStreamTrack.clone()` returns a new wrapper around the same native track, so stopping one stops both.
- `MediaStreamTrack.getCapabilities()` returns fixed ranges, `contentHint` is stored but has no effect, and audio `getSettings()` reports the constraints you asked for.

**Peer connection**

- The configuration supports `iceServers`, `iceTransportPolicy`, `bundlePolicy`, `rtcpMuxPolicy` and `iceCandidatePoolSize`. Other fields are ignored.
- `getStats()` resolves with a `Map` of plain objects keyed by stat id, each with `id`, `type` and `timestamp`.
- `onicecandidateerror` exists but is never fired.
- `addIceCandidate()` with `null`, `undefined` or an empty candidate does nothing.
- `RTCRtpSender.getParameters()` returns real encodings, with `codecs` and `headerExtensions` empty and a generated `transactionId`.
- `pc.sctp` reports fixed limits (`maxChannels` 65536, `maxMessageSize` 262144) and a `state` derived from the connection state. It fires no events and has no `transport`.
- Not provided: DTMF, `sender.transport`, insertable streams, `RTCRtpScriptTransform`, `RTCPeerConnection.generateCertificate`.

**DataChannel**

- `binaryType` is always `'arraybuffer'`. There is no `Blob`.
- `send()` throws `InvalidStateError` when the channel is not open.

## Platform notes

- Works the same on iOS and Android, because all native behavior comes from `@scriptechn/react-native-nitro-webrtc`.
- Web SDKs usually also need `fetch` and `WebSocket`. React Native provides both.
- For end-to-end encryption, attach cryptors to `sender.nativeSender` and `receiver.nativeReceiver`.

## Learn more

- [Repository README](https://github.com/scriptechn/react-native-nitro-webrtc#readme)
- [Changelog](https://github.com/scriptechn/react-native-nitro-webrtc/blob/main/packages/react-native-nitro-webrtc-web-compat/CHANGELOG.md)

## License

MIT
