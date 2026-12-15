# @scriptechn/react-native-nitro-webrtc-view

A native Fabric `<RTCVideoView />` for React Native that draws [`@scriptechn/react-native-nitro-webrtc`](https://www.npmjs.com/package/@scriptechn/react-native-nitro-webrtc) video tracks and saves snapshots.

[![npm](https://img.shields.io/npm/v/@scriptechn/react-native-nitro-webrtc-view.svg)](https://www.npmjs.com/package/@scriptechn/react-native-nitro-webrtc-view)
![stability: beta](https://img.shields.io/badge/stability-beta-2563eb.svg)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/scriptechn/react-native-nitro-webrtc/blob/main/LICENSE)

> **Stability: Beta.** The API is settled for the `0.x` line. Breaking changes are still possible in a minor release and will be called out in the changelog.

You hand it a track and it draws that track. Frames go from the decoder to the screen on a native render thread and never pass through JavaScript. It is a Nitro `HybridView`, so it is a regular Fabric component: it takes React Native view props, works in any layout, and is recycled by Fabric.

## Installation

```bash
bun add react-native-nitro-modules @scriptechn/react-native-nitro-webrtc @scriptechn/react-native-nitro-webrtc-view
```

| Peer dependency | Version |
| --- | --- |
| `@scriptechn/react-native-nitro-webrtc` | `>=0.1.0 <1.0.0` |
| `react-native-nitro-modules` | `1.0.0-alpha.nightly.138.g43e09c161101` or newer |
| `react-native` | `>=0.88.0`, New Architecture |
| `react` | `>=19.0.0` |

iOS 16.0 or newer, through React Native's Swift Package Manager integration. Camera and microphone permissions are described in the [core README](https://www.npmjs.com/package/@scriptechn/react-native-nitro-webrtc).

## Example

```tsx
import { useRef } from 'react'
import { View } from 'react-native'
import { useUserMedia } from '@scriptechn/react-native-nitro-webrtc/hooks'
import { RTCVideoView, type RTCVideoViewRef } from '@scriptechn/react-native-nitro-webrtc-view'

export function CameraPreview() {
  const view = useRef<RTCVideoViewRef>(null)
  const { videoTrack } = useUserMedia({
    constraints: { enableVideo: true, video: { facing: 'front' } },
  })

  return (
    <View style={{ flex: 1 }}>
      <RTCVideoView
        ref={view}
        track={videoTrack}
        mirror
        objectFit="cover"
        onFirstFrameRendered={() => console.log('first frame on screen')}
        style={{ flex: 1, borderRadius: 16, overflow: 'hidden' }}
      />
    </View>
  )
}
```

Remote video works the same way. Take the track from the peer connection and pass it in:

```tsx
pc.addOnTrackListener((event) => {
  if (event.track.kind === 'video') setRemoteVideo(event.track as VideoTrack)
})

<RTCVideoView track={remoteVideo} objectFit="contain" style={{ flex: 1 }} />
```

Any object with an `id` works as `track`, including the `MediaStreamTrack` from `@scriptechn/react-native-nitro-webrtc-web-compat`, such as a `mediasoup-client` consumer's `consumer.track`. If you only keep ids, pass `trackId` instead.

### Snapshots

```ts
const pngPath = await view.current?.captureFrameToFile()
```

## API summary

### Props

`RTCVideoView` accepts every React Native `ViewProps` (`style`, `testID`, `pointerEvents`, accessibility props, and so on) plus:

| Prop | Type | Default | What it does |
| --- | --- | --- | --- |
| `track` | `VideoTrackLike \| null` (`{ id: string }`) | none | The local or remote track to draw. `null` or `undefined` clears the view. Takes precedence over `trackId`. |
| `trackId` | `string \| null` | none | The id of a live video track, for callers that only keep ids. |
| `mirror` | `boolean` | `false` | Flips the picture horizontally. Use it for a front camera preview. |
| `objectFit` | `'cover' \| 'contain'` | `'cover'` | Fill and crop, or fit and letterbox. |
| `androidRenderMode` | `'texture' \| 'surface'` | `'texture'` | `texture` takes part in rounded corners, opacity, animations and scroll views. `surface` uses a hardware overlay for the lowest latency. Ignored on iOS. |
| `onFirstFrameRendered` | `() => void` | none | Fires once when the first frame is on screen. Use it to hide a placeholder. |
| `onVideoSizeChanged` | `({ width, height, rotation }) => void` | none | Fires when the decoded size or rotation changes. |
| `ref` | `Ref<RTCVideoViewRef>` | none | Gives you the handle below. |

Callback props can be inline functions. The component forwards stable callbacks to native, so a re-render does not resend them.

### The ref (`RTCVideoViewRef`)

| Member | Returns | What it does |
| --- | --- | --- |
| `captureFrameToFile()` | `Promise<string>` | Writes the frame on screen to a PNG in the app's temporary directory (iOS) or cache directory (Android) and resolves with its path. Rejects until a frame has been drawn, and once the view is unmounted. |
| `hybridView` | `NativeRTCVideoView \| null` | The underlying Nitro HybridObject, or `null` before mount and after unmount. |

### Exports

- Components: `RTCVideoView`, and `NativeRTCVideoViewComponent`, the raw Fabric host component that nitrogen generates.
- `NativeRTCVideoView`, the HybridView spec.
- Types: `RTCVideoViewProps`, `RTCVideoViewRef`, `VideoTrackLike`, `NativeRTCVideoViewProps`, `NativeRTCVideoViewRef`, `VideoFit`, `AndroidRenderMode` and `VideoDimensions`.

## Platform notes and limits

**iOS**

- Drawn with `AVSampleBufferDisplayLayer`. Hardware-decoded frames are shown without a copy, and rotation is a layer transform. Software-decoded frames (VP8, VP9, AV1) are converted once on the render thread.
- If frames arrive faster than the screen can show them, the view keeps only the newest one.
- The view stops receiving frames when it leaves the window and starts again when it returns.

**Android**

- Drawn with a `TextureView` or `SurfaceView` on the EGL context shared with the core engine.

**Both**

- When Fabric drops or recycles a view, its video sink is detached and its callbacks are released. A recycled view starts again from the default props.
- The iOS Simulator has no camera, so a local preview stays empty there.
- Each mounted view is counted in `WebRTCDebug.getStats().activeVideoViews`, which makes a leaked view easy to spot.

## Picture-in-Picture

Picture-in-Picture is not part of this package. It has to outlive a single view: it keeps running when the view unmounts, chooses which track to float, and works with CallKit or Android Telecom. That belongs to a call-level native plugin built on `NitroWebRTCSPI` (see the [repository README](https://github.com/scriptechn/react-native-nitro-webrtc#native-plugins-and-callkit-nitrowebrtcspi)), not to the renderer.

## Learn more

- [Repository README](https://github.com/scriptechn/react-native-nitro-webrtc#readme)
- [Architecture](https://github.com/scriptechn/react-native-nitro-webrtc/blob/main/ARCHITECTURE.md)
- [Changelog](https://github.com/scriptechn/react-native-nitro-webrtc/blob/main/packages/react-native-nitro-webrtc-view/CHANGELOG.md)

## License

MIT
