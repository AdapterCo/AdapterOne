import 'catalog.dart';

class CartLine {
  CartLine(this.variant, this.productName, this.quantity, [this.note, this.modifiers = const []]);
  final CatalogVariant variant;
  final String productName;
  int quantity;

  /// KSEL-004: chosen options, in group order. Part of the line's identity, like the note.
  final List<ModifierOption> modifiers;
  String get modifierKey => modifierKeyOf(modifiers);
  int get modifiersMinor => modifiers.fold(0, (s, m) => s + m.priceMinor);

  /// "Ao ponto · + Bacon · Sem cebola" (null without options).
  String? get modifiersLabel => modifiers.isEmpty ? null : modifiers.map((m) => m.priceMinor > 0 ? '+ ${m.name}' : m.name).join(' · ');

  /// Customer note for this line (KSEL-005), e.g. "sem cebola". Shown to staff; never changes the price.
  String? note;
  /// Estimate with the promotion active on the device clock; checkout shows the server's total.
  int get subtotalMinor => (variant.currentPriceMinor + modifiersMinor) * quantity;
}

/// KUI-008: what to offer with this cart: items suggested by its products, in cart order, that can be added right now.
/// A product already in the cart is not offered; one with variations offers each of them.
List<(CatalogProduct, CatalogVariant)> suggestionsFor(Cart cart, Catalog catalog, DateTime now, {int max = 6}) {
  final inCart = {for (final l in cart.lines) ?catalog.productOf(l.variant.id)?.id};
  final ids = <String>{for (final id in inCart) ...?catalog.productById(id)?.relatedIds}.difference(inCart);
  return [
    for (final id in ids)
      if (catalog.productById(id) case final p? when p.availableAt(now.toLocal()))
        for (final v in p.variants)
          if (v.available > 0) (p, v),
  ].take(max).toList();
}

/// Order-independent identity of a set of options (the server sorts them too).
String modifierKeyOf(List<ModifierOption> mods) => (mods.map((m) => m.id).toList()..sort()).join(',');

/// Same rules as the API: trimmed, no control characters, blank = none, length-limited.
String? cleanNote(String? raw, {int max = 140}) {
  final t = (raw ?? '').replaceAll(RegExp(r'[\u0000-\u001F\u007F-\u009F]'), ' ').trim();
  if (t.isEmpty) return null;
  return t.length > max ? t.substring(0, max) : t;
}

enum Fulfillment { dineIn, takeaway }

extension FulfillmentApi on Fulfillment {
  String get api => this == Fulfillment.dineIn ? 'DINE_IN' : 'TAKEAWAY';
  String get label => this == Fulfillment.dineIn ? 'Comer aqui' : 'Para levar';
}

/// Local cart. Totals here are an estimate for display; the server quote/order is authoritative.
class Cart {
  static const maxPerLine = 20;
  final List<CartLine> lines = [];

  /// Coupon typed by the customer. Only the code is ever sent; the server computes the discount.
  String? couponCode;

  /// Discount from the last server quote for exactly these lines; null once the cart changes.
  int? couponDiscountMinor;
  String? couponDescription;

  /// Why the server refused the coupon at order time, shown back on the cart.
  String? couponNotice;

  /// KUI-008: suggestions are offered once per cart.
  bool suggested = false;

  /// KEND-004: chosen before checkout; cleared with the cart.
  Fulfillment? fulfillment;
  String? orderNote;

  void applyCouponQuote(String code, int discountMinor, String description) {
    couponCode = code;
    couponDiscountMinor = discountMinor;
    couponDescription = description;
    couponNotice = null;
  }

  void removeCoupon([String? notice]) {
    couponCode = null;
    couponDiscountMinor = null;
    couponDescription = null;
    couponNotice = notice;
  }

  int get count => lines.fold(0, (s, l) => s + l.quantity);
  /// Estimate after quantity discounts (PRICE-003) and free units (PRICE-006), before the coupon.
  int get estimatedTotalMinor {
    final free = multibuyByLine();
    return lines.fold(0, (s, l) => s + l.subtotalMinor - quantityDiscountMinorOf(l) - (free[l]?.discountMinor ?? 0));
  }

  /// PRICE-006, same rule as the server: per product with an offer, the units of lines not under a promotion add up;
  /// every buyQuantity of them gives buyQuantity - payQuantity free units, taken from the cheapest base prices
  /// (options stay charged; ties by line order). Lines with a quantity tier are skipped (the two never coexist).
  Map<CartLine, ({int freeUnits, int discountMinor})> multibuyByLine() {
    final out = <CartLine, ({int freeUnits, int discountMinor})>{};
    final now = DateTime.now();
    final groups = <String, List<(int, CartLine)>>{};
    for (var i = 0; i < lines.length; i++) {
      final l = lines[i];
      if (l.variant.multibuy == null || l.variant.promotionAt(now) != null || quantityDiscountMinorOf(l) > 0) continue;
      final key = l.variant.productId.isEmpty ? l.variant.id : l.variant.productId;
      (groups[key] ??= []).add((i, l));
    }
    for (final g in groups.values) {
      final offer = g.first.$2.variant.multibuy!;
      final units = g.fold(0, (s, x) => s + x.$2.quantity);
      var free = (units ~/ offer.buyQuantity) * (offer.buyQuantity - offer.payQuantity);
      g.sort((a, b) => a.$2.variant.priceMinor != b.$2.variant.priceMinor ? a.$2.variant.priceMinor - b.$2.variant.priceMinor : a.$1 - b.$1);
      for (final (_, l) in g) {
        if (free <= 0) break;
        final n = free < l.quantity ? free : l.quantity;
        free -= n;
        out[l] = (freeUnits: n, discountMinor: n * l.variant.priceMinor);
      }
    }
    return out;
  }

  /// PRICE-003, same rule as the server: the highest tier reached by all units of the product in the cart, on the
  /// base price (options excluded) of lines not under a promotion, rounded down per line. Estimate only.
  int quantityDiscountMinorOf(CartLine l) => _quantityTier(l) == null ? 0 : (l.variant.priceMinor * l.quantity * _quantityTier(l)!.percentBp) ~/ 10000;
  QuantityDiscount? quantityTierOf(CartLine l) => quantityDiscountMinorOf(l) > 0 ? _quantityTier(l) : null;

  QuantityDiscount? _quantityTier(CartLine l) {
    final v = l.variant;
    if (v.quantityDiscounts.isEmpty || v.promotionAt(DateTime.now()) != null) return null;
    final units = lines
        .where((x) => v.productId.isEmpty ? x.variant.id == v.id : x.variant.productId == v.productId)
        .fold(0, (s, x) => s + x.quantity);
    return QuantityDiscount.reached(v.quantityDiscounts, units);
  }
  bool get isEmpty => lines.isEmpty;

  int _quantityOf(String variantId) => lines.where((l) => l.variant.id == variantId).fold(0, (s, l) => s + l.quantity);

  CartLine? _line(String variantId, String? note, [String modKey = '']) =>
      lines.where((l) => l.variant.id == variantId && l.note == note && l.modifierKey == modKey).firstOrNull;

  /// Adds one unit to the line with this note (catalog taps use no note). Returns false when the line is at the
  /// limit or local availability for the product (summed over all its lines) is exhausted.
  bool add(CatalogVariant v, String productName, {String? note, List<ModifierOption> modifiers = const []}) {
    final existing = _line(v.id, note, modifierKeyOf(modifiers));
    if ((existing?.quantity ?? 0) >= maxPerLine || _quantityOf(v.id) >= v.available) return false;
    if (existing != null) {
      existing.quantity++;
    } else {
      lines.add(CartLine(v, productName, 1, note, List.unmodifiable(modifiers)));
    }
    couponDiscountMinor = null;
    return true;
  }

  bool increment(CartLine l) => add(l.variant, l.productName, note: l.note, modifiers: l.modifiers);

  void decrementLine(CartLine l) {
    l.quantity--;
    if (l.quantity <= 0) lines.remove(l);
    couponDiscountMinor = null;
  }

  /// Removes one unit from the product's line without a note (or its first line).
  void decrement(String variantId) {
    final l = _line(variantId, null) ?? lines.where((x) => x.variant.id == variantId).firstOrNull;
    if (l != null) decrementLine(l);
  }

  /// Sets the note; a line that becomes identical to another one is merged into it. Price is unaffected.
  void setNote(CartLine l, String? raw) {
    final note = cleanNote(raw);
    if (note == l.note) return;
    final twin = _line(l.variant.id, note, l.modifierKey);
    if (twin != null && !identical(twin, l)) {
      twin.quantity += l.quantity;
      lines.remove(l);
    } else {
      l.note = note;
    }
  }

  void clear() {
    lines.clear();
    suggested = false;
    removeCoupon();
    fulfillment = null;
    orderNote = null;
  }

  /// The only thing sent to the server: variant ids and quantities. No prices.
  List<Map<String, Object>> toRequestItems() => [
        for (final l in lines)
          {
            'variantId': l.variant.id,
            'quantity': l.quantity,
            'note': ?l.note,
            if (l.modifiers.isNotEmpty) 'modifierIds': [for (final m in l.modifiers) m.id],
          },
      ];

  /// POS-008: rebuilds the cart from a suspended sale (what [toRequest] produced) with the current catalog, so prices and
  /// stock are today's. Returns how many units could not come back (item or option gone, or not enough stock).
  int restore(Map<String, dynamic> sale, Catalog catalog) {
    clear();
    var missing = 0;
    for (final i in (sale['items'] as List).cast<Map>()) {
      final quantity = i['quantity'] as int;
      final p = catalog.productOf(i['variantId'] as String);
      final v = p?.variants.where((x) => x.id == i['variantId']).firstOrNull;
      final options = [for (final g in p?.modifierGroups ?? const <ModifierGroup>[]) ...g.options];
      final ids = [for (final id in (i['modifierIds'] as List?) ?? const []) id as String];
      final mods = options.where((o) => ids.contains(o.id)).toList();
      if (p == null || v == null || mods.length != ids.length) {
        missing += quantity;
        continue;
      }
      final name = p.variants.length > 1 ? '${p.name} · ${v.name}' : p.name;
      for (var n = 0; n < quantity; n++) {
        if (!add(v, name, note: i['note'] as String?, modifiers: mods)) missing++;
      }
    }
    couponCode = sale['couponCode'] as String?;
    fulfillment = Fulfillment.values.where((f) => f.api == sale['fulfillment']).firstOrNull;
    orderNote = sale['note'] as String?;
    return missing;
  }

  /// Body for quote and order creation: item ids/quantities and, optionally, the coupon code.
  Map<String, Object> toRequest() => {
        'items': toRequestItems(),
        'couponCode': ?couponCode,
        'fulfillment': ?fulfillment?.api,
        'note': ?orderNote,
      };
}
