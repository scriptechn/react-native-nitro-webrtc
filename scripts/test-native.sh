#!/usr/bin/env bash
# Host-side native tests (no device needed): the shared C SPI registry and the DeepFilterNet3
# noise-suppressor bridge, built with -Werror and AddressSanitizer/UndefinedBehaviorSanitizer.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
core="$root/packages/react-native-nitro-webrtc"
ns="$root/packages/react-native-nitro-webrtc-noise-suppression"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT

sanitize=(-fsanitize=address,undefined -fno-omit-frame-pointer)

clang -std=c11 -O2 -Wall -Wextra -Werror "${sanitize[@]}" \
  -I"$core/spi/c/include" \
  -c "$core/spi/c/NitroWebRTCSPIC.c" -o "$out/NitroWebRTCSPIC.o"

clang++ -std=c++20 -O2 -Wall -Wextra -Werror "${sanitize[@]}" \
  -I"$core/spi/c/include" \
  "$out/NitroWebRTCSPIC.o" "$core/test/cpp/spi_registry_test.cpp" \
  -pthread -o "$out/spi_registry_test"
"$out/spi_registry_test"

clang++ -std=c++20 -O2 -Wall -Wextra -Werror -DNITRO_NS_TEST_BACKEND=1 "${sanitize[@]}" \
  -I"$ns/test/cpp/stubs" \
  -I"$ns/cpp/include" \
  -I"$ns/nitrogen/generated/shared/c++/include" \
  -I"$core/spi/c/include" \
  "$out/NitroWebRTCSPIC.o" \
  "$ns/cpp/DeepFilterNetEngine.cpp" \
  "$ns/cpp/HybridNoiseSuppressor.cpp" \
  "$ns/test/cpp/noise_suppressor_test.cpp" \
  -pthread -o "$out/noise_suppressor_test"
"$out/noise_suppressor_test"
