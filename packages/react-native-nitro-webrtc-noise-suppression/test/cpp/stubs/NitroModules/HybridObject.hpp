#pragma once
#include <cstddef>
#include <memory>

namespace margelo::nitro {

class HybridObject {
public:
  explicit HybridObject(const char* name) : _name(name) {}
  virtual ~HybridObject() = default;
  virtual void dispose() {}
  virtual size_t getExternalMemorySize() noexcept { return 0; }

protected:
  virtual void loadHybridMethods() {}

private:
  [[maybe_unused]] const char* _name;
};

} // namespace margelo::nitro
