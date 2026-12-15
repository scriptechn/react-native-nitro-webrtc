#include <NitroWebRTCNoiseSuppression/private/NitroWebRTCNoiseSuppressionOnLoad.hpp>
#include <fbjni/fbjni.h>
#include <jni.h>

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
  return facebook::jni::initialize(vm, []() { margelo::nitro::webrtcns::registerAllNatives(); });
}
