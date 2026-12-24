import 'dart:convert';

import 'package:adapter_one_terminal/src/app_state.dart';
import 'package:adapter_one_terminal/src/core/api.dart';
import 'package:adapter_one_terminal/src/core/catalog.dart';
import 'package:adapter_one_terminal/src/ui/checkout.dart';
import 'package:adapter_one_terminal/src/ui/sale_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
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

void main() {
  Future<AppState> start(WidgetTester tester, String mode, {bool refuse = false}) async {
    tester.view.physicalSize = const Size(1400, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final client = MockClient((r) async {
      const headers = {'content-type': 'application/json; charset=utf-8'};
      if (r.method == 'POST' && r.url.path == '/v1/orders') {
        if (refuse) return http.Response(jsonEncode({'error': 'DEVICE_MAINTENANCE'}), 409, headers: headers);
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

  testWidgets('kiosk: maintenance closes the open window, drops the cart and the next customer starts clean', (tester) async {
    final state = await start(tester, 'KIOSK');
    await addBurger(tester);
    await tester.tap(find.text('Finalizar pedido'));
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsOneWidget);
    state.setMaintenance(true);
    await tester.pumpAndSettle();
    expect(find.text('Em manutenção'), findsOneWidget);
    expect(find.byType(AlertDialog), findsNothing);
    state.setMaintenance(false);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Toque para começar'));
    await tester.pumpAndSettle();
    expect(find.text('Seu pedido está vazio.'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('kiosk: a checkout in progress is not interrupted; the maintenance screen comes after it', (tester) async {
    final state = await start(tester, 'KIOSK');
    await addBurger(tester);
    await tester.tap(find.text('Finalizar pedido'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Comer aqui'));
    await tester.pumpAndSettle();
    state.setMaintenance(true);
    await tester.pumpAndSettle();
    expect(find.byType(CheckoutScreen), findsOneWidget);
    expect(find.text('Pix'), findsOneWidget);
    await tester.tap(find.text('Cancelar pedido'));
    await tester.pumpAndSettle();
    expect(find.text('Em manutenção'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('kiosk: a refusal by the server shows the maintenance screen', (tester) async {
    await start(tester, 'KIOSK', refuse: true);
    await addBurger(tester);
    await tester.tap(find.text('Finalizar pedido'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Comer aqui'));
    await tester.pumpAndSettle();
    expect(find.text('Em manutenção'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('POS: the cart stays, charging stops, suspending still works', (tester) async {
    final state = await start(tester, 'PDV');
    await tester.enterText(find.byType(TextField).first, 'BURGER');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await tester.pumpAndSettle();
    state.setMaintenance(true);
    await tester.pumpAndSettle();
    expect(find.textContaining('Equipamento em manutenção'), findsOneWidget);
    expect(find.text('Seu pedido está vazio.'), findsNothing);
    await tester.sendKeyEvent(LogicalKeyboardKey.f9);
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsNothing);
    await tester.sendKeyEvent(LogicalKeyboardKey.f4);
    await tester.pumpAndSettle();
    expect(find.text('Identificação (opcional)'), findsOneWidget);
  });
}
