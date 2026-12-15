cmake_minimum_required(VERSION 3.22.1)
project(NitroWebRTC LANGUAGES C CXX)

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)

# ---------------------------------------------------------------------------------------------
# 1. libNitroWebRTCSPI.so: the one shared SPI registry in the process.
#
#    It holds the canonical C11 SPI runtime (FrameCryptor / FrameTransformer / AudioBridge
#    handle registries, the composite audio stage chain, NWA1 / NWC1 / NWT1 ABI checks) and the
#    JNI entry points of com.margelo.nitro.webrtc.WebRTCEngine.
#
#    It is published through Android Prefab (`prefab { NitroWebRTCSPI { ... } }` in build.gradle),
#    so plugin libraries (noise suppression, E2EE, screen audio, ...) link against this exact
#    .so with `find_package(<core prefab package> REQUIRED CONFIG)` and never compile their own
#    copy of NitroWebRTCSPIC.c. A second copy would create a second, empty registry: tokens
#    registered by a plugin would then never resolve in the core.
#
#    It depends on nothing but libc and liblog, so it has no React Native or Nitro ABI coupling.
# ---------------------------------------------------------------------------------------------
add_library(NitroWebRTCSPI SHARED
  ../spi/c/NitroWebRTCSPIC.c
  src/main/cpp/NitroCryptorHandleRegistry.cpp
)
target_include_directories(NitroWebRTCSPI PUBLIC
  "${CMAKE_CURRENT_SOURCE_DIR}/../spi/c/include"
)
target_compile_features(NitroWebRTCSPI PRIVATE cxx_std_20)
target_compile_options(NitroWebRTCSPI PRIVATE
  $<$<COMPILE_LANGUAGE:C>:-Wall -Wextra>
)
find_library(LOG_LIB log)
target_link_libraries(NitroWebRTCSPI PRIVATE ${LOG_LIB})

# ---------------------------------------------------------------------------------------------
# 2. libNitroWebRTC.so: the Nitro HybridObject bindings (JNI <-> C++ <-> JSI).
# ---------------------------------------------------------------------------------------------
add_library(NitroWebRTC SHARED
  src/main/cpp/cpp-adapter.cpp
)
target_compile_features(NitroWebRTC PUBLIC cxx_std_20)

# Nitrogen specs (sources, fbjni, react-native-nitro-modules, ReactAndroid).
include(${CMAKE_CURRENT_SOURCE_DIR}/../nitrogen/generated/android/NitroWebRTC+autolinking.cmake)

target_include_directories(NitroWebRTC PRIVATE
  "src/main/cpp"
)
target_link_libraries(NitroWebRTC
  NitroWebRTCSPI
  ${LOG_LIB}
  android
)
