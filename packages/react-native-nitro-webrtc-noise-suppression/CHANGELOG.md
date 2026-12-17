# @scriptechn/react-native-nitro-webrtc-noise-suppression

## 0.1.0

- **React Native 0.85+ port on stable Nitro Modules `0.37.2`.** Published as `@scriptechn/react-native-nitro-webrtc-noise-suppression` with compiled ESM JavaScript + `.d.ts` (`dist/`) and Nitrogen `0.37.2` specs (`NoiseSuppressor` + `NoiseSuppressorFactory`). The C++20 DeepFilterNet3 processor core is unchanged.
- iOS: production CocoaPods `NitroWebRTCNoiseSuppression.podspec` compiles `cpp/`, links against `NitroWebRTC`'s single SPI registry, and downloads/caches SHA-256 verified `DeepFilterNet.xcframework` (`deepfilternet-0.5.7-dfn3.1`). Overrides `NITRO_DEEPFILTERNET_DISABLE=1`, `NITRO_DEEPFILTERNET_XCFRAMEWORK_PATH`, and `NITRO_SKIP_BINARY_DOWNLOAD=1` are supported.
- Android: Prefab is enabled and DeepFilterNet's `libdf.a` is still downloaded. CMake links the core's shared `libNitroWebRTCSPI.so` through `find_package`, never a second registry, and fails the build if `NitroWebRTCSPIC.c` is compiled in.

## Earlier releases, as `nitro-ui-webrtc-noise-suppression` for NitroUI

### 0.2.0

DeepFilterNet3 neural noise suppression for `nitro-ui-webrtc` calls, running on the microphone signal after echo cancellation and before the encoder — now with multi-rate Bluetooth HFP resampling and physical-device benchmarks.

#### Highlights

- **`NoiseSuppressor`.** One C++20 implementation for iOS and Android, with a live `enabled` switch, `attenuationLimitDb`, `postFilterBeta`, and `getStats()` for processed, bypassed and failed frames and the time spent per frame.
- **Bluetooth HFP multi-rate support (8, 16, 24, 32 and 48 kHz).** 48 kHz runs directly through DeepFilterNet3 with zero resampling overhead; 8, 16, 24, and 32 kHz 10 ms capture frames are automatically resampled in-place to and from 48 kHz with a zero-allocation linear-phase FIR filter (~10–30 µs, ~1 ms latency) and reset cleanly on mid-call route switches.
- **`attachNoiseSuppressor(AudioSession, suppressor)`.** Attaches the suppressor to the engine and returns a `detach()` handle. It can be attached and detached during a call.
- **Prebuilt DeepFilterNet3 binaries auto-linked.** On first build, SwiftPM (iOS) and Gradle (Android) automatically download, SHA-256 verify and link release `deepfilternet-0.5.7-dfn3.1` with the default ~8 MB `DeepFilterNet3_onnx` model embedded.
- **On-device benchmarks (Release, 10 ms 48 kHz frames):** `391 µs/frame` (`25.6×` real-time) on iPhone 15 and `579 µs/frame` (`17.3×` real-time) on Galaxy S24 Ultra.
- **Honest when disabled or unsupported.** With `NITRO_DEEPFILTERNET_DISABLE=1` / `-PnitroDeepFilterNetDisabled=true` or an older engine lacking `NWA1` hooks, the package still builds, `backend` is `UNAVAILABLE`, `isReady` is `false`, and attaching throws.
- **Build tooling for custom models.** `scripts/build-deepfilternet.sh` builds the DeepFilterNet3 library from source for iOS and Android with the `default` or low-latency (`ll`) model embedded.

#### Known limits

- Supports 8, 16, 24, 32, and 48 kHz 10 ms frames (mono or stereo). Other sample rates or frame sizes pass through untouched.
- One audio bridge can be attached through `AudioSession.setNativeAudioBridge()` per app. The suppressor runs at the `DENOISE` stage of the engine's audio chain, so native plugins at other stages, such as screen audio, run alongside it.

### 0.1.1

- Initial npm bootstrap publish of `nitro-ui-webrtc-noise-suppression` and OIDC Trusted Publishing setup.
