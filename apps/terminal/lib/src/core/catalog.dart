import 'dart:convert';
import 'dart:io';

import 'package:cryptography/cryptography.dart';
import 'package:path_provider/path_provider.dart';

import 'availability.dart';
import 'money.dart';
import 'product_images.dart';
import 'product_info.dart';

class CatalogCategory {
  CatalogCategory(this.id, this.name, this.sortOrder);
  final String id;
  final String name;
  final int sortOrder;
}

/// PRICE-002: a promotional price for [startsAt, endsAt). Display only; the server decides what is charged.
/// PRICE-007: with [hours] (happy hour), only inside one of those weekly windows, on the device's local clock.
class CatalogPromotion {
  CatalogPromotion({required this.priceMinor, required this.label, required this.startsAt, required this.endsAt, this.hours = const []});
  final int priceMinor;
  final String label;
  final DateTime startsAt;
  final DateTime endsAt;

  /// Empty = the whole period.
  final List<AvailabilityWindow> hours;

  bool inPeriodAt(DateTime t) => !t.isBefore(startsAt) && t.isBefore(endsAt);
  bool activeAt(DateTime t) => inPeriodAt(t) && isAvailableAt(hours, t.toLocal());

  /// PRICE-007: the next happy-hour window still to come today, or null.
  AvailabilityWindow? laterTodayAt(DateTime t) {
    if (hours.isEmpty || !t.isBefore(endsAt)) return null;
    final local = t.toLocal(), m = minuteOfDay(local);
    final today = hours.where((w) => w.weekday == apiWeekday(local) && w.startMinute > m).toList()
      ..sort((a, b) => a.startMinute - b.startMinute);
    return today.isEmpty ? null : today.first;
  }

  static List<CatalogPromotion> listFromJson(Object? raw) => [
        if (raw is List)
          for (final x in raw)
            if (x is Map && x['priceMinor'] is int && x['startsAt'] is String && x['endsAt'] is String)
              CatalogPromotion(
                priceMinor: x['priceMinor'] as int,
                label: x['label'] is String ? x['label'] as String : '',
                startsAt: DateTime.parse(x['startsAt'] as String),
                endsAt: DateTime.parse(x['endsAt'] as String),
                hours: AvailabilityWindow.listFromJson(x['hours']),
              ),
      ];
}

/// KSEL-004: one option of a group (an add-on with an extra price, or a removal at 0).
class ModifierOption {
  const ModifierOption({required this.id, required this.name, required this.priceMinor, this.componentVariantId, this.available});
  final String id;
  final String name;
  final int priceMinor;

  /// KSEL-006: the catalog item this combo choice consumes; null for a plain option.
  final String? componentVariantId;

  /// KSEL-006: stock of that item at this branch (display only); null for a plain option.
  final int? available;

  bool get soldOut => available != null && available! <= 0;
}

/// KSEL-004: options of one product with a choice rule; the server enforces the same rule and the prices.
class ModifierGroup {
  const ModifierGroup({required this.id, required this.name, required this.minSelect, required this.maxSelect, required this.options});
  final String id;
  final String name;
  final int minSelect;
  final int maxSelect;
  final List<ModifierOption> options;

  /// Exactly one choice: shown as radio buttons.
  bool get single => minSelect == 1 && maxSelect == 1;

  String get rule => single
      ? 'Escolha 1'
      : minSelect == 0
          ? 'Opcional · até $maxSelect'
          : minSelect == maxSelect
              ? 'Escolha $minSelect'
              : 'Escolha de $minSelect a $maxSelect';

  /// Catalogs signed before KSEL-004 have no groups; malformed entries are skipped rather than trusted.
  static List<ModifierGroup> listFromJson(Object? raw) => [
        if (raw is List)
          for (final g in raw)
            if (g is Map && g['id'] is String && g['name'] is String && g['minSelect'] is int && g['maxSelect'] is int && g['options'] is List)
              ModifierGroup(
                id: g['id'] as String,
                name: g['name'] as String,
                minSelect: g['minSelect'] as int,
                maxSelect: g['maxSelect'] as int,
                options: [
                  for (final o in g['options'] as List)
                    if (o is Map && o['id'] is String && o['name'] is String && o['priceMinor'] is int && (o['priceMinor'] as int) >= 0)
                      ModifierOption(
                        id: o['id'] as String,
                        name: o['name'] as String,
                        priceMinor: o['priceMinor'] as int,
                        componentVariantId: o['componentVariantId'] is String ? o['componentVariantId'] as String : null,
                        available: o['available'] is int ? o['available'] as int : null,
                      ),
                ],
              ),
      ];
}

/// PRICE-003: "a partir de [minQuantity] unidades do produto, [percentBp] de desconto" (basis points).
class QuantityDiscount {
  const QuantityDiscount(this.minQuantity, this.percentBp);
  final int minQuantity;
  final int percentBp;

  /// Sorted by minimum quantity; malformed entries (older or tampered payloads) are ignored.
  static List<QuantityDiscount> listFromJson(Object? raw) {
    final out = <QuantityDiscount>[
      if (raw is List)
        for (final t in raw)
          if (t is Map && t['minQuantity'] is int && t['percentBp'] is int && (t['minQuantity'] as int) > 1 && (t['percentBp'] as int) > 0)
            QuantityDiscount(t['minQuantity'] as int, t['percentBp'] as int),
    ]..sort((a, b) => a.minQuantity.compareTo(b.minQuantity));
    return List.unmodifiable(out);
  }

  /// The highest tier reached by [units], or null.
  static QuantityDiscount? reached(List<QuantityDiscount> tiers, int units) {
    QuantityDiscount? best;
    for (final t in tiers) {
      if (t.minQuantity <= units) best = t;
    }
    return best;
  }
}

/// PRICE-006: "leve [buyQuantity], pague [payQuantity]" for the product (the cheapest eligible units are free).
class MultibuyOffer {
  const MultibuyOffer(this.buyQuantity, this.payQuantity);
  final int buyQuantity;
  final int payQuantity;

  String get label => 'Leve $buyQuantity, pague $payQuantity';

  /// Null when absent or malformed (older or tampered payloads).
  static MultibuyOffer? fromJson(Object? raw) {
    if (raw is! Map || raw['buyQuantity'] is! int || raw['payQuantity'] is! int) return null;
    final buy = raw['buyQuantity'] as int, pay = raw['payQuantity'] as int;
    return buy >= 2 && pay >= 1 && pay < buy ? MultibuyOffer(buy, pay) : null;
  }
}

class CatalogVariant {
  CatalogVariant({
    required this.id,
    required this.sku,
    required this.barcode,
    required this.name,
    required this.priceMinor,
    required this.available,
    this.promotions = const [],
    this.productId = '',
    this.quantityDiscounts = const [],
    this.multibuy,
  });
  final String id;
  final String sku;

  /// PRICE-006: the product's offer (units of all variants count together).
  final MultibuyOffer? multibuy;

  /// PRICE-003: units of the same product add up across variants to reach a tier.
  final String productId;
  final List<QuantityDiscount> quantityDiscounts;
  final String? barcode;
  final String name;

  /// Regular price. Display only: the server recomputes every price at order time.
  final int priceMinor;
  final int available;
  final List<CatalogPromotion> promotions;

  /// The lowest promotion active at [t] that actually lowers the price (the server never charges more than regular).
  CatalogPromotion? promotionAt(DateTime t) {
    CatalogPromotion? best;
    for (final p in promotions) {
      if (p.activeAt(t) && p.priceMinor < priceMinor && (best == null || p.priceMinor < best.priceMinor)) best = p;
    }
    return best;
  }

  int priceAt(DateTime t) => promotionAt(t)?.priceMinor ?? priceMinor;

  /// PRICE-007: e.g. "Happy hour 17:00–19:00: R$ 17,90" when no promotion is active now but one starts later today.
  String? happyHourLabelAt(DateTime t) {
    if (promotionAt(t) != null) return null;
    for (final p in [...promotions]..sort((a, b) => a.priceMinor - b.priceMinor)) {
      if (p.priceMinor >= priceMinor) continue;
      final w = p.laterTodayAt(t);
      // The window must start inside the period (a period that ends before the window would never apply).
      if (w == null) continue;
      final local = t.toLocal();
      final start = DateTime(local.year, local.month, local.day, w.startMinute ~/ 60, w.startMinute % 60);
      if (!start.isBefore(p.endsAt.toLocal()) || start.add(Duration(minutes: w.endMinute - w.startMinute)).isBefore(p.startsAt.toLocal())) continue;
      return 'Happy hour ${hhmm(w.startMinute)}–${hhmm(w.endMinute)}: ${formatBrl(p.priceMinor)}';
    }
    return null;
  }

  /// Estimated price now, on the device clock.
  int get currentPriceMinor => priceAt(DateTime.now());
}

class CatalogProduct {
  CatalogProduct({
    required this.id,
    required this.categoryId,
    required this.name,
    required this.description,
    required this.variants,
    this.allergens = const [],
    this.mayContain = const [],
    this.nutrition,
    this.availability = const [],
    this.featured = false,
    this.combo = false,
    this.modifierGroups = const [],
    this.quantityDiscounts = const [],
    this.multibuy,
    this.image,
    this.relatedIds = const [],
  });
  final String id;
  final String categoryId;

  /// KUI-008: products the establishment suggests with this one, in its order.
  final List<String> relatedIds;

  /// CAT-005: null when the product has no photo.
  final ProductImageRef? image;

  /// PRICE-006: active offer or null.
  final MultibuyOffer? multibuy;

  /// PRICE-003: tiers by minimum quantity (empty = none).
  final List<QuantityDiscount> quantityDiscounts;

  /// "3+ un.: -10%" for the first tier (the card has room for one line).
  String? get quantityDiscountLabel => quantityDiscounts.isEmpty
      ? null
      : '${quantityDiscounts.first.minQuantity}+ un.: -${formatPercentBp(quantityDiscounts.first.percentBp)}'
          '${quantityDiscounts.length > 1 ? ' (até -${formatPercentBp(quantityDiscounts.last.percentBp)})' : ''}';
  final String name;
  final String description;
  final List<CatalogVariant> variants;

  /// KSEL-008: declared by the establishment ("contém" / "pode conter").
  final List<String> allergens;
  final List<String> mayContain;

  /// KSEL-007: null when not registered.
  final ProductNutrition? nutrition;

  /// CAT-011: empty = always available. Evaluated with the device clock for display; the server decides.
  final List<AvailabilityWindow> availability;
  bool availableAt(DateTime local) => isAvailableAt(availability, local);

  bool onPromotionAt(DateTime t) => variants.any((v) => v.promotionAt(t) != null);

  /// KUI-007: marked by the establishment.
  final bool featured;

  /// KSEL-006: the customer picks the items in the option groups; stock comes from them.
  final bool combo;

  /// KSEL-004: chosen when the product is added; empty = added directly.
  final List<ModifierGroup> modifierGroups;

  bool get hasAllergenWarning => allergens.isNotEmpty || mayContain.isNotEmpty;
  bool get hasConsumerInfo => hasAllergenWarning || nutrition != null || description.isNotEmpty;
}

class Catalog {
  Catalog({required this.version, required this.issuedAt, required this.categories, required this.products, this.bestSellerIds = const []});
  final int version;
  final DateTime issuedAt;
  final List<CatalogCategory> categories;
  final List<CatalogProduct> products;

  /// KUI-007: computed by the server from paid orders at this branch, best first.
  final List<String> bestSellerIds;

  List<CatalogProduct> get featured => products.where((p) => p.featured).toList();

  List<CatalogProduct> onPromotionAt(DateTime t) => products.where((p) => p.onPromotionAt(t)).toList();

  /// Best sellers in server order, skipping ids not in this catalog.
  List<CatalogProduct> get bestSellers => [
        for (final id in bestSellerIds)
          ?productById(id),
      ];

  CatalogProduct? productById(String id) {
    for (final p in products) {
      if (p.id == id) return p;
    }
    return null;
  }

  static Catalog fromPayload(String payload) {
    final j = jsonDecode(payload) as Map<String, dynamic>;
    return Catalog(
      version: j['version'] as int,
      issuedAt: DateTime.parse(j['issuedAt'] as String),
      categories: [
        for (final c in j['categories'] as List) CatalogCategory(c['id'] as String, c['name'] as String, c['sortOrder'] as int),
      ],
      products: [
        for (final p in j['products'] as List)
          CatalogProduct(
            id: p['id'] as String,
            categoryId: p['categoryId'] as String,
            name: p['name'] as String,
            description: (p['description'] as String?) ?? '',
            // Catalogs signed before KSEL-007/008 have no such fields: read as "nothing declared".
            allergens: codesFromJson(p['allergens']),
            mayContain: codesFromJson(p['mayContain']),
            nutrition: ProductNutrition.fromJson(p['nutrition']),
            availability: AvailabilityWindow.listFromJson(p['availability']),
            featured: p['featured'] == true,
            combo: p['kind'] == 'COMBO',
            modifierGroups: ModifierGroup.listFromJson(p['modifierGroups']),
            quantityDiscounts: QuantityDiscount.listFromJson(p['quantityDiscounts']),
            multibuy: MultibuyOffer.fromJson(p['multibuy']),
            image: ProductImageRef.fromJson(p['image']),
            relatedIds: [
              if (p['relatedProductIds'] is List)
                for (final id in p['relatedProductIds'] as List)
                  if (id is String) id,
            ],
            variants: [
              for (final v in p['variants'] as List)
                CatalogVariant(
                  id: v['id'] as String,
                  sku: v['sku'] as String,
                  barcode: v['barcode'] as String?,
                  name: v['name'] as String,
                  priceMinor: v['priceMinor'] as int,
                  available: v['available'] as int,
                  promotions: CatalogPromotion.listFromJson(v['promotions']),
                  productId: p['id'] as String,
                  quantityDiscounts: QuantityDiscount.listFromJson(p['quantityDiscounts']),
                  multibuy: MultibuyOffer.fromJson(p['multibuy']),
                ),
            ],
          ),
      ],
      bestSellerIds: [
        if (j['bestSellers'] is List)
          for (final id in j['bestSellers'] as List)
            if (id is String) id,
      ],
    );
  }

  CatalogVariant? byBarcode(String code) {
    for (final p in products) {
      for (final v in p.variants) {
        if (v.barcode == code || v.sku == code.toUpperCase()) return v;
      }
    }
    return null;
  }

  CatalogProduct? productOf(String variantId) {
    for (final p in products) {
      if (p.variants.any((v) => v.id == variantId)) return p;
    }
    return null;
  }
}

List<CatalogProduct> searchCatalog(List<CatalogProduct> products, {String query = '', String? categoryId}) {
  final q = query.trim().toLowerCase();
  return products.where((p) {
    if (categoryId != null && p.categoryId != categoryId) return false;
    if (q.isEmpty) return true;
    return p.name.toLowerCase().contains(q) || p.description.toLowerCase().contains(q) ||
        p.variants.any((v) => v.name.toLowerCase().contains(q) || v.sku.toLowerCase().contains(q) || (v.barcode?.contains(q) ?? false));
  }).toList();
}

class CatalogSignatureException implements Exception {
  @override
  String toString() => 'Assinatura do catálogo inválida';
}

/// Verifies Ed25519 signatures over the exact payload bytes; tampered or foreign catalogs are rejected.
class CatalogVerifier {
  CatalogVerifier(String publicKeyBase64) : _key = SimplePublicKey(base64Decode(publicKeyBase64), type: KeyPairType.ed25519);
  final SimplePublicKey _key;

  Future<Catalog> verify(Map<String, dynamic> signed) async {
    final payload = signed['payload'];
    final signature = signed['signature'];
    if (payload is! String || signature is! String) throw CatalogSignatureException();
    final ok = await Ed25519().verify(utf8.encode(payload), signature: Signature(base64Decode(signature), publicKey: _key));
    if (!ok) throw CatalogSignatureException();
    return Catalog.fromPayload(payload);
  }
}

/// Offline cache of the last verified signed catalog. It is re-verified on every load.
class CatalogCache {
  Future<File> _file() async => File('${(await getApplicationSupportDirectory()).path}${Platform.pathSeparator}catalog.signed.json');

  Future<void> save(Map<String, dynamic> signed) async {
    final f = await _file();
    await f.parent.create(recursive: true);
    final tmp = File('${f.path}.tmp');
    await tmp.writeAsString(jsonEncode(signed), flush: true);
    await tmp.rename(f.path);
  }

  Future<Map<String, dynamic>?> load() async {
    try {
      final f = await _file();
      if (!await f.exists()) return null;
      return jsonDecode(await f.readAsString()) as Map<String, dynamic>;
    } catch (_) {
      return null;
    }
  }

  Future<void> clear() async {
    try {
      final f = await _file();
      if (await f.exists()) await f.delete();
    } catch (_) {}
  }
}
