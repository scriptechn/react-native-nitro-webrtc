import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, type Ref } from 'react'
import type { ViewProps } from 'react-native'
import { NativeRTCVideoViewComponent, wrapNitroCallback } from './NativeRTCVideoViewHost.js'
import type { NativeRTCVideoView } from './specs/NativeRTCVideoView.nitro.js'
import type { AndroidRenderMode, VideoDimensions, VideoFit } from './specs/types/VideoViewTypes.js'

/** Structural match for `VideoTrack` from `@scriptechn/react-native-nitro-webrtc` (or any object with an `id`). */
export interface VideoTrackLike {
  readonly id: string
}

/** Imperative handle exposed through `<RTCVideoView ref={...} />`. */
export interface RTCVideoViewRef {
  /** Captures the current rendered video frame to a temporary PNG file and resolves with its absolute path. */
  captureFrameToFile(): Promise<string>
  /** The underlying native `NativeRTCVideoView` HybridObject, or `null` before mount / after unmount. */
  readonly hybridView: NativeRTCVideoView | null
}

/** Props for {@link RTCVideoView}. Accepts every React Native `ViewProps` (`style`, `testID`, accessibility, ...). */
export interface RTCVideoViewProps extends ViewProps {
  ref?: Ref<RTCVideoViewRef>
  /** Live local or remote `VideoTrack` HybridObject. Takes precedence over {@link trackId}. */
  track?: VideoTrackLike | null
  /** Id of a live `VideoTrack`, for callers that only keep ids (for example from a store). */
  trackId?: string | null
  /** Horizontally mirrors the video frame (typically `true` for front camera previews). Defaults to `false`. */
  mirror?: boolean
  /** How video scales inside its layout box. Defaults to `'cover'`. */
  objectFit?: VideoFit
  /**
   * Android rendering surface:
   * - `'texture'` (default): a `TextureView`, which honours transforms, opacity, rounded corners and scrolling.
   * - `'surface'`: a `SurfaceView` hardware overlay for the lowest end-to-end latency.
   *
   * Ignored on iOS, which always renders through `AVSampleBufferDisplayLayer`.
   */
  androidRenderMode?: AndroidRenderMode
  /** Fired once when the first decoded video frame paints (use it to hide a placeholder). */
  onFirstFrameRendered?: () => void
  /** Fired whenever the decoded video dimensions or rotation change. */
  onVideoSizeChanged?: (dimensions: VideoDimensions) => void
}

const NOT_MOUNTED_ERROR = 'RTCVideoView is not mounted.'

/**
 * Hardware-accelerated WebRTC video view (Fabric), backed by:
 * - iOS: `AVSampleBufferDisplayLayer` (direct compositor scanout, no Metal/GL copy)
 * - Android: the engine's shared `EglBase` with a selectable `TextureView` / `SurfaceView`
 *
 * Frames never cross into JavaScript: the native view attaches a video sink to the track by id.
 *
 * ```tsx
 * <RTCVideoView track={remoteVideoTrack} objectFit="cover" style={{ flex: 1 }} />
 * <RTCVideoView track={localVideoTrack} mirror style={{ width: 120, height: 160 }} />
 * ```
 */
export function RTCVideoView({
  ref,
  track,
  trackId,
  mirror = false,
  objectFit = 'cover',
  androidRenderMode = 'texture',
  onFirstFrameRendered,
  onVideoSizeChanged,
  ...viewProps
}: RTCVideoViewProps) {
  const hybridViewRef = useRef<NativeRTCVideoView | null>(null)

  // Native callback props are compared by identity. Route the latest handlers through refs and
  // memoize Nitro's `callback(...)` wrappers so inline arrow functions on render never trigger
  // redundant native prop updates on every commit.
  const firstFrameHandler = useRef(onFirstFrameRendered)
  const videoSizeHandler = useRef(onVideoSizeChanged)
  firstFrameHandler.current = onFirstFrameRendered
  videoSizeHandler.current = onVideoSizeChanged

  const handleFirstFrame = useCallback(() => {
    firstFrameHandler.current?.()
  }, [])
  const handleVideoSize = useCallback((dimensions: VideoDimensions) => {
    videoSizeHandler.current?.(dimensions)
  }, [])

  const hybridRef = useCallback((view: NativeRTCVideoView) => {
    hybridViewRef.current = view
  }, [])

  const wrappedHybridRef = useMemo(() => wrapNitroCallback(hybridRef), [hybridRef])
  const wrappedFirstFrame = useMemo(() => wrapNitroCallback(handleFirstFrame), [handleFirstFrame])
  const wrappedVideoSize = useMemo(() => wrapNitroCallback(handleVideoSize), [handleVideoSize])

  useEffect(() => {
    return () => {
      // Fabric's onDropView detaches the native video sink; only drop our JS handle here.
      hybridViewRef.current = null
    }
  }, [])

  useImperativeHandle(
    ref,
    (): RTCVideoViewRef => ({
      captureFrameToFile() {
        const view = hybridViewRef.current
        if (view == null) {
          return Promise.reject(new Error(NOT_MOUNTED_ERROR))
        }
        return view.captureFrameToFile()
      },
      get hybridView() {
        return hybridViewRef.current
      },
    }),
    []
  )

  const resolvedTrackId = track != null ? track.id : (trackId ?? undefined)

  return (
    <NativeRTCVideoViewComponent
      {...viewProps}
      trackId={resolvedTrackId === '' ? undefined : resolvedTrackId}
      mirror={mirror}
      objectFit={objectFit}
      androidRenderMode={androidRenderMode}
      onFirstFrameRendered={onFirstFrameRendered != null ? wrappedFirstFrame : undefined}
      onVideoSizeChanged={onVideoSizeChanged != null ? wrappedVideoSize : undefined}
      hybridRef={wrappedHybridRef}
    />
  )
}
