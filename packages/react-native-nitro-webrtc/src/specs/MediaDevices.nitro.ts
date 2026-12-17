import type { HybridObject } from 'react-native-nitro-modules'
import type {
  MediaDeviceInfo,
  MediaPermissions,
  UserMediaConstraints,
} from './types/MediaTypes'
import type { UserMediaResult } from './types/UserMediaResult'
import type { VideoTrack } from './VideoTrack.nitro'

/** Entry point for camera/microphone enumeration, permissions, and media capture. */
export interface MediaDevices extends HybridObject<{ ios: 'swift'; android: 'kotlin' }> {
  enumerateDevices(): Promise<MediaDeviceInfo[]>
  checkPermissions(): Promise<MediaPermissions>
  requestPermissions(camera: boolean, microphone: boolean): Promise<MediaPermissions>
  getUserMedia(constraints: UserMediaConstraints): Promise<UserMediaResult>

  /**
   * Adopts a natively registered `RTCVideoTrack` (for example from `@scriptechn/react-native-nitro-webrtc-screen`
   * `ScreenCapture.startCapture()`) into a first-class `VideoTrack` usable in
   * `PeerConnection.addTrack()`, `RtpSender.replaceTrack()`, and `<RTCVideoView />`.
   */
  getVideoTrack(trackId: string): VideoTrack | undefined
}
