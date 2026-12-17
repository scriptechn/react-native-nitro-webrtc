package com.margelo.nitro.webrtc

import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip

@Keep
@DoNotStrip
class HybridWebRTCDebug : HybridWebRTCDebugSpec() {
  override fun getStats(): WebRTCDebugStats {
    return WebRTCEngine.debugSnapshot()
  }
}
