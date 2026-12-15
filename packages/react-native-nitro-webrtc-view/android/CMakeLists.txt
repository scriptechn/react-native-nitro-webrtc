cmake_minimum_required(VERSION 3.22.1)
project(NitroWebRTCView LANGUAGES C CXX)

add_library(NitroWebRTCView SHARED
  src/main/cpp/cpp-adapter.cpp
)
target_compile_features(NitroWebRTCView PUBLIC cxx_std_20)

# Nitrogen specs + Fabric view component (sources, fbjni, react-native-nitro-modules, ReactAndroid).
include(${CMAKE_CURRENT_SOURCE_DIR}/../nitrogen/generated/android/NitroWebRTCView+autolinking.cmake)

target_include_directories(NitroWebRTCView PRIVATE
  "src/main/cpp"
)

# The view talks to the core through the Kotlin NitroWebRTCSPI facade only (video sinks, shared EglBase),
# so it needs no native SPI symbols. A future C++ consumer would import the shared registry with:
#   find_package(${NITRO_WEBRTC_PREFAB_PACKAGE} REQUIRED CONFIG)
#   target_link_libraries(NitroWebRTCView ${NITRO_WEBRTC_PREFAB_PACKAGE}::NitroWebRTCSPI)

find_library(LOG_LIB log)
target_link_libraries(NitroWebRTCView ${LOG_LIB} android)
