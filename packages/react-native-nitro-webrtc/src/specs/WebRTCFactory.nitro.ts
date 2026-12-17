import type { HybridObject } from 'react-native-nitro-modules'
import type { PeerConnection } from './PeerConnection.nitro'
import type { MediaKind } from './types/MediaTypes'
import type { RTCConfiguration } from './types/RTCConfiguration'
import type { RtpCodecCapability } from './types/RtpTypes'

/**
 * Internal autolinked factory HybridObject for constructing {@link PeerConnection} instances
 * and querying codec capabilities under Nitro Modules 0.37.x.
 */
export interface WebRTCFactory extends HybridObject<{ ios: 'swift'; android: 'kotlin' }> {
  createPeerConnection(configuration: RTCConfiguration): PeerConnection
  getSenderCapabilities(kind: MediaKind): RtpCodecCapability[]
  getReceiverCapabilities(kind: MediaKind): RtpCodecCapability[]
  getCapabilities(kind: MediaKind): RtpCodecCapability[]
}
