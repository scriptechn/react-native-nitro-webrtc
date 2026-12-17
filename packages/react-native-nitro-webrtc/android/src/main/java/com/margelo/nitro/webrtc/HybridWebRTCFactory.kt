package com.margelo.nitro.webrtc

import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip

@Keep
@DoNotStrip
class HybridWebRTCFactory : HybridWebRTCFactorySpec() {
  override fun createPeerConnection(configuration: RTCConfiguration): HybridPeerConnectionSpec {
    return HybridPeerConnection(configuration)
  }

  override fun getSenderCapabilities(kind: MediaKind): Array<RtpCodecCapability> {
    return HybridRtpTransceiver.getSenderCapabilities(kind)
  }

  override fun getReceiverCapabilities(kind: MediaKind): Array<RtpCodecCapability> {
    return HybridRtpTransceiver.getReceiverCapabilities(kind)
  }

  override fun getCapabilities(kind: MediaKind): Array<RtpCodecCapability> {
    return HybridRtpTransceiver.getCapabilities(kind)
  }
}
