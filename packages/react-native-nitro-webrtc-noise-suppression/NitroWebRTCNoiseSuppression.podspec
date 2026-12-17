require "digest"
require "fileutils"
require "json"
require "open3"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

# ---------------------------------------------------------------------------------------------
# DeepFilterNet3 (`libdf` C API) XCFramework.
#
# Resolution order:
#   1. NITRO_DEEPFILTERNET_DISABLE=1  (build stub without neural backend)
#   2. NITRO_DEEPFILTERNET_XCFRAMEWORK_PATH=/abs/path/DeepFilterNet.xcframework
#   3. Cached download verified by SHA-256 into ${HOME}/.cache/nitro-webrtc, cloned (APFS CoW)
#      into apple/DeepFilterNet.xcframework.
#   4. NITRO_SKIP_BINARY_DOWNLOAD=1   (skip network download, e.g. `pod ipc spec`)
# ---------------------------------------------------------------------------------------------
deepfilter_tag = "deepfilternet-0.5.7-dfn3.1"
deepfilter_url = "https://github.com/qusaieilouti99/nitro-ui-webrtc/releases/download/#{deepfilter_tag}/DeepFilterNet.xcframework.zip"
deepfilter_sha256 = "bbb890c9b38064389569586e0f1ef9f032ee7aaacf3398949b31d63d7d3116c2"

is_deepfilter_disabled = (ENV["NITRO_DEEPFILTERNET_DISABLE"] || "").strip == "1"

ensure_deepfilternet_xcframework = lambda do |package_dir|
  return if is_deepfilter_disabled
  return if (ENV["NITRO_SKIP_BINARY_DOWNLOAD"] || "").strip == "1"

  apple_dir = File.join(package_dir, "apple")
  dest_framework = File.join(apple_dir, "DeepFilterNet.xcframework")
  dest_marker = File.join(apple_dir, ".deepfilternet-ready")
  expected_marker = "#{deepfilter_tag}-#{deepfilter_sha256}"

  clone_or_copy = lambda do |src, dst|
    FileUtils.rm_rf(dst)
    FileUtils.mkdir_p(File.dirname(dst))
    unless system("/bin/cp", "-cR", src, dst)
      FileUtils.cp_r(src, dst, preserve: true)
    end
  end

  custom_path = (ENV["NITRO_DEEPFILTERNET_XCFRAMEWORK_PATH"] || "").strip
  if !custom_path.empty?
    resolved = File.expand_path(custom_path)
    unless File.exist?(File.join(resolved, "Info.plist"))
      raise "[NitroWebRTCNoiseSuppression] NITRO_DEEPFILTERNET_XCFRAMEWORK_PATH='#{resolved}' is missing Info.plist."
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
  cache_entry = File.join(cache_root, "#{deepfilter_tag}-#{deepfilter_sha256[0, 12]}")
  cached_zip = File.join(cache_entry, "DeepFilterNet.xcframework.zip")
  cached_framework = File.join(cache_entry, "DeepFilterNet.xcframework")
  cache_ready = File.join(cache_entry, ".ready")
  lock_path = File.join(cache_root, "#{deepfilter_tag}-#{deepfilter_sha256[0, 12]}.lock")

  FileUtils.mkdir_p(cache_root)
  File.open(lock_path, File::RDWR | File::CREAT, 0o644) do |lock_file|
    lock_file.flock(File::LOCK_EX)

    cache_valid = File.exist?(File.join(cached_framework, "Info.plist")) &&
                  File.file?(cache_ready) &&
                  File.read(cache_ready).strip == deepfilter_sha256

    unless cache_valid
      FileUtils.mkdir_p(cache_entry)
      zip_valid = File.file?(cached_zip) && Digest::SHA256.file(cached_zip).hexdigest == deepfilter_sha256
      unless zip_valid
        Pod::UI.puts "[NitroWebRTCNoiseSuppression] Downloading DeepFilterNet3 XCFramework (#{deepfilter_tag})..." if defined?(Pod::UI)
        tmp_zip = "#{cached_zip}.#{Process.pid}.#{Time.now.to_i}.tmp"
        begin
          _out, err, status = Open3.capture3(
            "curl", "--fail", "--location", "--silent", "--show-error",
            "--retry", "3", "--connect-timeout", "30",
            "--output", tmp_zip, deepfilter_url
          )
          unless status.success?
            raise "[NitroWebRTCNoiseSuppression] Failed to download #{deepfilter_url}: #{err.strip}"
          end
          actual_sha = Digest::SHA256.file(tmp_zip).hexdigest
          if actual_sha != deepfilter_sha256
            raise "[NitroWebRTCNoiseSuppression] SHA-256 mismatch for #{deepfilter_url}: expected #{deepfilter_sha256}, got #{actual_sha}."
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
          raise "[NitroWebRTCNoiseSuppression] Failed to extract #{cached_zip}."
        end
        extracted_xcf = Dir.glob(File.join(tmp_extract, "**", "DeepFilterNet.xcframework")).find do |candidate|
          File.exist?(File.join(candidate, "Info.plist"))
        end
        unless extracted_xcf
          raise "[NitroWebRTCNoiseSuppression] Extracted archive #{cached_zip} does not contain DeepFilterNet.xcframework."
        end
        FileUtils.rm_rf(cached_framework)
        FileUtils.mv(extracted_xcf, cached_framework)
        File.write(cache_ready, deepfilter_sha256)
      ensure
        FileUtils.rm_rf(tmp_extract)
      end
    end

    clone_or_copy.call(cached_framework, dest_framework)
    File.write(dest_marker, expected_marker)
  end
end

ensure_deepfilternet_xcframework.call(__dir__)

# Resolve NitroWebRTC's C SPI include root (`spi/c/include`) for `<NitroWebRTCSPI/NitroWebRTCSPI.h>`.
# Works in both scoped node_modules (`node_modules/@scriptechn/react-native-nitro-webrtc`) and
# sibling monorepo layouts (`packages/react-native-nitro-webrtc`), with a Node resolution fallback.
spi_header_search_path = if File.directory?(File.expand_path("../react-native-nitro-webrtc/spi/c/include", __dir__))
  "\"$(PODS_TARGET_SRCROOT)/../react-native-nitro-webrtc/spi/c/include\""
else
  resolved_pkg, _err, status = Open3.capture3(
    "node", "-e", "process.stdout.write(require.resolve('@scriptechn/react-native-nitro-webrtc/package.json'))",
    chdir: __dir__
  )
  if status.success? && !resolved_pkg.strip.empty?
    "\"#{File.join(File.dirname(resolved_pkg.strip), 'spi', 'c', 'include')}\""
  else
    "\"${PODS_ROOT}/Headers/Public/NitroWebRTC\""
  end
end

Pod::Spec.new do |s|
  s.name         = "NitroWebRTCNoiseSuppression"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = package["homepage"]
  s.license      = package["license"]
  s.authors      = package["author"]
  s.platforms    = { :ios => "16.0" }
  s.source       = { :git => "https://github.com/scriptechn/react-native-nitro-webrtc.git", :tag => "v#{s.version}" }
  s.swift_version = "5.0"

  s.dependency "NitroWebRTC"
  s.vendored_frameworks = "apple/DeepFilterNet.xcframework" unless is_deepfilter_disabled

  s.source_files = [
    "cpp/**/*.{h,hpp,c,cpp}",
  ]
  s.private_header_files = [
    "cpp/include/**/*.hpp",
  ]

  load File.join(__dir__, "nitrogen/generated/ios/NitroWebRTCNoiseSuppression+autolinking.rb")
  add_nitrogen_files(s)

  header_search_paths = [
    "$(inherited)",
    "\"$(PODS_TARGET_SRCROOT)/cpp/include\"",
    "\"$(PODS_TARGET_SRCROOT)/nitrogen/generated/shared/c++\"",
    spi_header_search_path,
  ].join(" ")

  xcconfig = {
    "SWIFT_VERSION" => "5.0",
    "SWIFT_STRICT_CONCURRENCY" => "minimal",
    "CLANG_CXX_LANGUAGE_STANDARD" => "c++20",
    "HEADER_SEARCH_PATHS" => header_search_paths,
  }
  unless is_deepfilter_disabled
    xcconfig["GCC_PREPROCESSOR_DEFINITIONS"] = "$(inherited) NITRO_NS_USE_DEEPFILTERNET=1"
  end

  s.pod_target_xcconfig = (s.attributes_hash["pod_target_xcconfig"] || {}).merge(xcconfig)

  install_modules_dependencies(s) if defined?(install_modules_dependencies)
end
