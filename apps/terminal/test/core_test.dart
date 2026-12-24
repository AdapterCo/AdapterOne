import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:adapter_one_terminal/src/core/api.dart';
import 'package:adapter_one_terminal/src/core/availability.dart';
import 'package:adapter_one_terminal/src/core/cart.dart';
import 'package:adapter_one_terminal/src/core/catalog.dart';
import 'package:adapter_one_terminal/src/core/money.dart';
import 'package:adapter_one_terminal/src/core/product_images.dart';
import 'package:adapter_one_terminal/src/core/product_info.dart';
import 'package:adapter_one_terminal/src/app_state.dart';
import 'package:cryptography/cryptography.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

String _payload({int price = 2290, int available = 3}) => jsonEncode({
      'tenantId': '00000000-0000-4000-8000-000000000001',
      'branchId': '00000000-0000-4000-8000-000000000002',
      'version': 4,
      'issuedAt': '2026-12-20T12:00:00.000Z',
      'categories': [
        {'id': 'c1', 'name': 'Lanches', 'sortOrder': 0},
      ],
      'products': [
        {
          'id': 'p1',
          'categoryId': 'c1',
          'name': 'Classic Burger',
          'description': 'Teste',
          'variants': [
            {'id': 'v1', 'sku': 'BURGER', 'barcode': '78910001', 'name': 'Classic Burger', 'priceMinor': price, 'available': available},
          ],
        },
      ],
    });

void main() {
  test('suspended sale: comes back with current prices; gone items, options and stock are counted, not hidden', () {
    final j = jsonDecode(_payload()) as Map<String, dynamic>;
    ((j['products'] as List).single as Map)['modifierGroups'] = [
      {'id': 'g', 'name': 'Adicionais', 'minSelect': 0, 'maxSelect': 2, 'options': [{'id': 'm1', 'name': 'Bacon', 'priceMinor': 400}]},
    ];
    final c = Catalog.fromPayload(jsonEncode(j));
    final v = c.products.single.variants.single;
    final before = Cart()
      ..add(v, 'Classic Burger', note: 'sem cebola', modifiers: c.products.single.modifierGroups.single.options)
      ..add(v, 'Classic Burger')
      ..fulfillment = Fulfillment.takeaway
      ..orderNote = 'balcão'
      ..couponCode = 'BEMVINDO10';
    final sale = jsonDecode(jsonEncode(before.toRequest())) as Map<String, dynamic>;

    final same = Cart();
    expect(same.restore(sale, c), 0);
    expect(same.toRequest(), before.toRequest());

    ((j['products'] as List).single['variants'] as List).single['priceMinor'] = 1000;
    ((j['products'] as List).single['variants'] as List).single['available'] = 1;
    final now = Cart();
    expect(now.restore(sale, Catalog.fromPayload(jsonEncode(j))), 1, reason: 'stock for one unit only');
    expect(now.estimatedTotalMinor, 1400);

    final gone = Cart();
    expect(gone.restore(sale, Catalog.fromPayload(_payload())), 1, reason: 'the option no longer exists');
    expect(gone.lines.single.modifiers, isEmpty);
    sale['items'] = [{'variantId': 'x', 'quantity': 3}];
    expect(gone.restore(sale, c), 3);
    expect(gone.isEmpty, isTrue);
  });

  test('photos: only bytes matching the signed hash are shown; disk is re-checked; failures do not stop the others; old files removed', () async {
    expect(Catalog.fromPayload(_payload()).products.single.image, isNull, reason: 'old catalog');
    expect(ProductImageRef.fromJson({'sha256': '../../x'}), isNull);
    final root = await Directory.systemTemp.createTemp('adapter-img');
    addTearDown(() => root.delete(recursive: true));
    final dir = Directory('${root.path}/p');
    Future<String> sha(List<int> b) async => (await Sha256().hash(b)).bytes.map((x) => x.toRadixString(16).padLeft(2, '0')).join();
    final good = Uint8List.fromList([1, 2, 3]);
    final a = await sha(good), forged = await sha([9]), down = await sha([8]);
    expect(ProductImageRef.fromJson({'sha256': a})!.sha256, a);
    final asked = <String>[];
    Future<Uint8List> fetch(String s) async {
      asked.add(s);
      if (s == down) throw ApiException(0, 'NETWORK_ERROR');
      return good;
    }

    var ready = 0;
    final store = ProductImageStore(directory: () async => dir);
    await store.sync({down, forged, a}, fetch, onReady: () => ready++);
    expect(ready, 1);
    expect(store.file(ProductImageRef(a))!.readAsBytesSync(), good);
    expect(store.file(ProductImageRef(forged)), isNull);
    expect(store.file(ProductImageRef(down)), isNull);

    // Restart: the good file is reused without network; a corrupted one is downloaded again.
    asked.clear();
    await ProductImageStore(directory: () async => dir).sync({a}, fetch);
    expect(asked, isEmpty);
    File('${dir.path}/$a.jpg').writeAsBytesSync([0]);
    final again = ProductImageStore(directory: () async => dir);
    await again.sync({a}, fetch);
    expect(asked, [a]);
    expect(again.file(ProductImageRef(a))!.readAsBytesSync(), good);

    await again.sync({}, fetch);
    expect(again.file(ProductImageRef(a)), isNull);
    expect(dir.listSync(), isEmpty);
  });

  test('promotions: active window, never above the regular price, lowest wins, old catalogs have none', () {
    expect(Catalog.fromPayload(_payload()).products.single.variants.single.promotions, isEmpty);
    final j = jsonDecode(_payload()) as Map<String, dynamic>;
    final v = ((j['products'] as List).single['variants'] as List).single as Map<String, dynamic>;
    final regular = v['priceMinor'] as int;
    v['promotions'] = [
      {'priceMinor': regular - 300, 'label': 'Oferta', 'startsAt': '2026-12-21T10:00:00.000Z', 'endsAt': '2026-12-21T12:00:00.000Z'},
      {'priceMinor': regular - 500, 'label': '', 'startsAt': '2026-12-21T11:00:00.000Z', 'endsAt': '2026-12-21T11:30:00.000Z'},
      {'priceMinor': regular + 100, 'label': 'Errada', 'startsAt': '2026-12-21T13:00:00.000Z', 'endsAt': '2026-12-21T14:00:00.000Z'},
      {'priceMinor': 'x'},
    ];
    final c = Catalog.fromPayload(jsonEncode(j));
    final cv = c.products.single.variants.single;
    expect(cv.promotions.length, 3, reason: 'malformed entry skipped');
    expect(cv.priceAt(DateTime.utc(2026, 12, 21, 9, 59)), regular);
    expect(cv.priceAt(DateTime.utc(2026, 12, 21, 10)), regular - 300, reason: 'start inclusive');
    expect(cv.priceAt(DateTime.utc(2026, 12, 21, 11, 15)), regular - 500, reason: 'lowest active wins');
    expect(cv.priceAt(DateTime.utc(2026, 12, 21, 12)), regular, reason: 'end exclusive');
    expect(cv.priceAt(DateTime.utc(2026, 12, 21, 13, 30)), regular, reason: 'never above regular');
    expect(c.onPromotionAt(DateTime.utc(2026, 12, 21, 10, 30)).length, 1);
    expect(c.onPromotionAt(DateTime.utc(2026, 12, 21, 13, 30)), isEmpty);
  });

  test('happy hour: only inside its weekly windows on the local clock; announced later the same day', () {
    // 2026-12-21 is a Monday (API weekday 1). Local times keep the test independent of the machine's zone.
    final period = (DateTime(2026, 12, 20), DateTime(2026, 12, 31));
    final hh = CatalogPromotion(priceMinor: 1790, label: 'Happy hour', startsAt: period.$1, endsAt: period.$2,
        hours: const [AvailabilityWindow(1, 17 * 60, 19 * 60)]);
    final v = CatalogVariant(id: 'a', sku: 'A', barcode: null, name: 'A', priceMinor: 2290, available: 5, promotions: [hh]);
    expect(v.priceAt(DateTime(2026, 12, 21, 16, 59)), 2290);
    expect(v.priceAt(DateTime(2026, 12, 21, 17)), 1790, reason: 'start inclusive');
    expect(v.priceAt(DateTime(2026, 12, 21, 19)), 2290, reason: 'end exclusive');
    expect(v.priceAt(DateTime(2026, 12, 22, 18)), 2290, reason: 'Tuesday has no window');
    expect(v.happyHourLabelAt(DateTime(2026, 12, 21, 12)), 'Happy hour 17:00–19:00: R\$ 17,90');
    expect(v.happyHourLabelAt(DateTime(2026, 12, 21, 18)), isNull, reason: 'already active: the card shows the promo price');
    expect(v.happyHourLabelAt(DateTime(2026, 12, 21, 20)), isNull, reason: 'over for today');
    expect(v.happyHourLabelAt(DateTime(2026, 12, 22, 12)), isNull, reason: 'no window today');
    final whole = CatalogPromotion(priceMinor: 1990, label: '', startsAt: period.$1, endsAt: period.$2);
    expect(whole.activeAt(DateTime(2026, 12, 22, 3)), isTrue, reason: 'no hours = the whole period');
    final parsed = CatalogPromotion.listFromJson([
      {'priceMinor': 1790, 'startsAt': '2026-12-20T00:00:00.000Z', 'endsAt': '2026-12-31T00:00:00.000Z',
       'hours': [{'weekday': 1, 'startMinute': 1020, 'endMinute': 1140}, {'weekday': 'x'}]},
      {'priceMinor': 1990, 'startsAt': '2026-12-20T00:00:00.000Z', 'endsAt': '2026-12-31T00:00:00.000Z'},
    ]);
    expect(parsed.map((p) => p.hours.length), [1, 0], reason: 'malformed window skipped; old catalogs have none');
  });

  test('featured and best sellers: old catalogs have none; server order kept; unknown ids skipped', () {
    final old = Catalog.fromPayload(_payload());
    expect([old.featured, old.bestSellers, old.products.single.featured], [isEmpty, isEmpty, isFalse]);

    final j = jsonDecode(_payload()) as Map<String, dynamic>;
    final products = j['products'] as List;
    products.single['featured'] = true;
    products.add({
      'id': 'p2', 'categoryId': 'c1', 'name': 'Batata', 'description': '',
      'variants': [
        {'id': 'v2', 'sku': 'FRIES', 'barcode': null, 'name': 'Batata', 'priceMinor': 1190, 'available': 5},
      ],
    });
    j['bestSellers'] = ['p2', 'gone', 'p1'];
    final c = Catalog.fromPayload(jsonEncode(j));
    expect(c.featured.map((p) => p.id), ['p1']);
    expect(c.bestSellers.map((p) => p.id), ['p2', 'p1']);
  });

  test('availability windows: no windows = always; weekday mapping; end exclusive; labels', () {
    final old = Catalog.fromPayload(_payload()).products.single;
    expect(old.availability, isEmpty);
    expect(old.availableAt(DateTime(2026, 12, 21, 3)), isTrue);

    final j = jsonDecode(_payload()) as Map<String, dynamic>;
    (j['products'] as List).single['availability'] = [
      {'weekday': 1, 'startMinute': 660, 'endMinute': 900}, // Monday 11:00–15:00
      {'weekday': 1, 'startMinute': 1080, 'endMinute': 1440}, // Monday 18:00–24:00
      {'weekday': 0, 'startMinute': 600, 'endMinute': 720}, // Sunday 10:00–12:00
    ];
    final p = Catalog.fromPayload(jsonEncode(j)).products.single;
    final monday = DateTime(2026, 12, 21); // a Monday
    expect(monday.weekday, DateTime.monday);
    expect(p.availableAt(monday.add(const Duration(hours: 10, minutes: 59))), isFalse);
    expect(p.availableAt(monday.add(const Duration(hours: 11))), isTrue);
    expect(p.availableAt(monday.add(const Duration(hours: 15))), isFalse, reason: 'end is exclusive');
    expect(p.availableAt(monday.add(const Duration(hours: 23, minutes: 59))), isTrue);
    expect(p.availableAt(DateTime(2026, 12, 20, 11)), isTrue, reason: 'Sunday maps to weekday 0');
    expect(p.availableAt(DateTime(2026, 12, 22, 12)), isFalse, reason: 'no window on Tuesday');
    expect(todayLabel(p.availability, monday), 'Hoje: 11:00–15:00, 18:00–24:00');
    expect(todayLabel(p.availability, DateTime(2026, 12, 22)), 'Não disponível hoje');
    expect(todayLabel(old.availability, monday), isNull);
  });

  test('consumer info: old catalogs read as nothing declared; declared data kept exactly; unknown allergen not hidden', () {
    final old = Catalog.fromPayload(_payload()).products.single;
    expect([old.allergens, old.mayContain, old.nutrition, old.hasAllergenWarning], [isEmpty, isEmpty, isNull, isFalse]);

    final j = jsonDecode(_payload()) as Map<String, dynamic>;
    (j['products'] as List).single
      ..['allergens'] = ['MILK', 'WHEAT']
      ..['mayContain'] = ['SESAME_FUTURE']
      ..['nutrition'] = {'portion': '1 unidade (180 g)', 'energyKcal': 520, 'proteinsDg': 285, 'transFatDg': 0, 'sodiumMg': 980};
    final p = Catalog.fromPayload(jsonEncode(j)).products.single;
    expect(p.hasAllergenWarning, isTrue);
    expect(p.allergens.map(allergenLabel), ['Leite', 'Trigo']);
    expect(p.mayContain.map(allergenLabel), ['SESAME_FUTURE']);
    expect(p.nutrition!.portion, '1 unidade (180 g)');
    expect(p.nutrition!.rows.map((r) => '${r.$1.label}: ${r.$2}'), [
      'Valor energético: 520 kcal',
      'Proteínas: 28,5 g',
      'Gorduras trans: 0 g',
      'Sódio: 980 mg',
    ]);
    expect(formatNutrient(NutrientUnit.decigrams, 120), '12 g');
    expect(formatNutrient(NutrientUnit.decigrams, 5), '0,5 g');
    expect(ProductNutrition.fromJson({'energyKcal': 10}), isNull, reason: 'no portion, no table');
  });

  test('device config preserves server-bound peripheral states', () {
    final config = DeviceConfig({
      'deviceId': '00000000-0000-4000-8000-000000000001',
      'tenantName': 'Empresa',
      'branchName': 'Centro',
      'mode': 'KIOSK',
      'paymentMethods': <String>['PIX'],
      'simulation': false,
      'catalogPublicKey': 'key',
      'peripherals': [
        {'kind': 'PIN_PAD', 'status': 'NOT_CONFIGURED', 'detail': 'Aguardando homologação'},
      ],
    });
    expect(config.isPdv, false);
    expect(config.peripherals.single['kind'], 'PIN_PAD');
    expect(config.peripherals.single['status'], 'NOT_CONFIGURED');
  });

  test('catalog search matches product, variant, SKU and barcode with category filter', () {
    final c = Catalog.fromPayload(_payload());
    expect(searchCatalog(c.products, query: 'classic').length, 1);
    expect(searchCatalog(c.products, query: 'burger').length, 1);
    expect(searchCatalog(c.products, query: '78910001').length, 1);
    expect(searchCatalog(c.products, query: 'missing'), isEmpty);
    expect(searchCatalog(c.products, query: 'classic', categoryId: 'other'), isEmpty);
  });

  test('BRL formatting from integer centavos', () {
    expect(formatBrl(2290), 'R\$ 22,90');
    expect(formatBrl(5), 'R\$ 0,05');
    expect(formatBrl(123456789), 'R\$ 1.234.567,89');
    expect(formatBrl(-690), '-R\$ 6,90');
  });

  group('signed catalog', () {
    late SimpleKeyPair kp;
    late String pub;
    setUp(() async {
      kp = await Ed25519().newKeyPair();
      pub = base64Encode((await kp.extractPublicKey()).bytes);
    });
    Future<Map<String, dynamic>> sign(String payload) async {
      final sig = await Ed25519().sign(utf8.encode(payload), keyPair: kp);
      return {'payload': payload, 'signature': base64Encode(sig.bytes), 'keyId': 'k'};
    }

    test('valid signature parses', () async {
      final c = await CatalogVerifier(pub).verify(await sign(_payload()));
      expect(c.version, 4);
      expect(c.products.single.variants.single.priceMinor, 2290);
      expect(c.byBarcode('78910001')?.id, 'v1');
      expect(c.byBarcode('burger')?.id, 'v1');
    });

    test('tampered price is rejected', () async {
      final signed = await sign(_payload());
      signed['payload'] = _payload(price: 1);
      expect(() => CatalogVerifier(pub).verify(signed), throwsA(isA<CatalogSignatureException>()));
    });

    test('catalog signed by another key is rejected', () async {
      final other = await Ed25519().newKeyPair();
      final otherPub = base64Encode((await other.extractPublicKey()).bytes);
      final signed = await sign(_payload());
      expect(() => CatalogVerifier(otherPub).verify(signed), throwsA(isA<CatalogSignatureException>()));
    });
  });

  test('cart sends only ids and quantities and respects availability', () {
    final c = Catalog.fromPayload(_payload(available: 2));
    final v = c.products.single.variants.single;
    final cart = Cart();
    expect(cart.add(v, 'Burger'), isTrue);
    expect(cart.add(v, 'Burger'), isTrue);
    expect(cart.add(v, 'Burger'), isFalse);
    expect(cart.estimatedTotalMinor, 4580);
    expect(cart.toRequestItems(), [
      {'variantId': 'v1', 'quantity': 2},
    ]);
    cart.decrement('v1');
    cart.decrement('v1');
    expect(cart.isEmpty, isTrue);
  });

  test('notes split lines, identical notes merge, availability counts every line of the product', () {
    final v = Catalog.fromPayload(_payload(available: 3)).products.single.variants.single;
    final cart = Cart()..add(v, 'Burger')..add(v, 'Burger');
    cart.setNote(cart.lines.first, '  sem\ncebola  ');
    expect(cart.lines.single.note, 'sem cebola', reason: 'control characters become spaces, then trimmed');
    expect(cart.add(v, 'Burger'), isTrue); // new line without note
    expect(cart.lines.map((l) => [l.quantity, l.note]), [
      [2, 'sem cebola'],
      [1, null],
    ]);
    expect(cart.add(v, 'Burger'), isFalse, reason: '3 available in total across both lines');
    expect(cart.increment(cart.lines.first), isFalse);
    cart.setNote(cart.lines.last, 'sem cebola');
    expect(cart.lines.single.quantity, 3, reason: 'identical lines merge');
    cart.setNote(cart.lines.single, '   ');
    expect(cart.lines.single.note, isNull);
    cart.fulfillment = Fulfillment.takeaway;
    cart.orderNote = 'balcão 2';
    cart.setNote(cart.lines.single, 'bem passado');
    expect(cart.toRequest(), {
      'items': [
        {'variantId': 'v1', 'quantity': 3, 'note': 'bem passado'},
      ],
      'fulfillment': 'TAKEAWAY',
      'note': 'balcão 2',
    });
    cart.decrementLine(cart.lines.single);
    expect(cart.lines.single.quantity, 2);
    cart.clear();
    expect([cart.fulfillment, cart.orderNote], [null, null]);
    expect(cleanNote('x' * 200)!.length, 140);
  });

  test('modifiers: old catalogs have none; malformed skipped; options split lines, order-independent merge, price estimate', () {
    expect(Catalog.fromPayload(_payload()).products.single.modifierGroups, isEmpty);
    final j = jsonDecode(_payload()) as Map<String, dynamic>;
    (j['products'] as List).first['modifierGroups'] = [
      {'id': 'g1', 'name': 'Ponto da carne', 'minSelect': 1, 'maxSelect': 1, 'options': [
        {'id': 'm1', 'name': 'Ao ponto', 'priceMinor': 0},
        {'id': 'bad', 'name': 'Negativo', 'priceMinor': -5},
      ]},
      {'id': 'g2', 'name': 'Adicionais', 'minSelect': 0, 'maxSelect': 2, 'options': [
        {'id': 'm2', 'name': 'Bacon', 'priceMinor': 400},
        {'id': 'm3', 'name': 'Ovo', 'priceMinor': 250},
      ]},
      {'name': 'sem id'},
    ];
    final p = Catalog.fromPayload(jsonEncode(j)).products.single;
    expect(p.modifierGroups.map((g) => [g.name, g.rule, g.options.length]), [
      ['Ponto da carne', 'Escolha 1', 1],
      ['Adicionais', 'Opcional · até 2', 2],
    ]);
    final v = p.variants.single;
    final [aoPonto] = p.modifierGroups[0].options;
    final [bacon, ovo] = p.modifierGroups[1].options;
    final cart = Cart()
      ..add(v, 'Classic Burger', modifiers: [aoPonto, bacon, ovo])
      ..add(v, 'Classic Burger', modifiers: [aoPonto, ovo, bacon]) // same set, other order: merged
      ..add(v, 'Classic Burger', modifiers: [aoPonto]);
    expect(cart.lines.map((l) => [l.quantity, l.modifiersLabel, l.subtotalMinor]), [
      [2, 'Ao ponto · + Bacon · + Ovo', (2290 + 650) * 2],
      [1, 'Ao ponto', 2290],
    ]);
    expect(cart.add(v, 'Classic Burger'), isFalse, reason: '3 available across all lines');
    expect(cart.toRequestItems(), [
      {'variantId': 'v1', 'quantity': 2, 'modifierIds': ['m1', 'm2', 'm3']},
      {'variantId': 'v1', 'quantity': 1, 'modifierIds': ['m1']},
    ]);
    cart.decrementLine(cart.lines.first);
    expect(cart.increment(cart.lines.first), isTrue, reason: 'increment keeps the options');
    expect(cart.lines.first.quantity, 2);
  });

  test('quantity discounts: parsed tolerantly, summed across variants, highest tier, no promo stacking, options excluded', () {
    final j = jsonDecode(_payload()) as Map<String, dynamic>;
    (j['products'] as List).first['quantityDiscounts'] = [
      {'minQuantity': 5, 'percentBp': 1500},
      {'minQuantity': 3, 'percentBp': 1000},
      {'minQuantity': 1, 'percentBp': 9000}, // below the minimum: ignored
      {'minQuantity': 4},
    ];
    final p = Catalog.fromPayload(jsonEncode(j)).products.single;
    expect(p.quantityDiscounts.map((t) => [t.minQuantity, t.percentBp]), [[3, 1000], [5, 1500]]);
    expect(p.quantityDiscountLabel, '3+ un.: -10% (até -15%)');
    expect(Catalog.fromPayload(_payload()).products.single.quantityDiscounts, isEmpty, reason: 'older catalogs');
    expect([formatPercentBp(1000), formatPercentBp(1250), formatPercentBp(1205)], ['10%', '12,5%', '12,05%']);

    const tiers = [QuantityDiscount(3, 1000), QuantityDiscount(5, 1500)];
    final now = DateTime.now();
    final single = CatalogVariant(id: 'a', sku: 'A', barcode: null, name: 'Simples', priceMinor: 2290, available: 50, productId: 'p', quantityDiscounts: tiers);
    final duplo = CatalogVariant(id: 'b', sku: 'B', barcode: null, name: 'Duplo', priceMinor: 3290, available: 50, productId: 'p', quantityDiscounts: tiers);
    final promo = CatalogVariant(id: 'c', sku: 'C', barcode: null, name: 'Promo', priceMinor: 3000, available: 50, productId: 'p', quantityDiscounts: tiers,
        promotions: [CatalogPromotion(priceMinor: 2500, label: '', startsAt: now.subtract(const Duration(hours: 1)), endsAt: now.add(const Duration(hours: 1)))]);
    final bacon = ModifierOption(id: 'm', name: 'Bacon', priceMinor: 400);

    final cart = Cart()..add(single, 'Burger')..add(single, 'Burger');
    expect(cart.estimatedTotalMinor, 4580, reason: 'two units: below the first tier');
    cart.add(duplo, 'Burger'); // 3 units of the product
    expect([cart.quantityDiscountMinorOf(cart.lines[0]), cart.quantityDiscountMinorOf(cart.lines[1])], [458, 329]);
    expect(cart.estimatedTotalMinor, 4580 + 3290 - 787, reason: 'same numbers as the server test');
    cart..add(single, 'Burger')..add(single, 'Burger'); // 5 units: 15%, 3290 x 15% = 493.5 -> 493
    expect([cart.quantityDiscountMinorOf(cart.lines[0]), cart.quantityDiscountMinorOf(cart.lines[1]), cart.quantityTierOf(cart.lines[1])?.percentBp], [1374, 493, 1500]);

    final mixed = Cart()..add(promo, 'Burger')..add(single, 'Burger', modifiers: [bacon])..add(single, 'Burger', modifiers: [bacon]);
    expect(mixed.quantityTierOf(mixed.lines[0]), isNull);
    expect(mixed.quantityDiscountMinorOf(mixed.lines[0]), 0, reason: 'a promoted line is not discounted again');
    expect(mixed.quantityDiscountMinorOf(mixed.lines[1]), 458, reason: '10% of 2 x 22,90, not of the bacon');
  });

  test('multibuy: parsed tolerantly; every 3 units 1 free, cheapest first; promoted lines out; options charged', () {
    final j = jsonDecode(_payload()) as Map<String, dynamic>;
    (j['products'] as List).first['multibuy'] = {'buyQuantity': 3, 'payQuantity': 2};
    final p = Catalog.fromPayload(jsonEncode(j)).products.single;
    expect([p.multibuy?.label, p.variants.single.multibuy?.buyQuantity], ['Leve 3, pague 2', 3]);
    expect(Catalog.fromPayload(_payload()).products.single.multibuy, isNull, reason: 'older catalogs');
    expect(MultibuyOffer.fromJson({'buyQuantity': 3, 'payQuantity': 3}), isNull, reason: 'pay must be less than buy');
    expect(MultibuyOffer.fromJson({'buyQuantity': '3', 'payQuantity': 2}), isNull);

    const offer = MultibuyOffer(3, 2);
    final now = DateTime.now();
    final single = CatalogVariant(id: 'a', sku: 'A', barcode: null, name: 'Simples', priceMinor: 2290, available: 50, productId: 'p', multibuy: offer);
    final duplo = CatalogVariant(id: 'b', sku: 'B', barcode: null, name: 'Duplo', priceMinor: 3290, available: 50, productId: 'p', multibuy: offer);
    final promo = CatalogVariant(id: 'c', sku: 'C', barcode: null, name: 'Promo', priceMinor: 3000, available: 50, productId: 'p', multibuy: offer,
        promotions: [CatalogPromotion(priceMinor: 2500, label: '', startsAt: now.subtract(const Duration(hours: 1)), endsAt: now.add(const Duration(hours: 1)))]);
    final bacon = ModifierOption(id: 'm', name: 'Bacon', priceMinor: 400);

    final cart = Cart()..add(duplo, 'Burger')..add(single, 'Burger');
    expect(cart.multibuyByLine(), isEmpty, reason: 'two units');
    cart.add(single, 'Burger'); // 3 units: the free one is the cheaper variant
    expect(cart.multibuyByLine()[cart.lines[1]], (freeUnits: 1, discountMinor: 2290));
    expect(cart.multibuyByLine()[cart.lines[0]], isNull);
    expect(cart.estimatedTotalMinor, 3290 + 4580 - 2290, reason: 'same numbers as the server test');
    for (var i = 0; i < 4; i++) {
      cart.add(duplo, 'Burger');
    } // 2 simples + 5 duplo = 7 units: 2 free, both simples
    expect(cart.multibuyByLine()[cart.lines[1]], (freeUnits: 2, discountMinor: 4580));

    final mixed = Cart()..add(promo, 'Burger')..add(promo, 'Burger')..add(single, 'Burger', modifiers: [bacon])..add(single, 'Burger', modifiers: [bacon]);
    expect(mixed.multibuyByLine(), isEmpty, reason: 'promoted units do not count');
    mixed.add(single, 'Burger', modifiers: [bacon]);
    expect(mixed.multibuyByLine()[mixed.lines[1]], (freeUnits: 1, discountMinor: 2290), reason: 'the bacon stays charged');
  });

  test('cart sends only the coupon code; a cart change drops the server discount preview', () {
    final v = Catalog.fromPayload(_payload()).products.single.variants.single;
    final cart = Cart()..add(v, 'Burger');
    expect(cart.toRequest(), {
      'items': [
        {'variantId': 'v1', 'quantity': 1},
      ],
    });
    cart.applyCouponQuote('DESC10', 229, '10%');
    expect(cart.toRequest()['couponCode'], 'DESC10');
    expect(cart.toRequest().containsKey('discountMinor'), isFalse);
    expect(cart.couponDiscountMinor, 229);
    cart.add(v, 'Burger');
    expect(cart.couponDiscountMinor, isNull, reason: 'discount must be recomputed by the server for the new cart');
    expect(cart.couponCode, 'DESC10');
    cart.removeCoupon('Cupom removido: expirou.');
    expect(cart.toRequest().containsKey('couponCode'), isFalse);
    expect(cart.couponNotice, 'Cupom removido: expirou.');
    cart.applyCouponQuote('DESC10', 458, '10%');
    cart.clear();
    expect([cart.couponCode, cart.couponDiscountMinor, cart.couponNotice], [null, null, null]);
  });

  group('api client', () {
    test('renews the device token once on 401 and replays the request with the same idempotency key', () async {
      final seen = <String>[];
      final client = MockClient((req) async {
        seen.add('${req.headers['authorization']}|${req.headers['idempotency-key']}');
        if (req.headers['authorization'] == 'Bearer old') {
          return http.Response(jsonEncode({'error': 'UNAUTHENTICATED'}), 401);
        }
        return http.Response(jsonEncode({'ok': true}), 200);
      });
      final api = ApiClient(client: client, baseUrl: 'http://x')
        ..token = 'old'
        ..refresher = () async => 'new';
      final r = await api.post('/v1/orders', {'items': []}, 'key-123');
      expect(r['ok'], isTrue);
      expect(seen, ['Bearer old|key-123', 'Bearer new|key-123']);
    });

    test('network failure is reported as uncertain, never as a server decision', () async {
      final api = ApiClient(client: MockClient((_) async => throw http.ClientException('down')), baseUrl: 'http://x');
      try {
        await api.post('/v1/orders/1/payment-intents', {'method': 'PIX'}, 'k');
        fail('should throw');
      } on ApiException catch (e) {
        expect(e.uncertain, isTrue);
      }
    });

    test('server errors keep their stable code', () async {
      final api = ApiClient(client: MockClient((_) async => http.Response(jsonEncode({'error': 'PAYMENT_BLOCKED'}), 409)), baseUrl: 'http://x');
      expect(() => api.post('/x'), throwsA(predicate((e) => e is ApiException && e.code == 'PAYMENT_BLOCKED' && !e.uncertain)));
    });
  });

  test('combos: kind and component choices parsed; a sold-out item is flagged; old catalogs read as regular products', () {
    expect(Catalog.fromPayload(_payload()).products.single.combo, isFalse);
    final j = jsonDecode(_payload()) as Map<String, dynamic>;
    final p = (j['products'] as List).single as Map<String, dynamic>;
    p['kind'] = 'COMBO';
    p['modifierGroups'] = [
      {
        'id': 'g1', 'name': 'Bebida', 'minSelect': 1, 'maxSelect': 1,
        'options': [
          {'id': 'o1', 'name': 'Refrigerante', 'priceMinor': 0, 'componentVariantId': 'v9', 'available': 0},
          {'id': 'o2', 'name': 'Suco', 'priceMinor': 300, 'componentVariantId': 'v8', 'available': 4},
          {'id': 'o3', 'name': 'Sem gelo', 'priceMinor': 0},
        ],
      },
    ];
    final c = Catalog.fromPayload(jsonEncode(j)).products.single;
    expect(c.combo, isTrue);
    final o = c.modifierGroups.single.options;
    expect([for (final x in o) x.componentVariantId], ['v9', 'v8', null]);
    expect([for (final x in o) x.soldOut], [true, false, false]);
    expect(o[2].available, isNull);
  });
}
