import type { HybridObject } from 'react-native-nitro-modules'
import type { NoiseSuppressor } from './NoiseSuppressor.nitro'
import type { NoiseSuppressionConfig } from './types/NoiseSuppressionTypes'

/**
 * Internal autolinked C++ factory HybridObject for constructing {@link NoiseSuppressor} instances
 * under Nitro Modules 0.37.x.
 */
export interface NoiseSuppressorFactory extends HybridObject<{ ios: 'c++'; android: 'c++' }> {
  create(config?: NoiseSuppressionConfig): NoiseSuppressor
}
