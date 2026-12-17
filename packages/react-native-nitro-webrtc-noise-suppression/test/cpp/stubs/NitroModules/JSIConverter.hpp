#pragma once
#include <optional>
#include <string>

namespace facebook::jsi {
class Runtime {};
class PropNameID {};
class Value;
class Object {
public:
  Object() = default;
  explicit Object(Runtime&) {}
  Value getProperty(Runtime&, const PropNameID&) const;
  void setProperty(Runtime&, const PropNameID&, const Value&) const {}
};
class Value {
public:
  Value() = default;
  Value(const Object&) {}
  bool isNumber() const { return false; }
  bool isObject() const { return false; }
  double asNumber() const { return 0.0; }
  double getNumber() const { return 0.0; }
  Object asObject(Runtime&) const { return {}; }
  Object getObject(Runtime&) const { return {}; }
  struct Str {
    std::string utf8(Runtime&) const { return ""; }
  };
  Str toString(Runtime&) const { return {}; }
};
inline Value Object::getProperty(Runtime&, const PropNameID&) const { return {}; }
} // namespace facebook::jsi

namespace margelo::nitro {
namespace jsi = facebook::jsi;
template <typename T>
struct JSIConverter {
  static T fromJSI(jsi::Runtime&, const jsi::Value&) { return T{}; }
  static jsi::Value toJSI(jsi::Runtime&, const T&) { return {}; }
  static bool canConvert(jsi::Runtime&, const jsi::Value&) { return false; }
};
} // namespace margelo::nitro
