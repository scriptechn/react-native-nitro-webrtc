/**
 * End-to-end `mediasoup-client` tests against the web-compat shim.
 *
 * The real `mediasoup-client` `Device` and its real `Chrome111` / `ReactNative106` handlers drive
 * the shim's `RTCPeerConnection`, which drives fake native HybridObjects (see
 * `./support/FakeNativeWebRTC.ts`) that speak Chromium-shaped SDP. Nothing in mediasoup-client is
 * mocked: device loading, capability negotiation, SDP offer/answer, MID handling, simulcast/SVC
 * encodings, DataChannels, pausing and closing all run for real.
 */
import { afterEach, beforeAll, describe, expect, mock, test } from 'bun:test'
import type { ProducerOptions, RtpCapabilities, RtpParameters } from 'mediasoup-client/types'

/** mediasoup-client's DOM `MediaStreamTrack`; the shim's track is structurally what it uses at runtime. */
type MediasoupTrack = NonNullable<ProducerOptions['track']>
import {
  DEPENDENCY_DESCRIPTOR_URI,
  FakeNativePeerConnection,
  FakeNativeTrack,
  FakeNativeTransceiver,
  asNativePeerConnection,
  asNativeTrack,
} from './support/FakeNativeWebRTC'

// The core package needs React Native + JSI at runtime. The shim only touches these exports, and the
// peer connection under test is injected explicitly below, so a minimal module stub is enough.
mock.module('@scriptechn/react-native-nitro-webrtc', () => ({
  PeerConnection: class {
    constructor() {
      throw new Error('tests inject FakeNativePeerConnection explicitly')
    }
  },
  RtpTransceiver: {
    getCapabilities: () => [],
  },
  MediaDevices: {
    getUserMedia: async () => ({}),
    enumerateDevices: async () => [],
  },
}))

const shim = await import('../src/index')
const { Device } = await import('mediasoup-client')

/**
 * The shim's `RTCPeerConnection` with a fake native `PeerConnection` injected through its second
 * constructor argument, exactly where the real native HybridObject would be created.
 */
class TestRTCPeerConnection extends shim.RTCPeerConnection {
  readonly fake: FakeNativePeerConnection

  constructor(configuration?: ConstructorParameters<typeof shim.RTCPeerConnection>[0]) {
    const fake = new FakeNativePeerConnection({})
    super(configuration, asNativePeerConnection(fake))
    this.fake = fake
  }
}

const g = globalThis as Record<string, unknown>
const originalNavigator = g.navigator

function installGlobals({ reactNative }: { reactNative: boolean }) {
  g.navigator = reactNative ? { product: 'ReactNative' } : {}
  shim.registerWebRTCGlobals()
  g.RTCPeerConnection = TestRTCPeerConnection
}

afterEach(() => {
  FakeNativePeerConnection.instances.length = 0
})

beforeAll(() => {
  installGlobals({ reactNative: true })
})

// A mediasoup v3 router with Opus, VP8, VP9, H264 and AV1 (each video codec with RTX).
const ROUTER_RTP_CAPABILITIES: RtpCapabilities = {
  codecs: [
    {
      kind: 'audio',
      mimeType: 'audio/opus',
      preferredPayloadType: 100,
      clockRate: 48000,
      channels: 2,
      parameters: { useinbandfec: 1 },
      rtcpFeedback: [{ type: 'nack' }, { type: 'transport-cc' }],
    },
    ...(
      [
        ['video/VP8', 101, {}],
        ['video/VP9', 103, { 'profile-id': 0 }],
        ['video/H264', 105, { 'packetization-mode': 1, 'profile-level-id': '42e01f', 'level-asymmetry-allowed': 1 }],
        ['video/AV1', 107, {}],
      ] as const
    ).flatMap(([mimeType, pt, parameters]) => [
      {
        kind: 'video' as const,
        mimeType,
        preferredPayloadType: pt,
        clockRate: 90000,
        parameters: { ...parameters },
        rtcpFeedback: [
          { type: 'nack' },
          { type: 'nack', parameter: 'pli' },
          { type: 'ccm', parameter: 'fir' },
          { type: 'goog-remb' },
          { type: 'transport-cc' },
        ],
      },
      {
        kind: 'video' as const,
        mimeType: 'video/rtx',
        preferredPayloadType: pt + 1,
        clockRate: 90000,
        parameters: { apt: pt },
        rtcpFeedback: [],
      },
    ]),
  ],
  headerExtensions: [
    { kind: 'audio', uri: 'urn:ietf:params:rtp-hdrext:sdes:mid', preferredId: 1, preferredEncrypt: false, direction: 'sendrecv' },
    { kind: 'video', uri: 'urn:ietf:params:rtp-hdrext:sdes:mid', preferredId: 1, preferredEncrypt: false, direction: 'sendrecv' },
    { kind: 'video', uri: 'urn:ietf:params:rtp-hdrext:sdes:rtp-stream-id', preferredId: 2, preferredEncrypt: false, direction: 'recvonly' },
    { kind: 'video', uri: 'urn:ietf:params:rtp-hdrext:sdes:repaired-rtp-stream-id', preferredId: 3, preferredEncrypt: false, direction: 'recvonly' },
    { kind: 'audio', uri: 'http://www.webrtc.org/experiments/rtp-hdrext/abs-send-time', preferredId: 4, preferredEncrypt: false, direction: 'sendrecv' },
    { kind: 'video', uri: 'http://www.webrtc.org/experiments/rtp-hdrext/abs-send-time', preferredId: 4, preferredEncrypt: false, direction: 'sendrecv' },
    { kind: 'video', uri: 'http://www.ietf.org/id/draft-holmer-rmcat-transport-wide-cc-extensions-01', preferredId: 5, preferredEncrypt: false, direction: 'sendrecv' },
    { kind: 'video', uri: DEPENDENCY_DESCRIPTOR_URI, preferredId: 8, preferredEncrypt: false, direction: 'sendrecv' },
    { kind: 'audio', uri: 'urn:ietf:params:rtp-hdrext:ssrc-audio-level', preferredId: 10, preferredEncrypt: false, direction: 'sendrecv' },
    { kind: 'video', uri: 'urn:3gpp:video-orientation', preferredId: 11, preferredEncrypt: false, direction: 'sendrecv' },
  ],
}

const TRANSPORT_REMOTE_PARAMETERS = {
  iceParameters: { usernameFragment: 'server-ufrag', password: 'server-password-0123456789', iceLite: true },
  iceCandidates: [
    {
      foundation: 'udpcandidate',
      priority: 1078862079,
      address: '203.0.113.10',
      ip: '203.0.113.10',
      protocol: 'udp' as const,
      port: 40000,
      type: 'host' as const,
    },
  ],
  dtlsParameters: {
    role: 'auto' as const,
    fingerprints: [
      {
        algorithm: 'sha-256' as const,
        value: '11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00',
      },
    ],
  },
  sctpParameters: { port: 5000, maxSendMessageSize: 262144, maxReceiveMessageSize: 262144 },
}

function localTrack(kind: 'audio' | 'video') {
  const native = new FakeNativeTrack(kind)
  return { native, track: new shim.MediaStreamTrack(asNativeTrack(native)) }
}

/** Lets mediasoup-client's AwaitQueue finish background work (e.g. the video "probator" consumer). */
async function settle(pc: FakeNativePeerConnection) {
  for (let i = 0; i < 50 && pc.signalingState !== 'stable'; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function lastPeerConnection(): FakeNativePeerConnection {
  const pc = FakeNativePeerConnection.instances.at(-1)
  if (pc === undefined) throw new Error('no peer connection created')
  return pc
}

async function loadDevice(options: ConstructorParameters<typeof Device>[0]) {
  const device = new Device(options)
  await device.load({ routerRtpCapabilities: ROUTER_RTP_CAPABILITIES })
  return device
}

function createSendTransport(device: InstanceType<typeof Device>) {
  const transport = device.createSendTransport({ id: 'send-transport', ...TRANSPORT_REMOTE_PARAMETERS })
  const connects: Array<{ role?: string; fingerprints: unknown[] }> = []
  const produces: Array<{ kind: string; rtpParameters: RtpParameters }> = []
  transport.on('connect', ({ dtlsParameters }, callback) => {
    connects.push(dtlsParameters)
    callback()
  })
  transport.on('produce', ({ kind, rtpParameters }, callback) => {
    produces.push({ kind, rtpParameters })
    callback({ id: `producer-${produces.length}` })
  })
  transport.on('producedata', (_params, callback) => {
    callback({ id: 'data-producer-1' })
  })
  return { transport, connects, produces, pc: () => lastPeerConnection() }
}

function sendTransceiverFor(pc: FakeNativePeerConnection, mid: string): FakeNativeTransceiver {
  const transceiver = pc.transceivers.find((t) => t.mid === mid)
  if (transceiver === undefined) throw new Error(`no native transceiver with mid ${mid}`)
  return transceiver
}

describe('mediasoup-client Device with handlerName "Chrome111" (recommended)', () => {
  test('createMediasoupHandlerConfig() selects Chrome111 and the Device loads Chromium capabilities incl. Dependency Descriptor', async () => {
    const config = shim.createMediasoupHandlerConfig()
    expect(config).toEqual({ handlerName: 'Chrome111' })
    expect(shim.MEDIASOUP_RECOMMENDED_HANDLER).toBe('Chrome111')

    const device = await loadDevice(config)
    expect(device.handlerName).toBe('Chrome111')
    expect(device.loaded).toBe(true)
    expect(device.canProduce('audio')).toBe(true)
    expect(device.canProduce('video')).toBe(true)

    const codecs = device.rtpCapabilities.codecs!.map((c) => c.mimeType)
    expect(codecs).toEqual(expect.arrayContaining(['audio/opus', 'video/VP8', 'video/VP9', 'video/H264', 'video/AV1']))
    // Chrome111 probes with scalabilityMode: 'L3T3', so Chromium offers the Dependency Descriptor.
    const extensionUris = device.rtpCapabilities.headerExtensions!.map((e) => e.uri)
    expect(extensionUris).toContain(DEPENDENCY_DESCRIPTOR_URI)

    // The capability probe peer connection was closed again.
    expect(FakeNativePeerConnection.instances.every((pc) => pc.closed)).toBe(true)
  })

  test('produces Opus, AV1 SVC (L3T3_KEY) and VP8 simulcast through real SDP negotiation', async () => {
    const device = await loadDevice(shim.createMediasoupHandlerConfig())
    const { transport, connects, produces, pc } = createSendTransport(device)

    const audio = localTrack('audio')
    const audioProducer = await transport.produce({ track: audio.track as unknown as MediasoupTrack })
    expect(audioProducer.kind).toBe('audio')
    expect(audioProducer.rtpParameters.mid).toBe('0')
    expect(audioProducer.rtpParameters.codecs[0]!.mimeType.toLowerCase()).toBe('audio/opus')
    expect(audioProducer.rtpParameters.encodings![0]!.ssrc).toBeGreaterThan(0)
    expect(audioProducer.rtpParameters.rtcp!.cname).toBeTruthy()

    // DTLS connected once, as client, with the local fingerprint parsed from the shim's SDP.
    expect(connects).toHaveLength(1)
    expect(connects[0]!.role).toBe('client')
    expect(connects[0]!.fingerprints).toHaveLength(1)

    // SVC: one encoding with a spatial scalability mode, AV1, Dependency Descriptor negotiated.
    const av1 = device.rtpCapabilities.codecs!.find((c) => c.mimeType.toLowerCase() === 'video/av1')!
    const svcVideo = localTrack('video')
    const svcProducer = await transport.produce({
      track: svcVideo.track as unknown as MediasoupTrack,
      codec: av1,
      encodings: [{ scalabilityMode: 'L3T3_KEY', maxBitrate: 2_500_000 }],
    })
    expect(svcProducer.rtpParameters.mid).toBe('1')
    expect(svcProducer.rtpParameters.codecs[0]!.mimeType.toLowerCase()).toBe('video/av1')
    expect(svcProducer.rtpParameters.encodings).toHaveLength(1)
    expect(svcProducer.rtpParameters.encodings![0]!.scalabilityMode).toBe('L3T3_KEY')
    expect(svcProducer.rtpParameters.headerExtensions!.map((e) => e.uri)).toContain(DEPENDENCY_DESCRIPTOR_URI)
    // The shim forwarded scalabilityMode + maxBitrate (-> maxBitrateBps) to the native transceiver.
    const svcNative = sendTransceiverFor(pc(), '1')
    expect(svcNative.init?.direction).toBe('sendonly')
    expect(svcNative.init?.sendEncodings).toEqual([{ active: true, scalabilityMode: 'L3T3_KEY', maxBitrateBps: 2_500_000 }])

    // Simulcast: Chrome111 assigns rids r0..r2 and forces L1T3 on every layer.
    const vp8 = device.rtpCapabilities.codecs!.find((c) => c.mimeType.toLowerCase() === 'video/vp8')!
    const simulcastVideo = localTrack('video')
    const simulcastProducer = await transport.produce({
      track: simulcastVideo.track as unknown as MediasoupTrack,
      codec: vp8,
      encodings: [
        { scaleResolutionDownBy: 4, maxBitrate: 150_000 },
        { scaleResolutionDownBy: 2, maxBitrate: 500_000 },
        { scaleResolutionDownBy: 1, maxBitrate: 1_500_000 },
      ],
    })
    expect(simulcastProducer.rtpParameters.mid).toBe('2')
    expect(simulcastProducer.rtpParameters.encodings!.map((e) => e.rid)).toEqual(['r0', 'r1', 'r2'])
    const simulcastNative = sendTransceiverFor(pc(), '2')
    expect(simulcastNative.init?.sendEncodings?.map((e) => [e.rid, e.scalabilityMode, e.scaleResolutionDownBy])).toEqual([
      ['r0', 'L1T3', 4],
      ['r1', 'L1T3', 2],
      ['r2', 'L1T3', 1],
    ])
    // The local offer carried RID simulcast for that m-section.
    const simulcastSection = pc().parsedLocalDescription!.media.find((m) => String(m.mid) === '2')!
    expect(simulcastSection.simulcast?.list1).toBe('r0;r1;r2')

    expect(produces.map((p) => p.kind)).toEqual(['audio', 'video', 'video'])
    expect(pc().signalingState).toBe('stable')

    // setMaxSpatialLayer() -> sender.getParameters()/setParameters() round trip through the shim.
    await simulcastProducer.setMaxSpatialLayer(0)
    const sender = simulcastNative.sender
    expect(sender.setParametersCalls.at(-1)!.encodings.map((e) => e.active)).toEqual([true, false, false])

    // Pausing disables the local track; closing stops sending and renegotiates.
    simulcastProducer.pause()
    expect(simulcastVideo.native.enabled).toBe(false)
    simulcastProducer.close()
    await Promise.resolve()
    expect(simulcastVideo.native.stopCount).toBeGreaterThanOrEqual(1)

    transport.close()
    expect(pc().closed).toBe(true)
  })

  test('produceData() opens a negotiated SCTP DataChannel and reports pc.sctp limits', async () => {
    const device = await loadDevice(shim.createMediasoupHandlerConfig())
    const { transport, pc } = createSendTransport(device)

    expect(transport.handler.getDataChannelMaxMessageSize?.() ?? 262144).toBe(262144)

    const dataProducer = await transport.produceData({ ordered: false, maxRetransmits: 1, label: 'chat' })
    expect(dataProducer.sctpStreamParameters.streamId).toBe(0)
    expect(dataProducer.label).toBe('chat')

    const native = pc()
    expect(native.dataChannels).toHaveLength(1)
    expect(native.dataChannels[0]!.init).toMatchObject({ negotiated: true, id: 0, ordered: false, maxRetransmits: 1 })
    expect(native.parsedLocalDescription!.media.some((m) => m.type === 'application')).toBe(true)

    transport.close()
  })

  test('consumes a remote VP8 track: remote offer -> local answer -> receiver track', async () => {
    const device = await loadDevice(shim.createMediasoupHandlerConfig())
    const recvTransport = device.createRecvTransport({ id: 'recv-transport', ...TRANSPORT_REMOTE_PARAMETERS })
    const connects: Array<{ role?: string }> = []
    recvTransport.on('connect', ({ dtlsParameters }, callback) => {
      connects.push(dtlsParameters)
      callback()
    })

    const consumer = await recvTransport.consume({
      id: 'consumer-1',
      producerId: 'remote-producer-1',
      kind: 'video',
      rtpParameters: {
        codecs: [
          {
            mimeType: 'video/VP8',
            payloadType: 101,
            clockRate: 90000,
            parameters: {},
            rtcpFeedback: [{ type: 'nack' }, { type: 'nack', parameter: 'pli' }, { type: 'transport-cc' }],
          },
          { mimeType: 'video/rtx', payloadType: 102, clockRate: 90000, parameters: { apt: 101 }, rtcpFeedback: [] },
        ],
        headerExtensions: [
          { uri: 'urn:ietf:params:rtp-hdrext:sdes:mid', id: 1, encrypt: false, parameters: {} },
          { uri: 'http://www.ietf.org/id/draft-holmer-rmcat-transport-wide-cc-extensions-01', id: 5, encrypt: false, parameters: {} },
        ],
        encodings: [{ ssrc: 22222222, rtx: { ssrc: 22222223 } }],
        rtcp: { cname: 'remote-cname', reducedSize: true },
      },
    })

    expect(consumer.kind).toBe('video')
    expect(consumer.track).toBeInstanceOf(shim.MediaStreamTrack)
    expect(consumer.track.kind).toBe('video')
    expect(consumer.rtpReceiver).toBeInstanceOf(shim.CompatRTCRtpReceiver)
    expect(connects).toEqual([expect.objectContaining({ role: 'client' })])

    const pc = lastPeerConnection()
    // The first video consumer also makes mediasoup-client negotiate its RTP "probator" in the background.
    await settle(pc)
    expect(pc.signalingState).toBe('stable')
    expect(pc.transceivers.map((t) => t.mid)).toEqual(['0', 'probator'])
    expect(pc.calls).toEqual(
      expect.arrayContaining(['setRemoteDescription(offer)', 'createAnswer', 'setLocalDescription(answer)'])
    )
    const answerVideo = pc.parsedLocalDescription!.media.find((m) => m.type === 'video')!
    expect(answerVideo.direction).toBe('recvonly')
    expect(answerVideo.setup).toBe('active')

    consumer.pause()
    expect(consumer.track.enabled).toBe(false)
    consumer.resume()
    expect(consumer.track.enabled).toBe(true)

    consumer.close()
    recvTransport.close()
    expect(pc.closed).toBe(true)
  })
})

describe('mediasoup-client Device auto-detection on React Native', () => {
  test('new Device() detects ReactNative106 and negotiates through the shim (release() is supported)', async () => {
    installGlobals({ reactNative: true })
    const device = await loadDevice(undefined)
    expect(device.handlerName).toBe('ReactNative106')

    // ReactNative106 does not probe with scalabilityMode, so there is no Dependency Descriptor:
    // this is why createMediasoupHandlerConfig() picks Chrome111.
    expect(device.rtpCapabilities.headerExtensions!.map((e) => e.uri)).not.toContain(DEPENDENCY_DESCRIPTOR_URI)

    const { transport, produces } = createSendTransport(device)
    const audio = localTrack('audio')
    // stopTracks: false keeps track ownership with the app, so only release() could stop it.
    const producer = await transport.produce({ track: audio.track as unknown as MediasoupTrack, stopTracks: false })
    expect(producer.rtpParameters.mid).toBe('0')
    expect(produces).toHaveLength(1)

    // close() calls the react-native-webrtc-only `MediaStream.release(false)`: it must not throw,
    // and must not stop tracks that the app still owns.
    transport.close()
    expect(lastPeerConnection().closed).toBe(true)
    expect(audio.native.stopCount).toBe(0)
  })

  test('Device.factory() async detection also resolves to ReactNative106', async () => {
    installGlobals({ reactNative: true })
    const device = await Device.factory()
    expect(device.handlerName).toBe('ReactNative106')
  })

  test('auto-detection reports the missing globals until registerWebRTCGlobals() runs', () => {
    g.navigator = { product: 'ReactNative' }
    const saved = g.RTCPeerConnection
    delete g.RTCPeerConnection
    try {
      expect(() => new Device()).toThrow(/not supported/i)
    } finally {
      g.RTCPeerConnection = saved
      installGlobals({ reactNative: true })
    }
  })
})

describe('mediasoup compatibility surface', () => {
  test('RTCPeerConnection.sctp exposes Chromium SCTP limits and tracks connection state', () => {
    const native = new FakeNativePeerConnection({})
    const pc = new shim.RTCPeerConnection(undefined, asNativePeerConnection(native))
    expect(pc.sctp).toBeInstanceOf(shim.RTCSctpTransport)
    expect(pc.sctp.maxChannels).toBe(65536)
    expect(pc.sctp.maxMessageSize).toBe(262144)
    expect(pc.sctp.state).toBe('connecting')
    native.connectionState = 'connected'
    expect(pc.sctp.state).toBe('connected')
    pc.close()
    expect(pc.sctp.state).toBe('closed')
    expect(pc.sctp).toBe(pc.sctp)
  })

  test('MediaStream.release() is a no-op by default and stops tracks only when asked', () => {
    const a = localTrack('audio')
    const v = localTrack('video')
    const stream = new shim.MediaStream([a.track, v.track])
    stream.release()
    stream.release(false)
    expect(a.native.stopCount).toBe(0)
    expect(stream.getTracks()).toHaveLength(2)
    stream.release(true)
    expect(a.native.stopCount).toBe(1)
    expect(v.native.stopCount).toBe(1)
  })

  test('createMediasoupHandlerConfig() keeps existing globals and honours options', () => {
    const marker = class {}
    g.RTCPeerConnection = marker
    expect(shim.createMediasoupHandlerConfig({ handlerName: 'ReactNative106' })).toEqual({ handlerName: 'ReactNative106' })
    expect(g.RTCPeerConnection).toBe(marker)

    delete g.RTCPeerConnection
    shim.createMediasoupHandlerConfig({ registerGlobals: false })
    expect(g.RTCPeerConnection).toBeUndefined()
    shim.createMediasoupHandlerConfig()
    expect(g.RTCPeerConnection).toBe(shim.RTCPeerConnection)
    expect(g.RTCSctpTransport).toBe(shim.RTCSctpTransport)

    installGlobals({ reactNative: true })
  })
})

process.on('exit', () => {
  g.navigator = originalNavigator
})
