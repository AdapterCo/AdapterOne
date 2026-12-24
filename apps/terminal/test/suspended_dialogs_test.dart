import 'dart:convert';

import 'package:adapter_one_terminal/src/core/api.dart';
import 'package:adapter_one_terminal/src/ui/suspended_dialogs.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  testWidgets('a double tap on "Descartar" does not discard; the explicit answer does', (tester) async {
    final posts = <String>[];
    final client = MockClient((r) async {
      if (r.method == 'POST') {
        posts.add(r.url.path);
        return http.Response('{}', 200);
      }
      return http.Response(
          jsonEncode(posts.isEmpty ? [{'id': 's1', 'label': 'Mesa 4', 'summary': '1x Burger', 'units': 1, 'operatorName': 'Ana', 'createdAt': '2026-12-23T12:00:00.000Z'}] : []), 200);
    });
    await tester.pumpWidget(MaterialApp(home: SuspendedSalesDialog(api: ApiClient(client: client, baseUrl: 'http://x'), canResume: false)));
    await tester.pumpAndSettle();
    expect(find.text('Mesa 4'), findsOneWidget);
    expect(tester.widget<FilledButton>(find.byType(FilledButton)).onPressed, isNull, reason: 'the current cart has items');

    final at = tester.getCenter(find.text('Descartar'));
    await tester.tapAt(at);
    await tester.pumpAndSettle();
    expect(find.text('Sim, descartar'), findsOneWidget);
    await tester.tapAt(at);
    await tester.pumpAndSettle();
    expect(posts, isEmpty);

    if (find.text('Sim, descartar').evaluate().isEmpty) {
      await tester.tap(find.text('Descartar'));
      await tester.pumpAndSettle();
    }
    await tester.tap(find.text('Sim, descartar'));
    await tester.pumpAndSettle();
    expect(posts, ['/v1/device/suspended-sales/s1/discard']);
    expect(find.text('Nenhuma venda suspensa nesta loja.'), findsOneWidget);
  });
}
