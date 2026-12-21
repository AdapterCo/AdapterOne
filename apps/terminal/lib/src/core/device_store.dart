import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Device credentials in the OS secure store (Android Keystore / Windows DPAPI-backed storage).
/// Never written to plain files or logs.
class DeviceCredentials {
  const DeviceCredentials(this.deviceId, this.deviceSecret, this.catalogKey);
  final String deviceId;
  final String deviceSecret;

  /// Ed25519 public key (base64, raw 32 bytes) pinned at enrollment.
  final String? catalogKey;
}

abstract class CredentialStore {
  Future<DeviceCredentials?> read();
  Future<void> write(DeviceCredentials c);
  Future<void> clear();
}

class SecureCredentialStore implements CredentialStore {
  SecureCredentialStore([FlutterSecureStorage? storage]) : _s = storage ?? const FlutterSecureStorage();
  final FlutterSecureStorage _s;
  static const _id = 'adapter.device.id';
  static const _secret = 'adapter.device.secret';
  static const _key = 'adapter.catalog.key';

  @override
  Future<DeviceCredentials?> read() async {
    final id = await _s.read(key: _id);
    final secret = await _s.read(key: _secret);
    if (id == null || secret == null) return null;
    return DeviceCredentials(id, secret, await _s.read(key: _key));
  }

  @override
  Future<void> write(DeviceCredentials c) async {
    await _s.write(key: _id, value: c.deviceId);
    await _s.write(key: _secret, value: c.deviceSecret);
    if (c.catalogKey != null) await _s.write(key: _key, value: c.catalogKey);
  }

  @override
  Future<void> clear() async {
    await _s.delete(key: _id);
    await _s.delete(key: _secret);
    await _s.delete(key: _key);
  }
}

/// In-memory store for tests.
class MemoryCredentialStore implements CredentialStore {
  DeviceCredentials? value;
  @override
  Future<DeviceCredentials?> read() async => value;
  @override
  Future<void> write(DeviceCredentials c) async => value = c;
  @override
  Future<void> clear() async => value = null;
}
