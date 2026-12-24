import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';

import 'config.dart';
import 'core/api.dart';
import 'core/catalog.dart';
import 'core/device_store.dart';
import 'core/product_images.dart';
import 'core/store_state.dart';

enum Phase { booting, enrollment, operatorSignIn, ready, revoked }

class DeviceConfig {
  DeviceConfig(Map<String, dynamic> j)
      : deviceId = j['deviceId'] as String,
        tenantName = j['tenantName'] as String,
        branchName = j['branchName'] as String,
        mode = j['mode'] as String,
        paymentMethods = [for (final m in j['paymentMethods'] as List) m as String],
        simulation = j['simulation'] as bool,
        catalogPublicKey = j['catalogPublicKey'] as String,
        maintenance = j['maintenance'] == true,
        store = StoreState.fromJson(j['store']),
        peripherals = [for (final p in (j['peripherals'] as List? ?? const [])) Map<String, dynamic>.from(p as Map)];
  final String deviceId;
  final String tenantName;
  final String branchName;
  final String mode;
  final List<String> paymentMethods;
  final bool simulation;
  final String catalogPublicKey;
  final bool maintenance;
  final StoreState store;
  final List<Map<String, dynamic>> peripherals;
  bool get isPdv => mode == 'PDV';
}

/// Device session controller: enrollment, token renewal, signed catalog, operator session, heartbeat.
class AppState extends ChangeNotifier {
  AppState({ApiClient? api, CredentialStore? store, CatalogCache? cache, ProductImageStore? images})
      : api = api ?? ApiClient(),
        store = store ?? SecureCredentialStore(),
        cache = cache ?? CatalogCache(),
        images = images ?? ProductImageStore() {
    this.api.refresher = _refreshToken;
  }

  final ApiClient api;
  final CredentialStore store;
  final CatalogCache cache;
  final ProductImageStore images;

  Phase phase = Phase.booting;
  DeviceConfig? config;
  Catalog? catalog;
  String? operatorName;
  Map<String, dynamic>? shift;
  bool offline = false;

  /// DEV-008: a manager blocked new sales on this device. The server enforces it; this only drives the screens.
  bool maintenance = false;

  /// MORG-002: opening hours as computed by the server; only kiosks are limited by them.
  StoreState storeState = const StoreState(open: true);
  String? notice;
  Timer? _timer;
  DeviceCredentials? _creds;

  Future<void> boot() async {
    _creds = await store.read();
    if (_creds == null) return _go(Phase.enrollment);
    try {
      final t = await api.send('POST', '/v1/devices/token', auth: false, body: {'deviceId': _creds!.deviceId, 'deviceSecret': _creds!.deviceSecret});
      api.token = t['accessToken'] as String;
      await _afterAuth();
    } on ApiException catch (e) {
      if (e.status == 401) return _revoked();
      // Offline: show the last verified catalog; sales need the server (authoritative price/stock).
      offline = true;
      final key = _creds!.catalogKey;
      final signed = await cache.load();
      if (key != null && signed != null) {
        try {
          catalog = await CatalogVerifier(key).verify(signed);
        } catch (_) {
          await cache.clear();
        }
      }
      notice = 'Sem conexão com o servidor. Tentando novamente…';
      _go(Phase.booting);
      Timer(const Duration(seconds: 10), boot);
    }
  }

  Future<void> enroll(String code) async {
    final r = await api.send('POST', '/v1/devices/enroll', auth: false, body: {
      'code': code.trim().toUpperCase(),
      'platform': Platform.isAndroid ? 'ANDROID' : 'WINDOWS',
      'appVersion': AppConfig.appVersion,
    });
    api.token = (r['token'] as Map)['accessToken'] as String;
    _creds = DeviceCredentials(r['deviceId'] as String, r['deviceSecret'] as String, null);
    await store.write(_creds!);
    await _afterAuth();
  }

  Future<void> _afterAuth() async {
    offline = false;
    notice = null;
    final cfg = DeviceConfig(await api.get('/v1/device/config') as Map<String, dynamic>);
    // Pin the catalog key on first contact; a different key later requires re-enrollment.
    if (_creds!.catalogKey == null) {
      _creds = DeviceCredentials(_creds!.deviceId, _creds!.deviceSecret, cfg.catalogPublicKey);
      await store.write(_creds!);
    } else if (_creds!.catalogKey != cfg.catalogPublicKey) {
      notice = 'A chave de assinatura do catálogo mudou. Reative este dispositivo.';
      return _revoked();
    }
    config = cfg;
    maintenance = cfg.maintenance;
    storeState = cfg.store;
    await refreshCatalog();
    _startTimers();
    _go(cfg.isPdv && api.operatorToken == null ? Phase.operatorSignIn : Phase.ready);
  }

  Future<void> refreshCatalog() async {
    final signed = (await api.get('/v1/catalog')) as Map<String, dynamic>;
    catalog = await CatalogVerifier(_creds!.catalogKey!).verify(signed);
    await cache.save(signed);
    notifyListeners();
    unawaited(_syncImages());
  }

  bool _syncing = false;

  /// CAT-005: photos come after the catalog, in the background, one run at a time; a newer catalog runs again.
  Future<void> _syncImages() async {
    if (_syncing) return;
    _syncing = true;
    try {
      Catalog? done;
      while (catalog != null && !identical(done, catalog)) {
        done = catalog;
        await images.sync({for (final p in done!.products) ?p.image?.sha256}, (sha) => api.getBytes('/v1/device/product-images/$sha'),
            onReady: () { if (catalog != null) notifyListeners(); });
      }
      if (catalog == null) await images.clear();
    } catch (_) {
      // No photo directory: the cards keep the initial of the product.
    } finally {
      _syncing = false;
    }
  }

  Future<String?> _refreshToken() async {
    final c = _creds;
    if (c == null) return null;
    try {
      final t = await api.send('POST', '/v1/devices/token', auth: false, body: {'deviceId': c.deviceId, 'deviceSecret': c.deviceSecret});
      return t['accessToken'] as String;
    } on ApiException catch (e) {
      if (e.status == 401) await _revoked();
      return null;
    }
  }

  Future<void> operatorSignIn(String accessCode) async {
    final r = await api.post('/v1/device/operator-sessions', {'accessCode': accessCode});
    api.operatorToken = r['operatorToken'] as String;
    operatorName = r['operatorName'] as String;
    await refreshShift();
    _go(Phase.ready);
  }

  Future<void> refreshShift() async {
    if (!config!.isPdv || api.operatorToken == null) return;
    shift = await api.get('/v1/device/shift') as Map<String, dynamic>?;
    notifyListeners();
  }

  Future<void> openShift() async {
    shift = await api.post('/v1/device/shift/open') as Map<String, dynamic>;
    notifyListeners();
  }

  Future<void> closeShift() async {
    await api.post('/v1/device/shift/close');
    shift = null;
    notifyListeners();
  }

  Future<void> operatorSignOut() async {
    try {
      await api.post('/v1/device/operator-sessions/end');
    } on ApiException catch (e) {
      notice = e.code == 'CONFLICT' ? 'Feche o turno antes de encerrar a sessão.' : 'Não foi possível encerrar a sessão.';
      notifyListeners();
      return;
    }
    api.operatorToken = null;
    operatorName = null;
    shift = null;
    _go(Phase.operatorSignIn);
  }

  /// Called when the server says the operator session is gone.
  void operatorExpired() {
    api.operatorToken = null;
    operatorName = null;
    shift = null;
    _go(Phase.operatorSignIn);
  }

  /// Called when a valid operator session cannot proceed because the shift was closed elsewhere.
  void shiftRequired() {
    shift = null;
    notice = 'Abra o turno para continuar as vendas.';
    notifyListeners();
  }

  void setStore(StoreState now) {
    if (storeState == now) return;
    storeState = now;
    notifyListeners();
  }

  void setMaintenance(bool on) {
    if (maintenance == on) return;
    maintenance = on;
    notifyListeners();
  }

  void _startTimers() {
    _timer?.cancel();
    var tick = 0;
    _heartbeat();
    _timer = Timer.periodic(const Duration(seconds: 60), (_) {
      tick++;
      _heartbeat();
      if (tick % 5 == 0) refreshCatalog().catchError((_) {});
    });
  }

  Future<void> _heartbeat() async {
    try {
      final beat = await api.post('/v1/device/heartbeat', {
        'appVersion': AppConfig.appVersion,
        // No pin pad / printer integration yet (PayGo kit pending): reported honestly.
        'pinpad': 'NOT_CONFIGURED',
        'printer': 'NOT_CONFIGURED',
        'scanner': 'NOT_CONFIGURED',
        'connectivity': offline ? 'OFFLINE' : 'ONLINE',
        'pendingLocalEvents': 0,
      });
      setMaintenance(beat is Map && beat['maintenance'] == true);
      setStore(StoreState.fromJson(beat is Map ? beat['store'] : null));
      if (config?.isPdv == true && api.operatorToken != null) {
        try {
          final latest = await api.get('/v1/device/shift') as Map<String, dynamic>?;
          final openShift = latest?['status'] == 'OPEN' ? latest : null;
          if (shift?['id'] != openShift?['id'] || shift?['status'] != openShift?['status']) {
            shift = openShift;
            notifyListeners();
          }
        } on ApiException catch (e) {
          if (e.code == 'OPERATOR_REQUIRED' || e.code == 'UNAUTHENTICATED') operatorExpired();
        }
      }
      if (offline) {
        offline = false;
        notice = null;
        notifyListeners();
      }
    } catch (_) {
      if (!offline) {
        offline = true;
        notice = 'Sem conexão com o servidor. Pagamentos permanecem bloqueados.';
        notifyListeners();
      }
    }
  }

  Future<void> _revoked() async {
    _timer?.cancel();
    await store.clear();
    await cache.clear();
    await images.clear();
    _creds = null;
    api.token = null;
    api.operatorToken = null;
    config = null;
    catalog = null;
    notice ??= 'Este dispositivo foi desativado. Gere um novo código de ativação no painel.';
    _go(Phase.revoked);
  }

  void acknowledgeRevoked() {
    notice = null;
    _go(Phase.enrollment);
  }

  void _go(Phase p) {
    phase = p;
    notifyListeners();
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }
}
