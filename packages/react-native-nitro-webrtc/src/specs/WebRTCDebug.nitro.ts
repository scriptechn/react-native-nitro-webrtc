import type { HybridObject } from 'react-native-nitro-modules'
import type { WebRTCDebugStats } from './types/DebugTypes'

/** Diagnostics & live resource-leak counter for active WebRTC native objects. */
export interface WebRTCDebug extends HybridObject<{ ios: 'swift'; android: 'kotlin' }> {
  getStats(): WebRTCDebugStats
}
