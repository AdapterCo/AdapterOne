/// Build-time configuration (`--dart-define`). Nothing secret lives here.
class AppConfig {
  /// API origin. Production builds must use https.
  static const apiUrl = String.fromEnvironment('ADAPTER_API_URL', defaultValue: 'http://127.0.0.1:3000');

  /// Shows the development scenario picker when the server reports simulation.
  /// Release pipelines must not set it; the server still refuses simulation in production.
  static const allowSimulationUi = bool.fromEnvironment('ADAPTER_ALLOW_SIMULATION', defaultValue: false);

  static const appVersion = '0.2.0';

  static bool get insecureTransport => apiUrl.startsWith('http://');
}
