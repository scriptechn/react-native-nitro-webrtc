import { MediaStream } from './MediaStream.js'
import { MediaStreamTrack } from './MediaStreamTrack.js'
import { RTCDataChannel } from './RTCDataChannel.js'
import { RTCIceCandidate } from './RTCIceCandidate.js'
import { RTCPeerConnection, RTCSctpTransport } from './RTCPeerConnection.js'
import { RTCRtpReceiver, RTCRtpSender, RTCRtpTransceiver } from './RTCRtpTransceiver.js'
import { RTCSessionDescription } from './RTCSessionDescription.js'
import { mediaDevices } from './mediaDevices.js'

/** Options for {@link registerWebRTCGlobals}. */
export interface RegisterWebRTCGlobalsOptions {
  /**
   * Replace globals that already exist (for example from another WebRTC polyfill).
   * Defaults to `true`, so the last registration wins, matching earlier behaviour.
   */
  overwrite?: boolean
}

/**
 * Registers W3C WebRTC globals (`RTCPeerConnection`, `RTCRtpSender`, `RTCRtpReceiver`,
 * `RTCRtpTransceiver`, `RTCSctpTransport`, `MediaStream`, `navigator.mediaDevices`, ...) on
 * `globalThis`, so browser WebRTC SDKs (`mediasoup-client`, OpenAI Realtime, Gemini Live,
 * Cloudflare Calls, LiveKit JS, PeerJS) run on React Native unchanged.
 *
 * Call it once at startup, before those SDKs create a peer connection. It is idempotent.
 *
 * For `mediasoup-client`, prefer `createMediasoupHandlerConfig()`, which also calls this and
 * selects the `Chrome111` handler (see `./mediasoup`).
 */
export function registerWebRTCGlobals(options: RegisterWebRTCGlobalsOptions = {}): void {
  const overwrite = options.overwrite ?? true
  const g = globalThis as Record<string, unknown>
  const define = (name: string, value: unknown) => {
    if (overwrite || g[name] === undefined) {
      g[name] = value
    }
  }

  define('RTCPeerConnection', RTCPeerConnection)
  define('RTCSessionDescription', RTCSessionDescription)
  define('RTCIceCandidate', RTCIceCandidate)
  define('RTCDataChannel', RTCDataChannel)
  define('RTCRtpSender', RTCRtpSender)
  define('RTCRtpReceiver', RTCRtpReceiver)
  define('RTCRtpTransceiver', RTCRtpTransceiver)
  define('RTCSctpTransport', RTCSctpTransport)
  define('MediaStream', MediaStream)
  define('MediaStreamTrack', MediaStreamTrack)

  const existingNavigator = g.navigator as Record<string, unknown> | undefined
  if (existingNavigator === undefined) {
    g.navigator = { mediaDevices }
  } else if (overwrite || existingNavigator.mediaDevices === undefined) {
    existingNavigator.mediaDevices = mediaDevices
  }
}
