import { NitroModules } from 'react-native-nitro-modules'
import type { NoiseSuppressor as NoiseSuppressorSpec } from './specs/NoiseSuppressor.nitro.js'
import type { NoiseSuppressorFactory as NoiseSuppressorFactorySpec } from './specs/NoiseSuppressorFactory.nitro.js'
import type { NoiseSuppressionConfig } from './specs/types/NoiseSuppressionTypes.js'

let factoryInstance: NoiseSuppressorFactorySpec | undefined

function getNoiseSuppressorFactory(): NoiseSuppressorFactorySpec {
  if (factoryInstance === undefined) {
    factoryInstance = NitroModules.createHybridObject<NoiseSuppressorFactorySpec>(
      'NoiseSuppressorFactory'
    )
  }
  return factoryInstance
}

/** Creates a new native C++20 {@link NoiseSuppressor} HybridObject. */
export function createNoiseSuppressor(config?: NoiseSuppressionConfig): NoiseSuppressorSpec {
  return getNoiseSuppressorFactory().create(config)
}

export interface NoiseSuppressorConstructor {
  new (config?: NoiseSuppressionConfig): NoiseSuppressorSpec
}

function NoiseSuppressorCtor(config?: NoiseSuppressionConfig): NoiseSuppressorSpec {
  return createNoiseSuppressor(config)
}

export type NoiseSuppressor = NoiseSuppressorSpec

/**
 * Constructible C++20 post-AEC neural noise suppressor backed by `NitroAudioBridge` (`NWA1`).
 * Calling `new NoiseSuppressor(config?)` returns the underlying native Nitro HybridObject directly.
 */
export const NoiseSuppressor: NoiseSuppressorConstructor =
  NoiseSuppressorCtor as unknown as NoiseSuppressorConstructor
