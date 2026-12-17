require "digest"
require "fileutils"
require "json"
require "open3"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

# ---------------------------------------------------------------------------------------------
# Upstream Chromium WebRTC M159 XCFramework with ABI-stable FrameCryptor v2 (NWC1),
# FrameTransformer v1 (NWT1), and AudioBridge v1 (NWA1) hooks.
#
# Downloaded once into a shared user cache (${HOME}/.cache/nitro-webrtc), verified by SHA-256,
# and cloned (APFS copy-on-write) into ios/Frameworks/WebRTC.xcframework so CocoaPods local
# `:path =>` pods in node_modules resolve `s.vendored_frameworks` deterministically.
#
# Overrides:
#   NITRO_WEBRTC_XCFRAMEWORK_PATH=/abs/path/WebRTC.xcframework  (use local prebuilt framework)
#   NITRO_WEBRTC_CACHE_DIR=/abs/path/cache                      (custom cache directory)
#   NITRO_SKIP_BINARY_DOWNLOAD=1                                (skip download, e.g. `pod ipc spec`)
# ---------------------------------------------------------------------------------------------
webrtc_version = "159.8154.2"
webrtc_url = "https://github.com/qusaieilouti99/nitro-ui-webrtc-xcframework/releases/download/#{webrtc_version}/WebRTC.xcframework.zip"
webrtc_sha256 = "6afa0e947fc961a0348636f3acc49abfc29ca0af58b7e1fb55a92bdd378dfe57"

ensure_webrtc_xcframework = lambda do |package_dir|
  skip_download = (ENV["NITRO_SKIP_BINARY_DOWNLOAD"] || "").strip == "1"
  return if skip_download

  frameworks_dir = File.join(package_dir, "ios", "Frameworks")
  dest_framework = File.join(frameworks_dir, "WebRTC.xcframework")
  dest_marker = File.join(frameworks_dir, ".webrtc-ready")
  expected_marker = "#{webrtc_version}-#{webrtc_sha256}"

  clone_or_copy = lambda do |src, dst|
    FileUtils.rm_rf(dst)
    FileUtils.mkdir_p(File.dirname(dst))
    unless system("/bin/cp", "-cR", src, dst)
      FileUtils.cp_r(src, dst, preserve: true)
    end
  end

  custom_path = (ENV["NITRO_WEBRTC_XCFRAMEWORK_PATH"] || "").strip
  if !custom_path.empty?
    resolved = File.expand_path(custom_path)
    unless File.exist?(File.join(resolved, "Info.plist"))
      raise "[NitroWebRTC] NITRO_WEBRTC_XCFRAMEWORK_PATH='#{resolved}' is missing Info.plist."
    end
    custom_marker = "custom:#{resolved}"
    if File.exist?(File.join(dest_framework, "Info.plist")) &&
       File.file?(dest_marker) &&
       File.read(dest_marker).strip == custom_marker
      return
    end
    clone_or_copy.call(resolved, dest_framework)
    File.write(dest_marker, custom_marker)
    return
  end

  if File.exist?(File.join(dest_framework, "Info.plist")) &&
     File.file?(dest_marker) &&
     File.read(dest_marker).strip == expected_marker
    return
  end

  cache_root = (ENV["NITRO_WEBRTC_CACHE_DIR"] || "").strip
  cache_root = File.join(Dir.home, ".cache", "nitro-webrtc") if cache_root.empty?
  cache_entry = File.join(cache_root, "webrtc-#{webrtc_version}-#{webrtc_sha256[0, 12]}")
  cached_zip = File.join(cache_entry, "WebRTC.xcframework.zip")
  cached_framework = File.join(cache_entry, "WebRTC.xcframework")
  cache_ready = File.join(cache_entry, ".ready")
  lock_path = File.join(cache_root, "webrtc-#{webrtc_version}-#{webrtc_sha256[0, 12]}.lock")

  FileUtils.mkdir_p(cache_root)
  File.open(lock_path, File::RDWR | File::CREAT, 0o644) do |lock_file|
    lock_file.flock(File::LOCK_EX)

    cache_valid = File.exist?(File.join(cached_framework, "Info.plist")) &&
                  File.file?(cache_ready) &&
                  File.read(cache_ready).strip == webrtc_sha256

    unless cache_valid
      FileUtils.mkdir_p(cache_entry)
      zip_valid = File.file?(cached_zip) && Digest::SHA256.file(cached_zip).hexdigest == webrtc_sha256
      unless zip_valid
        Pod::UI.puts "[NitroWebRTC] Downloading Chromium WebRTC XCFramework (#{webrtc_version})..." if defined?(Pod::UI)
        tmp_zip = "#{cached_zip}.#{Process.pid}.#{Time.now.to_i}.tmp"
        begin
          _out, err, status = Open3.capture3(
            "curl", "--fail", "--location", "--silent", "--show-error",
            "--retry", "3", "--connect-timeout", "30",
            "--output", tmp_zip, webrtc_url
          )
          unless status.success?
            raise "[NitroWebRTC] Failed to download #{webrtc_url}: #{err.strip}"
          end
          actual_sha = Digest::SHA256.file(tmp_zip).hexdigest
          if actual_sha != webrtc_sha256
            raise "[NitroWebRTC] SHA-256 mismatch for #{webrtc_url}: expected #{webrtc_sha256}, got #{actual_sha}."
          end
          FileUtils.mv(tmp_zip, cached_zip)
        ensure
          FileUtils.rm_f(tmp_zip) if File.exist?(tmp_zip)
        end
      end

      tmp_extract = File.join(cache_entry, "extract-#{Process.pid}-#{Time.now.to_i}")
      FileUtils.mkdir_p(tmp_extract)
      begin
        extract_ok = system("ditto", "-xk", cached_zip, tmp_extract) || system("unzip", "-q", cached_zip, "-d", tmp_extract)
        unless extract_ok
          raise "[NitroWebRTC] Failed to extract #{cached_zip}."
        end
        extracted_xcf = Dir.glob(File.join(tmp_extract, "**", "WebRTC.xcframework")).find do |candidate|
          File.exist?(File.join(candidate, "Info.plist"))
        end
        unless extracted_xcf
          raise "[NitroWebRTC] Extracted archive #{cached_zip} does not contain WebRTC.xcframework."
        end
        FileUtils.rm_rf(cached_framework)
        FileUtils.mv(extracted_xcf, cached_framework)
        File.write(cache_ready, webrtc_sha256)
      ensure
        FileUtils.rm_rf(tmp_extract)
      end
    end

    clone_or_copy.call(cached_framework, dest_framework)
    File.write(dest_marker, expected_marker)
  end
end

ensure_webrtc_xcframework.call(__dir__)

# C ABI symbols that must survive dead-stripping even when nothing in the app references them
# yet: plugins (noise suppression, E2EE, CallKit, ...) resolve them at runtime.
retained_spi_symbols = [
  "_nitro_webrtc_spi_version",
  "_nitro_webrtc_register_frame_cryptor_bridge",
  "_nitro_webrtc_unregister_frame_cryptor_bridge",
  "_nitro_webrtc_resolve_frame_cryptor_bridge",
  "_nitro_webrtc_retain_frame_cryptor_bridge",
  "_nitro_webrtc_release_frame_cryptor_bridge",
  "_nitro_webrtc_register_frame_transformer_bridge",
  "_nitro_webrtc_unregister_frame_transformer_bridge",
  "_nitro_webrtc_resolve_frame_transformer_bridge",
  "_nitro_webrtc_retain_frame_transformer_bridge",
  "_nitro_webrtc_release_frame_transformer_bridge",
  "_nitro_webrtc_register_audio_bridge",
  "_nitro_webrtc_unregister_audio_bridge",
  "_nitro_webrtc_resolve_audio_bridge",
  "_nitro_webrtc_retain_audio_bridge",
  "_nitro_webrtc_release_audio_bridge",
  "_nitro_webrtc_attach_audio_stage",
  "_nitro_webrtc_detach_audio_stage",
  "_nitro_webrtc_audio_stage_count",
  "_nitro_webrtc_get_composite_audio_bridge_ptr",
]
spi_ldflags = retained_spi_symbols.map { |sym| "-Wl,-u,#{sym}" }.join(" ")

Pod::Spec.new do |s|
  s.name         = "NitroWebRTC"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = package["homepage"]
  s.license      = package["license"]
  s.authors      = package["author"]
  s.platforms    = { :ios => "16.0" }
  s.source       = { :git => "https://github.com/scriptechn/react-native-nitro-webrtc.git", :tag => "v#{s.version}" }
  s.swift_version = "5.0"

  s.vendored_frameworks = "ios/Frameworks/WebRTC.xcframework"

  s.source_files = [
    "spi/c/**/*.{h,c}",
    "spi/swift/**/*.swift",
    "ios/**/*.{h,hpp,m,mm,swift}",
  ]
  s.public_header_files = [
    "spi/c/include/**/*.h",
  ]
  s.preserve_paths = [
    "spi/c/include/**/*",
  ]

  s.frameworks = [
    "AVFoundation",
    "AudioToolbox",
    "CoreAudio",
    "CoreGraphics",
    "CoreMedia",
    "CoreVideo",
    "Foundation",
    "Metal",
    "QuartzCore",
    "UIKit",
    "VideoToolbox",
  ]

  # Swift-C++ interop exposes SPI types referencing CoreVideo/CoreMedia (`CVBufferRef`, etc.)
  # in `NitroWebRTC-Swift.h`, which Nitrogen's generated `.cpp` bridge includes without `@import`.
  s.prefix_header_contents = <<~'PCH'
    #if defined(__cplusplus) || defined(__OBJC__)
    #include <CoreVideo/CoreVideo.h>
    #include <CoreMedia/CoreMedia.h>
    #endif
  PCH

  load File.join(__dir__, "nitrogen/generated/ios/NitroWebRTC+autolinking.rb")
  add_nitrogen_files(s)

  s.pod_target_xcconfig = (s.attributes_hash["pod_target_xcconfig"] || {}).merge({
    "SWIFT_VERSION" => "5.0",
    "SWIFT_STRICT_CONCURRENCY" => "minimal",
    "CLANG_CXX_LANGUAGE_STANDARD" => "c++20",
    "HEADER_SEARCH_PATHS" => "$(inherited) \"$(PODS_TARGET_SRCROOT)/spi/c/include\"",
    "OTHER_LDFLAGS" => "$(inherited) #{spi_ldflags}",
  })
  s.user_target_xcconfig = {
    "OTHER_LDFLAGS" => "$(inherited) #{spi_ldflags}",
  }

  install_modules_dependencies(s) if defined?(install_modules_dependencies)
end
