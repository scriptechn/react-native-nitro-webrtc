export {
  AudioSession,
  MediaDevices,
  PeerConnection,
  RtpTransceiver,
  WebRTCDebug,
  createPeerConnection,
  type PeerConnectionConstructor,
} from './native.js'

export type { AudioTrack } from './specs/AudioTrack.nitro.js'
export type { DataChannel } from './specs/DataChannel.nitro.js'
export type { MediaStreamTrack } from './specs/MediaStreamTrack.nitro.js'
export type { RtpReceiver } from './specs/RtpReceiver.nitro.js'
export type { RtpSender } from './specs/RtpSender.nitro.js'
export type { VideoTrack } from './specs/VideoTrack.nitro.js'

export type {
  AudioRoute,
  AudioRouteKind,
  AudioSessionConfig,
  AudioSessionMode,
} from './specs/types/AudioSessionTypes.js'
export type { DataChannelInit, DataChannelState } from './specs/types/DataChannelTypes.js'
export type { WebRTCDebugStats } from './specs/types/DebugTypes.js'
export type { ListenerSubscription } from './specs/types/ListenerSubscription.js'
export type {
  AudioConstraints,
  AudioLevelInfo,
  CameraFacing,
  MediaDeviceInfo,
  MediaDeviceKind,
  MediaKind,
  MediaPermissions,
  PermissionState,
  TrackReadyState,
  UserMediaConstraints,
  VideoConstraints,
  VideoTrackSettings,
} from './specs/types/MediaTypes.js'
export type {
  AnswerOptions,
  IceCandidate,
  IceConnectionState,
  IceGatheringState,
  OfferOptions,
  PeerConnectionState,
  SdpType,
  SessionDescription,
  SignalingState,
} from './specs/types/PeerConnectionTypes.js'
export type {
  BundlePolicy,
  ContinualGatheringPolicy,
  IceServer,
  IceTransportPolicy,
  RTCConfiguration,
  RtcpMuxPolicy,
} from './specs/types/RTCConfiguration.js'
export {
  createSimulcastEncodings,
  prioritizeCodecs,
  type SimulcastPreset,
} from './simulcast.js'

export type {
  DegradationPreference,
  RTCStatsEntry,
  RTCStatsReport,
  RtpCodecCapability,
  RtpEncodingParameters,
  RtpSendParameters,
  RtpTransceiverInit,
  StatsValue,
  TransceiverDirection,
} from './specs/types/RtpTypes.js'
export type { TrackEvent } from './specs/types/TrackEvent.js'
export type { UserMediaResult } from './specs/types/UserMediaResult.js'
