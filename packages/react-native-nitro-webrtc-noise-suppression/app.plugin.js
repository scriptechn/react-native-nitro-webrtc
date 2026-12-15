/**
 * Expo CNG (`expo prebuild`) config plugin for
 * `@scriptechn/react-native-nitro-webrtc-noise-suppression`.
 *
 * Ensures Android `gradle.properties` enables Prefab (`android.buildFeatures.prefab=true`)
 * so this module links against `@scriptechn/react-native-nitro-webrtc`'s shared
 * `libNitroWebRTCSPI.so`, optionally forwards DeepFilterNet3 Android build overrides,
 * and adds idempotent ProGuard/R8 keep rules when `proguard-rules.pro` is present.
 *
 * Pure CommonJS with lazy `@expo/config-plugins` loading so `require()` never crashes
 * when `@expo/config-plugins` is peer-provided.
 *
 * @example
 * // app.config.js
 * plugins: [
 *   "@scriptechn/react-native-nitro-webrtc",
 *   "@scriptechn/react-native-nitro-webrtc-noise-suppression",
 * ]
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const RESOLVED_SYMBOL = Symbol("nitro-webrtc-noise-suppression.resolvedOptions");
const PROGUARD_MARKER = "# @scriptechn/react-native-nitro-webrtc-noise-suppression";
const PROGUARD_KEEP_BLOCK = [
  PROGUARD_MARKER,
  "# Preserve Nitro HybridObject JNI entrypoints for DeepFilterNet3 noise suppression.",
  "-keep class com.margelo.nitro.webrtcns.** { *; }",
  "-keep interface com.margelo.nitro.webrtcns.** { *; }",
].join("\n");

/**
 * @typedef {Object} NitroNoiseSuppressionPluginOptions
 * @property {boolean} [enableAndroidPrefab=true]
 *   Ensures `android.buildFeatures.prefab=true` in `gradle.properties` (required for `libNitroWebRTCSPI.so`).
 * @property {boolean} [disableDeepFilterNet=false]
 *   Sets `nitroDeepFilterNetDisabled=true` in `gradle.properties` to build without the neural backend.
 * @property {string} [androidLibDir]
 *   Optional path for `nitroDeepFilterNetLibDir` in `gradle.properties` (air-gapped CI / local `libdf.a`).
 * @property {boolean} [addProguardKeepRules=true]
 *   Appends an idempotent ProGuard/R8 keep rule block to `android/app/proguard-rules.pro` when present.
 */

function assertBooleanOption(value, name) {
  if (typeof value !== "boolean") {
    throw new TypeError(
      `@scriptechn/react-native-nitro-webrtc-noise-suppression: ${name} must be a boolean`,
    );
  }
  return value;
}

/**
 * Validates and normalizes plugin options. Idempotent on already-resolved objects.
 *
 * @param {NitroNoiseSuppressionPluginOptions} [options={}]
 */
function resolveOptions(options = {}) {
  if (options && typeof options === "object" && options[RESOLVED_SYMBOL] === true) {
    return options;
  }
  if (options === null || typeof options !== "object" || Array.isArray(options)) {
    throw new TypeError(
      "@scriptechn/react-native-nitro-webrtc-noise-suppression: options must be an object",
    );
  }

  const enableAndroidPrefab =
    options.enableAndroidPrefab === undefined
      ? true
      : assertBooleanOption(options.enableAndroidPrefab, "enableAndroidPrefab");

  const disableDeepFilterNet =
    options.disableDeepFilterNet === undefined
      ? false
      : assertBooleanOption(options.disableDeepFilterNet, "disableDeepFilterNet");

  let androidLibDir;
  if (options.androidLibDir !== undefined) {
    if (typeof options.androidLibDir !== "string" || options.androidLibDir.trim().length === 0) {
      throw new TypeError(
        "@scriptechn/react-native-nitro-webrtc-noise-suppression: androidLibDir must be a non-empty string",
      );
    }
    androidLibDir = options.androidLibDir.trim();
  }

  const addProguardKeepRules =
    options.addProguardKeepRules === undefined
      ? true
      : assertBooleanOption(options.addProguardKeepRules, "addProguardKeepRules");

  const resolved = {
    enableAndroidPrefab,
    disableDeepFilterNet,
    androidLibDir,
    addProguardKeepRules,
  };

  Object.defineProperty(resolved, RESOLVED_SYMBOL, { value: true, enumerable: false });
  return resolved;
}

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
 * Pure Android `gradle.properties` transformation. Idempotent and testable without Expo.
 *
 * @param {Array<{ type: string, key?: string, value?: string }>} gradleProperties
 * @param {NitroNoiseSuppressionPluginOptions} [options={}]
 * @returns {Array<{ type: string, key?: string, value?: string }>}
 */
function applyGradlePropertiesConfig(gradleProperties, options = {}) {
  const resolved = resolveOptions(options);

  if (resolved.enableAndroidPrefab) {
    upsertGradleProperty(gradleProperties, "android.buildFeatures.prefab", "true");
  }
  if (resolved.disableDeepFilterNet) {
    upsertGradleProperty(gradleProperties, "nitroDeepFilterNetDisabled", "true");
  }
  if (resolved.androidLibDir !== undefined) {
    upsertGradleProperty(gradleProperties, "nitroDeepFilterNetLibDir", resolved.androidLibDir);
  }

  return gradleProperties;
}

/**
 * Pure ProGuard/R8 rules transformation. Appends keep rules idempotently.
 *
 * @param {string} contents
 * @param {NitroNoiseSuppressionPluginOptions} [options={}]
 * @returns {string}
 */
function applyProguardRules(contents, options = {}) {
  const resolved = resolveOptions(options);
  if (!resolved.addProguardKeepRules) {
    return contents;
  }
  if (contents.includes(PROGUARD_MARKER)) {
    return contents;
  }
  const normalized = contents.length === 0 ? "" : contents.endsWith("\n") ? `${contents}\n` : `${contents}\n\n`;
  return `${normalized}${PROGUARD_KEEP_BLOCK}\n`;
}

function loadExpoConfigPlugins() {
  try {
    return require("expo/config-plugins");
  } catch (expoErr) {
    try {
      return require("@expo/config-plugins");
    } catch {
      const error = new Error(
        "@scriptechn/react-native-nitro-webrtc-noise-suppression: could not load 'expo/config-plugins' or '@expo/config-plugins'. Install Expo before running prebuild.",
      );
      error.cause = expoErr;
      throw error;
    }
  }
}

/**
 * Expo CNG config plugin for `@scriptechn/react-native-nitro-webrtc-noise-suppression`.
 *
 * @param {Record<string, any>} config
 * @param {NitroNoiseSuppressionPluginOptions} [options={}]
 * @returns {Record<string, any>}
 */
function withNitroWebRTCNoiseSuppression(config, options = {}) {
  const resolved = resolveOptions(options);
  const { withGradleProperties, withDangerousMod } = loadExpoConfigPlugins();

  config = withGradleProperties(config, (modConfig) => {
    applyGradlePropertiesConfig(modConfig.modResults, resolved);
    return modConfig;
  });

  if (resolved.addProguardKeepRules && typeof withDangerousMod === "function") {
    config = withDangerousMod(config, [
      "android",
      (modConfig) => {
        const proguardPath = path.join(
          modConfig.modRequest.platformProjectRoot,
          "app",
          "proguard-rules.pro",
        );
        if (fs.existsSync(proguardPath)) {
          const current = fs.readFileSync(proguardPath, "utf8");
          const updated = applyProguardRules(current, resolved);
          if (updated !== current) {
            fs.writeFileSync(proguardPath, updated, "utf8");
          }
        }
        return modConfig;
      },
    ]);
  }

  return config;
}

withNitroWebRTCNoiseSuppression.default = withNitroWebRTCNoiseSuppression;
withNitroWebRTCNoiseSuppression.withNitroWebRTCNoiseSuppression = withNitroWebRTCNoiseSuppression;
withNitroWebRTCNoiseSuppression.resolveOptions = resolveOptions;
withNitroWebRTCNoiseSuppression.applyGradlePropertiesConfig = applyGradlePropertiesConfig;
withNitroWebRTCNoiseSuppression.applyProguardRules = applyProguardRules;
withNitroWebRTCNoiseSuppression.PROGUARD_MARKER = PROGUARD_MARKER;
withNitroWebRTCNoiseSuppression.PROGUARD_KEEP_BLOCK = PROGUARD_KEEP_BLOCK;
withNitroWebRTCNoiseSuppression._internal = {
  resolveOptions,
  applyGradlePropertiesConfig,
  applyProguardRules,
  PROGUARD_MARKER,
  PROGUARD_KEEP_BLOCK,
  loadExpoConfigPlugins,
};

module.exports = withNitroWebRTCNoiseSuppression;
