#pragma once
#include <NitroModules/JSIConverter.hpp>

namespace margelo::nitro {
struct PropNameIDCache {
  static jsi::PropNameID get(jsi::Runtime&, const char*) { return {}; }
};
} // namespace margelo::nitro
