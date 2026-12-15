cmake_minimum_required(VERSION 3.22.1)
project(NitroWebRTCNoiseSuppression LANGUAGES C CXX)

add_library(NitroWebRTCNoiseSuppression SHARED
  src/main/cpp/cpp-adapter.cpp
  ../cpp/HybridNoiseSuppressor.cpp
  ../cpp/DeepFilterNetEngine.cpp
)
target_compile_features(NitroWebRTCNoiseSuppression PUBLIC cxx_std_20)

# Nitrogen specs (sources, fbjni, react-native-nitro-modules, ReactAndroid).
include(${CMAKE_CURRENT_SOURCE_DIR}/../nitrogen/generated/android/NitroWebRTCNoiseSuppression+autolinking.cmake)

target_include_directories(NitroWebRTCNoiseSuppression PRIVATE
  "src/main/cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/../cpp/include"
)

find_library(LOG_LIB log)
target_link_libraries(NitroWebRTCNoiseSuppression ${LOG_LIB} android)

# ---------------------------------------------------------------------------------------------
# Shared NitroWebRTCSPI registry, imported from @scriptechn/react-native-nitro-webrtc via Prefab.
#
# libNitroWebRTCSPI.so owns the one process-wide NitroAudioBridge (NWA1) handle registry.
# This library links against it, so nitro_webrtc_register_audio_bridge() here and
# nitro_webrtc_resolve_audio_bridge() in the core hit the same table. NEVER add
# NitroWebRTCSPIC.c to this target: that would create a second, empty registry.
#
# build.gradle passes the core's Gradle project name (its Prefab package name) as
# NITRO_WEBRTC_PREFAB_PACKAGE. React Native autolinking names it `scriptechn_react-native-nitro-webrtc`.
# ---------------------------------------------------------------------------------------------
if(NOT DEFINED NITRO_WEBRTC_PREFAB_PACKAGE OR NITRO_WEBRTC_PREFAB_PACKAGE STREQUAL "")
  set(NITRO_WEBRTC_PREFAB_PACKAGE "scriptechn_react-native-nitro-webrtc")
endif()
find_package(${NITRO_WEBRTC_PREFAB_PACKAGE} REQUIRED CONFIG)
target_link_libraries(NitroWebRTCNoiseSuppression ${NITRO_WEBRTC_PREFAB_PACKAGE}::NitroWebRTCSPI)

get_target_property(_NITRO_NS_SOURCES NitroWebRTCNoiseSuppression SOURCES)
foreach(_source IN LISTS _NITRO_NS_SOURCES)
  if(_source MATCHES "NitroWebRTCSPIC\\.c$")
    message(FATAL_ERROR "NitroWebRTCSPIC.c must only be compiled into libNitroWebRTCSPI.so (core). Found: ${_source}")
  endif()
endforeach()

# Optional DeepFilterNet3 (`libdf.a` staticlib preferred, or `libdf.so` / `libdeep_filter.so` fallback).
# Supply prebuilt ABI libraries at `android/libs/${ANDROID_ABI}/libdf.a` (or pass
# `-DNITRO_DEEPFILTERNET_LIB_DIR=/path/to/android-libs`) to enable DeepFilterNet3 on Android.
set(_NITRO_DF_STATIC "")
set(_NITRO_DF_SHARED "")

if(DEFINED NITRO_DEEPFILTERNET_LIB_DIR AND EXISTS "${NITRO_DEEPFILTERNET_LIB_DIR}/${ANDROID_ABI}/libdf.a")
  set(_NITRO_DF_STATIC "${NITRO_DEEPFILTERNET_LIB_DIR}/${ANDROID_ABI}/libdf.a")
elseif(EXISTS "${CMAKE_CURRENT_LIST_DIR}/libs/${ANDROID_ABI}/libdf.a")
  set(_NITRO_DF_STATIC "${CMAKE_CURRENT_LIST_DIR}/libs/${ANDROID_ABI}/libdf.a")
elseif(DEFINED NITRO_DEEPFILTERNET_LIB_DIR AND EXISTS "${NITRO_DEEPFILTERNET_LIB_DIR}/${ANDROID_ABI}/libdf.so")
  set(_NITRO_DF_SHARED "${NITRO_DEEPFILTERNET_LIB_DIR}/${ANDROID_ABI}/libdf.so")
elseif(DEFINED NITRO_DEEPFILTERNET_LIB_DIR AND EXISTS "${NITRO_DEEPFILTERNET_LIB_DIR}/${ANDROID_ABI}/libdeep_filter.so")
  set(_NITRO_DF_SHARED "${NITRO_DEEPFILTERNET_LIB_DIR}/${ANDROID_ABI}/libdeep_filter.so")
elseif(EXISTS "${CMAKE_CURRENT_LIST_DIR}/jniLibs/${ANDROID_ABI}/libdf.so")
  set(_NITRO_DF_SHARED "${CMAKE_CURRENT_LIST_DIR}/jniLibs/${ANDROID_ABI}/libdf.so")
elseif(EXISTS "${CMAKE_CURRENT_LIST_DIR}/jniLibs/${ANDROID_ABI}/libdeep_filter.so")
  set(_NITRO_DF_SHARED "${CMAKE_CURRENT_LIST_DIR}/jniLibs/${ANDROID_ABI}/libdeep_filter.so")
endif()

if(NOT _NITRO_DF_STATIC STREQUAL "")
  add_library(nitro_deep_filter STATIC IMPORTED)
  set_target_properties(nitro_deep_filter PROPERTIES IMPORTED_LOCATION "${_NITRO_DF_STATIC}")
  target_compile_definitions(NitroWebRTCNoiseSuppression PRIVATE NITRO_NS_USE_DEEPFILTERNET=1)
  target_link_libraries(NitroWebRTCNoiseSuppression nitro_deep_filter m dl log)
  # Keep Rust/tract internal symbols out of the shared library's dynamic symbol table
  # (prevents ~20 MB of .dynstr/.dynsym bloat and avoids symbol collisions with other Rust libs).
  target_link_options(NitroWebRTCNoiseSuppression PRIVATE "-Wl,--exclude-libs,libdf.a")
elseif(NOT _NITRO_DF_SHARED STREQUAL "")
  add_library(nitro_deep_filter SHARED IMPORTED)
  set_target_properties(nitro_deep_filter PROPERTIES IMPORTED_LOCATION "${_NITRO_DF_SHARED}")
  target_compile_definitions(NitroWebRTCNoiseSuppression PRIVATE NITRO_NS_USE_DEEPFILTERNET=1)
  target_link_libraries(NitroWebRTCNoiseSuppression nitro_deep_filter)
endif()
