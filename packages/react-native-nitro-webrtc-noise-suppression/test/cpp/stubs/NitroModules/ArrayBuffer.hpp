#pragma once
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <memory>
#include <vector>

namespace margelo::nitro {

class ArrayBuffer {
public:
  ArrayBuffer() = default;
  explicit ArrayBuffer(std::vector<uint8_t> bytes) : _buf(std::move(bytes)) {}

  static std::shared_ptr<ArrayBuffer> copy(const uint8_t* ptr, size_t size) {
    if (!ptr || size == 0) {
      return std::make_shared<ArrayBuffer>(std::vector<uint8_t>{});
    }
    return std::make_shared<ArrayBuffer>(std::vector<uint8_t>(ptr, ptr + size));
  }

  static std::shared_ptr<ArrayBuffer> allocate(size_t size) {
    return std::make_shared<ArrayBuffer>(std::vector<uint8_t>(size, 0));
  }

  const uint8_t* data() const noexcept { return _buf.data(); }
  uint8_t* data() noexcept { return _buf.data(); }
  size_t size() const noexcept { return _buf.size(); }

private:
  std::vector<uint8_t> _buf;
};

} // namespace margelo::nitro
