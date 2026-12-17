import type { HybridObject } from 'react-native-nitro-modules'
import type { ListenerSubscription } from './types/ListenerSubscription'
import type { MediaKind, TrackReadyState } from './types/MediaTypes'

/**
 * Base HybridObject representing a single live or ended media track (audio or video).
 * Subclassed natively by {@link VideoTrack} and {@link AudioTrack}.
 */
export interface MediaStreamTrack extends HybridObject<{ ios: 'swift'; android: 'kotlin' }> {
  readonly id: string
  readonly kind: MediaKind
  readonly label: string
  readonly muted: boolean
  readonly readyState: TrackReadyState
  enabled: boolean

  stop(): void
  addOnEndedListener(listener: () => void): ListenerSubscription
  addOnMuteChangeListener(listener: (muted: boolean) => void): ListenerSubscription
}
