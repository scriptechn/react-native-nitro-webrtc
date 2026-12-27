#!/usr/bin/env node
/**
 * Builds, packs, validates, and optionally publishes all 4 `@scriptechn/react-native-nitro-webrtc*`
 * packages in topological order.
 *
 * Defaults to `--dry-run`. Pass `--publish` to actually publish to npm with `--access public`.
 *
 * Usage:
 *   node scripts/publish-npm.mjs                # dry-run: build, pack, verify tarballs
 *   node scripts/publish-npm.mjs --skip-build   # dry-run using existing dist/
 *   node scripts/publish-npm.mjs --publish      # build, pack, verify, and npm publish --access public
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')

const args = new Set(process.argv.slice(2))
const shouldPublish = args.has('--publish')
const skipBuild = args.has('--skip-build')

/** Topological publish order (core first, then companions). */
const PACKAGES = [
  {
    dir: 'packages/react-native-nitro-webrtc',
    native: true,
    podspec: 'NitroWebRTC.podspec',
    extraRequired: ['dist/hooks/index.js', 'dist/hooks/index.d.ts', 'app.plugin.js', 'spi/c/include/NitroWebRTCSPI/NitroWebRTCSPI.h'],
  },
  {
    dir: 'packages/react-native-nitro-webrtc-view',
    native: true,
    podspec: 'NitroWebRTCView.podspec',
    extraRequired: [],
  },
  {
    dir: 'packages/react-native-nitro-webrtc-web-compat',
    native: false,
    podspec: null,
    extraRequired: ['dist/globals.js', 'dist/globals.d.ts', 'dist/mediasoup.js', 'dist/mediasoup.d.ts'],
  },
  {
    dir: 'packages/react-native-nitro-webrtc-noise-suppression',
    native: true,
    podspec: 'NitroWebRTCNoiseSuppression.podspec',
    extraRequired: ['app.plugin.js', 'cpp/HybridNoiseSuppressor.cpp'],
  },
]

function run(cmd, cmdArgs, options = {}) {
  return execFileSync(cmd, cmdArgs, {
    cwd: options.cwd ?? repoRoot,
    encoding: 'utf8',
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    env: options.env ?? process.env,
  })
}

function assertNoProtocolLeaks(pkgName, pkgJson) {
  for (const section of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    const deps = pkgJson[section]
    if (!deps || typeof deps !== 'object') continue
    for (const [depName, range] of Object.entries(deps)) {
      if (typeof range === 'string' && (range.startsWith('workspace:') || range.startsWith('catalog:'))) {
        throw new Error(`${pkgName}: leaked ${range} in ${section}.${depName}`)
      }
    }
  }
}

/** Whether this exact version is on npm already, so a release can leave out packages that did not change. */
function isPublished(name, version) {
  try {
    return run('npm', ['view', `${name}@${version}`, 'version'], { capture: true }).trim() === version
  } catch (error) {
    if (`${error.stdout}${error.stderr}`.includes('E404')) return false
    throw error
  }
}

if (!skipBuild) {
  console.log('[publish-npm] Running workspace build...')
  run('bun', ['run', 'build'])
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nitro-webrtc-pack-'))
try {
  const tarballs = []

  for (const pkg of PACKAGES) {
    const pkgDir = path.join(repoRoot, pkg.dir)
    const rawPkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'))
    const packDest = path.join(tmpDir, rawPkg.name.replace(/^@/, '').replace(/\//g, '__'))
    fs.mkdirSync(packDest, { recursive: true })

    console.log(`[publish-npm] Packing ${rawPkg.name}@${rawPkg.version}...`)
    run('bun', ['pm', 'pack', '--destination', packDest], { cwd: pkgDir, capture: true })

    const packedFiles = fs.readdirSync(packDest).filter((f) => f.endsWith('.tgz'))
    if (packedFiles.length !== 1) {
      throw new Error(`Expected exactly 1 .tgz in ${packDest}, found ${packedFiles.length}`)
    }
    const tgzPath = path.join(packDest, packedFiles[0])
    const unpackDir = path.join(packDest, 'unpacked')
    fs.mkdirSync(unpackDir, { recursive: true })
    run('tar', ['-xzf', tgzPath, '-C', unpackDir])

    const unpackedPkgDir = path.join(unpackDir, 'package')
    const unpackedPkgJson = JSON.parse(fs.readFileSync(path.join(unpackedPkgDir, 'package.json'), 'utf8'))
    assertNoProtocolLeaks(rawPkg.name, unpackedPkgJson)

    const requiredFiles = [
      'dist/index.js',
      'dist/index.d.ts',
      'dist/package.json',
      ...pkg.extraRequired,
    ]
    if (pkg.native) {
      requiredFiles.push(
        pkg.podspec,
        'nitro.json',
        'react-native.config.js',
        'android/build.gradle',
        'android/CMakeLists.txt',
        'nitrogen/generated',
      )
    }

    for (const rel of requiredFiles) {
      const full = path.join(unpackedPkgDir, rel)
      if (!fs.existsSync(full)) {
        throw new Error(`${rawPkg.name}: packed tarball is missing required path '${rel}'`)
      }
    }

    const forbiddenFiles = [
      'Package.swift',
      'ios/Frameworks',
      'apple/DeepFilterNet.xcframework',
    ]
    for (const rel of forbiddenFiles) {
      const full = path.join(unpackedPkgDir, rel)
      if (fs.existsSync(full)) {
        throw new Error(`${rawPkg.name}: packed tarball must not contain '${rel}'`)
      }
    }

    const sizeKb = (fs.statSync(tgzPath).size / 1024).toFixed(1)
    console.log(`  ✓ ${rawPkg.name}@${rawPkg.version} (${sizeKb} kB) — dist/, metadata, and deps verified`)
    tarballs.push({ name: rawPkg.name, version: rawPkg.version, tgzPath })
  }

  if (!shouldPublish) {
    console.log('[publish-npm] Dry-run complete. Re-run with --publish to publish to npm (--access public).')
    process.exit(0)
  }

  for (const item of tarballs) {
    if (isPublished(item.name, item.version)) {
      console.log(`[publish-npm] ${item.name}@${item.version} is on npm already, skipped.`)
      continue
    }
    console.log(`[publish-npm] Publishing ${item.name}@${item.version} to npm (--access public)...`)
    run('npm', ['publish', item.tgzPath, '--access', 'public'])
  }
  console.log('[publish-npm] All 4 packages are on npm.')
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
