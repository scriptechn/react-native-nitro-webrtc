/**
 * JS-side tests for `<RTCVideoView />`.
 *
 * The Nitrogen-generated Fabric host component (`NativeRTCVideoViewComponent`) is replaced by a plain
 * React component that records the props it receives and hands a fake `NativeRTCVideoView` to `hybridRef`,
 * which is what the real host component does after the native view is created.
 */
import { afterEach, beforeAll, describe, expect, mock, test } from 'bun:test'
import { createElement, act, type Ref } from 'react'
import type { ReactTestRenderer } from 'react-test-renderer'
import type { RTCVideoViewProps, RTCVideoViewRef } from '../src/RTCVideoView'
import type { NativeRTCVideoView } from '../src/specs/NativeRTCVideoView.nitro'
import type { VideoDimensions } from '../src/specs/types/VideoViewTypes'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// react-test-renderer logs a deprecation notice on every create(); keep the test output readable.
const consoleError = console.error
console.error = (...args: unknown[]) => {
  if (typeof args[0] === 'string' && args[0].startsWith('react-test-renderer is deprecated')) return
  consoleError(...args)
}

type HostProps = Record<string, unknown> & { hybridRef?: (view: NativeRTCVideoView) => void }

const hostRenders: HostProps[] = []
let fakeView: NativeRTCVideoView & { captureCalls: number }

function createFakeView(): NativeRTCVideoView & { captureCalls: number } {
  const view = {
    name: 'NativeRTCVideoView',
    captureCalls: 0,
    captureFrameToFile() {
      view.captureCalls++
      return Promise.resolve('/tmp/frame.png')
    },
  }
  return view as unknown as NativeRTCVideoView & { captureCalls: number }
}

mock.module(new URL('../src/specs/NativeRTCVideoView.nitro.ts', import.meta.url).pathname, () => ({
  NativeRTCVideoViewComponent: function NativeRTCVideoViewComponent(props: HostProps) {
    hostRenders.push(props)
    props.hybridRef?.(fakeView)
    return createElement('NativeRTCVideoView', null)
  },
}))

let RTCVideoView: (props: RTCVideoViewProps) => unknown
let TestRenderer: typeof import('react-test-renderer')

beforeAll(async () => {
  // Imported after the mock is registered so RTCVideoView binds to the fake host component.
  ;({ RTCVideoView } = await import('../src/RTCVideoView'))
  TestRenderer = await import('react-test-renderer')
})

let renderer: ReactTestRenderer | undefined

afterEach(() => {
  if (renderer != null) act(() => renderer?.unmount())
  renderer = undefined
  hostRenders.length = 0
})

function render(props: RTCVideoViewProps): ReactTestRenderer {
  fakeView = createFakeView()
  act(() => {
    renderer = TestRenderer.create(createElement(RTCVideoView as never, props))
  })
  return renderer!
}

function rerender(props: RTCVideoViewProps) {
  act(() => renderer!.update(createElement(RTCVideoView as never, props)))
}

const lastHostProps = () => hostRenders.at(-1)!

describe('RTCVideoView', () => {
  test('applies defaults and forwards ViewProps', () => {
    render({ trackId: 'video-1', testID: 'remote', style: { flex: 1 } })
    const props = lastHostProps()
    expect(props.trackId).toBe('video-1')
    expect(props.mirror).toBe(false)
    expect(props.objectFit).toBe('cover')
    expect(props.androidRenderMode).toBe('texture')
    expect(props.testID).toBe('remote')
    expect(props.style).toEqual({ flex: 1 })
    expect(typeof props.hybridRef).toBe('function')
    expect(props.onFirstFrameRendered).toBeUndefined()
    expect(props.onVideoSizeChanged).toBeUndefined()
  })

  test('track takes precedence over trackId, and empty ids become undefined', () => {
    render({ track: { id: 'from-track' }, trackId: 'ignored', mirror: true, objectFit: 'contain', androidRenderMode: 'surface' })
    expect(lastHostProps()).toMatchObject({
      trackId: 'from-track',
      mirror: true,
      objectFit: 'contain',
      androidRenderMode: 'surface',
    })

    rerender({ track: null, trackId: '' })
    expect(lastHostProps().trackId).toBeUndefined()

    rerender({ trackId: null })
    expect(lastHostProps().trackId).toBeUndefined()
  })

  test('native callbacks keep a stable identity and always call the latest handler', () => {
    const firstCalls: string[] = []
    const sizes: VideoDimensions[] = []
    render({
      trackId: 'v',
      onFirstFrameRendered: () => firstCalls.push('a'),
      onVideoSizeChanged: (d) => sizes.push(d),
    })
    const firstFrame = lastHostProps().onFirstFrameRendered as () => void
    const videoSize = lastHostProps().onVideoSizeChanged as (d: VideoDimensions) => void

    rerender({
      trackId: 'v',
      onFirstFrameRendered: () => firstCalls.push('b'),
      onVideoSizeChanged: (d) => sizes.push({ ...d, rotation: d.rotation + 1 }),
    })
    expect(lastHostProps().onFirstFrameRendered).toBe(firstFrame)
    expect(lastHostProps().onVideoSizeChanged).toBe(videoSize)

    firstFrame()
    videoSize({ width: 1280, height: 720, rotation: 90 })
    expect(firstCalls).toEqual(['b'])
    expect(sizes).toEqual([{ width: 1280, height: 720, rotation: 91 }])

    // Removing a handler removes the native callback, so native stops dispatching events.
    rerender({ trackId: 'v' })
    expect(lastHostProps().onFirstFrameRendered).toBeUndefined()
    expect(lastHostProps().onVideoSizeChanged).toBeUndefined()
  })

  test('ref exposes captureFrameToFile() and the hybrid view', async () => {
    let handle: RTCVideoViewRef | null = null
    const ref: Ref<RTCVideoViewRef> = (value) => {
      handle = value
    }
    render({ trackId: 'v', ref })

    expect(handle).not.toBeNull()
    expect(handle!.hybridView).toBe(fakeView)
    await expect(handle!.captureFrameToFile()).resolves.toBe('/tmp/frame.png')
    expect(fakeView.captureCalls).toBe(1)
  })

  test('captureFrameToFile() rejects once the view is unmounted', async () => {
    let handle: RTCVideoViewRef | null = null
    render({
      trackId: 'v',
      ref: (value) => {
        if (value != null) handle = value
      },
    })
    const captured = handle!
    act(() => renderer!.unmount())
    renderer = undefined

    expect(captured.hybridView).toBeNull()
    await expect(captured.captureFrameToFile()).rejects.toThrow('RTCVideoView is not mounted.')
  })
})
