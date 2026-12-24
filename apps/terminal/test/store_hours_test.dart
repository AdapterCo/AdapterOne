import 'dart:convert';

import 'package:adapter_one_terminal/src/app_state.dart';
import 'package:adapter_one_terminal/src/core/api.dart';
import 'package:adapter_one_terminal/src/core/catalog.dart';
import 'package:adapter_one_terminal/src/core/store_state.dart';
import 'package:adapter_one_terminal/src/ui/checkout.dart';
import 'package:adapter_one_terminal/src/ui/sale_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

final _catalog = jsonEncode({
  'tenantId': 't', 'branchId': 'b', 'version': 1, 'issuedAt': '2026-12-20T12:00:00.000Z',
  'categories': [{'id': 'c1', 'name': 'Lanches', 'sortOrder': 0}],
  'products': [
    {'id': 'p1', 'categoryId': 'c1', 'name': 'Burger', 'description': '', 'variants': [
      {'id': 'v1', 'sku': 'BURGER', 'barcode': null, 'name': 'Burger', 'priceMinor': 2290, 'available': 9},
    ]},
  ],
});

const _closed = StoreState(open: false, nextOpening: NextOpening(1, 2, 660));

void main() {
  Future<AppState> start(WidgetTester tester, String mode, {bool refuse = false}) async {
    tester.view.physicalSize = const Size(1400, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final client = MockClient((r) async {
      const headers = {'content-type': 'application/json; charset=utf-8'};
      if (r.method == 'POST' && r.url.path == '/v1/orders') {
        if (refuse) return http.Response(jsonEncode({'error': 'STORE_CLOSED'}), 409, headers: headers);
        return http.Response(jsonEncode({'id': 'o1', 'serviceNumber': 7, 'status': 'AWAITING_PAYMENT', 'totalMinor': 2290, 'subtotalMinor': 2290, 'discountMinor': 0, 'couponCode': null, 'fulfillment': 'DINE_IN', 'note': null, 'items': [], 'payments': []}), 201, headers: headers);
      }
      if (r.url.path.endsWith('/cancel')) return http.Response('{}', 200, headers: headers);
      return http.Response(jsonEncode({'error': 'INTERNAL_ERROR'}), 500, headers: headers);
    });
    final state = AppState(api: ApiClient(client: client, baseUrl: 'http://x'))
      ..config = DeviceConfig({
        'deviceId': 'd', 'tenantName': 'Loja', 'branchName': 'Centro', 'mode': mode, 'paymentMethods': ['PIX'], 'simulation': false, 'catalogPublicKey': 'k',
      })
      ..catalog = Catalog.fromPayload(_catalog)
      ..operatorName = 'Ana'
      ..shift = {'status': 'OPEN'};
    await tester.pumpWidget(MaterialApp(home: ListenableBuilder(listenable: state, builder: (_, _) => SaleScreen(state: state))));
    await tester.pump();
    return state;
  }

  Future<void> addBurger(WidgetTester tester) async {
    await tester.tap(find.text('Toque para começar'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Burger').first);
    await tester.pumpAndSettle();
    expect(find.text('Seu pedido está vazio.'), findsNothing);
  }

  test('server state: absent means open; labels', () {
    expect(StoreState.fromJson(null).open, isTrue);
    StoreState at(int days) => StoreState.fromJson({'open': false, 'nextOpening': {'daysAhead': days, 'weekday': 2, 'startMinute': 660}});
    expect([for (final d in [0, 1, 3]) at(d).nextOpening!.label], ['Abrimos hoje às 11:00.', 'Abrimos amanhã às 11:00.', 'Abrimos terça-feira às 11:00.']);
    expect(StoreState.fromJson({'open': false, 'nextOpening': null}).nextOpening, isNull);
  });

  testWidgets('kiosk: closed while idle shows the next opening and comes back', (tester) async {
    final state = await start(tester, 'KIOSK');
    state.setStore(_closed);
    await tester.pumpAndSettle();
    expect(find.text('Estamos fechados'), findsOneWidget);
    expect(find.text('Abrimos amanhã às 11:00.'), findsOneWidget);
    state.setStore(const StoreState(open: true));
    await tester.pumpAndSettle();
    expect(find.text('Toque para começar'), findsOneWidget);
  });

  testWidgets('kiosk: who already has items may finish; the closed screen comes after the checkout', (tester) async {
    final state = await start(tester, 'KIOSK');
    await addBurger(tester);
    state.setStore(_closed);
    await tester.pumpAndSettle();
    expect(find.textContaining('A loja fechou'), findsOneWidget);
    await tester.tap(find.text('Finalizar pedido'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Comer aqui'));
    await tester.pumpAndSettle();
    expect(find.byType(CheckoutScreen), findsOneWidget);
    await tester.tap(find.text('Cancelar pedido'));
    await tester.pumpAndSettle();
    expect(find.text('Estamos fechados'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('kiosk: a refusal by the server shows the closed screen', (tester) async {
    await start(tester, 'KIOSK', refuse: true);
    await addBurger(tester);
    await tester.tap(find.text('Finalizar pedido'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Comer aqui'));
    await tester.pumpAndSettle();
    expect(find.text('Estamos fechados'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('POS is not limited by the opening hours', (tester) async {
    final state = await start(tester, 'PDV');
    state.setStore(_closed);
    await tester.pumpAndSettle();
    expect(find.text('Estamos fechados'), findsNothing);
    expect(find.textContaining('A loja fechou'), findsNothing);
  });
}
