import Foundation
import NitroModules
import WebRTC

final class HybridPeerConnection: HybridPeerConnectionSpec {
  private static let baseMemoryBytes = 512 * 1024
  private static let maxPendingIceCandidates = 128
  private static let maxPendingTrackEvents = 64
  private static let maxPendingDataChannels = 64

  private let nativePeerConnection: RTCPeerConnection
  let requiresFrameEncryption: Bool
  private var delegateProxy: PeerConnectionDelegateProxy?

  private let lock = NSLock()
  private var isClosed = false
  private var hasClosedNative = false
  private var _connectionState: PeerConnectionState = .new
  private var _iceConnectionState: IceConnectionState = .new
  private var _iceGatheringState: IceGatheringState = .new
  private var _signalingState: SignalingState = .stable

  private var nextListenerId: UInt64 = 1
  private var hasIceCandidateListener = false
  private var isDrainingIceCandidates = false
  private var pendingIceCandidates: [IceCandidate?] = []
  private var pendingIceCandidatesHead = 0
  private var hasTrackListener = false
  private var isDrainingTrackEvents = false
  private var pendingTrackEvents: [TrackEvent] = []
  private var pendingTrackEventsHead = 0
  private var hasDataChannelListener = false
  private var isDrainingDataChannels = false
  private var pendingDataChannels: [any HybridDataChannelSpec] = []
  private var pendingDataChannelsHead = 0
  private var pendingTrackTransceivers: [String: RTCRtpTransceiver] = [:]
  private var pendingAddTrackStreamIds: [String: [String]] = [:]
  private struct WeakDataChannel {
    weak var channel: HybridDataChannel?
  }

  /// Strongly retains active `HybridRtpSender`s (each holding its canonical `HybridMediaStreamTrackSpec`)
  /// so attached camera tracks keep capturing even if JS drops its references to both track and sender.
  private var retainedSenders: [String: HybridRtpSender] = [:]
  /// Weakly tracks DataChannels created or received by this PeerConnection so `close()` closes
  /// any still-open channels immediately without waiting for JS GC.
  private var trackedDataChannels: [WeakDataChannel] = []

  private var iceCandidateListeners: [UInt64: (IceCandidate?) -> Void] = [:]
  private var trackListeners: [UInt64: (TrackEvent) -> Void] = [:]
  private var dataChannelListeners: [UInt64: (any HybridDataChannelSpec) -> Void] = [:]
  private var negotiationListeners: [UInt64: () -> Void] = [:]
  private var connectionStateListeners: [UInt64: (PeerConnectionState) -> Void] = [:]
  private var iceConnectionStateListeners: [UInt64: (IceConnectionState) -> Void] = [:]
  private var iceGatheringStateListeners: [UInt64: (IceGatheringState) -> Void] = [:]
  private var signalingStateListeners: [UInt64: (SignalingState) -> Void] = [:]

  init(configuration: RTCConfiguration) throws {
    let nativeConfig = WebRTCConverters.toNativeConfiguration(configuration)
    let constraints = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)
    guard let pc = WebRTCEngine.shared.factory.peerConnection(
      with: nativeConfig,
      constraints: constraints,
      delegate: nil
    ) else {
      throw RuntimeError("Failed to create Chromium RTCPeerConnection.")
    }
    self.nativePeerConnection = pc
    self.requiresFrameEncryption = configuration.requireFrameEncryption ?? false
    super.init()

    let proxy = PeerConnectionDelegateProxy(owner: self)
    self.delegateProxy = proxy
    self.nativePeerConnection.delegate = proxy
    WebRTCEngine.shared.registerPeerConnection(self)
    WebRTCEngine.shared.adjustPeerConnections(1)
  }

  deinit {
    let shouldDecrement: Bool
    let shouldCloseNative: Bool
    let sendersToRelease: [HybridRtpSender]
    let dataChannelsToClose: [HybridDataChannel]
    lock.lock()
    shouldDecrement = !isClosed
    isClosed = true
    shouldCloseNative = !hasClosedNative
    hasClosedNative = true
    sendersToRelease = Array(retainedSenders.values)
    retainedSenders.removeAll()
    dataChannelsToClose = trackedDataChannels.compactMap { $0.channel }
    trackedDataChannels.removeAll()
    pendingTrackTransceivers.removeAll()
    pendingAddTrackStreamIds.removeAll()
    lock.unlock()

    WebRTCEngine.shared.unregisterPeerConnection(self)

    for sender in sendersToRelease {
      sender.setRetainedTrack(nil)
    }
    for channel in dataChannelsToClose {
      try? channel.close()
    }

    nativePeerConnection.delegate = nil
    if shouldCloseNative {
      let pc = nativePeerConnection
      WebRTCEngine.shared.signalingQueue.async {
        pc.close()
      }
    }
    if shouldDecrement {
      WebRTCEngine.shared.adjustPeerConnections(-1)
    }
  }

  var memorySize: Int {
    lock.lock()
    let pendingBytes =
      ((pendingIceCandidates.count - pendingIceCandidatesHead) * 256) +
      ((pendingTrackEvents.count - pendingTrackEventsHead) * 4096) +
      ((pendingDataChannels.count - pendingDataChannelsHead) * 2048)
    lock.unlock()
    return Self.baseMemoryBytes + pendingBytes
  }

  private func isClosedLocked() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return isClosed
  }

  var connectionState: PeerConnectionState {
    lock.lock()
    defer { lock.unlock() }
    return _connectionState
  }

  var iceConnectionState: IceConnectionState {
    lock.lock()
    defer { lock.unlock() }
    return _iceConnectionState
  }

  var iceGatheringState: IceGatheringState {
    lock.lock()
    defer { lock.unlock() }
    return _iceGatheringState
  }

  var signalingState: SignalingState {
    lock.lock()
    defer { lock.unlock() }
    return _signalingState
  }

  var localDescription: SessionDescription? {
    guard let desc = nativePeerConnection.localDescription else { return nil }
    return WebRTCConverters.toSessionDescription(desc)
  }

  var remoteDescription: SessionDescription? {
    guard let desc = nativePeerConnection.remoteDescription else { return nil }
    return WebRTCConverters.toSessionDescription(desc)
  }

  func createOffer(options: OfferOptions?) throws -> Promise<SessionDescription> {
    if isClosedLocked() {
      return Promise.rejected(
        withError: RuntimeError("PeerConnection is closed.")
      )
    }
    let promise = Promise<SessionDescription>()
    let constraints = WebRTCConverters.toMediaConstraints(offerOptions: options)
    WebRTCEngine.shared.signalingQueue.async { [weak self] in
      guard let self, !self.isClosedLocked() else {
        promise.reject(withError: RuntimeError("PeerConnection is closed."))
        return
      }
      self.nativePeerConnection.offer(for: constraints) { sdp, error in
        if let error {
          promise.reject(withError: RuntimeError(error.localizedDescription))
        } else if let sdp {
          promise.resolve(withResult: WebRTCConverters.toSessionDescription(sdp))
        } else {
          promise.reject(withError: RuntimeError("createOffer() returned nil SDP."))
        }
      }
    }
    return promise
  }

  func createAnswer(options: AnswerOptions?) throws -> Promise<SessionDescription> {
    if isClosedLocked() {
      return Promise.rejected(
        withError: RuntimeError("PeerConnection is closed.")
      )
    }
    let promise = Promise<SessionDescription>()
    let constraints = WebRTCConverters.toMediaConstraints(answerOptions: options)
    WebRTCEngine.shared.signalingQueue.async { [weak self] in
      guard let self, !self.isClosedLocked() else {
        promise.reject(withError: RuntimeError("PeerConnection is closed."))
        return
      }
      self.nativePeerConnection.answer(for: constraints) { sdp, error in
        if let error {
          promise.reject(withError: RuntimeError(error.localizedDescription))
        } else if let sdp {
          promise.resolve(withResult: WebRTCConverters.toSessionDescription(sdp))
        } else {
          promise.reject(withError: RuntimeError("createAnswer() returned nil SDP."))
        }
      }
    }
    return promise
  }

  func setLocalDescription(description: SessionDescription?) throws -> Promise<Void> {
    if isClosedLocked() {
      return Promise.rejected(withError: RuntimeError("PeerConnection is closed."))
    }
    let promise = Promise<Void>()
    let native = description.map { WebRTCConverters.toNativeSessionDescription($0) }
    WebRTCEngine.shared.signalingQueue.async { [weak self] in
      guard let self, !self.isClosedLocked() else {
        promise.reject(withError: RuntimeError("PeerConnection is closed."))
        return
      }
      if let native {
        self.nativePeerConnection.setLocalDescription(native) { error in
          if let error {
            promise.reject(withError: RuntimeError(error.localizedDescription))
          } else {
            promise.resolve()
          }
        }
      } else {
        self.nativePeerConnection.setLocalDescriptionWithCompletionHandler { error in
          if let error {
            promise.reject(withError: RuntimeError(error.localizedDescription))
          } else {
            promise.resolve()
          }
        }
      }
    }
    return promise
  }

  func setRemoteDescription(description: SessionDescription) throws -> Promise<Void> {
    if isClosedLocked() {
      return Promise.rejected(withError: RuntimeError("PeerConnection is closed."))
    }
    let promise = Promise<Void>()
    let native = WebRTCConverters.toNativeSessionDescription(description)
    WebRTCEngine.shared.signalingQueue.async { [weak self] in
      guard let self, !self.isClosedLocked() else {
        promise.reject(withError: RuntimeError("PeerConnection is closed."))
        return
      }
      self.nativePeerConnection.setRemoteDescription(native) { [weak self] error in
        if let error {
          promise.reject(withError: RuntimeError(error.localizedDescription))
        } else {
          // Race-free fallback: if Chromium emitted `didStartReceivingOn` without a paired
          // `didAdd:streams:`, flush those tracks with empty `streamIds` before resolving.
          self?.flushPendingTracksWithoutStreams()
          promise.resolve()
        }
      }
    }
    return promise
  }

  func addIceCandidate(candidate: IceCandidate) throws -> Promise<Void> {
    if isClosedLocked() {
      return Promise.rejected(withError: RuntimeError("PeerConnection is closed."))
    }
    let promise = Promise<Void>()
    let native = WebRTCConverters.toNativeIceCandidate(candidate)
    WebRTCEngine.shared.signalingQueue.async { [weak self] in
      guard let self, !self.isClosedLocked() else {
        promise.reject(withError: RuntimeError("PeerConnection is closed."))
        return
      }
      self.nativePeerConnection.add(native) { error in
        if let error {
          promise.reject(withError: RuntimeError(error.localizedDescription))
        } else {
          promise.resolve()
        }
      }
    }
    return promise
  }

  func setConfiguration(configuration: RTCConfiguration) throws {
    if isClosedLocked() {
      throw RuntimeError("PeerConnection is closed.")
    }
    let nativeConfig = WebRTCConverters.toNativeConfiguration(
      configuration,
      base: nativePeerConnection.configuration
    )
    if !nativePeerConnection.setConfiguration(nativeConfig) {
      throw RuntimeError("setConfiguration() rejected by Chromium RTCPeerConnection.")
    }
  }

  func restartIce() throws {
    if isClosedLocked() { return }
    WebRTCEngine.shared.signalingQueue.async { [weak self] in
      guard let self, !self.isClosedLocked() else { return }
      self.nativePeerConnection.restartIce()
    }
  }

  func getStats(track: (any HybridMediaStreamTrackSpec)?) throws -> Promise<RTCStatsReport> {
    if isClosedLocked() {
      return Promise.rejected(
        withError: RuntimeError("PeerConnection is closed.")
      )
    }
    let promise = Promise<RTCStatsReport>()
    let nativeId = track?.id
    WebRTCEngine.shared.signalingQueue.async { [weak self] in
      guard let self, !self.isClosedLocked() else {
        promise.reject(withError: RuntimeError("PeerConnection is closed."))
        return
      }
      if let nativeId {
        if let sender = self.nativePeerConnection.senders.first(where: { $0.track?.trackId == nativeId }) {
          self.nativePeerConnection.statistics(for: sender) { report in
            promise.resolve(withResult: WebRTCConverters.toStatsReport(report))
          }
          return
        }
        if let receiver = self.nativePeerConnection.receivers.first(where: { $0.track?.trackId == nativeId }) {
          self.nativePeerConnection.statistics(for: receiver) { report in
            promise.resolve(withResult: WebRTCConverters.toStatsReport(report))
          }
          return
        }
      }
      self.nativePeerConnection.statistics { report in
        promise.resolve(withResult: WebRTCConverters.toStatsReport(report, filterTrackId: nativeId))
      }
    }
    return promise
  }

  func retainSender(_ sender: HybridRtpSender) {
    lock.lock()
    if !isClosed {
      retainedSenders[sender.id] = sender
    } else {
      lock.unlock()
      sender.setRetainedTrack(nil)
      return
    }
    lock.unlock()
  }

  func releaseRetainedSender(id: String) {
    lock.lock()
    retainedSenders.removeValue(forKey: id)
    lock.unlock()
  }

  func addTrack(track: any HybridMediaStreamTrackSpec, streamIds: [String]?) throws -> any HybridRtpSenderSpec {
    let nativeTrack: RTCMediaStreamTrack
    if let video = track as? HybridVideoTrack {
      nativeTrack = video.nativeVideoTrack
    } else if let audio = track as? HybridAudioTrack {
      nativeTrack = audio.nativeAudioTrack
    } else {
      throw RuntimeError("Unsupported MediaStreamTrack passed to addTrack().")
    }
    guard let sender = nativePeerConnection.add(nativeTrack, streamIds: streamIds ?? []) else {
      throw RuntimeError("addTrack() failed to create RTCRtpSender.")
    }
    let wrappedSender = WebRTCConverters.wrapSender(
      sender,
      peerConnection: nativePeerConnection,
      ownerPeerConnection: self,
      initialTrack: track
    )
    retainSender(wrappedSender)
    return wrappedSender
  }

  func removeTrack(sender: any HybridRtpSenderSpec) throws {
    guard let hybridSender = sender as? HybridRtpSender else {
      throw RuntimeError("Invalid RtpSender passed to removeTrack().")
    }
    nativePeerConnection.removeTrack(hybridSender.nativeSender)
    hybridSender.setRetainedTrack(nil)
    releaseRetainedSender(id: hybridSender.id)
  }

  func addTransceiver(
    trackOrKind: Variant__any_HybridMediaStreamTrackSpec__MediaKind,
    options transceiverInit: RtpTransceiverInit?
  ) throws -> any HybridRtpTransceiverSpec {
    let nativeInit = RTCRtpTransceiverInit()
    if let dir = transceiverInit?.direction {
      nativeInit.direction = WebRTCConverters.toNativeTransceiverDirection(dir)
    }
    if let streamIds = transceiverInit?.streamIds {
      nativeInit.streamIds = streamIds
    }
    if let encodings = transceiverInit?.sendEncodings {
      nativeInit.sendEncodings = encodings.map { enc in
        let native = RTCRtpEncodingParameters()
        native.rid = enc.rid
        native.isActive = enc.active
        native.maxBitrateBps = enc.maxBitrateBps.map { NSNumber(value: Int($0)) }
        native.maxFramerate = enc.maxFramerate.map { NSNumber(value: $0) }
        native.scaleResolutionDownBy = enc.scaleResolutionDownBy.map { NSNumber(value: $0) }
        if let mode = enc.scalabilityMode {
          native.scalabilityMode = mode
        }
        return native
      }
    }

    let transceiver: RTCRtpTransceiver?
    var attachedTrack: (any HybridMediaStreamTrackSpec)? = nil
    switch trackOrKind {
    case .first(let track):
      let nativeTrack: RTCMediaStreamTrack
      if let video = track as? HybridVideoTrack {
        nativeTrack = video.nativeVideoTrack
      } else if let audio = track as? HybridAudioTrack {
        nativeTrack = audio.nativeAudioTrack
      } else {
        throw RuntimeError("Unsupported MediaStreamTrack passed to addTransceiver().")
      }
      attachedTrack = track
      transceiver = nativePeerConnection.addTransceiver(with: nativeTrack, init: nativeInit)
    case .second(let kind):
      transceiver = nativePeerConnection.addTransceiver(
        of: WebRTCConverters.toNativeMediaType(kind),
        init: nativeInit
      )
    }

    guard let transceiver else {
      throw RuntimeError("addTransceiver() failed to create RTCRtpTransceiver.")
    }
    let wrappedTransceiver = WebRTCConverters.wrapTransceiver(
      transceiver,
      peerConnection: nativePeerConnection,
      ownerPeerConnection: self
    )
    if let attachedTrack {
      let wrappedSender = WebRTCConverters.wrapSender(
        transceiver.sender,
        peerConnection: nativePeerConnection,
        ownerPeerConnection: self,
        initialTrack: attachedTrack
      )
      retainSender(wrappedSender)
    }
    return wrappedTransceiver
  }

  func getSenders() throws -> [any HybridRtpSenderSpec] {
    return nativePeerConnection.senders.map {
      WebRTCConverters.wrapSender(
        $0,
        peerConnection: nativePeerConnection,
        ownerPeerConnection: self
      )
    }
  }

  func getReceivers() throws -> [any HybridRtpReceiverSpec] {
    return nativePeerConnection.receivers.map {
      WebRTCConverters.wrapReceiver(
        $0,
        peerConnection: nativePeerConnection,
        ownerPeerConnection: self
      )
    }
  }

  func getTransceivers() throws -> [any HybridRtpTransceiverSpec] {
    return nativePeerConnection.transceivers.map {
      WebRTCConverters.wrapTransceiver(
        $0,
        peerConnection: nativePeerConnection,
        ownerPeerConnection: self
      )
    }
  }

  private func trackDataChannel(_ channel: HybridDataChannel) {
    let shouldCloseImmediately: Bool
    lock.lock()
    if isClosed {
      shouldCloseImmediately = true
    } else {
      trackedDataChannels.removeAll { $0.channel == nil }
      trackedDataChannels.append(WeakDataChannel(channel: channel))
      shouldCloseImmediately = false
    }
    lock.unlock()
    if shouldCloseImmediately {
      try? channel.close()
    }
  }

  func createDataChannel(label: String, options channelInit: DataChannelInit?) throws -> any HybridDataChannelSpec {
    if isClosedLocked() {
      throw RuntimeError("PeerConnection is closed.")
    }
    let config = RTCDataChannelConfiguration()
    if let ordered = channelInit?.ordered { config.isOrdered = ordered }
    if let maxLife = channelInit?.maxPacketLifeTime { config.maxPacketLifeTime = Int32(maxLife) }
    if let maxRetrans = channelInit?.maxRetransmits { config.maxRetransmits = Int32(maxRetrans) }
    if let proto = channelInit?.subprotocol { config.`protocol` = proto }
    if let negotiated = channelInit?.negotiated { config.isNegotiated = negotiated }
    if let id = channelInit?.id { config.channelId = Int32(id) }

    guard let channel = nativePeerConnection.dataChannel(forLabel: label, configuration: config) else {
      throw RuntimeError("Failed to create DataChannel '\(label)'.")
    }
    let wrapped = HybridDataChannel(nativeChannel: channel)
    trackDataChannel(wrapped)
    return wrapped
  }

  func addOnIceCandidateListener(listener: @escaping (_ candidate: IceCandidate?) -> Void) throws -> ListenerSubscription {
    let shouldDrain: Bool
    let id: UInt64
    lock.lock()
    if isClosed {
      lock.unlock()
      return ListenerSubscription(remove: {})
    }
    id = nextListenerId
    nextListenerId += 1
    iceCandidateListeners[id] = listener
    hasIceCandidateListener = true
    if !isDrainingIceCandidates && pendingIceCandidatesHead < pendingIceCandidates.count {
      isDrainingIceCandidates = true
      shouldDrain = true
    } else {
      shouldDrain = false
    }
    lock.unlock()

    if shouldDrain {
      drainIceCandidates()
    }

    return ListenerSubscription(remove: { [weak self] in
      guard let self else { return }
      self.lock.lock()
      self.iceCandidateListeners.removeValue(forKey: id)
      self.lock.unlock()
    })
  }

  func addOnTrackListener(listener: @escaping (_ event: TrackEvent) -> Void) throws -> ListenerSubscription {
    let shouldDrain: Bool
    let id: UInt64
    lock.lock()
    if isClosed {
      lock.unlock()
      return ListenerSubscription(remove: {})
    }
    id = nextListenerId
    nextListenerId += 1
    trackListeners[id] = listener
    hasTrackListener = true
    if !isDrainingTrackEvents && pendingTrackEventsHead < pendingTrackEvents.count {
      isDrainingTrackEvents = true
      shouldDrain = true
    } else {
      shouldDrain = false
    }
    lock.unlock()

    if shouldDrain {
      drainTrackEvents()
    }

    return ListenerSubscription(remove: { [weak self] in
      guard let self else { return }
      self.lock.lock()
      self.trackListeners.removeValue(forKey: id)
      self.lock.unlock()
    })
  }

  func addOnDataChannelListener(listener: @escaping (_ channel: any HybridDataChannelSpec) -> Void) throws -> ListenerSubscription {
    let shouldDrain: Bool
    let id: UInt64
    lock.lock()
    if isClosed {
      lock.unlock()
      return ListenerSubscription(remove: {})
    }
    id = nextListenerId
    nextListenerId += 1
    dataChannelListeners[id] = listener
    hasDataChannelListener = true
    if !isDrainingDataChannels && pendingDataChannelsHead < pendingDataChannels.count {
      isDrainingDataChannels = true
      shouldDrain = true
    } else {
      shouldDrain = false
    }
    lock.unlock()

    if shouldDrain {
      drainDataChannels()
    }

    return ListenerSubscription(remove: { [weak self] in
      guard let self else { return }
      self.lock.lock()
      self.dataChannelListeners.removeValue(forKey: id)
      self.lock.unlock()
    })
  }

  func addOnNegotiationNeededListener(listener: @escaping () -> Void) throws -> ListenerSubscription {
    lock.lock()
    let id = nextListenerId
    nextListenerId += 1
    negotiationListeners[id] = listener
    lock.unlock()

    return ListenerSubscription(remove: { [weak self] in
      guard let self else { return }
      self.lock.lock()
      self.negotiationListeners.removeValue(forKey: id)
      self.lock.unlock()
    })
  }

  func addOnConnectionStateChangeListener(listener: @escaping (_ state: PeerConnectionState) -> Void) throws -> ListenerSubscription {
    lock.lock()
    let id = nextListenerId
    nextListenerId += 1
    connectionStateListeners[id] = listener
    lock.unlock()

    return ListenerSubscription(remove: { [weak self] in
      guard let self else { return }
      self.lock.lock()
      self.connectionStateListeners.removeValue(forKey: id)
      self.lock.unlock()
    })
  }

  func addOnIceConnectionStateChangeListener(listener: @escaping (_ state: IceConnectionState) -> Void) throws -> ListenerSubscription {
    lock.lock()
    let id = nextListenerId
    nextListenerId += 1
    iceConnectionStateListeners[id] = listener
    lock.unlock()

    return ListenerSubscription(remove: { [weak self] in
      guard let self else { return }
      self.lock.lock()
      self.iceConnectionStateListeners.removeValue(forKey: id)
      self.lock.unlock()
    })
  }

  func addOnIceGatheringStateChangeListener(listener: @escaping (_ state: IceGatheringState) -> Void) throws -> ListenerSubscription {
    lock.lock()
    let id = nextListenerId
    nextListenerId += 1
    iceGatheringStateListeners[id] = listener
    lock.unlock()

    return ListenerSubscription(remove: { [weak self] in
      guard let self else { return }
      self.lock.lock()
      self.iceGatheringStateListeners.removeValue(forKey: id)
      self.lock.unlock()
    })
  }

  func addOnSignalingStateChangeListener(listener: @escaping (_ state: SignalingState) -> Void) throws -> ListenerSubscription {
    lock.lock()
    let id = nextListenerId
    nextListenerId += 1
    signalingStateListeners[id] = listener
    lock.unlock()

    return ListenerSubscription(remove: { [weak self] in
      guard let self else { return }
      self.lock.lock()
      self.signalingStateListeners.removeValue(forKey: id)
      self.lock.unlock()
    })
  }

  func close() throws {
    let shouldDecrement: Bool
    let shouldCloseNative: Bool
    let sendersToRelease: [HybridRtpSender]
    let dataChannelsToClose: [HybridDataChannel]
    lock.lock()
    shouldDecrement = !isClosed
    isClosed = true
    shouldCloseNative = !hasClosedNative
    hasClosedNative = true
    _connectionState = .closed
    _iceConnectionState = .closed
    _signalingState = .closed
    sendersToRelease = Array(retainedSenders.values)
    retainedSenders.removeAll()
    dataChannelsToClose = trackedDataChannels.compactMap { $0.channel }
    trackedDataChannels.removeAll()
    pendingIceCandidates.removeAll()
    pendingIceCandidatesHead = 0
    pendingTrackEvents.removeAll()
    pendingTrackEventsHead = 0
    pendingDataChannels.removeAll()
    pendingDataChannelsHead = 0
    pendingTrackTransceivers.removeAll()
    pendingAddTrackStreamIds.removeAll()
    iceCandidateListeners.removeAll()
    trackListeners.removeAll()
    dataChannelListeners.removeAll()
    negotiationListeners.removeAll()
    connectionStateListeners.removeAll()
    iceConnectionStateListeners.removeAll()
    iceGatheringStateListeners.removeAll()
    signalingStateListeners.removeAll()
    lock.unlock()

    for sender in sendersToRelease {
      sender.setRetainedTrack(nil)
    }
    for channel in dataChannelsToClose {
      try? channel.close()
    }

    nativePeerConnection.delegate = nil
    WebRTCEngine.shared.unregisterPeerConnection(self)
    if shouldCloseNative {
      let pc = nativePeerConnection
      WebRTCEngine.shared.signalingQueue.async {
        pc.close()
      }
    }
    if shouldDecrement {
      WebRTCEngine.shared.adjustPeerConnections(-1)
    }
  }

  /// Extracts per-track normalized `[0.0, 1.0]` audio levels separately for local `media-source`
  /// and remote `inbound-rtp` statistics so loopback calls sharing a track ID never bleed levels.
  /// Always invokes `completion` once so in-flight poll guards can release cleanly.
  func sampleAudioLevels(completion: @escaping ([String: Double], [String: Double]) -> Void) {
    lock.lock()
    let closed = isClosed
    lock.unlock()
    guard !closed else {
      completion([:], [:])
      return
    }

    let pc = nativePeerConnection
    pc.statistics { report in
      var localLevels: [String: Double] = [:]
      var remoteLevels: [String: Double] = [:]
      for stat in report.statistics.values {
        let isLocalSource = (stat.type == "media-source")
        let isRemoteInbound = (stat.type == "inbound-rtp")
        guard isLocalSource || isRemoteInbound else { continue }
        guard (stat.values["kind"] as? String) == "audio" else { continue }
        guard let trackId = (stat.values["trackIdentifier"] as? String)
          ?? (stat.values["trackId"] as? String),
              !trackId.isEmpty else {
          continue
        }
        guard let rawLevel = stat.values["audioLevel"] as? NSNumber else { continue }
        let clamped = max(0.0, min(1.0, rawLevel.doubleValue))
        if isLocalSource {
          if let existing = localLevels[trackId] {
            localLevels[trackId] = max(existing, clamped)
          } else {
            localLevels[trackId] = clamped
          }
        } else {
          if let existing = remoteLevels[trackId] {
            remoteLevels[trackId] = max(existing, clamped)
          } else {
            remoteLevels[trackId] = clamped
          }
        }
      }
      completion(localLevels, remoteLevels)
    }
  }

  // MARK: - Delegate Handlers

  func handleSignalingStateChange(_ state: RTCSignalingState) {
    let mapped = WebRTCConverters.toSignalingState(state)
    lock.lock()
    if isClosed {
      lock.unlock()
      return
    }
    _signalingState = mapped
    let listeners = Array(signalingStateListeners.values)
    lock.unlock()
    for listener in listeners {
      listener(mapped)
    }
  }

  func handleConnectionStateChange(_ state: RTCPeerConnectionState) {
    let mapped = WebRTCConverters.toPeerConnectionState(state)
    lock.lock()
    if isClosed {
      lock.unlock()
      return
    }
    _connectionState = mapped
    let listeners = Array(connectionStateListeners.values)
    lock.unlock()
    for listener in listeners {
      listener(mapped)
    }
  }

  func handleIceConnectionStateChange(_ state: RTCIceConnectionState) {
    let mapped = WebRTCConverters.toIceConnectionState(state)
    lock.lock()
    if isClosed {
      lock.unlock()
      return
    }
    _iceConnectionState = mapped
    let listeners = Array(iceConnectionStateListeners.values)
    lock.unlock()
    for listener in listeners {
      listener(mapped)
    }
  }

  func handleIceGatheringStateChange(_ state: RTCIceGatheringState) {
    let mapped = WebRTCConverters.toIceGatheringState(state)
    lock.lock()
    if isClosed {
      lock.unlock()
      return
    }
    _iceGatheringState = mapped
    let listeners = Array(iceGatheringStateListeners.values)
    lock.unlock()
    for listener in listeners {
      listener(mapped)
    }
    if mapped == .complete {
      emitIceCandidate(nil)
    }
  }

  func handleIceCandidate(_ candidate: RTCIceCandidate) {
    emitIceCandidate(WebRTCConverters.toIceCandidate(candidate))
  }

  private func drainIceCandidates() {
    while true {
      let nextCandidate: IceCandidate?
      let listeners: [(IceCandidate?) -> Void]
      lock.lock()
      if isClosed || pendingIceCandidatesHead >= pendingIceCandidates.count {
        pendingIceCandidates.removeAll()
        pendingIceCandidatesHead = 0
        isDrainingIceCandidates = false
        lock.unlock()
        return
      }
      listeners = Array(iceCandidateListeners.values)
      if listeners.isEmpty {
        pendingIceCandidates.removeAll()
        pendingIceCandidatesHead = 0
        isDrainingIceCandidates = false
        lock.unlock()
        return
      }
      nextCandidate = pendingIceCandidates[pendingIceCandidatesHead]
      pendingIceCandidatesHead += 1
      if pendingIceCandidatesHead >= pendingIceCandidates.count {
        pendingIceCandidates.removeAll()
        pendingIceCandidatesHead = 0
      }
      lock.unlock()

      for listener in listeners {
        listener(nextCandidate)
      }
    }
  }

  private func emitIceCandidate(_ candidate: IceCandidate?) {
    let directListeners: [(IceCandidate?) -> Void]?
    lock.lock()
    if isClosed {
      lock.unlock()
      return
    }
    if iceCandidateListeners.isEmpty {
      if !hasIceCandidateListener {
        let pendingCount = pendingIceCandidates.count - pendingIceCandidatesHead
        if pendingCount < Self.maxPendingIceCandidates {
          pendingIceCandidates.append(candidate)
        }
      }
      lock.unlock()
      return
    }
    if isDrainingIceCandidates || pendingIceCandidatesHead < pendingIceCandidates.count {
      pendingIceCandidates.append(candidate)
      let shouldStartDrain = !isDrainingIceCandidates
      if shouldStartDrain {
        isDrainingIceCandidates = true
      }
      lock.unlock()
      if shouldStartDrain {
        drainIceCandidates()
      }
      return
    }
    isDrainingIceCandidates = true
    directListeners = Array(iceCandidateListeners.values)
    lock.unlock()

    if let directListeners {
      for listener in directListeners {
        listener(candidate)
      }
    }
    drainIceCandidates()
  }

  func handleNegotiationNeeded() {
    lock.lock()
    if isClosed {
      lock.unlock()
      return
    }
    let listeners = Array(negotiationListeners.values)
    lock.unlock()
    for listener in listeners {
      listener()
    }
  }

  private func drainDataChannels() {
    while true {
      let nextChannel: any HybridDataChannelSpec
      let listeners: [(any HybridDataChannelSpec) -> Void]
      lock.lock()
      if isClosed || pendingDataChannelsHead >= pendingDataChannels.count {
        pendingDataChannels.removeAll()
        pendingDataChannelsHead = 0
        isDrainingDataChannels = false
        lock.unlock()
        return
      }
      listeners = Array(dataChannelListeners.values)
      if listeners.isEmpty {
        pendingDataChannels.removeAll()
        pendingDataChannelsHead = 0
        isDrainingDataChannels = false
        lock.unlock()
        return
      }
      nextChannel = pendingDataChannels[pendingDataChannelsHead]
      pendingDataChannelsHead += 1
      if pendingDataChannelsHead >= pendingDataChannels.count {
        pendingDataChannels.removeAll()
        pendingDataChannelsHead = 0
      }
      lock.unlock()

      for listener in listeners {
        listener(nextChannel)
      }
    }
  }

  func handleDataChannel(_ channel: RTCDataChannel) {
    let wrapped = HybridDataChannel(nativeChannel: channel)
    let directListeners: [(any HybridDataChannelSpec) -> Void]?
    lock.lock()
    if isClosed {
      lock.unlock()
      try? wrapped.close()
      return
    }
    trackedDataChannels.removeAll { $0.channel == nil }
    trackedDataChannels.append(WeakDataChannel(channel: wrapped))
    if dataChannelListeners.isEmpty {
      if !hasDataChannelListener {
        let pendingCount = pendingDataChannels.count - pendingDataChannelsHead
        if pendingCount < Self.maxPendingDataChannels {
          pendingDataChannels.append(wrapped)
        }
      }
      lock.unlock()
      return
    }
    if isDrainingDataChannels || pendingDataChannelsHead < pendingDataChannels.count {
      pendingDataChannels.append(wrapped)
      let shouldStartDrain = !isDrainingDataChannels
      if shouldStartDrain {
        isDrainingDataChannels = true
      }
      lock.unlock()
      if shouldStartDrain {
        drainDataChannels()
      }
      return
    }
    isDrainingDataChannels = true
    directListeners = Array(dataChannelListeners.values)
    lock.unlock()

    if let directListeners {
      for listener in directListeners {
        listener(wrapped)
      }
    }
    drainDataChannels()
  }

  func handleAddReceiver(_ receiver: RTCRtpReceiver, streams: [RTCMediaStream]) {
    let ids = streams.map { $0.streamId }
    let receiverId = receiver.receiverId
    let matchedTransceiver: RTCRtpTransceiver?
    lock.lock()
    if isClosed {
      lock.unlock()
      return
    }
    if let stashed = pendingTrackTransceivers.removeValue(forKey: receiverId) {
      matchedTransceiver = stashed
    } else {
      matchedTransceiver = nil
      if pendingAddTrackStreamIds.count >= Self.maxPendingTrackEvents * 2 {
        pendingAddTrackStreamIds.removeAll()
      }
      pendingAddTrackStreamIds[receiverId] = ids
    }
    lock.unlock()

    if let matchedTransceiver {
      emitTrackEvent(transceiver: matchedTransceiver, streamIds: ids)
    }
  }

  private func flushPendingTracksWithoutStreams() {
    let remaining: [RTCRtpTransceiver]
    lock.lock()
    if isClosed || pendingTrackTransceivers.isEmpty {
      pendingAddTrackStreamIds.removeAll()
      lock.unlock()
      return
    }
    remaining = Array(pendingTrackTransceivers.values)
    pendingTrackTransceivers.removeAll()
    pendingAddTrackStreamIds.removeAll()
    lock.unlock()

    for transceiver in remaining {
      emitTrackEvent(transceiver: transceiver, streamIds: [])
    }
  }

  private func drainTrackEvents() {
    while true {
      let nextEvent: TrackEvent
      let listeners: [(TrackEvent) -> Void]
      lock.lock()
      if isClosed || pendingTrackEventsHead >= pendingTrackEvents.count {
        pendingTrackEvents.removeAll()
        pendingTrackEventsHead = 0
        isDrainingTrackEvents = false
        lock.unlock()
        return
      }
      listeners = Array(trackListeners.values)
      if listeners.isEmpty {
        pendingTrackEvents.removeAll()
        pendingTrackEventsHead = 0
        isDrainingTrackEvents = false
        lock.unlock()
        return
      }
      nextEvent = pendingTrackEvents[pendingTrackEventsHead]
      pendingTrackEventsHead += 1
      if pendingTrackEventsHead >= pendingTrackEvents.count {
        pendingTrackEvents.removeAll()
        pendingTrackEventsHead = 0
      }
      lock.unlock()

      for listener in listeners {
        listener(nextEvent)
      }
    }
  }

  func handleTrack(transceiver: RTCRtpTransceiver) {
    let receiverId = transceiver.receiver.receiverId
    let matchedStreamIds: [String]?
    lock.lock()
    if isClosed {
      lock.unlock()
      return
    }
    if let ids = pendingAddTrackStreamIds.removeValue(forKey: receiverId) {
      matchedStreamIds = ids
    } else {
      matchedStreamIds = nil
      if pendingTrackTransceivers.count >= Self.maxPendingTrackEvents * 2 {
        pendingTrackTransceivers.removeAll()
      }
      pendingTrackTransceivers[receiverId] = transceiver
    }
    lock.unlock()

    if let matchedStreamIds {
      emitTrackEvent(transceiver: transceiver, streamIds: matchedStreamIds)
    }
  }

  private func emitTrackEvent(transceiver: RTCRtpTransceiver, streamIds: [String]) {
    guard let nativeTrack = transceiver.receiver.track else {
      return
    }
    guard let wrappedTrack = try? WebRTCConverters.wrapTrack(nativeTrack) else {
      return
    }
    let wrappedReceiver = WebRTCConverters.wrapReceiver(
      transceiver.receiver,
      peerConnection: nativePeerConnection,
      ownerPeerConnection: self
    )
    let wrappedTransceiver = WebRTCConverters.wrapTransceiver(
      transceiver,
      peerConnection: nativePeerConnection,
      ownerPeerConnection: self
    )
    let event = TrackEvent(
      track: wrappedTrack,
      receiver: wrappedReceiver,
      transceiver: wrappedTransceiver,
      streamIds: streamIds
    )
    let directListeners: [(TrackEvent) -> Void]?
    lock.lock()
    if isClosed {
      lock.unlock()
      return
    }
    if trackListeners.isEmpty {
      if !hasTrackListener {
        let pendingCount = pendingTrackEvents.count - pendingTrackEventsHead
        if pendingCount < Self.maxPendingTrackEvents {
          pendingTrackEvents.append(event)
        }
      }
      lock.unlock()
      return
    }
    if isDrainingTrackEvents || pendingTrackEventsHead < pendingTrackEvents.count {
      pendingTrackEvents.append(event)
      let shouldStartDrain = !isDrainingTrackEvents
      if shouldStartDrain {
        isDrainingTrackEvents = true
      }
      lock.unlock()
      if shouldStartDrain {
        drainTrackEvents()
      }
      return
    }
    isDrainingTrackEvents = true
    directListeners = Array(trackListeners.values)
    lock.unlock()

    if let directListeners {
      for listener in directListeners {
        listener(event)
      }
    }
    drainTrackEvents()
  }
}
