import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/money.dart';
import '../theme.dart';
import 'widgets.dart';

String orderStatusLabel(String s) => switch (s) {
      'PAID' => 'Paga',
      'CANCELLED' => 'Cancelada',
      'AWAITING_PAYMENT' || 'DRAFT' || 'RESERVED' => 'Aguardando pagamento',
      'PAYMENT_PENDING' => 'Pagamento em andamento',
      'PAYMENT_UNKNOWN' => 'Pagamento incerto',
      'REFUND_PENDING' => 'Estorno em andamento',
      'REFUNDED' => 'Estornada',
      _ => s,
    };

String paymentLabel(String method, String status) {
  final m = switch (method) { 'PIX' => 'Pix', 'DEBIT' => 'Débito', 'CREDIT' => 'Crédito', _ => method };
  final st = switch (status) {
    'CONFIRMED' => 'aprovado',
    'DECLINED' => 'não aprovado',
    'CANCELLED' => 'cancelado',
    'REVERSED' => 'estornado',
    'REVERSAL_PENDING' => 'estorno em andamento',
    _ => 'sem confirmação',
  };
  return '$m · $st';
}

(Color, Color) _colors(String s) => switch (s) {
      'PAID' => (Brand.positiveBg, Brand.positiveInk),
      'PAYMENT_UNKNOWN' || 'PAYMENT_PENDING' || 'REFUND_PENDING' => (Brand.dangerBg, Brand.danger),
      _ => (Brand.cream200, Brand.ink600),
    };

String _time(String iso) {
  final t = DateTime.parse(iso).toLocal();
  return '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';
}

/// POS-012: the signed-in operator's own sales, one business day at a time. Read-only: nothing here changes a sale.
class SalesHistoryDialog extends StatefulWidget {
  const SalesHistoryDialog({super.key, required this.api});
  final ApiClient api;
  @override
  State<SalesHistoryDialog> createState() => _SalesHistoryDialogState();
}

class _SalesHistoryDialogState extends State<SalesHistoryDialog> {
  final _number = TextEditingController();
  Map<String, dynamic>? _page;
  Map<String, dynamic>? _sale;
  String? _error;
  bool _busy = false;

  /// Only the answer to the last request is shown.
  int _request = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _number.dispose();
    super.dispose();
  }

  Future<void> _fetch(String path, void Function(Map<String, dynamic>) done) async {
    final n = ++_request;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final r = Map<String, dynamic>.from(await widget.api.get(path) as Map);
      if (mounted && n == _request) setState(() => done(r));
    } on ApiException catch (e) {
      if (mounted && n == _request) {
        setState(() => _error = e.code == 'OPERATOR_REQUIRED' ? 'A sessão do operador terminou. Entre novamente.' : describeError(e));
      }
    } finally {
      if (mounted && n == _request) setState(() => _busy = false);
    }
  }

  Future<void> _load([String? date]) {
    final number = _number.text.trim();
    if (number.isNotEmpty && !RegExp(r'^[1-9]\d{0,8}$').hasMatch(number)) {
      setState(() => _error = 'Digite só o número do pedido.');
      return Future.value();
    }
    final day = date ?? _page?['businessDate'] as String?;
    final q = {'date': ?day, if (number.isNotEmpty) 'number': number};
    return _fetch('/v1/device/sales${q.isEmpty ? '' : '?${Uri(queryParameters: q).query}'}', (r) => _page = r);
  }

  /// Calendar days in UTC, so daylight saving never skips or repeats one.
  void _move(int days) {
    final d = DateTime.parse('${_page!['businessDate']}T00:00:00Z').add(Duration(days: days));
    _load(d.toIso8601String().substring(0, 10));
  }

  String _day(String iso) => iso.split('-').reversed.join('/');

  Widget _list() {
    final p = _page;
    if (p == null) return _busy ? const Center(child: CircularProgressIndicator()) : const SizedBox.shrink();
    final sales = [for (final x in p['sales'] as List) Map<String, dynamic>.from(x as Map)];
    final day = p['businessDate'] as String;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        IconButton(tooltip: 'Dia anterior', onPressed: _busy || day.compareTo(p['oldest'] as String) <= 0 ? null : () => _move(-1), icon: const Icon(Icons.chevron_left)),
        Text(day == p['today'] ? 'Hoje, ${_day(day)}' : _day(day), style: const TextStyle(fontWeight: FontWeight.w700)),
        IconButton(tooltip: 'Dia seguinte', onPressed: _busy || day.compareTo(p['today'] as String) >= 0 ? null : () => _move(1), icon: const Icon(Icons.chevron_right)),
        const SizedBox(width: 8),
        Expanded(
          child: TextField(
            controller: _number,
            keyboardType: TextInputType.number,
            decoration: InputDecoration(
              isDense: true,
              hintText: 'Nº do pedido',
              suffixIcon: IconButton(tooltip: 'Buscar', onPressed: _load, icon: const Icon(Icons.search)),
            ),
            onSubmitted: (_) => _load(),
          ),
        ),
      ]),
      const SizedBox(height: 8),
      Expanded(
        child: sales.isEmpty
            ? const Center(child: Text('Nenhuma venda sua encontrada neste dia.'))
            : ListView.separated(
                itemCount: sales.length,
                separatorBuilder: (_, _) => const Divider(height: 1, color: Brand.cream200),
                itemBuilder: (_, i) {
                  final x = sales[i];
                  final (bg, fg) = _colors(x['status'] as String);
                  final units = x['units'] as int;
                  return ListTile(
                    contentPadding: const EdgeInsets.symmetric(horizontal: 8),
                    title: Text('Pedido nº ${x['serviceNumber']} · ${formatBrl(x['totalMinor'] as int)}', style: const TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: Text('${_time(x['createdAt'] as String)} · $units ${units == 1 ? 'item' : 'itens'} · ${x['deviceName']}'),
                    trailing: Pill(orderStatusLabel(x['status'] as String), bg: bg, fg: fg),
                    onTap: _busy ? null : () => _fetch('/v1/device/sales/${x['id']}', (r) => _sale = r),
                  );
                },
              ),
      ),
      if (p['hasMore'] == true) const Text('Mostrando as 100 vendas mais recentes do dia. Busque as outras pelo número.', style: TextStyle(color: Brand.ink600)),
    ]);
  }

  Widget _money(String label, int minor, {bool strong = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Row(children: [
          Expanded(child: Text(label, style: TextStyle(fontWeight: strong ? FontWeight.w800 : null))),
          Text(minor < 0 ? '−${formatBrl(-minor)}' : formatBrl(minor), style: TextStyle(fontWeight: strong ? FontWeight.w800 : null)),
        ]),
      );

  Widget _detail(Map<String, dynamic> o) {
    final (bg, fg) = _colors(o['status'] as String);
    final discount = (o['discountMinor'] as int?) ?? 0;
    final payments = [for (final p in o['payments'] as List) p as Map];
    return ListView(children: [
      Align(alignment: Alignment.centerLeft, child: Pill(orderStatusLabel(o['status'] as String), bg: bg, fg: fg)),
      const SizedBox(height: 8),
      Text([
        '${_day(o['businessDate'] as String)} às ${_time(o['createdAt'] as String)}',
        if (o['fulfillment'] != null) o['fulfillment'] == 'DINE_IN' ? 'Comer aqui' : 'Para levar',
      ].join(' · ')),
      if (o['note'] != null) Text('Observação: ${o['note']}'),
      const Divider(height: 24, color: Brand.cream200),
      for (final i in o['items'] as List) ...[
        _money('${i['quantity']}× ${i['name']}', i['subtotalMinor'] as int),
        if ((i['modifiers'] as List).isNotEmpty)
          Text([for (final m in i['modifiers'] as List) m['name']].join(' · '), style: const TextStyle(color: Brand.ink600)),
        if (i['note'] != null) Text('${i['note']}', style: const TextStyle(color: Brand.ink600, fontStyle: FontStyle.italic)),
        if (((i['quantityDiscountMinor'] as int?) ?? 0) > 0) _money('Desconto por quantidade', -(i['quantityDiscountMinor'] as int)),
        if (((i['multibuyDiscountMinor'] as int?) ?? 0) > 0) _money('Unidades grátis: ${i['multibuyFreeUnits']}', -(i['multibuyDiscountMinor'] as int)),
      ],
      const Divider(height: 24, color: Brand.cream200),
      if (discount > 0) _money('Cupom ${o['couponCode']}', -discount),
      _money('Total', o['totalMinor'] as int, strong: true),
      const SizedBox(height: 12),
      if (payments.isEmpty) const Text('Sem tentativa de pagamento.'),
      for (final p in payments)
        Text('${paymentLabel(p['method'] as String, p['status'] as String)}${p['simulated'] == true ? ' (simulado)' : ''} · ${_time(p['createdAt'] as String)}'),
    ]);
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: Text(_sale == null ? 'Minhas vendas' : 'Pedido nº ${_sale!['serviceNumber']}'),
        content: SizedBox(
          width: 560,
          height: 460,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            if (_error != null) Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(_error!, style: const TextStyle(color: Brand.danger))),
            Expanded(child: _sale == null ? _list() : _detail(_sale!)),
          ]),
        ),
        actions: [
          if (_sale != null) TextButton(onPressed: () => setState(() => _sale = null), child: const Text('Voltar à lista')),
          if (_page == null && !_busy) TextButton(onPressed: _load, child: const Text('Tentar novamente')),
          TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Fechar')),
        ],
      );
}
