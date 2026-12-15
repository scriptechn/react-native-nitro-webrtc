#include <NitroWebRTC/private/NitroWebRTCOnLoad.hpp>
#include <fbjni/fbjni.h>
#include <jni.h>

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
  return facebook::jni::initialize(vm, []() { margelo::nitro::webrtc::registerAllNatives(); });
}
