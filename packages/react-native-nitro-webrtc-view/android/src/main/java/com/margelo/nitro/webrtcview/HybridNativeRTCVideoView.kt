package com.margelo.nitro.webrtcview

import android.view.View
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.facebook.react.uimanager.ThemedReactContext
import com.margelo.nitro.core.Promise
import com.margelo.nitro.views.RecyclableView
import com.margelo.nitro.webrtc.spi.NitroWebRTCSPI
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Fabric `HybridView` for `<RTCVideoView />`. A thin wrapper: all rendering lives in [RTCVideoHostView]
 * (shared `EglBase`, `TextureView` / `SurfaceView`, video sink attached through `NitroWebRTCSPI`).
 *
 * Lifecycle (React Native Fabric, UI thread):
 * - props arrive in one batch per commit through the generated `HybridNativeRTCVideoViewManager`.
 * - window detach releases the EGL renderer and the video sink ([RTCVideoHostView.onDetachedFromWindow]).
 * - [onDropView] detaches the track and drops JS callbacks, keeping the view reusable.
 * - [prepareForRecycle] resets every prop to its default before Fabric reuses the view.
 * - [dispose] tears everything down for good.
 */
@Keep
@DoNotStrip
class HybridNativeRTCVideoView(
  context: ThemedReactContext,
) : HybridNativeRTCVideoViewSpec(), RecyclableView {
  private val hostView = RTCVideoHostView(context)
  private val disposed = AtomicBoolean(false)

  override val view: View
    get() = hostView

  override var trackId: String? = null
    set(value) {
      if (disposed.get()) return
      if (field == value) return
      field = value
      hostView.setTrackId(value)
    }

  override var mirror: Boolean = false
    set(value) {
      field = value
      hostView.setMirror(value)
    }

  override var objectFit: VideoFit = VideoFit.COVER
    set(value) {
      field = value
      hostView.setVideoFit(value)
    }

  override var androidRenderMode: AndroidRenderMode = AndroidRenderMode.TEXTURE
    set(value) {
      field = value
      hostView.setRenderMode(value)
    }

  override var onFirstFrameRendered: (() -> Unit)? = null
  override var onVideoSizeChanged: ((dimensions: VideoDimensions) -> Unit)? = null

  init {
    hostView.onFirstFrameCallback = {
      onFirstFrameRendered?.invoke()
    }
    hostView.onVideoSizeCallback = { width, height, rotation ->
      onVideoSizeChanged?.invoke(
        VideoDimensions(
          width = width.toDouble(),
          height = height.toDouble(),
          rotation = rotation.toDouble(),
        )
      )
    }
  }

  override val memorySize: Long
    get() = 65536L

  override fun captureFrameToFile(): Promise<String> {
    val promise = Promise<String>()
    try {
      snapshotExecutor.execute {
        try {
          val png = hostView.capturePNGBytes()
            ?: throw IllegalStateException("No video frame has been rendered yet.")
          val outFile = File(NitroWebRTCSPI.appContext.cacheDir, "webrtc-frame-${UUID.randomUUID()}.png")
          outFile.writeBytes(png)
          promise.resolve(outFile.absolutePath)
        } catch (error: Throwable) {
          promise.reject(error)
        }
      }
    } catch (error: Throwable) {
      promise.reject(error)
    }
    return promise
  }

  // region Fabric lifecycle

  override fun onDropView() {
    detachForReuse()
  }

  override fun prepareForRecycle() {
    detachForReuse()
    mirror = false
    objectFit = VideoFit.COVER
    androidRenderMode = AndroidRenderMode.TEXTURE
  }

  override fun dispose() {
    if (disposed.compareAndSet(false, true)) {
      onFirstFrameRendered = null
      onVideoSizeChanged = null
      hostView.onFirstFrameCallback = null
      hostView.onVideoSizeCallback = null
      hostView.dispose()
    }
    super.dispose()
  }

  /** Detaches the video sink and drops JS callbacks without disposing, so Fabric can remount or recycle the view. */
  private fun detachForReuse() {
    if (disposed.get()) return
    trackId = null
    onFirstFrameRendered = null
    onVideoSizeChanged = null
    hostView.resetFrameState()
  }

  // endregion

  companion object {
    private val snapshotExecutor = Executors.newFixedThreadPool(2) { r ->
      Thread(r, "NitroWebRTC-Snapshot").apply { isDaemon = true }
    }
  }
}
