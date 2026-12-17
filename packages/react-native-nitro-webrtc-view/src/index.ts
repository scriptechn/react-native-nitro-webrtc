import type { HybridRef } from 'react-native-nitro-modules'
import type {
  NativeRTCVideoViewMethods,
  NativeRTCVideoViewProps,
} from './specs/NativeRTCVideoView.nitro.js'

export {
  NATIVE_RTC_VIDEO_VIEW_CONFIG,
  NativeRTCVideoViewComponent,
} from './NativeRTCVideoViewHost.js'
export type {
  NativeRTCVideoView,
  NativeRTCVideoViewMethods,
  NativeRTCVideoViewProps,
} from './specs/NativeRTCVideoView.nitro.js'
export type NativeRTCVideoViewRef = HybridRef<
  NativeRTCVideoViewProps,
  NativeRTCVideoViewMethods
>
export {
  RTCVideoView,
  type RTCVideoViewProps,
  type RTCVideoViewRef,
  type VideoTrackLike,
} from './RTCVideoView.js'
export type {
  AndroidRenderMode,
  VideoDimensions,
  VideoFit,
} from './specs/types/VideoViewTypes.js'
