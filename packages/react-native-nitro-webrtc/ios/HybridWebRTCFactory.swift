import Foundation
import NitroModules

final class HybridWebRTCFactory: HybridWebRTCFactorySpec {
  override init() {
    super.init()
  }

  func createPeerConnection(configuration: RTCConfiguration) throws -> any HybridPeerConnectionSpec {
    return try HybridPeerConnection(configuration: configuration)
  }

  func getSenderCapabilities(kind: MediaKind) throws -> [RtpCodecCapability] {
    return try HybridRtpTransceiver.getSenderCapabilities(kind: kind)
  }

  func getReceiverCapabilities(kind: MediaKind) throws -> [RtpCodecCapability] {
    return try HybridRtpTransceiver.getReceiverCapabilities(kind: kind)
  }

  func getCapabilities(kind: MediaKind) throws -> [RtpCodecCapability] {
    return try HybridRtpTransceiver.getCapabilities(kind: kind)
  }
}
