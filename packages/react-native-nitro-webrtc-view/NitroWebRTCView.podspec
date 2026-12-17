require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "NitroWebRTCView"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = package["homepage"]
  s.license      = package["license"]
  s.authors      = package["author"]
  s.platforms    = { :ios => "16.0" }
  s.source       = { :git => "https://github.com/scriptechn/react-native-nitro-webrtc.git", :tag => "v#{s.version}" }
  s.swift_version = "5.0"

  s.dependency "NitroWebRTC"

  s.source_files = [
    "ios/**/*.{h,m,mm,swift}",
  ]

  s.frameworks = [
    "Accelerate",
    "AVFoundation",
    "CoreFoundation",
    "CoreImage",
    "CoreMedia",
    "CoreVideo",
    "Foundation",
    "ImageIO",
    "Metal",
    "QuartzCore",
    "UIKit",
  ]

  # Swift-C++ interop exposes Swift types referencing CoreVideo/CoreMedia in
  # `NitroWebRTCView-Swift.h`, which Nitrogen's generated `.cpp` bridge includes without `@import`.
  s.prefix_header_contents = <<~'PCH'
    #if defined(__cplusplus) || defined(__OBJC__)
    #include <CoreVideo/CoreVideo.h>
    #include <CoreMedia/CoreMedia.h>
    #endif
  PCH

  load File.join(__dir__, "nitrogen/generated/ios/NitroWebRTCView+autolinking.rb")
  add_nitrogen_files(s)

  s.pod_target_xcconfig = (s.attributes_hash["pod_target_xcconfig"] || {}).merge({
    "SWIFT_VERSION" => "5.0",
    "SWIFT_STRICT_CONCURRENCY" => "minimal",
    "CLANG_CXX_LANGUAGE_STANDARD" => "c++20",
  })

  install_modules_dependencies(s) if defined?(install_modules_dependencies)
end
