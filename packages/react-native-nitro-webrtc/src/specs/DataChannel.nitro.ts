import type { HybridObject } from 'react-native-nitro-modules'
import type { DataChannelState } from './types/DataChannelTypes'
import type { ListenerSubscription } from './types/ListenerSubscription'

/**
 * SCTP WebRTC DataChannel with zero-copy binary `ArrayBuffer` transport (no Base64 encoding),
 * zero-allocation separate text/binary listeners, and automatic pre-listener message buffering.
 */
export interface DataChannel extends HybridObject<{ ios: 'swift'; android: 'kotlin' }> {
  readonly id: number
  readonly label: string
  readonly subprotocol: string
  readonly ordered: boolean
  readonly readyState: DataChannelState
  readonly bufferedAmount: number
  bufferedAmountLowThreshold: number

  /** Sends a UTF-8 text message over the data channel. */
  sendText(text: string): boolean

  /** Sends a binary ArrayBuffer directly over SCTP without Base64 conversion. */
  sendBinary(data: ArrayBuffer): boolean

  addOnTextMessageListener(listener: (text: string) => void): ListenerSubscription
  addOnBinaryMessageListener(listener: (data: ArrayBuffer) => void): ListenerSubscription
  addOnStateChangeListener(listener: (state: DataChannelState) => void): ListenerSubscription
  addOnBufferedAmountLowListener(listener: () => void): ListenerSubscription

  close(): void
}
