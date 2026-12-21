import 'catalog.dart';

class CartLine {
  CartLine(this.variant, this.productName, this.quantity, [this.note]);
  final CatalogVariant variant;
  final String productName;
  int quantity;

  /// Customer note for this line (KSEL-005), e.g. "sem cebola". Shown to staff; never changes the price.
  String? note;
  /// Estimate with the promotion active on the device clock; checkout shows the server's total.
  int get subtotalMinor => variant.currentPriceMinor * quantity;
}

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
  int get estimatedTotalMinor => lines.fold(0, (s, l) => s + l.subtotalMinor);
  bool get isEmpty => lines.isEmpty;

  int _quantityOf(String variantId) => lines.where((l) => l.variant.id == variantId).fold(0, (s, l) => s + l.quantity);

  CartLine? _line(String variantId, String? note) => lines.where((l) => l.variant.id == variantId && l.note == note).firstOrNull;

  /// Adds one unit to the line with this note (catalog taps use no note). Returns false when the line is at the
  /// limit or local availability for the product (summed over all its lines) is exhausted.
  bool add(CatalogVariant v, String productName, {String? note}) {
    final existing = _line(v.id, note);
    if ((existing?.quantity ?? 0) >= maxPerLine || _quantityOf(v.id) >= v.available) return false;
    if (existing != null) {
      existing.quantity++;
    } else {
      lines.add(CartLine(v, productName, 1, note));
    }
    couponDiscountMinor = null;
    return true;
  }

  bool increment(CartLine l) => add(l.variant, l.productName, note: l.note);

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
    final twin = _line(l.variant.id, note);
    if (twin != null && !identical(twin, l)) {
      twin.quantity += l.quantity;
      lines.remove(l);
    } else {
      l.note = note;
    }
  }

  void clear() {
    lines.clear();
    removeCoupon();
    fulfillment = null;
    orderNote = null;
  }

  /// The only thing sent to the server: variant ids and quantities. No prices.
  List<Map<String, Object>> toRequestItems() => [
        for (final l in lines) {'variantId': l.variant.id, 'quantity': l.quantity, 'note': ?l.note},
      ];

  /// Body for quote and order creation: item ids/quantities and, optionally, the coupon code.
  Map<String, Object> toRequest() => {
        'items': toRequestItems(),
        'couponCode': ?couponCode,
        'fulfillment': ?fulfillment?.api,
        'note': ?orderNote,
      };
}
