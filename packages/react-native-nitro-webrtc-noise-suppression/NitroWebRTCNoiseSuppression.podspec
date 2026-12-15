require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "NitroWebRTCNoiseSuppression"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = package["homepage"]
  s.license      = package["license"]
  s.authors      = package["author"]
  s.platforms    = { :ios => "16.0" }
  s.source       = { :git => "https://github.com/scriptechn/react-native-nitro-webrtc.git", :tag => "#{s.version}" }

  # Discovery metadata only: the React Native CLI reads it to report the iOS platform in autolinking.json.
  # Package.swift builds the module (React Native SwiftPM autolinking); CocoaPods builds are not supported.
end
