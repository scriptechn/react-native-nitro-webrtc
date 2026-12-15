import { describe, expect, mock, test } from 'bun:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

interface GradlePropertyItem {
  type: 'property' | 'comment' | 'empty'
  key?: string
  value?: string
}

interface AndroidManifestNode {
  $: Record<string, string>
}

interface AndroidManifestDoc {
  manifest: {
    'uses-permission'?: AndroidManifestNode[]
    'uses-feature'?: AndroidManifestNode[]
  }
}

interface NitroWebRTCPluginModule {
  (config: Record<string, unknown>, options?: Record<string, unknown>): Record<string, unknown>
  default: NitroWebRTCPluginModule
  withNitroWebRTC: NitroWebRTCPluginModule
  DEFAULT_CAMERA_PERMISSION: string
  DEFAULT_MICROPHONE_PERMISSION: string
  DEFAULT_IOS_DEPLOYMENT_TARGET: string
  DEFAULT_ANDROID_MIN_SDK_VERSION: number
  resolveOptions(options?: Record<string, unknown>): {
    cameraPermission: string | false
    microphonePermission: string | false
    enableBackgroundAudio: boolean
    enableVoipBackgroundMode: boolean
    iosDeploymentTarget: string
    androidMinSdkVersion: number
    enableAndroidPrefab: boolean
    enableBluetoothAudio: boolean
  }
  androidPermissions(options?: Record<string, unknown>): string[]
  androidFeatures(options?: Record<string, unknown>): Array<Record<string, string>>
  applyInfoPlistConfig(
    infoPlist: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Record<string, unknown>
  applyAndroidManifestConfig(
    androidManifest: AndroidManifestDoc,
    options?: Record<string, unknown>,
  ): AndroidManifestDoc
  applyGradlePropertiesConfig(
    gradleProperties: GradlePropertyItem[],
    options?: Record<string, unknown>,
  ): GradlePropertyItem[]
  applyPodfilePropertiesConfig(
    podfileProperties: Record<string, string>,
    options?: Record<string, unknown>,
  ): Record<string, string>
  applyXcodeDeploymentTargetConfig(
    xcodeProject: { pbxXCBuildConfigurationSection(): Record<string, { buildSettings?: Record<string, string> }> },
    options?: Record<string, unknown>,
  ): unknown
}

interface NoiseSuppressionPluginModule {
  (config: Record<string, unknown>, options?: Record<string, unknown>): Record<string, unknown>
  default: NoiseSuppressionPluginModule
  withNitroWebRTCNoiseSuppression: NoiseSuppressionPluginModule
  PROGUARD_MARKER: string
  PROGUARD_KEEP_BLOCK: string
  resolveOptions(options?: Record<string, unknown>): {
    enableAndroidPrefab: boolean
    disableDeepFilterNet: boolean
    androidLibDir?: string
    addProguardKeepRules: boolean
  }
  applyGradlePropertiesConfig(
    gradleProperties: GradlePropertyItem[],
    options?: Record<string, unknown>,
  ): GradlePropertyItem[]
  applyProguardRules(contents: string, options?: Record<string, unknown>): string
}

const nitroPlugin = require('../app.plugin.js') as NitroWebRTCPluginModule
const noiseSuppressionPlugin = require('../../react-native-nitro-webrtc-noise-suppression/app.plugin.js') as NoiseSuppressionPluginModule

describe('@scriptechn/react-native-nitro-webrtc Expo CNG config plugin', () => {
  test('exports CommonJS function and pure helpers without requiring @expo/config-plugins at load time', () => {
    expect(typeof nitroPlugin).toBe('function')
    expect(nitroPlugin.withNitroWebRTC).toBe(nitroPlugin)
    expect(nitroPlugin.default).toBe(nitroPlugin)
    expect(typeof nitroPlugin.applyInfoPlistConfig).toBe('function')
    expect(typeof nitroPlugin.applyAndroidManifestConfig).toBe('function')
    expect(typeof nitroPlugin.applyGradlePropertiesConfig).toBe('function')
    expect(typeof nitroPlugin.applyPodfilePropertiesConfig).toBe('function')
  })

  test('resolves defaults and validates option types', () => {
    const resolved = nitroPlugin.resolveOptions()
    expect(resolved).toEqual({
      cameraPermission: nitroPlugin.DEFAULT_CAMERA_PERMISSION,
      microphonePermission: nitroPlugin.DEFAULT_MICROPHONE_PERMISSION,
      enableBackgroundAudio: true,
      enableVoipBackgroundMode: false,
      iosDeploymentTarget: '16.4',
      androidMinSdkVersion: 24,
      enableAndroidPrefab: true,
      enableBluetoothAudio: true,
    })

    // Calling resolveOptions on an already-resolved object returns the same reference
    expect(nitroPlugin.resolveOptions(resolved)).toBe(resolved)

    expect(() => nitroPlugin.resolveOptions(null as unknown as Record<string, unknown>)).toThrow(TypeError)
    expect(() => nitroPlugin.resolveOptions({ cameraPermission: '' })).toThrow(TypeError)
    expect(() => nitroPlugin.resolveOptions({ microphonePermission: 123 })).toThrow(TypeError)
    expect(() => nitroPlugin.resolveOptions({ enableBackgroundAudio: 'yes' })).toThrow(TypeError)
    expect(() => nitroPlugin.resolveOptions({ enableAndroidPrefab: 1 })).toThrow(TypeError)
    expect(() => nitroPlugin.resolveOptions({ iosDeploymentTarget: 'ios16' })).toThrow(RangeError)
    expect(() => nitroPlugin.resolveOptions({ androidMinSdkVersion: 0 })).toThrow(RangeError)
    expect(() => nitroPlugin.resolveOptions({ androidMinSdkVersion: 24.5 })).toThrow(RangeError)
  })

  test('applyInfoPlistConfig applies defaults, custom prompts, false flags, and background modes idempotently', () => {
    const defaultPlist = nitroPlugin.applyInfoPlistConfig({})
    expect(defaultPlist).toEqual({
      NSCameraUsageDescription: 'Allow $(PRODUCT_NAME) to access your camera for video calls.',
      NSMicrophoneUsageDescription: 'Allow $(PRODUCT_NAME) to access your microphone for audio and video calls.',
      UIBackgroundModes: ['audio'],
    })

    // Preserves existing app-level usage descriptions when defaults are used
    const preserved = nitroPlugin.applyInfoPlistConfig({
      NSCameraUsageDescription: 'App-specific camera description',
      UIBackgroundModes: ['remote-notification'],
    })
    expect(preserved.NSCameraUsageDescription).toBe('App-specific camera description')
    expect(preserved.UIBackgroundModes).toEqual(['remote-notification', 'audio'])

    // Explicit custom permission overrides existing description
    const overridden = nitroPlugin.applyInfoPlistConfig(
      { NSCameraUsageDescription: 'Old description' },
      { cameraPermission: 'Telehealth video visit camera access' },
    )
    expect(overridden.NSCameraUsageDescription).toBe('Telehealth video visit camera access')

    // cameraPermission: false & microphonePermission: false skip usage keys
    const skipped = nitroPlugin.applyInfoPlistConfig(
      {},
      {
        cameraPermission: false,
        microphonePermission: false,
        enableBackgroundAudio: false,
        enableVoipBackgroundMode: true,
      },
    )
    expect(skipped.NSCameraUsageDescription).toBeUndefined()
    expect(skipped.NSMicrophoneUsageDescription).toBeUndefined()
    expect(skipped.UIBackgroundModes).toEqual(['voip'])

    // Idempotent when applied twice with audio + voip
    const voipPlist: Record<string, unknown> = {}
    nitroPlugin.applyInfoPlistConfig(voipPlist, { enableVoipBackgroundMode: true })
    nitroPlugin.applyInfoPlistConfig(voipPlist, { enableVoipBackgroundMode: true })
    expect(voipPlist.UIBackgroundModes).toEqual(['audio', 'voip'])
  })

  test('applyAndroidManifestConfig adds required permissions and optional camera features without duplicates', () => {
    const manifest: AndroidManifestDoc = { manifest: {} }
    nitroPlugin.applyAndroidManifestConfig(manifest)

    const permNames = (manifest.manifest['uses-permission'] ?? []).map((p) => p.$['android:name'])
    expect(permNames).toEqual([
      'android.permission.INTERNET',
      'android.permission.ACCESS_NETWORK_STATE',
      'android.permission.CAMERA',
      'android.permission.RECORD_AUDIO',
      'android.permission.MODIFY_AUDIO_SETTINGS',
      'android.permission.BLUETOOTH_CONNECT',
      'android.permission.WAKE_LOCK',
    ])

    expect(manifest.manifest['uses-feature']).toEqual([
      { $: { 'android:name': 'android.hardware.camera', 'android:required': 'false' } },
      { $: { 'android:name': 'android.hardware.camera.autofocus', 'android:required': 'false' } },
    ])

    // Applying a second time produces zero duplicates
    nitroPlugin.applyAndroidManifestConfig(manifest)
    expect(manifest.manifest['uses-permission']?.length).toBe(7)
    expect(manifest.manifest['uses-feature']?.length).toBe(2)
  })

  test('applyAndroidManifestConfig respects cameraPermission: false, microphonePermission: false, enableBluetoothAudio: false', () => {
    const manifest: AndroidManifestDoc = { manifest: {} }
    nitroPlugin.applyAndroidManifestConfig(manifest, {
      cameraPermission: false,
      microphonePermission: false,
      enableBluetoothAudio: false,
    })

    const permNames = (manifest.manifest['uses-permission'] ?? []).map((p) => p.$['android:name'])
    expect(permNames).toEqual([
      'android.permission.INTERNET',
      'android.permission.ACCESS_NETWORK_STATE',
      'android.permission.MODIFY_AUDIO_SETTINGS',
      'android.permission.WAKE_LOCK',
    ])
    expect(permNames).not.toContain('android.permission.CAMERA')
    expect(permNames).not.toContain('android.permission.RECORD_AUDIO')
    expect(permNames).not.toContain('android.permission.BLUETOOTH_CONNECT')
    expect(manifest.manifest['uses-feature']).toBeUndefined()
  })

  test('applyGradlePropertiesConfig enables Prefab and raises minSdkVersion without downgrading or duplicating', () => {
    const props: GradlePropertyItem[] = [
      { type: 'comment', value: '# existing gradle properties' },
      { type: 'property', key: 'android.minSdkVersion', value: '21' },
      { type: 'property', key: 'android.buildFeatures.prefab', value: 'false' },
    ]
    nitroPlugin.applyGradlePropertiesConfig(props)

    expect(props).toEqual([
      { type: 'comment', value: '# existing gradle properties' },
      { type: 'property', key: 'android.minSdkVersion', value: '24' },
      { type: 'property', key: 'android.buildFeatures.prefab', value: 'true' },
    ])

    // Does not downgrade a higher host minSdkVersion
    const higherProps: GradlePropertyItem[] = [
      { type: 'property', key: 'android.minSdkVersion', value: '26' },
    ]
    nitroPlugin.applyGradlePropertiesConfig(higherProps)
    expect(higherProps).toEqual([
      { type: 'property', key: 'android.minSdkVersion', value: '26' },
      { type: 'property', key: 'android.buildFeatures.prefab', value: 'true' },
    ])

    // Idempotent when applied twice
    nitroPlugin.applyGradlePropertiesConfig(higherProps)
    expect(higherProps.filter((p) => p.key === 'android.buildFeatures.prefab').length).toBe(1)
    expect(higherProps.filter((p) => p.key === 'android.minSdkVersion').length).toBe(1)

    // enableAndroidPrefab: false skips prefab property
    const noPrefab: GradlePropertyItem[] = []
    nitroPlugin.applyGradlePropertiesConfig(noPrefab, { enableAndroidPrefab: false, androidMinSdkVersion: 25 })
    expect(noPrefab).toEqual([{ type: 'property', key: 'android.minSdkVersion', value: '25' }])
  })

  test('applyPodfilePropertiesConfig and applyXcodeDeploymentTargetConfig enforce minimum iOS 16.4 without downgrading', () => {
    const emptyPodProps: Record<string, string> = {}
    nitroPlugin.applyPodfilePropertiesConfig(emptyPodProps)
    expect(emptyPodProps['ios.deploymentTarget']).toBe('16.4')

    const lowerPodProps: Record<string, string> = { 'ios.deploymentTarget': '15.1' }
    nitroPlugin.applyPodfilePropertiesConfig(lowerPodProps)
    expect(lowerPodProps['ios.deploymentTarget']).toBe('16.4')

    const higherPodProps: Record<string, string> = { 'ios.deploymentTarget': '17.2' }
    nitroPlugin.applyPodfilePropertiesConfig(higherPodProps)
    expect(higherPodProps['ios.deploymentTarget']).toBe('17.2')

    const buildConfigs = {
      debug: { buildSettings: { IPHONEOS_DEPLOYMENT_TARGET: '"15.1"' } },
      release: { buildSettings: { IPHONEOS_DEPLOYMENT_TARGET: '17.0' } },
      comment: 'Debug' as unknown as { buildSettings?: Record<string, string> },
    }
    nitroPlugin.applyXcodeDeploymentTargetConfig({
      pbxXCBuildConfigurationSection: () => buildConfigs,
    })
    expect(buildConfigs.debug.buildSettings.IPHONEOS_DEPLOYMENT_TARGET).toBe('"16.4"')
    expect(buildConfigs.release.buildSettings.IPHONEOS_DEPLOYMENT_TARGET).toBe('17.0')
  })

  test('withNitroWebRTC composes all Expo mods cleanly end-to-end', () => {
    const infoPlist: Record<string, unknown> = {}
    const androidManifest: AndroidManifestDoc = { manifest: {} }
    const gradleProperties: GradlePropertyItem[] = []
    const podfileProperties: Record<string, string> = { 'ios.deploymentTarget': '15.1' }
    const xcodeConfigs = {
      app: { buildSettings: { IPHONEOS_DEPLOYMENT_TARGET: '15.1' } },
    }

    mock.module('expo/config-plugins', () => ({
      withInfoPlist: (config: Record<string, unknown>, fn: (c: Record<string, unknown>) => unknown) => {
        fn({ ...config, modResults: infoPlist })
        return config
      },
      withAndroidManifest: (config: Record<string, unknown>, fn: (c: Record<string, unknown>) => unknown) => {
        fn({ ...config, modResults: androidManifest })
        return config
      },
      withGradleProperties: (config: Record<string, unknown>, fn: (c: Record<string, unknown>) => unknown) => {
        fn({ ...config, modResults: gradleProperties })
        return config
      },
      withPodfileProperties: (config: Record<string, unknown>, fn: (c: Record<string, unknown>) => unknown) => {
        fn({ ...config, modResults: podfileProperties })
        return config
      },
      withXcodeProject: (config: Record<string, unknown>, fn: (c: Record<string, unknown>) => unknown) => {
        fn({
          ...config,
          modResults: { pbxXCBuildConfigurationSection: () => xcodeConfigs },
        })
        return config
      },
    }))

    const config = { name: 'TelehealthApp', slug: 'telehealth-app' }
    nitroPlugin(config, { enableVoipBackgroundMode: true })
    // Apply a second time to verify full plugin idempotency
    nitroPlugin(config, { enableVoipBackgroundMode: true })

    expect(infoPlist.UIBackgroundModes).toEqual(['audio', 'voip'])
    expect(androidManifest.manifest['uses-permission']?.length).toBe(7)
    expect(gradleProperties).toEqual([
      { type: 'property', key: 'android.buildFeatures.prefab', value: 'true' },
      { type: 'property', key: 'android.minSdkVersion', value: '24' },
    ])
    expect(podfileProperties['ios.deploymentTarget']).toBe('16.4')
    expect(xcodeConfigs.app.buildSettings.IPHONEOS_DEPLOYMENT_TARGET).toBe('16.4')
  })
})

describe('@scriptechn/react-native-nitro-webrtc-noise-suppression Expo CNG config plugin', () => {
  test('enables Prefab, optional build flags, and idempotent ProGuard/R8 rules', () => {
    expect(typeof noiseSuppressionPlugin).toBe('function')
    expect(noiseSuppressionPlugin.withNitroWebRTCNoiseSuppression).toBe(noiseSuppressionPlugin)

    const props: GradlePropertyItem[] = []
    noiseSuppressionPlugin.applyGradlePropertiesConfig(props)
    noiseSuppressionPlugin.applyGradlePropertiesConfig(props)
    expect(props).toEqual([{ type: 'property', key: 'android.buildFeatures.prefab', value: 'true' }])

    const overrideProps: GradlePropertyItem[] = []
    noiseSuppressionPlugin.applyGradlePropertiesConfig(overrideProps, {
      disableDeepFilterNet: true,
      androidLibDir: '/opt/dfn3-libs',
    })
    expect(overrideProps).toEqual([
      { type: 'property', key: 'android.buildFeatures.prefab', value: 'true' },
      { type: 'property', key: 'nitroDeepFilterNetDisabled', value: 'true' },
      { type: 'property', key: 'nitroDeepFilterNetLibDir', value: '/opt/dfn3-libs' },
    ])

    const initialProguard = '# Existing app rules\n-keep class com.example.** { *; }\n'
    const once = noiseSuppressionPlugin.applyProguardRules(initialProguard)
    expect(once).toContain(noiseSuppressionPlugin.PROGUARD_MARKER)
    expect(once).toContain('-keep class com.margelo.nitro.webrtcns.** { *; }')
    expect(noiseSuppressionPlugin.applyProguardRules(once)).toBe(once)

    expect(noiseSuppressionPlugin.applyProguardRules(initialProguard, { addProguardKeepRules: false })).toBe(
      initialProguard,
    )
  })

  test('withNitroWebRTCNoiseSuppression updates gradle.properties and proguard-rules.pro idempotently', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nitro-ns-plugin-'))
    try {
      const appDir = path.join(tmpDir, 'app')
      fs.mkdirSync(appDir, { recursive: true })
      const proguardPath = path.join(appDir, 'proguard-rules.pro')
      fs.writeFileSync(proguardPath, '# App rules\n', 'utf8')

      const gradleProperties: GradlePropertyItem[] = []
      mock.module('expo/config-plugins', () => ({
        withGradleProperties: (config: Record<string, unknown>, fn: (c: Record<string, unknown>) => unknown) => {
          fn({ ...config, modResults: gradleProperties })
          return config
        },
        withDangerousMod: (
          config: Record<string, unknown>,
          [_platform, fn]: [string, (c: Record<string, unknown>) => unknown],
        ) => {
          fn({ ...config, modRequest: { platformProjectRoot: tmpDir } })
          return config
        },
      }))

      const config = { name: 'TelehealthApp' }
      noiseSuppressionPlugin(config)
      const afterFirst = fs.readFileSync(proguardPath, 'utf8')
      noiseSuppressionPlugin(config)
      const afterSecond = fs.readFileSync(proguardPath, 'utf8')

      expect(gradleProperties).toEqual([
        { type: 'property', key: 'android.buildFeatures.prefab', value: 'true' },
      ])
      expect(afterFirst).toContain(noiseSuppressionPlugin.PROGUARD_MARKER)
      expect(afterSecond).toBe(afterFirst)
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })
})
