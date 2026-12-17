import NitroModules

final class HybridWebRTCDebug: HybridWebRTCDebugSpec {
  override init() {
    super.init()
  }

  func getStats() throws -> WebRTCDebugStats {
    return WebRTCEngine.shared.debugSnapshot()
  }
}
