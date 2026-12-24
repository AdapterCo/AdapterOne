import 'dart:io';
import 'dart:typed_data';

import 'package:cryptography/cryptography.dart';
import 'package:path_provider/path_provider.dart';

/// CAT-005: reference to a product photo, as announced in the signed catalog.
class ProductImageRef {
  const ProductImageRef(this.sha256);
  final String sha256;

  static final _hex = RegExp(r'^[0-9a-f]{64}$');

  /// Null for absent or malformed values. The strict format also keeps the value safe as a file name.
  static ProductImageRef? fromJson(Object? j) {
    final s = j is Map ? j['sha256'] : null;
    return s is String && _hex.hasMatch(s) ? ProductImageRef(s) : null;
  }
}

/// Local photo files, one per content hash. A file is only offered for display after its bytes match the hash from the
/// signed catalog, whether it was just downloaded or was already on disk. Photos are decoration: a failure never
/// blocks a sale, it is tried again at the next catalog refresh.
class ProductImageStore {
  ProductImageStore({Future<Directory> Function()? directory}) : _directory = directory ?? _defaultDirectory;
  final Future<Directory> Function() _directory;

  static const maxBytes = 200 * 1024;
  static Future<Directory> _defaultDirectory() async =>
      Directory('${(await getApplicationSupportDirectory()).path}${Platform.pathSeparator}product-images');

  final _ready = <String, File>{};
  File? file(ProductImageRef? ref) => ref == null ? null : _ready[ref.sha256];

  static Future<bool> _matches(List<int> bytes, String sha256) async {
    final h = (await Sha256().hash(bytes)).bytes;
    return h.map((b) => b.toRadixString(16).padLeft(2, '0')).join() == sha256;
  }

  /// Makes [wanted] available and deletes every other file. [onReady] is called after each new photo.
  Future<void> sync(Set<String> wanted, Future<Uint8List> Function(String sha256) fetch, {void Function()? onReady}) async {
    final dir = await _directory();
    await dir.create(recursive: true);
    File at(String sha) => File('${dir.path}${Platform.pathSeparator}$sha.jpg');

    for (final sha in wanted) {
      if (_ready.containsKey(sha)) continue;
      try {
        final f = at(sha);
        if (!await f.exists() || !await _matches(await f.readAsBytes(), sha)) {
          final bytes = await fetch(sha);
          if (bytes.length > maxBytes || !await _matches(bytes, sha)) continue;
          final tmp = File('${f.path}.tmp');
          await tmp.writeAsBytes(bytes, flush: true);
          await tmp.rename(f.path);
        }
        _ready[sha] = f;
        onReady?.call();
      } catch (_) {
        // Network or disk problem with this photo: the others still go on.
      }
    }
    _ready.removeWhere((sha, _) => !wanted.contains(sha));
    final keep = {for (final sha in wanted) at(sha).path};
    await for (final e in dir.list()) {
      if (e is File && !keep.contains(e.path)) {
        try {
          await e.delete();
        } catch (_) {}
      }
    }
  }

  Future<void> clear() async {
    _ready.clear();
    try {
      final dir = await _directory();
      if (await dir.exists()) await dir.delete(recursive: true);
    } catch (_) {}
  }
}
