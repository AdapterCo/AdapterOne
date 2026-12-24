import 'dart:convert';

import 'package:adapter_one_terminal/src/app_state.dart';
import 'package:adapter_one_terminal/src/core/api.dart';
import 'package:adapter_one_terminal/src/core/catalog.dart';
import 'package:adapter_one_terminal/src/ui/sale_screen.dart';
import 'package:adapter_one_terminal/src/ui/sales_history.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const _json = {'content-type': 'application/json; charset=utf-8'};

Map<String, dynamic> _config(String mode) => {
      'deviceId': 'd', 'tenantName': 'Loja', 'branchName': 'Centro', 'mode': mode, 'paymentMethods': ['PIX'], 'simulation': false, 'catalogPublicKey': 'k',
    };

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
  late List<String> calls;
  late AppState state;

  Future<void> start(WidgetTester tester, {String mode = 'PDV', bool shift = true}) async {
    tester.view.physicalSize = const Size(1400, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    calls = [];
    final client = MockClient((r) async {
      calls.add('${r.method} ${r.url.path}${r.url.hasQuery ? '?${r.url.query}' : ''}');
      if (r.url.path == '/v1/device/sales') {
        return http.Response(jsonEncode({
          'businessDate': r.url.queryParameters['date'] ?? '2026-12-23', 'today': '2026-12-23', 'oldest': '2026-11-23', 'hasMore': false,
          'sales': [{'id': 's1', 'serviceNumber': 4, 'status': 'PAID', 'totalMinor': 3680, 'units': 2, 'deviceName': 'Caixa 1', 'createdAt': '2026-12-23T12:00:00.000Z'}],
        }), 200, headers: _json);
      }
      if (r.url.path == '/v1/device/sales/s1') {
        return http.Response(jsonEncode({
          'id': 's1', 'serviceNumber': 4, 'status': 'PAID', 'businessDate': '2026-12-23', 'createdAt': '2026-12-23T12:00:00.000Z', 'subtotalMinor': 4090,
          'discountMinor': 410, 'couponCode': 'BEMVINDO10', 'totalMinor': 3680, 'fulfillment': 'TAKEAWAY', 'note': null,
          'items': [{'name': 'Burger', 'quantity': 2, 'subtotalMinor': 4090, 'note': 'sem cebola', 'modifiers': []}],
          'payments': [{'method': 'PIX', 'status': 'CONFIRMED', 'simulated': true, 'createdAt': '2026-12-23T12:01:00.000Z'}],
        }), 200, headers: _json);
      }
      if (r.url.path == '/v1/device/suspended-sales') return http.Response('[]', 200, headers: _json);
      return http.Response(jsonEncode({'error': 'INTERNAL_ERROR'}), 500, headers: _json);
    });
    state = AppState(api: ApiClient(client: client, baseUrl: 'http://x'))
      ..config = DeviceConfig(_config(mode))
      ..catalog = Catalog.fromPayload(_catalog)
      ..operatorName = 'Ana'
      ..shift = shift ? {'status': 'OPEN'} : null;
    await tester.pumpWidget(MaterialApp(home: SaleScreen(state: state)));
    await tester.pump();
  }

  Future<void> press(WidgetTester tester, LogicalKeyboardKey k) async {
    await tester.sendKeyEvent(k);
    await tester.pumpAndSettle();
  }

  testWidgets('F9 charges only when the button would; a second F9 does nothing under the dialog', (tester) async {
    await start(tester);
    await press(tester, LogicalKeyboardKey.f9);
    expect(find.text('Como vai ser o seu pedido?'), findsNothing, reason: 'empty cart');

    await tester.enterText(find.byType(TextField).first, 'BURGER');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await tester.pumpAndSettle();
    await press(tester, LogicalKeyboardKey.f9);
    await press(tester, LogicalKeyboardKey.f9);
    await press(tester, LogicalKeyboardKey.f7);
    expect(find.text('Como vai ser o seu pedido?'), findsOneWidget);
    expect(find.byType(SalesHistoryDialog), findsNothing);
    expect(calls.where((c) => c.startsWith('POST')), isEmpty, reason: 'the shortcut never creates or pays an order by itself');
  });

  testWidgets('without a shift F9, F4 and F6 do nothing; with Ctrl they are not ours', (tester) async {
    await start(tester, shift: false);
    await tester.enterText(find.byType(TextField).first, 'BURGER');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await tester.pumpAndSettle();
    for (final k in [LogicalKeyboardKey.f9, LogicalKeyboardKey.f4, LogicalKeyboardKey.f6]) {
      await press(tester, k);
    }
    await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
    await press(tester, LogicalKeyboardKey.f1);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
    expect(find.byType(AlertDialog), findsNothing);
  });

  testWidgets('F1, F4, F6 open their dialogs, F2 and F3 move the focus; the kiosk ignores all', (tester) async {
    await start(tester);
    for (final (k, title) in [(LogicalKeyboardKey.f1, 'Atalhos do teclado'), (LogicalKeyboardKey.f6, 'Vendas suspensas')]) {
      await press(tester, k);
      expect(find.descendant(of: find.byType(AlertDialog), matching: find.text(title)), findsWidgets);
      await press(tester, LogicalKeyboardKey.escape);
      expect(find.byType(AlertDialog), findsNothing);
    }
    bool focused(int i) => tester.widget<EditableText>(find.byType(EditableText).at(i)).focusNode.hasFocus;
    await press(tester, LogicalKeyboardKey.f2);
    expect([focused(0), focused(1)], [false, true]);
    await press(tester, LogicalKeyboardKey.f3);
    expect([focused(0), focused(1)], [true, false]);

    await press(tester, LogicalKeyboardKey.f4);
    expect(find.byType(AlertDialog), findsNothing, reason: 'nothing to suspend');
    await tester.enterText(find.byType(TextField).first, 'BURGER');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await tester.pumpAndSettle();
    await press(tester, LogicalKeyboardKey.f4);
    expect(find.text('Identificação (opcional)'), findsOneWidget);
    await tester.tap(find.text('Cancelar'));
    await tester.pumpAndSettle();

    await start(tester, mode: 'KIOSK');
    await press(tester, LogicalKeyboardKey.f1);
    expect(find.byType(AlertDialog), findsNothing);
  });

  testWidgets('sales history: day, number, detail; no action changes a sale', (tester) async {
    await start(tester, shift: false);
    await press(tester, LogicalKeyboardKey.f7);
    expect(find.text('Hoje, 23/12/2026'), findsOneWidget);
    expect(find.textContaining('Pedido nº 4'), findsOneWidget);
    await tester.tap(find.byTooltip('Dia anterior'));
    await tester.pumpAndSettle();
    expect(find.text('22/12/2026'), findsOneWidget);
    final number = find.descendant(of: find.byType(SalesHistoryDialog), matching: find.byType(TextField));
    await tester.enterText(number, 'abc');
    await tester.tap(find.byTooltip('Buscar'));
    await tester.pumpAndSettle();
    expect(find.text('Digite só o número do pedido.'), findsOneWidget);
    await tester.enterText(number, '4');
    await tester.tap(find.byTooltip('Buscar'));
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining('Pedido nº 4'));
    await tester.pumpAndSettle();
    expect(find.text('Paga'), findsOneWidget);
    expect(find.text('sem cebola'), findsOneWidget);
    expect(find.textContaining('Pix · aprovado (simulado)'), findsOneWidget);
    expect(calls, ['GET /v1/device/sales', 'GET /v1/device/sales?date=2026-12-22', 'GET /v1/device/sales?date=2026-12-22&number=4', 'GET /v1/device/sales/s1']);
  });
}
