import { registerWebRTCGlobals } from './globals.js'

/**
 * `mediasoup-client` handlers that work on top of this shim.
 *
 * - `'Chrome111'` (recommended): the engine is Chromium WebRTC M159, i.e. the same libwebrtc as
 *   desktop Chrome 111+. This handler negotiates the Dependency Descriptor RTP header extension
 *   (it probes with `scalabilityMode: 'L3T3'`), sends `scalabilityMode` per encoding for simulcast
 *   (`L1T3`) and for true SVC (`L3T3` / `L3T3_KEY` with VP9 or AV1), and reads `transceiver.mid`
 *   right after `setLocalDescription()`.
 * - `'ReactNative106'`: what `mediasoup-client` auto-detects on React Native
 *   (`navigator.product === 'ReactNative'`). It also works with this shim (it calls
 *   `MediaStream.release(false)`, which is supported), but it targets `react-native-webrtc`'s older
 *   libwebrtc: no Dependency Descriptor, and VP9 SVC falls back to legacy multi-SSRC simulcast.
 */
export type MediasoupHandlerName = 'Chrome111' | 'ReactNative106'

/** The handler to use with `@scriptechn/react-native-nitro-webrtc`. */
export const MEDIASOUP_RECOMMENDED_HANDLER: MediasoupHandlerName = 'Chrome111'

/** Options for {@link createMediasoupHandlerConfig}. */
export interface MediasoupHandlerConfigOptions {
  /** Handler to force. Defaults to {@link MEDIASOUP_RECOMMENDED_HANDLER} (`'Chrome111'`). */
  handlerName?: MediasoupHandlerName
  /**
   * Call {@link registerWebRTCGlobals} first, so `RTCPeerConnection`, `MediaStream`, ... exist on
   * `globalThis` (mediasoup-client handlers construct them through globals). Defaults to `true`.
   */
  registerGlobals?: boolean
}

/** Structurally compatible with mediasoup-client's `DeviceOptions` (`new Device(options)` / `Device.factory(options)`). */
export interface MediasoupHandlerConfig {
  handlerName: MediasoupHandlerName
}

/**
 * Returns `mediasoup-client` `Device` options for this WebRTC engine and registers the W3C globals.
 *
 * ```ts
 * import { Device } from 'mediasoup-client'
 * import { createMediasoupHandlerConfig } from '@scriptechn/react-native-nitro-webrtc-web-compat'
 *
 * const device = new Device(createMediasoupHandlerConfig()) // handlerName: 'Chrome111'
 * await device.load({ routerRtpCapabilities })
 *
 * // SVC with the Dependency Descriptor (VP9 or AV1):
 * await sendTransport.produce({ track, encodings: [{ scalabilityMode: 'L3T3_KEY' }] })
 * // Simulcast (Chrome111 sends L1T3 per layer):
 * await sendTransport.produce({ track, encodings: [{ rid: 'q', scaleResolutionDownBy: 4 }, { rid: 'h', scaleResolutionDownBy: 2 }, { rid: 'f' }] })
 * ```
 *
 * Auto-detection (`new Device()` with no options) also works once globals are registered; it picks
 * `ReactNative106`.
 */
export function createMediasoupHandlerConfig(
  options: MediasoupHandlerConfigOptions = {}
): MediasoupHandlerConfig {
  if (options.registerGlobals ?? true) {
    registerWebRTCGlobals({ overwrite: false })
  }
  return { handlerName: options.handlerName ?? MEDIASOUP_RECOMMENDED_HANDLER }
}
