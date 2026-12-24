import 'package:flutter/material.dart';
import 'package:uuid/uuid.dart';

import '../core/api.dart';
import '../core/cart.dart';
import '../theme.dart';
import 'widgets.dart';

String _describe(ApiException e) => switch (e.code) {
      'ACTIVE_ORDER_EXISTS' => 'Há um pedido aberto neste caixa. Conclua ou cancele o pedido antes.',
      'CONFLICT' => 'Esta venda não está mais suspensa: outro caixa já a recuperou ou descartou, ou ela venceu.',
      'SHIFT_REQUIRED' => 'Abra o turno para usar vendas suspensas.',
      'OPERATOR_REQUIRED' => 'A sessão do operador terminou. Entre novamente.',
      _ => describeError(e),
    };

/// POS-008: puts the cart aside, optionally named. Pops true once the server has stored it.
class SuspendSaleDialog extends StatefulWidget {
  const SuspendSaleDialog({super.key, required this.api, required this.cart});
  final ApiClient api;
  final Cart cart;
  @override
  State<SuspendSaleDialog> createState() => _SuspendSaleDialogState();
}

class _SuspendSaleDialogState extends State<SuspendSaleDialog> {
  final _label = TextEditingController();

  /// One key per label sent: repeating after a lost response cannot store the sale twice.
  final _keys = <String, String>{};
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _label.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_busy) return;
    final label = cleanNote(_label.text, max: 40);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.api.post('/v1/device/suspended-sales', {'label': ?label, 'sale': widget.cart.toRequest()},
          _keys.putIfAbsent(label ?? '', const Uuid().v4));
      if (mounted) Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = e.code == 'CONFLICT' ? 'Há vendas suspensas demais nesta loja. Recupere ou descarte alguma.' : _describe(e);
      });
    }
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: const Text('Suspender venda'),
        content: SizedBox(
          width: 420,
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('Os itens ficam guardados por 24 horas para qualquer caixa desta loja. O estoque não é reservado e os preços são recalculados na volta.'),
            const SizedBox(height: 16),
            TextField(
              controller: _label,
              autofocus: true,
              enabled: !_busy,
              maxLength: 40,
              decoration: const InputDecoration(labelText: 'Identificação (opcional)', hintText: 'Ex.: Mesa 4'),
              onSubmitted: (_) => _save(),
            ),
            if (_error != null) Text(_error!, style: const TextStyle(color: Brand.danger)),
          ]),
        ),
        actions: [
          TextButton(onPressed: _busy ? null : () => Navigator.of(context).pop(), child: const Text('Cancelar')),
          FilledButton(onPressed: _busy ? null : _save, child: Text(_busy ? 'Aguarde…' : 'Suspender')),
        ],
      );
}

/// POS-008: suspended sales of the branch. Pops the sale taken (its `sale` goes back to the cart).
class SuspendedSalesDialog extends StatefulWidget {
  const SuspendedSalesDialog({super.key, required this.api, required this.canResume});
  final ApiClient api;

  /// False while the current cart has items: they would be mixed or lost.
  final bool canResume;
  @override
  State<SuspendedSalesDialog> createState() => _SuspendedSalesDialogState();
}

class _SuspendedSalesDialogState extends State<SuspendedSalesDialog> {
  List<Map<String, dynamic>>? _sales;
  final _keys = <String, String>{};
  bool _busy = true;
  String? _error;
  String? _confirming;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final r = await widget.api.get('/v1/device/suspended-sales') as List;
      if (mounted) setState(() => _sales = [for (final x in r) Map<String, dynamic>.from(x as Map)]);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = _describe(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _close(String id, String action) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
      _confirming = null;
    });
    try {
      final r = await widget.api.post('/v1/device/suspended-sales/$id/$action', null, _keys.putIfAbsent('$id/$action', const Uuid().v4));
      if (!mounted) return;
      if (action == 'resume') return Navigator.of(context).pop(Map<String, dynamic>.from(r as Map));
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = _describe(e));
      // Unknown outcome: keep the row and its key, so trying again gets the same sale.
      if (e.uncertain) return setState(() => _busy = false);
    }
    await _load();
  }

  Widget _row(Map<String, dynamic> x) {
    final id = x['id'] as String;
    final at = DateTime.parse(x['createdAt'] as String).toLocal();
    final time = '${at.hour.toString().padLeft(2, '0')}:${at.minute.toString().padLeft(2, '0')}';
    final units = x['units'] as int;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text((x['label'] as String?) ?? 'Sem identificação', style: const TextStyle(fontWeight: FontWeight.w700)),
        Text(x['summary'] as String, maxLines: 2, overflow: TextOverflow.ellipsis),
        Text('$units ${units == 1 ? 'item' : 'itens'} · $time · ${x['operatorName']}', style: const TextStyle(color: Brand.ink600, fontSize: 13)),
        const SizedBox(height: 6),
        Wrap(spacing: 8, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: _confirming == id
            ? [
                const Text('Descartar esta venda?'),
                // "Não" (wide on purpose) takes the place of "Descartar": a double tap must not discard.
                TextButton(
                  onPressed: () => setState(() => _confirming = null),
                  style: TextButton.styleFrom(minimumSize: const Size(120, 40)),
                  child: const Text('Não'),
                ),
                TextButton(onPressed: _busy ? null : () => _close(id, 'discard'), child: const Text('Sim, descartar', style: TextStyle(color: Brand.danger))),
              ]
            : [
                FilledButton(onPressed: _busy || !widget.canResume ? null : () => _close(id, 'resume'), child: const Text('Recuperar')),
                TextButton(onPressed: _busy ? null : () => setState(() => _confirming = id), child: const Text('Descartar')),
              ]),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: const Text('Vendas suspensas'),
        content: SizedBox(
          width: 480,
          child: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              if (!widget.canResume)
                const Padding(padding: EdgeInsets.only(bottom: 8), child: Text('Conclua, suspenda ou limpe a venda atual para recuperar outra.', style: TextStyle(color: Brand.cautionInk))),
              if (_error != null) Text(_error!, style: const TextStyle(color: Brand.danger)),
              if (_sales == null && _busy) const Center(child: Padding(padding: EdgeInsets.all(16), child: CircularProgressIndicator())),
              if (_sales != null && _sales!.isEmpty) const Text('Nenhuma venda suspensa nesta loja.'),
              for (final (i, x) in (_sales ?? const <Map<String, dynamic>>[]).indexed) ...[
                if (i > 0) const Divider(height: 1, color: Brand.cream200),
                _row(x),
              ],
            ]),
          ),
        ),
        actions: [TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Fechar'))],
      );
}
