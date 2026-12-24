import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

import '../config.dart';

/// Stable API error: `code` mirrors the server ErrorCode contract.
class ApiException implements Exception {
  ApiException(this.status, this.code, [this.message]);
  final int status;
  final String code;
  final String? message;

  /// True when the request may or may not have reached the server (timeout, connection drop).
  bool get uncertain => status == 0;

  @override
  String toString() => 'ApiException($status, $code)';
}

typedef TokenRefresher = Future<String?> Function();

/// HTTP client for device endpoints. The device token is short-lived; on 401 it is renewed once
/// with the device secret. Tenant, branch and prices are never sent: the server derives them.
class ApiClient {
  ApiClient({http.Client? client, String? baseUrl})
      : _http = client ?? http.Client(),
        _base = (baseUrl ?? AppConfig.apiUrl).replaceAll(RegExp(r'/$'), '');

  final http.Client _http;
  final String _base;
  String? token;
  String? operatorToken;
  TokenRefresher? refresher;

  static const _timeout = Duration(seconds: 20);

  Future<dynamic> send(String method, String path, {Object? body, String? idempotencyKey, bool auth = true, bool retried = false}) async {
    final headers = <String, String>{
      'accept': 'application/json',
      if (body != null) 'content-type': 'application/json',
      if (auth && token != null) 'authorization': 'Bearer $token',
      if (auth && operatorToken != null) 'x-operator-token': operatorToken!,
      'idempotency-key': ?idempotencyKey,
    };
    final req = http.Request(method, Uri.parse('$_base$path'))..headers.addAll(headers);
    if (body != null) req.body = jsonEncode(body);
    http.Response res;
    try {
      res = await http.Response.fromStream(await _http.send(req).timeout(_timeout));
    } on TimeoutException {
      throw ApiException(0, 'NETWORK_TIMEOUT');
    } catch (_) {
      throw ApiException(0, 'NETWORK_ERROR');
    }
    final data = res.body.isEmpty ? null : jsonDecode(utf8.decode(res.bodyBytes));
    if (res.statusCode == 401 && auth && !retried && refresher != null && (data is Map && data['error'] == 'UNAUTHENTICATED')) {
      final fresh = await refresher!();
      if (fresh != null) {
        token = fresh;
        return send(method, path, body: body, idempotencyKey: idempotencyKey, auth: auth, retried: true);
      }
    }
    if (res.statusCode >= 400) {
      final map = data is Map ? data : const {};
      throw ApiException(res.statusCode, (map['error'] as String?) ?? 'HTTP_${res.statusCode}', map['message'] as String?);
    }
    return data;
  }

  /// Binary download (product photos), with the same single token renewal.
  Future<Uint8List> getBytes(String path, {bool retried = false}) async {
    final http.Response res;
    try {
      final req = http.Request('GET', Uri.parse('$_base$path'));
      if (token != null) req.headers['authorization'] = 'Bearer $token';
      res = await http.Response.fromStream(await _http.send(req).timeout(_timeout)).timeout(_timeout);
    } catch (_) {
      throw ApiException(0, 'NETWORK_ERROR');
    }
    if (res.statusCode == 401 && !retried && refresher != null) {
      final fresh = await refresher!();
      if (fresh != null) {
        token = fresh;
        return getBytes(path, retried: true);
      }
    }
    if (res.statusCode != 200) throw ApiException(res.statusCode, 'HTTP_${res.statusCode}');
    return res.bodyBytes;
  }

  Future<dynamic> get(String path) => send('GET', path);
  Future<dynamic> post(String path, [Object? body, String? idempotencyKey]) => send('POST', path, body: body, idempotencyKey: idempotencyKey);
}
