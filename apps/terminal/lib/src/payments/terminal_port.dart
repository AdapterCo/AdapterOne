/// Port for TERMINAL-kind payment providers that run on the device itself (e.g. a TEF client such as
/// PayGo driving a USB pin pad like the Gertec PPC930).
///
/// IMPORTANT: no implementation exists yet. The PayGo integration kit, its official API/AAR/DLL and
/// the homologation environment have not been provided, so nothing here invents commands, endpoints
/// or library names. The future adapter must:
///  - never see PAN, PIN, track or chip data (the TEF client/pin pad own them);
///  - report only sanitized results (status, NSU/authorization reference, masked receipt);
///  - leave the outcome UNKNOWN on any crash/timeout and let the server-side orchestrator reconcile;
///  - never auto-retry a charge whose previous attempt is uncertain.
abstract class TerminalPaymentPort {
  /// READY, NOT_CONFIGURED, ERROR or UNKNOWN — reported in the device heartbeat.
  Future<String> health();
}

/// Default: no terminal provider configured. Card/Pix-via-TEF stay unavailable on the device.
class UnavailableTerminalPort implements TerminalPaymentPort {
  const UnavailableTerminalPort();
  @override
  Future<String> health() async => 'NOT_CONFIGURED';
}
