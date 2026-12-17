package com.margelo.nitro.webrtc

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfoProvider

/**
 * React Native autolinking entry point. Loads `libNitroWebRTC.so`, whose `JNI_OnLoad` registers every
 * WebRTC HybridObject with Nitro's `HybridObjectRegistry`. It exposes no TurboModules of its own.
 */
class NitroWebRTCPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? {
    // Covers hosts that disabled androidx.startup: the first module lookup has a React context.
    WebRTCInitializer.ensureInitialized(reactContext.applicationContext)
    return null
  }

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider = ReactModuleInfoProvider { HashMap() }

  companion object {
    init {
      NitroWebRTCOnLoad.initializeNative()
    }
  }
}
