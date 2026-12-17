import { callback, getHostComponent, type ViewConfig } from 'react-native-nitro-modules'
import type {
  NativeRTCVideoViewMethods,
  NativeRTCVideoViewProps,
} from './specs/NativeRTCVideoView.nitro.js'

/**
 * Mirrors `nitrogen/generated/shared/json/NativeRTCVideoViewConfig.json`.
 * Kept inline so compiled ESM `dist/` works cleanly in Metro and Node without JSON import assertions.
 */
export const NATIVE_RTC_VIDEO_VIEW_CONFIG = {
  uiViewClassName: 'NativeRTCVideoView',
  supportsRawText: false,
  bubblingEventTypes: {},
  directEventTypes: {},
  validAttributes: {
    trackId: true,
    mirror: true,
    objectFit: true,
    androidRenderMode: true,
    onFirstFrameRendered: true,
    onVideoSizeChanged: true,
    hybridRef: true,
  },
} as const

function createViewConfig(): ViewConfig<NativeRTCVideoViewProps> {
  return {
    uiViewClassName: NATIVE_RTC_VIDEO_VIEW_CONFIG.uiViewClassName,
    supportsRawText: NATIVE_RTC_VIDEO_VIEW_CONFIG.supportsRawText,
    bubblingEventTypes: { ...NATIVE_RTC_VIDEO_VIEW_CONFIG.bubblingEventTypes },
    directEventTypes: { ...NATIVE_RTC_VIDEO_VIEW_CONFIG.directEventTypes },
    validAttributes: { ...NATIVE_RTC_VIDEO_VIEW_CONFIG.validAttributes },
  }
}

export const NativeRTCVideoViewComponent = getHostComponent<
  NativeRTCVideoViewProps,
  NativeRTCVideoViewMethods
>('NativeRTCVideoView', createViewConfig)

export { callback as wrapNitroCallback }
