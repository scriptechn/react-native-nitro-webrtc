#pragma once

#include "HybridNoiseSuppressorFactorySpec.hpp"
#include <NitroWebRTCNoiseSuppression/HybridNoiseSuppressor.hpp>

#include <memory>
#include <optional>

namespace margelo::nitro::webrtcns {

class HybridNoiseSuppressorFactory final : public HybridNoiseSuppressorFactorySpec {
public:
  HybridNoiseSuppressorFactory() : HybridObject(TAG) {}

  std::shared_ptr<HybridNoiseSuppressorSpec> create(
      const std::optional<NoiseSuppressionConfig>& config) override {
    return std::make_shared<HybridNoiseSuppressor>(config);
  }
};

} // namespace margelo::nitro::webrtcns
