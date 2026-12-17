import type { HybridObject, Int64 } from 'react-native-nitro-modules'
import type {
  AudioRoute,
  AudioRouteKind,
  AudioSessionConfig,
} from './types/AudioSessionTypes'
import type { ListenerSubscription } from './types/ListenerSubscription'

/**
 * Cross-platform audio session and output route controller (Speaker, Earpiece, Bluetooth/AirPods, Wired).
 * Supports `manualAudioSession` for clean integration with CallKit and Android Telecom,
 * plus optional `NitroAudioBridge` (`NWA1`) attachment for post-AEC native audio processing.
 */
export interface AudioSession extends HybridObject<{ ios: 'swift'; android: 'kotlin' }> {
  configure(config: AudioSessionConfig): Promise<void>
  setActive(active: boolean): Promise<void>
  getAvailableRoutes(): AudioRoute[]
  selectRoute(kind: AudioRouteKind): Promise<void>
  selectRouteById(routeId: string): Promise<void>
  addOnRouteChangeListener(
    listener: (routes: AudioRoute[]) => void
  ): ListenerSubscription

  /**
   * Returns `true` when the linked Chromium WebRTC engine exposes ABI-stable
   * `NitroAudioBridge` (`NWA1`) post-AEC capture processing hooks.
   */
  isNativeAudioProcessingSupported(): boolean

  /**
   * Attaches an opaque `NitroAudioBridge` (`NWA1`) token registered via
   * `nitro_webrtc_register_audio_bridge()` to Chromium's audio pipeline.
   * Pass `0n` to detach the active audio bridge.
   */
  setNativeAudioBridge(handle: Int64): void
}
