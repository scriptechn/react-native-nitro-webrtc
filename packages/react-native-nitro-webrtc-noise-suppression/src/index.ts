export {
  NoiseSuppressor,
  createNoiseSuppressor,
  type NoiseSuppressorConstructor,
} from './native.js'
export { NoiseSuppressionBackend } from './specs/types/NoiseSuppressionTypes.js'
export type {
  NoiseSuppressionConfig,
  NoiseSuppressionStats,
} from './specs/types/NoiseSuppressionTypes.js'
export {
  attachNoiseSuppressor,
  isNativeNoiseSuppressionSupported,
  type AudioBridgeHost,
  type NoiseSuppressorAttachment,
} from './attachNoiseSuppressor.js'
