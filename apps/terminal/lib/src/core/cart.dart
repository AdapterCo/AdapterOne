import 'catalog.dart';

class CartLine {
  CartLine(this.variant, this.productName, this.quantity);
  final CatalogVariant variant;
  final String productName;
  int quantity;
  int get subtotalMinor => variant.priceMinor * quantity;
}

/// Local cart. Totals here are an estimate for display; the server quote/order is authoritative.
class Cart {
  static const maxPerLine = 20;
  final List<CartLine> lines = [];

  int get count => lines.fold(0, (s, l) => s + l.quantity);
  int get estimatedTotalMinor => lines.fold(0, (s, l) => s + l.subtotalMinor);
  bool get isEmpty => lines.isEmpty;

  /// Returns false when the line is at the limit or local availability is exhausted.
  bool add(CatalogVariant v, String productName) {
    final existing = lines.where((l) => l.variant.id == v.id).firstOrNull;
    final current = existing?.quantity ?? 0;
    if (current >= maxPerLine || current >= v.available) return false;
    if (existing != null) {
      existing.quantity++;
    } else {
      lines.add(CartLine(v, productName, 1));
    }
    return true;
  }

  void decrement(String variantId) {
    final l = lines.where((x) => x.variant.id == variantId).firstOrNull;
    if (l == null) return;
    l.quantity--;
    if (l.quantity <= 0) lines.remove(l);
  }

  void clear() => lines.clear();

  /// The only thing sent to the server: variant ids and quantities. No prices.
  List<Map<String, Object>> toRequestItems() => [for (final l in lines) {'variantId': l.variant.id, 'quantity': l.quantity}];
}
