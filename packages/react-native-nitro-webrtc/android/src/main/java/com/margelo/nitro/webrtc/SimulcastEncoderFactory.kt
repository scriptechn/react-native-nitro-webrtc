package com.margelo.nitro.webrtc

import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.os.Build
import android.util.Size
import org.webrtc.DefaultVideoEncoderFactory
import org.webrtc.EglBase
import org.webrtc.HardwareVideoEncoderFactory
import org.webrtc.SimulcastVideoEncoder
import org.webrtc.SoftwareVideoEncoderFactory
import org.webrtc.VideoCodecInfo
import org.webrtc.VideoCodecStatus
import org.webrtc.VideoEncoder
import org.webrtc.VideoEncoderFactory
import org.webrtc.VideoFrame
import java.util.concurrent.Callable
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * The engine's default encoders, plus simulcast for the hardware ones.
 *
 * A hardware encoder produces one size, so a sender with several encodings used to send only the
 * first. H264 and VP8 now run one hardware encoder per encoding. VP9, AV1 and H265 carry their
 * sizes inside one stream and stay with the default factory.
 */
internal class SimulcastEncoderFactory(sharedContext: EglBase.Context) : VideoEncoderFactory {
  private val default = DefaultVideoEncoderFactory(sharedContext, true, true)
  private val software = SoftwareVideoEncoderFactory()
  private val hardware = HardwareVideoEncoderFactory(sharedContext, true, true)

  override fun createEncoder(info: VideoCodecInfo): VideoEncoder? {
    val support = SIMULCAST_MIME_TYPES[info.name.uppercase()]?.let(::hardwareSupport)
    if (support == null || support.instances < MAX_SIZES) return default.createEncoder(info)
    val fallback = software.takeIf { factory ->
      factory.supportedCodecs.any { it.name.equals(info.name, ignoreCase = true) }
    }
    return SimulcastVideoEncoder(LayerEncoderFactory(hardware, support.minSize), fallback, info)
  }

  override fun getSupportedCodecs(): Array<VideoCodecInfo> = default.supportedCodecs

  /** How many hardware encoders this device runs at the same time, and the smallest picture. */
  private class HardwareSupport(val instances: Int, val minSize: Size)

  private companion object {
    const val MAX_SIZES = 3
    val SIMULCAST_MIME_TYPES = mapOf("H264" to "video/avc", "VP8" to "video/x-vnd.on2.vp8")
    val supportByMimeType = ConcurrentHashMap<String, HardwareSupport>()

    fun hardwareSupport(mimeType: String): HardwareSupport =
      supportByMimeType.getOrPut(mimeType) {
        val encoders = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos
          .filter { it.isEncoder && !isSoftwareCodec(it) }
          .filter { info -> info.supportedTypes.any { it.equals(mimeType, ignoreCase = true) } }
          .map { it.getCapabilitiesForType(mimeType) }
        val video = encoders.mapNotNull { it.videoCapabilities }
        HardwareSupport(
          instances = encoders.maxOfOrNull { it.maxSupportedInstances } ?: 0,
          minSize = Size(
            video.maxOfOrNull { it.supportedWidths.lower } ?: 0,
            video.maxOfOrNull { it.supportedHeights.lower } ?: 0,
          ),
        )
      }

    fun isSoftwareCodec(info: MediaCodecInfo): Boolean =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        !info.isHardwareAccelerated
      } else {
        info.name.startsWith("OMX.google.") || info.name.startsWith("c2.android.")
      }
  }
}

private class LayerEncoderFactory(
  private val factory: VideoEncoderFactory,
  private val minSize: Size,
) : VideoEncoderFactory {
  override fun createEncoder(info: VideoCodecInfo): VideoEncoder? =
    factory.createEncoder(info)?.let { LayerEncoder(it, minSize) }

  override fun getSupportedCodecs(): Array<VideoCodecInfo> = factory.supportedCodecs
}

/**
 * One of several hardware encoders that share a sender.
 *
 * It scales every frame itself: camera frames are textures, which reach each encoder in their
 * captured size, and a hardware encoder restarts in whatever size it is given.
 *
 * It runs on a thread of its own: a hardware encoder makes its input surface current once, when it
 * starts, so two of them on one thread would both draw into the surface of the last one.
 */
private class LayerEncoder(
  private val encoder: VideoEncoder,
  private val minSize: Size,
) : VideoEncoder by encoder {
  private var thread: ExecutorService? = null
  private var size = Size(0, 0)

  override fun initEncode(
    settings: VideoEncoder.Settings,
    callback: VideoEncoder.Callback,
  ): VideoCodecStatus {
    if (thread != null) release()
    size = encodedSize(settings.width, settings.height)
    val scaledSettings = VideoEncoder.Settings(
      settings.numberOfCores,
      size.width,
      size.height,
      settings.startBitrate,
      settings.maxFramerate,
      settings.numberOfSimulcastStreams,
      settings.automaticResizeOn,
      settings.capabilities,
    )
    thread = Executors.newSingleThreadExecutor { Thread(it, "SimulcastEncoder") }
    return onThread { encoder.initEncode(scaledSettings, callback) }
  }

  override fun encode(frame: VideoFrame, info: VideoEncoder.EncodeInfo): VideoCodecStatus =
    onThread {
      val scaled = VideoFrame(scale(frame.buffer), frame.rotation, frame.timestampNs)
      try {
        encoder.encode(scaled, info)
      } finally {
        scaled.release()
      }
    }

  @Deprecated("Deprecated in Java")
  override fun setRateAllocation(
    allocation: VideoEncoder.BitrateAllocation,
    framerate: Int,
  ): VideoCodecStatus = onThread { encoder.setRateAllocation(allocation, framerate) }

  override fun setRates(rates: VideoEncoder.RateControlParameters): VideoCodecStatus =
    onThread { encoder.setRates(rates) }

  override fun release(): VideoCodecStatus {
    if (thread == null) return VideoCodecStatus.OK
    return try {
      onThread { encoder.release() }
    } finally {
      thread?.shutdown()
      thread = null
    }
  }

  /**
   * Any size will do, because this class rounds it. The hardware encoder's own answer is 16, and
   * WebRTC fits the scale factors of all encodings to that, which leaves them all at 1.
   */
  override fun getEncoderInfo() = VideoEncoder.EncoderInfo(1, false)

  // Kotlin does not delegate the default methods of a Java interface.
  override fun createNative(webrtcEnvRef: Long): Long = encoder.createNative(webrtcEnvRef)
  override fun isHardwareEncoder(): Boolean = encoder.isHardwareEncoder
  override fun getResolutionBitrateLimits(): Array<VideoEncoder.ResolutionBitrateLimits> =
    encoder.resolutionBitrateLimits

  private fun onThread(action: Callable<VideoCodecStatus>): VideoCodecStatus =
    thread?.submit(action)?.get() ?: VideoCodecStatus.UNINITIALIZED

  /** Hardware encoders are only guaranteed to take multiples of 16. */
  private fun encodedSize(width: Int, height: Int): Size {
    val enlarge = max(
      1.0,
      max(minSize.width.toDouble() / width, minSize.height.toDouble() / height),
    )
    return Size(
      align((width * enlarge).roundToInt(), minSize.width),
      align((height * enlarge).roundToInt(), minSize.height),
    )
  }

  private fun align(length: Int, minLength: Int): Int {
    val aligned = max(length / ALIGNMENT * ALIGNMENT, ALIGNMENT)
    return if (aligned < minLength) aligned + ALIGNMENT else aligned
  }

  /** Crops what the rounded size has no room for, so the picture is not stretched. */
  private fun scale(buffer: VideoFrame.Buffer): VideoFrame.Buffer {
    val cropWidth = min(buffer.width, buffer.height * size.width / size.height)
    val cropHeight = min(buffer.height, buffer.width * size.height / size.width)
    return buffer.cropAndScale(
      (buffer.width - cropWidth) / 2,
      (buffer.height - cropHeight) / 2,
      cropWidth,
      cropHeight,
      size.width,
      size.height,
    )
  }

  private companion object {
    const val ALIGNMENT = 16
  }
}
