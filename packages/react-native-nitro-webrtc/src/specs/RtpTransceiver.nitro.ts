import type { HybridObject } from 'react-native-nitro-modules'
import type { RtpReceiver } from './RtpReceiver.nitro'
import type { RtpSender } from './RtpSender.nitro'
import type { MediaKind } from './types/MediaTypes'
import type { RtpCodecCapability, TransceiverDirection } from './types/RtpTypes'

/** Unified Plan RTP transceiver pairing an outbound sender with an inbound receiver. */
export interface RtpTransceiver extends HybridObject<{ ios: 'swift'; android: 'kotlin' }> {
  readonly mid?: string
  readonly mediaType: MediaKind
  direction: TransceiverDirection
  readonly currentDirection?: TransceiverDirection
  readonly sender: RtpSender
  readonly receiver: RtpReceiver

  /** Overrides the negotiated codec order for this transceiver (e.g., prioritize AV1 / H.265 / H.264 / VP9). */
  setCodecPreferences(codecs: RtpCodecCapability[]): void

  stop(): void
}
