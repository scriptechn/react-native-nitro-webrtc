package com.margelo.nitro.webrtcview

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.uimanager.ViewManager
import com.margelo.nitro.webrtcview.views.HybridNativeRTCVideoViewManager

/** React Native autolinking entry point: registers the Fabric `webrtcview.NativeRTCVideoView` component. */
class NitroWebRTCViewPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? = null

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider = ReactModuleInfoProvider { HashMap() }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    listOf(HybridNativeRTCVideoViewManager())

  companion object {
    init {
      NitroWebRTCViewOnLoad.initializeNative()
    }
  }
}
