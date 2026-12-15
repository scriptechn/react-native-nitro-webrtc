/**
 * Expo CNG (`expo prebuild`) config plugin for `@scriptechn/react-native-nitro-webrtc`.
 *
 * Configures iOS Info.plist permissions and background modes, minimum iOS deployment target,
 * Android manifest permissions and optional camera hardware features, and Android Gradle
 * Prefab + minSdkVersion properties required for `libNitroWebRTCSPI.so`.
 *
 * Pure CommonJS so `npx expo prebuild` can `require()` it directly with zero build step and
 * without crashing at load time when `@expo/config-plugins` is peer-provided.
 *
 * @example
 * // app.config.js
 * plugins: [
 *   [
 *     "@scriptechn/react-native-nitro-webrtc",
 *     {
 *       cameraPermission: "Allow $(PRODUCT_NAME) to access your camera for video calls.",
 *       microphonePermission: "Allow $(PRODUCT_NAME) to access your microphone for calls.",
 *       enableBackgroundAudio: true,
 *       enableVoipBackgroundMode: false,
 *       iosDeploymentTarget: "16.4",
 *       androidMinSdkVersion: 24,
 *       enableAndroidPrefab: true,
 *       enableBluetoothAudio: true,
 *     },
 *   ],
 * ]
 */
"use strict";

const DEFAULT_CAMERA_PERMISSION = "Allow $(PRODUCT_NAME) to access your camera for video calls.";
const DEFAULT_MICROPHONE_PERMISSION =
  "Allow $(PRODUCT_NAME) to access your microphone for audio and video calls.";
const DEFAULT_IOS_DEPLOYMENT_TARGET = "16.4";
const DEFAULT_ANDROID_MIN_SDK_VERSION = 24;

const RESOLVED_SYMBOL = Symbol("nitro-webrtc.resolvedOptions");
const VERSION_PATTERN = /^\d+(?:\.\d+){0,2}$/;

/**
 * @typedef {Object} NitroWebRTCPluginOptions
 * @property {string | false} [cameraPermission]
 *   iOS `NSCameraUsageDescription` string, or `false` to skip adding camera permission and features.
 * @property {string | false} [microphonePermission]
 *   iOS `NSMicrophoneUsageDescription` string, or `false` to skip adding microphone permission.
 * @property {boolean} [enableBackgroundAudio=true]
 *   Adds `'audio'` to iOS `UIBackgroundModes`.
 * @property {boolean} [enableVoipBackgroundMode=false]
 *   Adds `'voip'` to iOS `UIBackgroundModes`.
 * @property {string} [iosDeploymentTarget='16.4']
 *   Minimum iOS deployment target enforced in `Podfile.properties.json` and Xcode build settings.
 * @property {number} [androidMinSdkVersion=24]
 *   Minimum Android `minSdkVersion` enforced in `gradle.properties`.
 * @property {boolean} [enableAndroidPrefab=true]
 *   Ensures `android.buildFeatures.prefab=true` in `gradle.properties` so `libNitroWebRTCSPI.so`
 *   links cleanly across Nitro WebRTC plugins.
 * @property {boolean} [enableBluetoothAudio=true]
 *   Adds `android.permission.BLUETOOTH_CONNECT` (Android 12+) alongside `MODIFY_AUDIO_SETTINGS`.
 */

function assertBooleanOption(value, name) {
  if (typeof value !== "boolean") {
    throw new TypeError(`@scriptechn/react-native-nitro-webrtc: ${name} must be a boolean`);
  }
  return value;
}

function resolvePermissionOption(value, defaultValue, name) {
  if (value === undefined) {
    return { value: defaultValue, explicit: false };
  }
  if (value === false) {
    return { value: false, explicit: true };
  }
  if (typeof value === "string" && value.trim().length > 0) {
    return { value, explicit: true };
  }
  throw new TypeError(
    `@scriptechn/react-native-nitro-webrtc: ${name} must be a non-empty string or false`,
  );
}

/**
 * Validates and normalizes plugin options. Idempotent on already-resolved objects.
 *
 * @param {NitroWebRTCPluginOptions} [options={}]
 */
function resolveOptions(options = {}) {
  if (options && typeof options === "object" && options[RESOLVED_SYMBOL] === true) {
    return options;
  }
  if (options === null || typeof options !== "object" || Array.isArray(options)) {
    throw new TypeError("@scriptechn/react-native-nitro-webrtc: options must be an object");
  }

  const camera = resolvePermissionOption(
    options.cameraPermission,
    DEFAULT_CAMERA_PERMISSION,
    "cameraPermission",
  );
  const microphone = resolvePermissionOption(
    options.microphonePermission,
    DEFAULT_MICROPHONE_PERMISSION,
    "microphonePermission",
  );

  const enableBackgroundAudio =
    options.enableBackgroundAudio === undefined
      ? true
      : assertBooleanOption(options.enableBackgroundAudio, "enableBackgroundAudio");

  const enableVoipBackgroundMode =
    options.enableVoipBackgroundMode === undefined
      ? false
      : assertBooleanOption(options.enableVoipBackgroundMode, "enableVoipBackgroundMode");

  const iosDeploymentTarget =
    options.iosDeploymentTarget === undefined
      ? DEFAULT_IOS_DEPLOYMENT_TARGET
      : String(options.iosDeploymentTarget).trim();
  if (!VERSION_PATTERN.test(iosDeploymentTarget)) {
    throw new RangeError(
      `@scriptechn/react-native-nitro-webrtc: iosDeploymentTarget must be a numeric version like "16.4" (received "${iosDeploymentTarget}")`,
    );
  }

  const androidMinSdkVersion =
    options.androidMinSdkVersion === undefined
      ? DEFAULT_ANDROID_MIN_SDK_VERSION
      : options.androidMinSdkVersion;
  if (!Number.isInteger(androidMinSdkVersion) || androidMinSdkVersion < 1) {
    throw new RangeError(
      `@scriptechn/react-native-nitro-webrtc: androidMinSdkVersion must be a positive integer (received ${String(androidMinSdkVersion)})`,
    );
  }

  const enableAndroidPrefab =
    options.enableAndroidPrefab === undefined
      ? true
      : assertBooleanOption(options.enableAndroidPrefab, "enableAndroidPrefab");

  const enableBluetoothAudio =
    options.enableBluetoothAudio === undefined
      ? true
      : assertBooleanOption(options.enableBluetoothAudio, "enableBluetoothAudio");

  const resolved = {
    cameraPermission: camera.value,
    microphonePermission: microphone.value,
    enableBackgroundAudio,
    enableVoipBackgroundMode,
    iosDeploymentTarget,
    androidMinSdkVersion,
    enableAndroidPrefab,
    enableBluetoothAudio,
  };

  Object.defineProperties(resolved, {
    [RESOLVED_SYMBOL]: { value: true, enumerable: false },
    _explicitCameraPermission: { value: camera.explicit, enumerable: false },
    _explicitMicrophonePermission: { value: microphone.explicit, enumerable: false },
  });

  return resolved;
}

/**
 * Compares two dot-separated numeric version strings (e.g., `"15.1"` vs `"16.4"`).
 * Returns `-1` if `a < b`, `0` if equal, `1` if `a > b`.
 *
 * @param {string} a
 * @param {string} b
 * @returns {-1 | 0 | 1}
 */
function compareVersions(a, b) {
  const partsA = String(a).trim().split(".").map((n) => Number.parseInt(n, 10) || 0);
  const partsB = String(b).trim().split(".").map((n) => Number.parseInt(n, 10) || 0);
  const maxLength = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < maxLength; i += 1) {
    const left = partsA[i] ?? 0;
    const right = partsB[i] ?? 0;
    if (left < right) return -1;
    if (left > right) return 1;
  }
  return 0;
}

/**
 * Returns the Android permissions required for the given plugin options.
 *
 * @param {NitroWebRTCPluginOptions} [options={}]
 * @returns {string[]}
 */
function androidPermissions(options = {}) {
  const resolved = resolveOptions(options);
  const permissions = [
    "android.permission.INTERNET",
    "android.permission.ACCESS_NETWORK_STATE",
  ];

  if (resolved.cameraPermission !== false) {
    permissions.push("android.permission.CAMERA");
  }
  if (resolved.microphonePermission !== false) {
    permissions.push("android.permission.RECORD_AUDIO");
  }

  permissions.push("android.permission.MODIFY_AUDIO_SETTINGS");

  if (resolved.enableBluetoothAudio) {
    permissions.push("android.permission.BLUETOOTH_CONNECT");
  }

  permissions.push("android.permission.WAKE_LOCK");

  return permissions;
}

/**
 * Returns optional Android `<uses-feature>` entries so tablets and camera-less
 * devices are not filtered out by Google Play when `CAMERA` is declared.
 *
 * @param {NitroWebRTCPluginOptions} [options={}]
 * @returns {Array<Record<string, string>>}
 */
function androidFeatures(options = {}) {
  const resolved = resolveOptions(options);
  if (resolved.cameraPermission === false) {
    return [];
  }
  return [
    { "android:name": "android.hardware.camera", "android:required": "false" },
    { "android:name": "android.hardware.camera.autofocus", "android:required": "false" },
  ];
}

/**
 * Pure iOS `Info.plist` transformation. Idempotent and testable without `@expo/config-plugins`.
 *
 * @param {Record<string, any>} infoPlist
 * @param {NitroWebRTCPluginOptions} [options={}]
 * @returns {Record<string, any>}
 */
function applyInfoPlistConfig(infoPlist, options = {}) {
  const resolved = resolveOptions(options);

  if (resolved.cameraPermission !== false) {
    if (resolved._explicitCameraPermission || !infoPlist.NSCameraUsageDescription) {
      infoPlist.NSCameraUsageDescription = resolved.cameraPermission;
    }
  }

  if (resolved.microphonePermission !== false) {
    if (resolved._explicitMicrophonePermission || !infoPlist.NSMicrophoneUsageDescription) {
      infoPlist.NSMicrophoneUsageDescription = resolved.microphonePermission;
    }
  }

  if (resolved.enableBackgroundAudio || resolved.enableVoipBackgroundMode) {
    const existing = Array.isArray(infoPlist.UIBackgroundModes) ? infoPlist.UIBackgroundModes : [];
    const modes = new Set(existing);
    if (resolved.enableBackgroundAudio) {
      modes.add("audio");
    }
    if (resolved.enableVoipBackgroundMode) {
      modes.add("voip");
    }
    infoPlist.UIBackgroundModes = [...modes];
  }

  return infoPlist;
}

/**
 * Pure Android `AndroidManifest.xml` transformation. Adds permissions and optional
 * camera `<uses-feature>` entries idempotently without duplicates.
 *
 * @param {{ manifest?: Record<string, any> }} androidManifest
 * @param {NitroWebRTCPluginOptions} [options={}]
 * @returns {{ manifest: Record<string, any> }}
 */
function applyAndroidManifestConfig(androidManifest, options = {}) {
  const resolved = resolveOptions(options);
  androidManifest.manifest = androidManifest.manifest ?? {};
  const manifest = androidManifest.manifest;

  manifest["uses-permission"] = Array.isArray(manifest["uses-permission"])
    ? manifest["uses-permission"]
    : [];
  for (const permission of androidPermissions(resolved)) {
    if (!manifest["uses-permission"].some((item) => item?.$?.["android:name"] === permission)) {
      manifest["uses-permission"].push({ $: { "android:name": permission } });
    }
  }

  const features = androidFeatures(resolved);
  if (features.length > 0) {
    manifest["uses-feature"] = Array.isArray(manifest["uses-feature"])
      ? manifest["uses-feature"]
      : [];
    for (const feature of features) {
      const featureName = feature["android:name"];
      if (!manifest["uses-feature"].some((item) => item?.$?.["android:name"] === featureName)) {
        manifest["uses-feature"].push({ $: { ...feature } });
      }
    }
  }

  return androidManifest;
}

/**
 * Upserts a property entry in an Expo `withGradleProperties` array and removes duplicates.
 *
 * @param {Array<{ type: string, key?: string, value?: string }>} gradleProperties
 * @param {string} key
 * @param {string} value
 */
function upsertGradleProperty(gradleProperties, key, value) {
  let keptFirst = false;
  for (let i = 0; i < gradleProperties.length; ) {
    const item = gradleProperties[i];
    if (item && item.type === "property" && item.key === key) {
      if (!keptFirst) {
        item.value = String(value);
        keptFirst = true;
        i += 1;
      } else {
        gradleProperties.splice(i, 1);
      }
    } else {
      i += 1;
    }
  }
  if (!keptFirst) {
    gradleProperties.push({ type: "property", key, value: String(value) });
  }
}

/**
 * Pure Android `gradle.properties` transformation.
 * Ensures `android.buildFeatures.prefab=true` (when enabled) and raises
 * `android.minSdkVersion` if unset or lower than `androidMinSdkVersion`.
 *
 * @param {Array<{ type: string, key?: string, value?: string }>} gradleProperties
 * @param {NitroWebRTCPluginOptions} [options={}]
 * @returns {Array<{ type: string, key?: string, value?: string }>}
 */
function applyGradlePropertiesConfig(gradleProperties, options = {}) {
  const resolved = resolveOptions(options);

  if (resolved.enableAndroidPrefab) {
    upsertGradleProperty(gradleProperties, "android.buildFeatures.prefab", "true");
  }

  const existingMinSdk = gradleProperties.find(
    (item) => item && item.type === "property" && item.key === "android.minSdkVersion",
  );
  const parsedExisting = existingMinSdk ? Number.parseInt(String(existingMinSdk.value), 10) : NaN;
  const targetMinSdk =
    Number.isInteger(parsedExisting) && parsedExisting >= resolved.androidMinSdkVersion
      ? parsedExisting
      : resolved.androidMinSdkVersion;
  upsertGradleProperty(gradleProperties, "android.minSdkVersion", String(targetMinSdk));

  return gradleProperties;
}

/**
 * Pure iOS `Podfile.properties.json` transformation.
 * Raises `ios.deploymentTarget` if unset or lower than `iosDeploymentTarget` (never downgrades).
 *
 * @param {Record<string, string>} podfileProperties
 * @param {NitroWebRTCPluginOptions} [options={}]
 * @returns {Record<string, string>}
 */
function applyPodfilePropertiesConfig(podfileProperties, options = {}) {
  const resolved = resolveOptions(options);
  const current = podfileProperties["ios.deploymentTarget"];
  if (
    !current ||
    !VERSION_PATTERN.test(String(current).trim()) ||
    compareVersions(String(current), resolved.iosDeploymentTarget) < 0
  ) {
    podfileProperties["ios.deploymentTarget"] = resolved.iosDeploymentTarget;
  }
  return podfileProperties;
}

/**
 * Raises `IPHONEOS_DEPLOYMENT_TARGET` in Xcode build configurations if lower than
 * `iosDeploymentTarget` (never downgrades).
 *
 * @param {any} xcodeProject
 * @param {NitroWebRTCPluginOptions} [options={}]
 * @returns {any}
 */
function applyXcodeDeploymentTargetConfig(xcodeProject, options = {}) {
  const resolved = resolveOptions(options);
  if (!xcodeProject || typeof xcodeProject.pbxXCBuildConfigurationSection !== "function") {
    return xcodeProject;
  }

  const configurations = xcodeProject.pbxXCBuildConfigurationSection();
  if (!configurations || typeof configurations !== "object") {
    return xcodeProject;
  }

  for (const entry of Object.values(configurations)) {
    const buildSettings = entry && typeof entry === "object" ? entry.buildSettings : null;
    const rawTarget = buildSettings?.IPHONEOS_DEPLOYMENT_TARGET;
    if (typeof rawTarget !== "string") continue;

    const isQuoted = rawTarget.startsWith('"') && rawTarget.endsWith('"');
    const unquoted = isQuoted ? rawTarget.slice(1, -1) : rawTarget;
    if (
      VERSION_PATTERN.test(unquoted.trim()) &&
      compareVersions(unquoted, resolved.iosDeploymentTarget) < 0
    ) {
      buildSettings.IPHONEOS_DEPLOYMENT_TARGET = isQuoted
        ? `"${resolved.iosDeploymentTarget}"`
        : resolved.iosDeploymentTarget;
    }
  }

  return xcodeProject;
}

/**
 * Lazily loads Expo's config-plugins module (`expo/config-plugins` first, then `@expo/config-plugins`).
 */
function loadExpoConfigPlugins() {
  try {
    return require("expo/config-plugins");
  } catch (expoErr) {
    try {
      return require("@expo/config-plugins");
    } catch {
      const error = new Error(
        "@scriptechn/react-native-nitro-webrtc: could not load 'expo/config-plugins' or '@expo/config-plugins'. Install Expo before running prebuild.",
      );
      error.cause = expoErr;
      throw error;
    }
  }
}

/**
 * Expo CNG config plugin for `@scriptechn/react-native-nitro-webrtc`.
 *
 * @param {Record<string, any>} config
 * @param {NitroWebRTCPluginOptions} [options={}]
 * @returns {Record<string, any>}
 */
function withNitroWebRTC(config, options = {}) {
  const resolved = resolveOptions(options);
  const {
    withAndroidManifest,
    withGradleProperties,
    withInfoPlist,
    withPodfileProperties,
    withXcodeProject,
  } = loadExpoConfigPlugins();

  config = withInfoPlist(config, (modConfig) => {
    applyInfoPlistConfig(modConfig.modResults, resolved);
    return modConfig;
  });

  config = withAndroidManifest(config, (modConfig) => {
    applyAndroidManifestConfig(modConfig.modResults, resolved);
    return modConfig;
  });

  config = withGradleProperties(config, (modConfig) => {
    applyGradlePropertiesConfig(modConfig.modResults, resolved);
    return modConfig;
  });

  if (typeof withPodfileProperties === "function") {
    config = withPodfileProperties(config, (modConfig) => {
      applyPodfilePropertiesConfig(modConfig.modResults, resolved);
      return modConfig;
    });
  }

  if (typeof withXcodeProject === "function") {
    config = withXcodeProject(config, (modConfig) => {
      applyXcodeDeploymentTargetConfig(modConfig.modResults, resolved);
      return modConfig;
    });
  }

  return config;
}

withNitroWebRTC.default = withNitroWebRTC;
withNitroWebRTC.withNitroWebRTC = withNitroWebRTC;
withNitroWebRTC.resolveOptions = resolveOptions;
withNitroWebRTC.compareVersions = compareVersions;
withNitroWebRTC.androidPermissions = androidPermissions;
withNitroWebRTC.androidFeatures = androidFeatures;
withNitroWebRTC.applyInfoPlistConfig = applyInfoPlistConfig;
withNitroWebRTC.applyAndroidManifestConfig = applyAndroidManifestConfig;
withNitroWebRTC.applyGradlePropertiesConfig = applyGradlePropertiesConfig;
withNitroWebRTC.applyPodfilePropertiesConfig = applyPodfilePropertiesConfig;
withNitroWebRTC.applyXcodeDeploymentTargetConfig = applyXcodeDeploymentTargetConfig;
withNitroWebRTC.DEFAULT_CAMERA_PERMISSION = DEFAULT_CAMERA_PERMISSION;
withNitroWebRTC.DEFAULT_MICROPHONE_PERMISSION = DEFAULT_MICROPHONE_PERMISSION;
withNitroWebRTC.DEFAULT_IOS_DEPLOYMENT_TARGET = DEFAULT_IOS_DEPLOYMENT_TARGET;
withNitroWebRTC.DEFAULT_ANDROID_MIN_SDK_VERSION = DEFAULT_ANDROID_MIN_SDK_VERSION;
withNitroWebRTC._internal = {
  resolveOptions,
  compareVersions,
  androidPermissions,
  androidFeatures,
  applyInfoPlistConfig,
  applyAndroidManifestConfig,
  applyGradlePropertiesConfig,
  applyPodfilePropertiesConfig,
  applyXcodeDeploymentTargetConfig,
  loadExpoConfigPlugins,
};

module.exports = withNitroWebRTC;
