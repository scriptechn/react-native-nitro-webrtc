import AVFoundation
import Darwin
import Foundation
import NitroModules
import WebRTC

final class HybridAudioSession: HybridAudioSessionSpec {
  private static let lock = NSLock()
  private static var nextListenerId: UInt64 = 1
  private static var routeListeners: [UInt64: ([AudioRoute]) -> Void] = [:]
  private static var routeObserver: NSObjectProtocol?
  private static var interruptionObserver: NSObjectProtocol?
  private static var resetObserver: NSObjectProtocol?

  private static var configuredCategory: AVAudioSession.Category = .playAndRecord
  private static var configuredMode: AVAudioSession.Mode = .videoChat
  private static var configuredOptions: AVAudioSession.CategoryOptions = [
    .allowBluetooth,
    .allowBluetoothA2DP,
    .defaultToSpeaker,
  ]
  private static var allowBluetooth = true
  private static var isSessionActive = false

  #if os(iOS)
  /// Whether this hardware has a built-in earpiece receiver (only iPhones do), resolved once without UIKit.
  ///
  /// This used to read `UIDevice.current.userInterfaceIdiom` through `DispatchQueue.main.sync` from a lazy
  /// static. Session APIs are called from the JS thread, so that hop could deadlock whenever the main thread
  /// was itself blocked on the JS thread (synchronous TurboModule/Fabric calls, startup), and it held the
  /// static's `dispatch_once` lock while waiting. The hardware model needs no thread hop, and is also the
  /// right signal: an iPhone-only app running on an iPad reports the `.phone` idiom but has no earpiece.
  private static let hardwareHasEarpiece: Bool = {
    let process = ProcessInfo.processInfo
    if process.isiOSAppOnMac || process.isMacCatalystApp {
      return false
    }
    return hardwareModelIdentifier().hasPrefix("iPhone")
  }()

  /// `iPhone17,1`, `iPad16,3`, ... (the simulated device's identifier on the Simulator).
  private static func hardwareModelIdentifier() -> String {
    if let simulatedModel = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] {
      return simulatedModel
    }
    var size = 0
    guard sysctlbyname("hw.machine", nil, &size, nil, 0) == 0, size > 0 else {
      return ""
    }
    var buffer = [UInt8](repeating: 0, count: size)
    guard sysctlbyname("hw.machine", &buffer, &size, nil, 0) == 0 else {
      return ""
    }
    return String(decoding: buffer.prefix { $0 != 0 }, as: UTF8.self)
  }
  #endif

  override init() {
    super.init()
  }

  func configure(config: AudioSessionConfig) throws -> Promise<Void> {
    return Promise.parallel(WebRTCEngine.shared.audioQueue) {
      let avSession = AVAudioSession.sharedInstance()
      let rtcSession = RTCAudioSession.sharedInstance()

      let category: AVAudioSession.Category
      let mode: AVAudioSession.Mode
      var options: AVAudioSession.CategoryOptions = []
      let btAllowed = config.allowBluetooth ?? true

      switch config.mode ?? .videoChat {
      case .voiceChat:
        category = .playAndRecord
        mode = .voiceChat
      case .videoChat:
        category = .playAndRecord
        mode = .videoChat
      case .media:
        category = .playback
        mode = .default
      case .ambient:
        category = .ambient
        mode = .default
      }

      if category == .playAndRecord {
        if btAllowed {
          options.insert(.allowBluetooth)
          options.insert(.allowBluetoothA2DP)
        }
        if config.defaultToSpeaker ?? (mode == .videoChat) {
          options.insert(.defaultToSpeaker)
        }
      }

      Self.lock.lock()
      Self.configuredCategory = category
      Self.configuredMode = mode
      Self.configuredOptions = options
      Self.allowBluetooth = btAllowed
      Self.ensureLifecycleObserversLocked()
      Self.lock.unlock()

      rtcSession.lockForConfiguration()
      defer { rtcSession.unlockForConfiguration() }
      rtcSession.useManualAudio = config.manualAudioSession ?? false
      try avSession.setCategory(category, mode: mode, options: options)
    }
  }

  func setActive(active: Bool) throws -> Promise<Void> {
    return Promise.parallel(WebRTCEngine.shared.audioQueue) {
      let avSession = AVAudioSession.sharedInstance()
      let rtcSession = RTCAudioSession.sharedInstance()

      Self.lock.lock()
      Self.isSessionActive = active
      if active {
        Self.ensureLifecycleObserversLocked()
      }
      Self.lock.unlock()

      rtcSession.lockForConfiguration()
      defer { rtcSession.unlockForConfiguration() }
      if rtcSession.useManualAudio {
        // CallKit owns AVAudioSession activation — hand off cleanly to Chromium's RTCAudioSession.
        if active {
          rtcSession.audioSessionDidActivate(avSession)
        } else {
          rtcSession.audioSessionDidDeactivate(avSession)
        }
        rtcSession.isAudioEnabled = active
      } else {
        if active {
          try avSession.setActive(true)
        } else {
          try avSession.setActive(false, options: .notifyOthersOnDeactivation)
        }
      }
    }
  }

  func getAvailableRoutes() throws -> [AudioRoute] {
    return Self.computeRoutes()
  }

  func selectRoute(kind: AudioRouteKind) throws -> Promise<Void> {
    return Promise.parallel(WebRTCEngine.shared.audioQueue) {
      let avSession = AVAudioSession.sharedInstance()
      let rtcSession = RTCAudioSession.sharedInstance()

      Self.lock.lock()
      let btAllowed = Self.allowBluetooth
      Self.lock.unlock()

      if kind == .bluetooth && !btAllowed {
        return
      }

      rtcSession.lockForConfiguration()
      defer { rtcSession.unlockForConfiguration() }

      switch kind {
      case .speaker:
        try avSession.overrideOutputAudioPort(.speaker)

      case .earpiece:
        // Strip `.defaultToSpeaker` before clearing output override so iOS actually routes to the earpiece.
        try Self.removeDefaultToSpeakerIfNeeded(avSession)
        try avSession.overrideOutputAudioPort(.none)
        if let builtIn = avSession.availableInputs?.first(where: { $0.portType == .builtInMic }) {
          try avSession.setPreferredInput(builtIn)
        }

      case .bluetooth:
        try Self.removeDefaultToSpeakerIfNeeded(avSession)
        try avSession.overrideOutputAudioPort(.none)
        if let bt = avSession.availableInputs?.first(where: {
          $0.portType == .bluetoothHFP || $0.portType == .bluetoothLE
        }) {
          try avSession.setPreferredInput(bt)
        }

      case .wired:
        try Self.removeDefaultToSpeakerIfNeeded(avSession)
        try avSession.overrideOutputAudioPort(.none)
        if let wiredInput = avSession.availableInputs?.first(where: {
          $0.portType == .headsetMic || $0.portType == .usbAudio
        }) {
          try avSession.setPreferredInput(wiredInput)
        } else {
          // Output-only wired headphones / USB-C DACs have no input port; clearing speaker override
          // and preferred input allows CoreAudio to route cleanly to the attached wired output.
          let hasWiredOutput = avSession.currentRoute.outputs.contains {
            $0.portType == .headphones || $0.portType == .usbAudio || $0.portType == .lineOut
          }
          if !hasWiredOutput {
            try? avSession.setPreferredInput(nil)
          }
        }

      case .unknown:
        try avSession.overrideOutputAudioPort(.none)
      }
    }
  }

  func selectRouteById(routeId: String) throws -> Promise<Void> {
    if routeId == "speaker" {
      return try selectRoute(kind: .speaker)
    }
    if routeId == "earpiece" {
      return try selectRoute(kind: .earpiece)
    }

    return Promise.parallel(WebRTCEngine.shared.audioQueue) {
      let avSession = AVAudioSession.sharedInstance()
      let rtcSession = RTCAudioSession.sharedInstance()

      Self.lock.lock()
      let btAllowed = Self.allowBluetooth
      Self.lock.unlock()

      rtcSession.lockForConfiguration()
      defer { rtcSession.unlockForConfiguration() }

      if let matchedInput = avSession.availableInputs?.first(where: { $0.uid == routeId }) {
        let isBluetooth =
          matchedInput.portType == .bluetoothHFP ||
          matchedInput.portType == .bluetoothLE ||
          matchedInput.portType == .bluetoothA2DP
        if isBluetooth && !btAllowed {
          return
        }
        try Self.removeDefaultToSpeakerIfNeeded(avSession)
        try avSession.overrideOutputAudioPort(.none)
        try avSession.setPreferredInput(matchedInput)
        return
      }

      if let matchedOutput = avSession.currentRoute.outputs.first(where: { $0.uid == routeId }) {
        let isBluetooth =
          matchedOutput.portType == .bluetoothHFP ||
          matchedOutput.portType == .bluetoothLE ||
          matchedOutput.portType == .bluetoothA2DP
        if isBluetooth && !btAllowed {
          return
        }
        try Self.removeDefaultToSpeakerIfNeeded(avSession)
        try avSession.overrideOutputAudioPort(.none)
        return
      }

      throw RuntimeError("Audio route '\(routeId)' is not currently available.")
    }
  }

  func addOnRouteChangeListener(
    listener: @escaping (_ routes: [AudioRoute]) -> Void
  ) throws -> ListenerSubscription {
    Self.lock.lock()
    let id = Self.nextListenerId
    Self.nextListenerId += 1
    Self.routeListeners[id] = listener
    Self.ensureRouteObserverLocked()
    Self.ensureLifecycleObserversLocked()
    Self.lock.unlock()

    return ListenerSubscription(remove: {
      let observerToRemove: NSObjectProtocol?
      Self.lock.lock()
      Self.routeListeners.removeValue(forKey: id)
      if Self.routeListeners.isEmpty {
        observerToRemove = Self.routeObserver
        Self.routeObserver = nil
      } else {
        observerToRemove = nil
      }
      Self.lock.unlock()

      if let obs = observerToRemove {
        NotificationCenter.default.removeObserver(obs)
      }
    })
  }

  func isNativeAudioProcessingSupported() throws -> Bool {
    return WebRTCEngine.shared.supportsNativeAudioProcessing
  }

  func setNativeAudioBridge(handle: Int64) throws {
    // Attaches/detaches stage "default" at .denoise (200), preserving any other plugin stages.
    try WebRTCEngine.shared.setNativeAudioBridge(token: handle)
  }

  #if os(iOS)
  static func handleCallKitAudioSessionDidActivate(_ audioSession: AVAudioSession) {
    lock.lock()
    isSessionActive = true
    ensureLifecycleObserversLocked()
    lock.unlock()

    let rtcSession = RTCAudioSession.sharedInstance()
    rtcSession.lockForConfiguration()
    defer { rtcSession.unlockForConfiguration() }
    if rtcSession.useManualAudio {
      rtcSession.audioSessionDidActivate(audioSession)
    }
    rtcSession.isAudioEnabled = true
  }

  static func handleCallKitAudioSessionDidDeactivate(_ audioSession: AVAudioSession) {
    lock.lock()
    isSessionActive = false
    lock.unlock()

    let rtcSession = RTCAudioSession.sharedInstance()
    rtcSession.lockForConfiguration()
    defer { rtcSession.unlockForConfiguration() }
    if rtcSession.useManualAudio {
      rtcSession.audioSessionDidDeactivate(audioSession)
    }
    rtcSession.isAudioEnabled = false
  }

  static func setAudioPlayoutAndRecordingEnabled(_ enabled: Bool) {
    let rtcSession = RTCAudioSession.sharedInstance()
    rtcSession.lockForConfiguration()
    defer { rtcSession.unlockForConfiguration() }
    rtcSession.isAudioEnabled = enabled
  }
  #endif

  private static func removeDefaultToSpeakerIfNeeded(_ avSession: AVAudioSession) throws {
    let currentOptions = avSession.categoryOptions
    if currentOptions.contains(.defaultToSpeaker) {
      var updated = currentOptions
      updated.remove(.defaultToSpeaker)
      try avSession.setCategory(avSession.category, mode: avSession.mode, options: updated)
      lock.lock()
      configuredOptions.remove(.defaultToSpeaker)
      lock.unlock()
    }
  }

  private static func ensureRouteObserverLocked() {
    guard routeObserver == nil else { return }
    routeObserver = NotificationCenter.default.addObserver(
      forName: AVAudioSession.routeChangeNotification,
      object: nil,
      queue: nil
    ) { _ in
      notifyRouteListeners()
    }
  }

  private static func ensureLifecycleObserversLocked() {
    if interruptionObserver == nil {
      interruptionObserver = NotificationCenter.default.addObserver(
        forName: AVAudioSession.interruptionNotification,
        object: nil,
        queue: nil
      ) { notification in
        handleInterruption(notification)
      }
    }
    if resetObserver == nil {
      resetObserver = NotificationCenter.default.addObserver(
        forName: AVAudioSession.mediaServicesWereResetNotification,
        object: nil,
        queue: nil
      ) { _ in
        handleMediaServicesReset()
      }
    }
  }

  private static func handleInterruption(_ notification: Notification) {
    guard let userInfo = notification.userInfo,
          let rawType = userInfo[AVAudioSessionInterruptionTypeKey] as? UInt,
          let type = AVAudioSession.InterruptionType(rawValue: rawType) else {
      return
    }

    if type == .ended {
      let rawOptions = (userInfo[AVAudioSessionInterruptionOptionKey] as? UInt) ?? 0
      let options = AVAudioSession.InterruptionOptions(rawValue: rawOptions)
      if options.contains(.shouldResume) {
        WebRTCEngine.shared.audioQueue.async {
          restoreAudioSessionIfActive()
          notifyRouteListeners()
        }
        return
      }
    }
    notifyRouteListeners()
  }

  private static func handleMediaServicesReset() {
    WebRTCEngine.shared.audioQueue.async {
      restoreAudioSessionIfActive()
      notifyRouteListeners()
    }
  }

  private static func restoreAudioSessionIfActive() {
    lock.lock()
    let active = isSessionActive
    let category = configuredCategory
    let mode = configuredMode
    let options = configuredOptions
    lock.unlock()

    let rtcSession = RTCAudioSession.sharedInstance()
    let avSession = AVAudioSession.sharedInstance()
    rtcSession.lockForConfiguration()
    defer { rtcSession.unlockForConfiguration() }
    guard !rtcSession.useManualAudio else { return }
    try? avSession.setCategory(category, mode: mode, options: options)
    if active {
      try? avSession.setActive(true)
    }
  }

  private static func notifyRouteListeners() {
    let routes = computeRoutes()
    lock.lock()
    let listeners = Array(routeListeners.values)
    lock.unlock()
    for listener in listeners {
      listener(routes)
    }
  }

  private static func hasEarpieceReceiver(activeTypes: Set<AVAudioSession.Port>) -> Bool {
    if activeTypes.contains(.builtInReceiver) {
      return true
    }
    #if os(iOS)
    return hardwareHasEarpiece
    #else
    return false
    #endif
  }

  private static func computeRoutes() -> [AudioRoute] {
    let avSession = AVAudioSession.sharedInstance()
    let activeOutputs = avSession.currentRoute.outputs
    let activeTypes = Set(activeOutputs.map { $0.portType })

    lock.lock()
    let btAllowed = allowBluetooth
    lock.unlock()

    var routes: [AudioRoute] = [
      AudioRoute(
        id: "speaker",
        name: "Speaker",
        kind: .speaker,
        isActive: activeTypes.contains(.builtInSpeaker)
      ),
    ]

    if hasEarpieceReceiver(activeTypes: activeTypes) {
      routes.append(
        AudioRoute(
          id: "earpiece",
          name: "Earpiece",
          kind: .earpiece,
          isActive: activeTypes.contains(.builtInReceiver)
        )
      )
    }

    for output in activeOutputs {
      switch output.portType {
      case .bluetoothHFP, .bluetoothA2DP, .bluetoothLE:
        if btAllowed {
          routes.append(
            AudioRoute(id: output.uid, name: output.portName, kind: .bluetooth, isActive: true)
          )
        }
      case .headphones, .headsetMic, .usbAudio, .lineOut:
        routes.append(
          AudioRoute(id: output.uid, name: output.portName, kind: .wired, isActive: true)
        )
      default:
        break
      }
    }

    if let inputs = avSession.availableInputs {
      for input in inputs {
        if btAllowed && (input.portType == .bluetoothHFP || input.portType == .bluetoothLE),
           !routes.contains(where: { $0.id == input.uid }) {
          routes.append(
            AudioRoute(id: input.uid, name: input.portName, kind: .bluetooth, isActive: false)
          )
        } else if (input.portType == .headsetMic || input.portType == .usbAudio),
                  !routes.contains(where: { $0.id == input.uid }) {
          routes.append(
            AudioRoute(id: input.uid, name: input.portName, kind: .wired, isActive: false)
          )
        }
      }
    }

    return routes
  }
}
