# @scriptechn/react-native-nitro-webrtc-view

## 0.1.1

- **Android: the video plays again after another screen covered it.** The view made a new video surface when it came back, and React Native never gave it a size, so it stayed blank.

## 0.1.0

- **React Native 0.85+ port on stable Nitro Modules `0.37.2`.** Published as `@scriptechn/react-native-nitro-webrtc-view` with compiled ESM JavaScript + `.d.ts` (`dist/`). The view is a Nitro `HybridView` rendered with Fabric via `getHostComponent()`.
- `<RTCVideoView />` takes React Native `ViewProps` (`style`, `testID`, accessibility), `track` or `trackId`, `mirror`, `objectFit`, `androidRenderMode`, `onFirstFrameRendered` and `onVideoSizeChanged`. Its `ref` is an `RTCVideoViewRef` with `captureFrameToFile()` and `hybridView`. Callbacks reach native with a stable identity.
- The Swift and Kotlin hybrid views are thin wrappers around the unchanged `SampleBufferVideoView` (iOS) and `RTCVideoHostView` (Android) renderers. `onDropView()` detaches the video sink and callbacks, `prepareForRecycle()` resets the props, and `dispose()` does the final teardown. The iOS renderer only changed its dispatch queue label.
- NitroUI-only props (`layout`, gesture recognizers, children) are gone. Use React Native layout and wrapper views.
- iOS builds through CocoaPods (`NitroWebRTCView.podspec` depending on `NitroWebRTC`). Android links the core project, with no copy of the SPI.

## Earlier releases, as `nitro-ui-webrtc-view` for NitroUI

### 0.2.0

#### Breaking

- **Picture-in-Picture is removed.** The `enablePiP` prop and the `startPiP()` and `stopPiP()` methods are gone. Delete them from your code. Picture-in-Picture belongs to a call-level plugin built on `NitroWebRTCSPI`, and no such plugin ships yet.

#### Changed

- The view is now only a renderer: `<RTCVideoView />` and `captureFrameToFile()`.
- On iOS the view always stops receiving frames when it leaves the window and starts again when it returns.

### 0.1.1

- Published via tokenless GitHub Actions OIDC Trusted Publishing with SLSA v1 provenance (no runtime or API changes from `0.1.0`).

### 0.1.0

First public release. A native `<RTCVideoView />` for NitroUI that draws `nitro-ui-webrtc` video tracks.

#### Highlights

- **One component.** `<RTCVideoView track={videoTrack} />` with `mirror`, `objectFit` (`cover` or `contain`), `onFirstFrameRendered` and `onVideoSizeChanged`.
- **Picture-in-Picture.** `startPiP()` and `stopPiP()` on the view ref. On iOS, `enablePiP` also floats the video by itself when the app is left mid-call.
- **Snapshots.** `captureFrameToFile()` writes the frame on screen to a PNG and resolves with its path.
- **iOS renderer.** `AVSampleBufferDisplayLayer` fed from a serial render queue that always shows the latest frame, with a zero-copy path for hardware-decoded frames.
- **Android renderer.** `TextureView` (default) or `SurfaceView`, chosen with `androidRenderMode`, drawing on the EGL context shared with the core engine.

#### Platform notes

- On Android, `startPiP()` puts the whole Activity into Picture-in-Picture (API 26+), `stopPiP()` resolves without doing anything, and `enablePiP` has no effect. The Activity must declare `android:supportsPictureInPicture="true"`.
- `captureFrameToFile()` rejects until the view has drawn its first frame.
