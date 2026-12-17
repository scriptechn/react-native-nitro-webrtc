import { NitroModules, type Int64 } from 'react-native-nitro-modules'
import type { AudioSession as AudioSessionSpec } from './specs/AudioSession.nitro.js'
import type { MediaDevices as MediaDevicesSpec } from './specs/MediaDevices.nitro.js'
import type { PeerConnection as PeerConnectionSpec } from './specs/PeerConnection.nitro.js'
import type { RtpTransceiver as RtpTransceiverSpec } from './specs/RtpTransceiver.nitro.js'
import type { VideoTrack } from './specs/VideoTrack.nitro.js'
import type { WebRTCDebug as WebRTCDebugSpec } from './specs/WebRTCDebug.nitro.js'
import type { WebRTCFactory as WebRTCFactorySpec } from './specs/WebRTCFactory.nitro.js'
import type {
  AudioRoute,
  AudioRouteKind,
  AudioSessionConfig,
} from './specs/types/AudioSessionTypes.js'
import type { WebRTCDebugStats } from './specs/types/DebugTypes.js'
import type { ListenerSubscription } from './specs/types/ListenerSubscription.js'
import type {
  MediaDeviceInfo,
  MediaKind,
  MediaPermissions,
  UserMediaConstraints,
} from './specs/types/MediaTypes.js'
import type { RTCConfiguration } from './specs/types/RTCConfiguration.js'
import type { RtpCodecCapability } from './specs/types/RtpTypes.js'
import type { UserMediaResult } from './specs/types/UserMediaResult.js'

let audioSessionInstance: AudioSessionSpec | undefined
let mediaDevicesInstance: MediaDevicesSpec | undefined
let webRTCDebugInstance: WebRTCDebugSpec | undefined
let webRTCFactoryInstance: WebRTCFactorySpec | undefined

function getAudioSession(): AudioSessionSpec {
  if (audioSessionInstance === undefined) {
    audioSessionInstance = NitroModules.createHybridObject<AudioSessionSpec>('AudioSession')
  }
  return audioSessionInstance
}

function getMediaDevices(): MediaDevicesSpec {
  if (mediaDevicesInstance === undefined) {
    mediaDevicesInstance = NitroModules.createHybridObject<MediaDevicesSpec>('MediaDevices')
  }
  return mediaDevicesInstance
}

function getWebRTCDebug(): WebRTCDebugSpec {
  if (webRTCDebugInstance === undefined) {
    webRTCDebugInstance = NitroModules.createHybridObject<WebRTCDebugSpec>('WebRTCDebug')
  }
  return webRTCDebugInstance
}

function getWebRTCFactory(): WebRTCFactorySpec {
  if (webRTCFactoryInstance === undefined) {
    webRTCFactoryInstance = NitroModules.createHybridObject<WebRTCFactorySpec>('WebRTCFactory')
  }
  return webRTCFactoryInstance
}

export type AudioSession = AudioSessionSpec

/**
 * Cross-platform audio session and output route controller (Speaker, Earpiece, Bluetooth/AirPods, Wired).
 */
export const AudioSession = {
  configure(config: AudioSessionConfig): Promise<void> {
    return getAudioSession().configure(config)
  },
  setActive(active: boolean): Promise<void> {
    return getAudioSession().setActive(active)
  },
  getAvailableRoutes(): AudioRoute[] {
    return getAudioSession().getAvailableRoutes()
  },
  selectRoute(kind: AudioRouteKind): Promise<void> {
    return getAudioSession().selectRoute(kind)
  },
  selectRouteById(routeId: string): Promise<void> {
    return getAudioSession().selectRouteById(routeId)
  },
  addOnRouteChangeListener(listener: (routes: AudioRoute[]) => void): ListenerSubscription {
    return getAudioSession().addOnRouteChangeListener(listener)
  },
  isNativeAudioProcessingSupported(): boolean {
    return getAudioSession().isNativeAudioProcessingSupported()
  },
  setNativeAudioBridge(handle: Int64): void {
    getAudioSession().setNativeAudioBridge(handle)
  },
}

export type MediaDevices = MediaDevicesSpec

/** Entry point for camera/microphone enumeration, permissions, and media capture. */
export const MediaDevices = {
  enumerateDevices(): Promise<MediaDeviceInfo[]> {
    return getMediaDevices().enumerateDevices()
  },
  checkPermissions(): Promise<MediaPermissions> {
    return getMediaDevices().checkPermissions()
  },
  requestPermissions(camera: boolean, microphone: boolean): Promise<MediaPermissions> {
    return getMediaDevices().requestPermissions(camera, microphone)
  },
  getUserMedia(constraints: UserMediaConstraints): Promise<UserMediaResult> {
    return getMediaDevices().getUserMedia(constraints)
  },
  getVideoTrack(trackId: string): VideoTrack | undefined {
    return getMediaDevices().getVideoTrack(trackId)
  },
}

export type WebRTCDebug = WebRTCDebugSpec

/** Diagnostics & live resource-leak counter for active WebRTC native objects. */
export const WebRTCDebug = {
  getStats(): WebRTCDebugStats {
    return getWebRTCDebug().getStats()
  },
}

export type RtpTransceiver = RtpTransceiverSpec

/** Static codec capability helpers matching the W3C / Nitro v1 `RtpTransceiver` API surface. */
export const RtpTransceiver = {
  getSenderCapabilities(kind: MediaKind): RtpCodecCapability[] {
    return getWebRTCFactory().getSenderCapabilities(kind)
  },
  getReceiverCapabilities(kind: MediaKind): RtpCodecCapability[] {
    return getWebRTCFactory().getReceiverCapabilities(kind)
  },
  getCapabilities(kind: MediaKind): RtpCodecCapability[] {
    return getWebRTCFactory().getCapabilities(kind)
  },
}

/** Creates a new native Unified Plan {@link PeerConnection} HybridObject. */
export function createPeerConnection(configuration: RTCConfiguration = {}): PeerConnectionSpec {
  return getWebRTCFactory().createPeerConnection(configuration)
}

export interface PeerConnectionConstructor {
  new (configuration?: RTCConfiguration): PeerConnectionSpec
}

function PeerConnectionCtor(configuration: RTCConfiguration = {}): PeerConnectionSpec {
  return createPeerConnection(configuration)
}

export type PeerConnection = PeerConnectionSpec

/**
 * Constructible Unified Plan WebRTC peer connection backed directly by upstream Chromium libwebrtc.
 * Calling `new PeerConnection(config)` returns the underlying native Nitro HybridObject directly.
 */
export const PeerConnection: PeerConnectionConstructor =
  PeerConnectionCtor as unknown as PeerConnectionConstructor
