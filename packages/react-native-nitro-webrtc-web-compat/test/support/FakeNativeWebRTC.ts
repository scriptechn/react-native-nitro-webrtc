/**
 * Fake native WebRTC HybridObjects for unit tests.
 *
 * They implement the JavaScript surface of `@scriptechn/react-native-nitro-webrtc`'s native
 * `PeerConnection`, `RtpTransceiver`, `RtpSender`, `RtpReceiver`, `MediaStreamTrack` and
 * `DataChannel` HybridObjects, and behave like Chromium M159 at the SDP level: unified-plan offers
 * and answers with BUNDLE, `extmap-allow-mixed`, Chrome payload types and header extension ids,
 * RID simulcast, the Dependency Descriptor extension when `scalabilityMode` is requested,
 * SCTP `m=application` sections, signaling state transitions and MID assignment.
 *
 * That is enough for `mediasoup-client`'s real `Chrome111` and `ReactNative106` handlers to run
 * their full SDP negotiation against the web-compat shim.
 */
import * as sdpTransform from 'sdp-transform'
import type {
  DataChannel,
  DataChannelInit,
  DataChannelState,
  IceCandidate,
  MediaKind,
  MediaStreamTrack as NativeMediaStreamTrack,
  PeerConnection,
  PeerConnectionState,
  RTCConfiguration,
  RtpEncodingParameters,
  RtpSendParameters,
  RtpTransceiverInit,
  SessionDescription,
  SignalingState,
  TrackEvent,
  TransceiverDirection,
} from '@scriptechn/react-native-nitro-webrtc'

type Listener<T extends unknown[] = []> = (...args: T) => void

class ListenerSet<T extends unknown[] = []> {
  private readonly listeners = new Set<Listener<T>>()

  add(listener: Listener<T>) {
    this.listeners.add(listener)
    return { remove: () => void this.listeners.delete(listener) }
  }

  emit(...args: T) {
    for (const listener of Array.from(this.listeners)) listener(...args)
  }
}

let nextId = 1
const uid = (prefix: string) => `${prefix}-${nextId++}`
let nextSsrc = 100_000

// ---------------------------------------------------------------------------------------------
// MediaStreamTrack
// ---------------------------------------------------------------------------------------------

export class FakeNativeTrack {
  readonly id: string
  readonly kind: MediaKind
  readonly label: string
  readonly isLocal: boolean
  muted = false
  enabled = true
  readyState: 'live' | 'ended' = 'live'
  stopCount = 0
  private readonly ended = new ListenerSet()
  private readonly mute = new ListenerSet<[boolean]>()

  constructor(kind: MediaKind, opts: { id?: string; isLocal?: boolean } = {}) {
    this.kind = kind
    this.id = opts.id ?? uid(`${kind}-track`)
    this.label = `${kind}:${this.id}`
    this.isLocal = opts.isLocal ?? true
  }

  stop() {
    this.stopCount += 1
    if (this.readyState === 'ended') return
    this.readyState = 'ended'
  }

  addOnEndedListener(listener: () => void) {
    return this.ended.add(listener)
  }

  addOnMuteChangeListener(listener: (muted: boolean) => void) {
    return this.mute.add(listener)
  }

  /** Simulates the remote side ending the track. */
  emitEnded() {
    this.readyState = 'ended'
    this.ended.emit()
  }
}

export const asNativeTrack = (track: FakeNativeTrack) => track as unknown as NativeMediaStreamTrack

// ---------------------------------------------------------------------------------------------
// RtpSender / RtpReceiver / RtpTransceiver
// ---------------------------------------------------------------------------------------------

export class FakeNativeSender {
  readonly id = uid('sender')
  readonly supportsNativeFrameEncryption = true
  readonly supportsNativeFrameTransform = true
  readonly requiresFrameEncryption = false
  track: NativeMediaStreamTrack | undefined
  parameters: RtpSendParameters
  readonly setParametersCalls: RtpSendParameters[] = []
  readonly replaceTrackCalls: Array<NativeMediaStreamTrack | undefined> = []

  constructor(track: NativeMediaStreamTrack | undefined, encodings: RtpEncodingParameters[]) {
    this.track = track
    this.parameters = { encodings: encodings.map((e) => ({ ...e })) }
  }

  async replaceTrack(track?: NativeMediaStreamTrack) {
    this.replaceTrackCalls.push(track)
    this.track = track
  }

  getParameters(): RtpSendParameters {
    return { ...this.parameters, encodings: this.parameters.encodings.map((e) => ({ ...e })) }
  }

  async setParameters(parameters: RtpSendParameters) {
    this.setParametersCalls.push(parameters)
    this.parameters = { ...parameters, encodings: parameters.encodings.map((e) => ({ ...e })) }
  }

  async getStats() {
    return { entries: [{ id: `outbound-${this.id}`, type: 'outbound-rtp', timestampMs: 1, values: { packetsSent: 42 } }] }
  }

  setNativeFrameEncryptor() {}
  setNativeFrameTransformer() {}
}

export class FakeNativeReceiver {
  readonly id = uid('receiver')
  readonly supportsNativeFrameDecryption = true
  readonly supportsNativeFrameTransform = true
  track: NativeMediaStreamTrack

  constructor(track: FakeNativeTrack) {
    this.track = asNativeTrack(track)
  }

  async getStats() {
    return { entries: [{ id: `inbound-${this.id}`, type: 'inbound-rtp', timestampMs: 1, values: { packetsReceived: 7 } }] }
  }
}

export class FakeNativeTransceiver {
  mid: string | undefined
  /** MID written into the last local offer, applied to `mid` by setLocalDescription(). */
  pendingMid: string | undefined
  readonly mediaType: MediaKind
  direction: TransceiverDirection
  currentDirection: TransceiverDirection | undefined
  readonly sender: FakeNativeSender
  readonly receiver: FakeNativeReceiver
  readonly streamIds: string[]
  readonly init: RtpTransceiverInit | undefined
  readonly cname = uid('cname')
  readonly ssrc = nextSsrc++
  readonly rtxSsrc = nextSsrc++
  codecPreferences: unknown[] | undefined

  constructor(kind: MediaKind, track: NativeMediaStreamTrack | undefined, init?: RtpTransceiverInit) {
    this.mediaType = kind
    this.init = init
    this.direction = init?.direction ?? 'sendrecv'
    this.streamIds = init?.streamIds ?? []
    this.sender = new FakeNativeSender(track, init?.sendEncodings ?? [{ active: true }])
    this.receiver = new FakeNativeReceiver(new FakeNativeTrack(kind, { isLocal: false }))
  }

  setCodecPreferences(codecs: unknown[]) {
    this.codecPreferences = codecs
  }

  stop() {
    this.direction = 'stopped'
    this.currentDirection = 'stopped'
  }

  get sendEncodings(): RtpEncodingParameters[] {
    return this.sender.parameters.encodings
  }

  get isSending() {
    return this.direction === 'sendrecv' || this.direction === 'sendonly'
  }
}

// ---------------------------------------------------------------------------------------------
// DataChannel
// ---------------------------------------------------------------------------------------------

export class FakeNativeDataChannel {
  readonly id: number
  readonly label: string
  readonly subprotocol: string
  readonly ordered: boolean
  readyState: DataChannelState = 'connecting'
  bufferedAmount = 0
  bufferedAmountLowThreshold = 0
  readonly sent: Array<string | ArrayBuffer> = []
  private readonly state = new ListenerSet<[DataChannelState]>()

  constructor(label: string, init?: DataChannelInit) {
    this.label = label
    this.id = init?.id ?? 0
    this.subprotocol = init?.subprotocol ?? ''
    this.ordered = init?.ordered ?? true
  }

  sendText(text: string) {
    if (this.readyState !== 'open') return false
    this.sent.push(text)
    return true
  }

  sendBinary(data: ArrayBuffer) {
    if (this.readyState !== 'open') return false
    this.sent.push(data)
    return true
  }

  addOnTextMessageListener() {
    return { remove() {} }
  }

  addOnBinaryMessageListener() {
    return { remove() {} }
  }

  addOnStateChangeListener(listener: (state: DataChannelState) => void) {
    return this.state.add(listener)
  }

  addOnBufferedAmountLowListener() {
    return { remove() {} }
  }

  setState(state: DataChannelState) {
    this.readyState = state
    this.state.emit(state)
  }

  close() {
    this.setState('closed')
  }
}

// ---------------------------------------------------------------------------------------------
// Chromium M159 SDP model
// ---------------------------------------------------------------------------------------------

interface CodecSpec {
  payload: number
  codec: string
  rate: number
  encoding?: number
  fmtp?: string
  rtcpFb?: string[]
  rtx?: number
}

const AUDIO_CODECS: CodecSpec[] = [
  { payload: 111, codec: 'opus', rate: 48000, encoding: 2, fmtp: 'minptime=10;useinbandfec=1', rtcpFb: ['transport-cc'] },
]

const VIDEO_FB = ['goog-remb', 'transport-cc', 'ccm fir', 'nack', 'nack pli']
const VIDEO_CODECS: CodecSpec[] = [
  { payload: 96, codec: 'VP8', rate: 90000, rtcpFb: VIDEO_FB, rtx: 97 },
  { payload: 98, codec: 'VP9', rate: 90000, fmtp: 'profile-id=0', rtcpFb: VIDEO_FB, rtx: 99 },
  { payload: 102, codec: 'H264', rate: 90000, fmtp: 'level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f', rtcpFb: VIDEO_FB, rtx: 103 },
  { payload: 45, codec: 'AV1', rate: 90000, fmtp: 'level-idx=5;profile=0;tier=0', rtcpFb: VIDEO_FB, rtx: 46 },
]

const AUDIO_EXTENSIONS = [
  { value: 1, uri: 'urn:ietf:params:rtp-hdrext:ssrc-audio-level' },
  { value: 2, uri: 'http://www.webrtc.org/experiments/rtp-hdrext/abs-send-time' },
  { value: 3, uri: 'http://www.ietf.org/id/draft-holmer-rmcat-transport-wide-cc-extensions-01' },
  { value: 4, uri: 'urn:ietf:params:rtp-hdrext:sdes:mid' },
]

const VIDEO_EXTENSIONS = [
  { value: 14, uri: 'urn:ietf:params:rtp-hdrext:toffset' },
  { value: 2, uri: 'http://www.webrtc.org/experiments/rtp-hdrext/abs-send-time' },
  { value: 13, uri: 'urn:3gpp:video-orientation' },
  { value: 3, uri: 'http://www.ietf.org/id/draft-holmer-rmcat-transport-wide-cc-extensions-01' },
  { value: 5, uri: 'http://www.webrtc.org/experiments/rtp-hdrext/playout-delay' },
  { value: 4, uri: 'urn:ietf:params:rtp-hdrext:sdes:mid' },
  { value: 10, uri: 'urn:ietf:params:rtp-hdrext:sdes:rtp-stream-id' },
  { value: 11, uri: 'urn:ietf:params:rtp-hdrext:sdes:repaired-rtp-stream-id' },
]

export const DEPENDENCY_DESCRIPTOR_URI =
  'https://aomediacodec.github.io/av1-rtp-spec/#dependency-descriptor-rtp-header-extension'
const DEPENDENCY_DESCRIPTOR_EXTENSION = { value: 12, uri: DEPENDENCY_DESCRIPTOR_URI }

type MediaDescription = sdpTransform.MediaDescription
type SessionDescriptionObject = sdpTransform.SessionDescription

function codecLines(codecs: CodecSpec[]) {
  const rtp: MediaDescription['rtp'] = []
  const fmtp: MediaDescription['fmtp'] = []
  const rtcpFb: NonNullable<MediaDescription['rtcpFb']> = []
  const payloads: number[] = []
  for (const c of codecs) {
    payloads.push(c.payload)
    rtp.push({ payload: c.payload, codec: c.codec, rate: c.rate, encoding: c.encoding })
    if (c.fmtp) fmtp.push({ payload: c.payload, config: c.fmtp })
    for (const fb of c.rtcpFb ?? []) {
      const [type, subtype] = fb.split(' ')
      rtcpFb.push({ payload: String(c.payload), type: type!, subtype })
    }
    if (c.rtx !== undefined) {
      payloads.push(c.rtx)
      rtp.push({ payload: c.rtx, codec: 'rtx', rate: c.rate })
      fmtp.push({ payload: c.rtx, config: `apt=${c.payload}` })
    }
  }
  return { rtp, fmtp, rtcpFb, payloads: payloads.join(' ') }
}

function flipDirection(direction: string | undefined): Exclude<TransceiverDirection, 'stopped'> {
  switch (direction) {
    case 'sendonly':
      return 'recvonly'
    case 'recvonly':
      return 'sendonly'
    case 'inactive':
      return 'inactive'
    default:
      return 'sendrecv'
  }
}

// ---------------------------------------------------------------------------------------------
// PeerConnection
// ---------------------------------------------------------------------------------------------

export class FakeNativePeerConnection {
  static instances: FakeNativePeerConnection[] = []

  readonly configuration: RTCConfiguration
  connectionState: PeerConnectionState = 'new'
  iceConnectionState: 'new' | 'checking' | 'connected' | 'closed' = 'new'
  iceGatheringState: 'new' | 'gathering' | 'complete' = 'new'
  signalingState: SignalingState = 'stable'
  localDescription: SessionDescription | undefined
  remoteDescription: SessionDescription | undefined

  readonly transceivers: FakeNativeTransceiver[] = []
  readonly dataChannels: Array<{ channel: FakeNativeDataChannel; init?: DataChannelInit }> = []
  readonly addedIceCandidates: IceCandidate[] = []
  readonly calls: string[] = []
  closed = false

  private readonly iceUfrag = uid('ufrag').replace(/-/g, '')
  private readonly icePwd = `pwd${uid('x').replace(/-/g, '')}0123456789abcdef`
  private readonly fingerprint =
    'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99'
  private sessionVersion = 1
  private hasApplicationSection = false
  private applicationMid: string | undefined
  private nextMid = 0

  private readonly iceCandidate = new ListenerSet<[IceCandidate | undefined]>()
  private readonly track = new ListenerSet<[TrackEvent]>()
  private readonly dataChannel = new ListenerSet<[DataChannel]>()
  private readonly negotiationNeeded = new ListenerSet()
  private readonly connectionStateChange = new ListenerSet()
  private readonly iceConnectionStateChange = new ListenerSet()
  private readonly iceGatheringStateChange = new ListenerSet()
  private readonly signalingStateChange = new ListenerSet()

  constructor(configuration: RTCConfiguration) {
    this.configuration = configuration
    FakeNativePeerConnection.instances.push(this)
  }

  // -- listeners ------------------------------------------------------------------------------
  addOnIceCandidateListener(l: (c: IceCandidate | undefined) => void) {
    return this.iceCandidate.add(l)
  }
  addOnTrackListener(l: (e: TrackEvent) => void) {
    return this.track.add(l)
  }
  addOnDataChannelListener(l: (c: DataChannel) => void) {
    return this.dataChannel.add(l)
  }
  addOnNegotiationNeededListener(l: () => void) {
    return this.negotiationNeeded.add(l)
  }
  addOnConnectionStateChangeListener(l: () => void) {
    return this.connectionStateChange.add(l)
  }
  addOnIceConnectionStateChangeListener(l: () => void) {
    return this.iceConnectionStateChange.add(l)
  }
  addOnIceGatheringStateChangeListener(l: () => void) {
    return this.iceGatheringStateChange.add(l)
  }
  addOnSignalingStateChangeListener(l: () => void) {
    return this.signalingStateChange.add(l)
  }

  // -- media ----------------------------------------------------------------------------------
  addTrack(track: NativeMediaStreamTrack, streamIds?: string[]) {
    this.calls.push('addTrack')
    const transceiver = new FakeNativeTransceiver(track.kind, track, { direction: 'sendrecv', streamIds })
    this.transceivers.push(transceiver)
    return transceiver.sender
  }

  removeTrack(sender: FakeNativeSender) {
    this.calls.push('removeTrack')
    const transceiver = this.transceivers.find((t) => t.sender === sender)
    if (transceiver === undefined) throw new Error('removeTrack(): unknown sender')
    sender.track = undefined
    if (transceiver.direction === 'sendrecv') transceiver.direction = 'recvonly'
    else if (transceiver.direction === 'sendonly') transceiver.direction = 'inactive'
  }

  addTransceiver(trackOrKind: NativeMediaStreamTrack | MediaKind, init?: RtpTransceiverInit) {
    this.calls.push('addTransceiver')
    const isKind = typeof trackOrKind === 'string'
    const kind = isKind ? trackOrKind : trackOrKind.kind
    const transceiver = new FakeNativeTransceiver(kind, isKind ? undefined : trackOrKind, init)
    this.transceivers.push(transceiver)
    return transceiver
  }

  getSenders() {
    return this.transceivers.map((t) => t.sender)
  }
  getReceivers() {
    return this.transceivers.map((t) => t.receiver)
  }
  getTransceivers() {
    return [...this.transceivers]
  }

  createDataChannel(label: string, init?: DataChannelInit) {
    this.calls.push('createDataChannel')
    const channel = new FakeNativeDataChannel(label, init)
    this.dataChannels.push({ channel, init })
    this.hasApplicationSection = true
    return channel as unknown as DataChannel
  }

  // -- signaling ------------------------------------------------------------------------------
  async createOffer(options?: { iceRestart?: boolean }): Promise<SessionDescription> {
    this.calls.push(options?.iceRestart ? 'createOffer(iceRestart)' : 'createOffer')
    const media: MediaDescription[] = []
    for (const t of this.transceivers) {
      const mid = t.mid ?? t.pendingMid ?? String(this.nextMid++)
      t.pendingMid = mid
      media.push(this.mediaSectionFor(t, mid, 'actpass', t.direction))
    }
    if (this.hasApplicationSection) {
      this.applicationMid = this.applicationMid ?? String(this.nextMid++)
      media.push(this.applicationSection(this.applicationMid, 'actpass', 262144))
    }
    return { type: 'offer', sdp: sdpTransform.write(this.session(media)) }
  }

  async createAnswer(): Promise<SessionDescription> {
    this.calls.push('createAnswer')
    if (this.remoteDescription?.type !== 'offer') {
      throw new Error('createAnswer(): no remote offer')
    }
    const remote = sdpTransform.parse(this.remoteDescription.sdp)
    const media: MediaDescription[] = []
    for (const remoteMedia of remote.media) {
      const mid = String(remoteMedia.mid)
      if (remoteMedia.type === 'application') {
        media.push(this.applicationSection(mid, 'active', remoteMedia.maxMessageSize ?? 262144, remoteMedia.port))
        continue
      }
      const transceiver = this.transceivers.find((t) => t.mid === mid)
      const answerDirection: Exclude<TransceiverDirection, 'stopped'> =
        remoteMedia.port === 0 ? 'inactive' : flipDirection(remoteMedia.direction)
      const answer: MediaDescription = {
        type: remoteMedia.type,
        port: remoteMedia.port === 0 ? 0 : 9,
        protocol: 'UDP/TLS/RTP/SAVPF',
        payloads: remoteMedia.payloads,
        connection: { version: 4, ip: '0.0.0.0' },
        rtcp: { port: 9, netType: 'IN', ipVer: 4, address: '0.0.0.0' },
        iceUfrag: this.iceUfrag,
        icePwd: this.icePwd,
        iceOptions: 'trickle',
        fingerprint: { type: 'sha-256', hash: this.fingerprint },
        setup: 'active',
        mid: remoteMedia.mid,
        ext: remoteMedia.ext,
        direction: answerDirection,
        rtcpMux: 'rtcp-mux',
        rtcpRsize: 'rtcp-rsize',
        rtp: remoteMedia.rtp,
        fmtp: remoteMedia.fmtp,
        rtcpFb: remoteMedia.rtcpFb,
      }
      if (transceiver?.isSending && answerDirection.startsWith('send')) {
        answer.msid = [{ id: '-', appdata: transceiver.sender.track?.id ?? '-' }]
      }
      media.push(answer)
    }
    return { type: 'answer', sdp: sdpTransform.write(this.session(media, remote.groups)) }
  }

  async setLocalDescription(description?: SessionDescription) {
    this.calls.push(`setLocalDescription(${description?.type ?? 'implicit'})`)
    if (description === undefined) throw new Error('implicit setLocalDescription() is not modelled')
    if (description.type === 'rollback') {
      for (const t of this.transceivers) t.pendingMid = undefined
      this.setSignalingState('stable')
      return
    }
    // Throws on malformed SDP, like Chromium.
    const parsed = sdpTransform.parse(description.sdp)
    if (parsed.media.length === 0 && this.transceivers.length > 0) {
      throw new Error('setLocalDescription(): SDP has no m= sections')
    }
    this.localDescription = { type: description.type, sdp: description.sdp }
    if (description.type === 'offer') {
      for (const t of this.transceivers) {
        if (t.pendingMid !== undefined) t.mid = t.pendingMid
      }
      this.setSignalingState('have-local-offer')
      this.startIceGathering()
    } else {
      for (const t of this.transceivers) t.currentDirection = t.direction
      this.setSignalingState('stable')
      this.startIceGathering()
      this.connect()
    }
  }

  async setRemoteDescription(description: SessionDescription) {
    this.calls.push(`setRemoteDescription(${description.type})`)
    if (description.type === 'rollback') {
      this.setSignalingState('stable')
      return
    }
    const parsed = sdpTransform.parse(description.sdp)
    for (const m of parsed.media) {
      if (!m.setup || !(m.fingerprint || parsed.fingerprint)) {
        throw new Error(`setRemoteDescription(): m=${m.type} lacks a=setup / a=fingerprint`)
      }
    }
    this.remoteDescription = { type: description.type, sdp: description.sdp }

    if (description.type === 'offer') {
      for (const m of parsed.media) {
        const mid = String(m.mid)
        if (m.type === 'application') {
          this.applicationMid = mid
          continue
        }
        const existing = this.transceivers.find((t) => t.mid === mid)
        if (existing !== undefined) {
          if (m.port === 0) existing.stop()
          continue
        }
        const kind = m.type as MediaKind
        const remoteMsid = m.msid?.[0]
        const remoteTrackId = remoteMsid?.appdata
        const transceiver = new FakeNativeTransceiver(kind, undefined, { direction: flipDirection(m.direction) })
        ;(transceiver.receiver as { track: NativeMediaStreamTrack }).track = asNativeTrack(
          new FakeNativeTrack(kind, { id: remoteTrackId ?? uid(`remote-${kind}`), isLocal: false })
        )
        transceiver.mid = mid
        this.transceivers.push(transceiver)
        this.track.emit({
          track: transceiver.receiver.track,
          receiver: transceiver.receiver,
          transceiver,
          streamIds: remoteMsid ? [remoteMsid.id] : [],
        } as unknown as TrackEvent)
      }
      this.setSignalingState('have-remote-offer')
    } else {
      for (const t of this.transceivers) t.currentDirection = t.direction
      this.setSignalingState('stable')
      this.connect()
    }
  }

  async addIceCandidate(candidate: IceCandidate) {
    this.addedIceCandidates.push(candidate)
  }

  setConfiguration(configuration: RTCConfiguration) {
    Object.assign(this.configuration, configuration)
  }

  restartIce() {
    this.negotiationNeeded.emit()
  }

  async getStats() {
    return { entries: [{ id: 'transport', type: 'transport', timestampMs: 1, values: { dtlsState: 'connected' } }] }
  }

  close() {
    this.calls.push('close')
    if (this.closed) return
    this.closed = true
    this.connectionState = 'closed'
    this.iceConnectionState = 'closed'
    this.signalingState = 'closed'
    for (const t of this.transceivers) t.stop()
    for (const { channel } of this.dataChannels) channel.close()
  }

  // -- helpers --------------------------------------------------------------------------------
  /** Parsed local SDP, for assertions. */
  get parsedLocalDescription(): SessionDescriptionObject | undefined {
    return this.localDescription ? sdpTransform.parse(this.localDescription.sdp) : undefined
  }

  private setSignalingState(state: SignalingState) {
    if (this.signalingState === state) return
    this.signalingState = state
    this.signalingStateChange.emit()
  }

  private startIceGathering() {
    if (this.iceGatheringState !== 'new') return
    this.iceGatheringState = 'gathering'
    this.iceGatheringStateChange.emit()
  }

  private connect() {
    if (this.connectionState === 'connected') return
    // Chromium reports these asynchronously; so does this fake.
    queueMicrotask(() => {
      if (this.closed) return
      this.iceConnectionState = 'connected'
      this.iceConnectionStateChange.emit()
      this.connectionState = 'connected'
      this.connectionStateChange.emit()
      for (const { channel, init } of this.dataChannels) {
        if (init?.negotiated && channel.readyState === 'connecting') channel.setState('open')
      }
    })
  }

  private session(media: MediaDescription[], groups?: SessionDescriptionObject['groups']): SessionDescriptionObject {
    return {
      version: 0,
      origin: {
        username: '-',
        sessionId: '4611731400430051336',
        sessionVersion: this.sessionVersion++,
        netType: 'IN',
        ipVer: 4,
        address: '127.0.0.1',
      },
      name: '-',
      timing: { start: 0, stop: 0 },
      groups: groups ?? (media.length > 0 ? [{ type: 'BUNDLE', mids: media.map((m) => m.mid).join(' ') }] : []),
      extmapAllowMixed: 'extmap-allow-mixed',
      msidSemantic: { semantic: '', token: 'WMS' },
      media,
    } as SessionDescriptionObject
  }

  private mediaSectionFor(
    t: FakeNativeTransceiver,
    mid: string,
    setup: 'actpass' | 'active',
    direction: TransceiverDirection
  ): MediaDescription {
    const isVideo = t.mediaType === 'video'
    const codecs = codecLines(isVideo ? VIDEO_CODECS : AUDIO_CODECS)
    const encodings = t.sendEncodings
    const wantsScalability = encodings.some((e) => e.scalabilityMode !== undefined)
    const ext = isVideo
      ? [...VIDEO_EXTENSIONS, ...(wantsScalability ? [DEPENDENCY_DESCRIPTOR_EXTENSION] : [])]
      : AUDIO_EXTENSIONS
    const stopped = direction === 'stopped'
    const media: MediaDescription = {
      type: t.mediaType,
      port: stopped ? 0 : 9,
      protocol: 'UDP/TLS/RTP/SAVPF',
      payloads: codecs.payloads,
      connection: { version: 4, ip: '0.0.0.0' },
      rtcp: { port: 9, netType: 'IN', ipVer: 4, address: '0.0.0.0' },
      iceUfrag: this.iceUfrag,
      icePwd: this.icePwd,
      iceOptions: 'trickle',
      fingerprint: { type: 'sha-256', hash: this.fingerprint },
      setup,
      mid,
      ext: ext.map((e) => ({ ...e })),
      direction: stopped ? 'inactive' : (direction as MediaDescription['direction']),
      rtcpMux: 'rtcp-mux',
      rtcpRsize: 'rtcp-rsize',
      rtp: codecs.rtp,
      fmtp: codecs.fmtp,
      rtcpFb: codecs.rtcpFb,
    }
    const track = t.sender.track
    const sending = !stopped && t.isSending && track !== undefined
    if (sending) {
      const streamId = t.streamIds[0] ?? '-'
      media.msid = [{ id: streamId, appdata: track.id }]
      const rids = encodings.filter((e) => e.rid !== undefined)
      if (isVideo && rids.length > 1) {
        media.rids = rids.map((e) => ({ id: e.rid!, direction: 'send' }))
        media.simulcast = { dir1: 'send', list1: rids.map((e) => e.rid).join(';') }
      } else {
        media.ssrcs = [
          { id: t.ssrc, attribute: 'cname', value: t.cname },
          { id: t.ssrc, attribute: 'msid', value: `${streamId} ${track.id}` },
        ]
        if (isVideo) {
          media.ssrcGroups = [{ semantics: 'FID', ssrcs: `${t.ssrc} ${t.rtxSsrc}` }]
          media.ssrcs.push(
            { id: t.rtxSsrc, attribute: 'cname', value: t.cname },
            { id: t.rtxSsrc, attribute: 'msid', value: `${streamId} ${track.id}` }
          )
        }
      }
    }
    return media
  }

  private applicationSection(mid: string, setup: 'actpass' | 'active', maxMessageSize: number, port = 9): MediaDescription {
    return {
      type: 'application',
      port,
      protocol: 'UDP/DTLS/SCTP',
      payloads: 'webrtc-datachannel',
      connection: { version: 4, ip: '0.0.0.0' },
      iceUfrag: this.iceUfrag,
      icePwd: this.icePwd,
      iceOptions: 'trickle',
      fingerprint: { type: 'sha-256', hash: this.fingerprint },
      setup,
      mid,
      sctpPort: 5000,
      maxMessageSize,
    } as MediaDescription
  }
}

export const asNativePeerConnection = (pc: FakeNativePeerConnection) => pc as unknown as PeerConnection
