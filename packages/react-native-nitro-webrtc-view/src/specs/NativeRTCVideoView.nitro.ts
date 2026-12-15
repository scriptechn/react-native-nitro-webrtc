import { Android, iOS, type HybridView } from 'react-native-nitro-modules'
import type { AndroidRenderMode, VideoDimensions, VideoFit } from './types/VideoViewTypes'

export * from '#nitro/NativeRTCVideoView'

/**
 * Native Fabric video renderer backed by:
 * - iOS: `AVSampleBufferDisplayLayer` (direct hardware compositor scanout)
 * - Android: shared singleton `EglBase` with selectable `TextureView` or `SurfaceView`
 *
 * Props are applied in one batch per React commit. Prefer the `<RTCVideoView />` wrapper,
 * which maps a live `VideoTrack` HybridObject to {@link NativeRTCVideoView.trackId}.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridNativeRTCVideoView' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridNativeRTCVideoView' } })
export declare class NativeRTCVideoView extends HybridView {
  /** Id of a live local or remote `VideoTrack`. `undefined` detaches the video sink. */
  trackId?: string
  /** Horizontally mirrors the video frame (typically `true` for front camera previews). */
  mirror: boolean
  /** How the video scales inside its layout box. */
  objectFit: VideoFit
  /** Android rendering surface. Ignored on iOS. */
  androidRenderMode: AndroidRenderMode

  /** Fired once when the first decoded video frame paints. */
  onFirstFrameRendered?: () => void
  /** Fired whenever the decoded video dimensions or rotation change. */
  onVideoSizeChanged?: (dimensions: VideoDimensions) => void

  /** Captures the current rendered video frame to a temporary PNG file and returns its file path. */
  captureFrameToFile(): Promise<string>
}
