import 'dart:convert';

import 'package:adapter_one_terminal/src/app_state.dart';
import 'package:adapter_one_terminal/src/core/api.dart';
import 'package:adapter_one_terminal/src/core/cart.dart';
import 'package:adapter_one_terminal/src/core/catalog.dart';
import 'package:adapter_one_terminal/src/ui/checkout.dart';
import 'package:adapter_one_terminal/src/ui/order_dialogs.dart';
import 'package:adapter_one_terminal/src/ui/sale_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

Map<String, Object?> _product(String id, String name, {List<String> related = const [], int available = 9, List<Object> availability = const [], List<Object> groups = const []}) => {
      'id': id, 'categoryId': 'c1', 'name': name, 'description': '', 'relatedProductIds': related, 'availability': availability, 'modifierGroups': groups,
      'variants': [{'id': 'v-$id', 'sku': id.toUpperCase(), 'barcode': null, 'name': name, 'priceMinor': 1000, 'available': available}],
    };

Catalog _catalog(List<Map<String, Object?>> products) => Catalog.fromPayload(jsonEncode({
      'tenantId': 't', 'branchId': 'b', 'version': 1, 'issuedAt': '2026-12-20T12:00:00.000Z',
      'categories': [{'id': 'c1', 'name': 'Lanches', 'sortOrder': 0}],
      'products': products,
    }));

void main() {
  test('KUI-008: order, no repeats, nothing already in the cart, sold out, closed or unknown', () {
    final now = DateTime.now();
    final c = _catalog([
      _product('a', 'A', related: ['d', 'b', 'gone', 'sold', 'closed']),
      _product('b', 'B', related: ['d', 'e', 'a']),
      _product('d', 'D'),
      _product('e', 'E'),
      _product('sold', 'S', available: 0),
      _product('closed', 'F', availability: [{'weekday': (now.weekday + 2) % 7, 'startMinute': 0, 'endMinute': 1440}]),
    ]);
    final cart = Cart()..add(c.byBarcode('A')!, 'A');
    List<String> ids() => [for (final (p, _) in suggestionsFor(cart, c, now)) p.id];
    expect(ids(), ['d', 'b']);
    cart.add(c.byBarcode('B')!, 'B');
    expect(ids(), ['d', 'e']);
    expect(suggestionsFor(cart, c, now, max: 1), hasLength(1));
    // A catalog signed before KUI-008 has no such field.
    expect(_catalog([_product('a', 'A')..remove('relatedProductIds')]).products.single.relatedIds, isEmpty);
  });

  Future<AppState> start(WidgetTester tester, {String mode = 'KIOSK', List<Object> groups = const []}) async {
    tester.view.physicalSize = const Size(1400, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final state = AppState(api: ApiClient(client: MockClient((_) async => http.Response('{"error":"INTERNAL_ERROR"}', 500)), baseUrl: 'http://x'))
      ..config = DeviceConfig({
        'deviceId': 'd', 'tenantName': 'Loja', 'branchName': 'Centro', 'mode': mode, 'paymentMethods': ['PIX'], 'simulation': false, 'catalogPublicKey': 'k',
      })
      ..catalog = _catalog([_product('burger', 'Burger', related: ['soda', 'fries']), _product('soda', 'Soda', groups: groups), _product('fries', 'Fries')])
      ..operatorName = 'Ana'
      ..shift = {'status': 'OPEN'};
    await tester.pumpWidget(MaterialApp(home: ListenableBuilder(listenable: state, builder: (_, _) => SaleScreen(state: state))));
    await tester.pump();
    if (mode == 'KIOSK') {
      await tester.tap(find.text('Toque para começar'));
      await tester.pumpAndSettle();
    }
    await tester.tap(find.text('Burger').first);
    await tester.pumpAndSettle();
    return state;
  }

  Finder inDialog(String text) => find.descendant(of: find.byType(SuggestionsDialog), matching: find.text(text));

  testWidgets('kiosk: offered once per cart; additions enter the cart; "Voltar" returns to it', (tester) async {
    await start(tester);
    await tester.tap(find.text('Finalizar pedido'));
    await tester.pumpAndSettle();
    expect(inDialog('Soda'), findsOneWidget);
    expect(inDialog('Burger'), findsNothing);
    await tester.tap(inDialog('Adicionar').first);
    await tester.pumpAndSettle();
    expect(inDialog('Adicionado'), findsOneWidget);
    expect(find.text('R\$ 20,00'), findsOneWidget);
    await tester.tap(inDialog('Voltar'));
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsNothing);
    await tester.tap(find.text('Finalizar pedido'));
    await tester.pumpAndSettle();
    expect(find.byType(SuggestionsDialog), findsNothing);
    expect(find.byType(FulfillmentDialog), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('kiosk: refusing goes on to the order; an item with options asks for them', (tester) async {
    await start(tester, groups: [
      {'id': 'g', 'name': 'Gelo', 'minSelect': 1, 'maxSelect': 1, 'options': [{'id': 'o', 'name': 'Com gelo', 'priceMinor': 0}]},
    ]);
    await tester.tap(find.text('Finalizar pedido'));
    await tester.pumpAndSettle();
    await tester.tap(inDialog('Adicionar').first);
    await tester.pumpAndSettle();
    expect(find.byType(ModifierDialog), findsOneWidget);
    await tester.tap(find.descendant(of: find.byType(ModifierDialog), matching: find.text('Cancelar')));
    await tester.pumpAndSettle();
    expect(inDialog('Adicionado'), findsNothing);
    await tester.tap(inDialog('Não, obrigado'));
    await tester.pumpAndSettle();
    expect(find.byType(FulfillmentDialog), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('POS never shows suggestions', (tester) async {
    await start(tester, mode: 'PDV');
    await tester.tap(find.text('Cobrar (F9)'));
    await tester.pumpAndSettle();
    expect(find.byType(FulfillmentDialog), findsOneWidget);
    expect(find.byType(SuggestionsDialog), findsNothing);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('idle: a cart that came back from the checkout unpaid is cleared too', (tester) async {
    await start(tester);
    await tester.tap(find.text('Finalizar pedido'));
    await tester.pumpAndSettle();
    await tester.tap(inDialog('Não, obrigado'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Para levar'));
    await tester.pumpAndSettle();
    expect(find.byType(CheckoutScreen), findsOneWidget);
    // Never cleared under the checkout.
    await tester.pump(const Duration(seconds: 100));
    expect(find.byType(CheckoutScreen), findsOneWidget);
    Navigator.of(tester.element(find.byType(CheckoutScreen))).pop(false);
    await tester.pumpAndSettle();
    expect(find.text('Finalizar pedido'), findsOneWidget);
    await tester.pump(const Duration(seconds: 91));
    await tester.pumpAndSettle();
    expect(find.text('Toque para começar'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('idle: typing on the system keyboard counts, in the search and in a window', (tester) async {
    await start(tester);
    Future<void> typeFor(Finder field) async {
      await tester.showKeyboard(field);
      for (var i = 1; i <= 4; i++) {
        await tester.pump(const Duration(seconds: 40));
        tester.testTextInput.enterText('b' * i);
        await tester.pump();
      }
    }
    await tester.tap(find.byTooltip('Adicionar observação'));
    await tester.pumpAndSettle();
    await typeFor(find.descendant(of: find.byType(AlertDialog), matching: find.byType(TextField)));
    expect(find.byType(AlertDialog), findsOneWidget);
    await tester.tap(find.descendant(of: find.byType(AlertDialog), matching: find.text('Cancelar')));
    await tester.pumpAndSettle();
    await typeFor(find.byType(TextField).first);
    expect(find.text('Toque para começar'), findsNothing);
    // Stopping still ends the session.
    await tester.pump(const Duration(seconds: 91));
    await tester.pumpAndSettle();
    expect(find.text('Toque para começar'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('idle: a touch inside a window counts; an abandoned window closes with the cart', (tester) async {
    await start(tester);
    await tester.tap(find.byTooltip('Adicionar observação'));
    await tester.pumpAndSettle();
    await tester.pump(const Duration(seconds: 60));
    await tester.tap(find.descendant(of: find.byType(AlertDialog), matching: find.byType(TextField)));
    await tester.pump(const Duration(seconds: 60));
    expect(find.byType(AlertDialog), findsOneWidget);
    expect(find.text('Toque para começar'), findsNothing);
    await tester.pump(const Duration(seconds: 31));
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsNothing);
    expect(find.text('Toque para começar'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });
}
