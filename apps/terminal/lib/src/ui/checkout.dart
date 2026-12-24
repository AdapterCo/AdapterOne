import 'dart:async';

import 'package:flutter/material.dart';
import 'package:uuid/uuid.dart';

import '../app_state.dart';
import '../config.dart';
import '../core/api.dart';
import '../core/cart.dart';
import '../core/money.dart';
import '../core/store_state.dart';
import '../theme.dart';
import 'widgets.dart';

enum _Step { creating, choose, paying, verifying, paid, failed }

const _methodLabels = {'PIX': 'Pix', 'DEBIT': 'Débito', 'CREDIT': 'Crédito'};
const _methodIcons = {'PIX': Icons.qr_code_2, 'DEBIT': Icons.credit_card, 'CREDIT': Icons.credit_score};
const _scenarios = ['approved', 'declined', 'unknown', 'unknown_then_approved', 'unknown_then_declined', 'timeout'];

/// Checkout. Payment safety rules enforced here (the server enforces them again):
///  - one idempotency key per order creation and per payment attempt, reused on network retry;
///  - an uncertain attempt (timeout, UNKNOWN, PENDING) is never retried — the device only polls;
///  - cancellation is offered only while no attempt is in flight;
///  - "paid" is shown only when the server says PAID.
class CheckoutScreen extends StatefulWidget {
  const CheckoutScreen({super.key, required this.state, required this.cart});
  final AppState state;
  final Cart cart;
  @override
  State<CheckoutScreen> createState() => _CheckoutScreenState();
}

class _CheckoutScreenState extends State<CheckoutScreen> {
  final _uuid = const Uuid();
  late final String _orderKey = _uuid.v4();
  String? _payKey;
  String? _payMethod;
  String _scenario = 'approved';
  _Step _step = _Step.creating;
  Map<String, dynamic>? _order;
  String? _message;
  /// Set when the server priced the order differently from the cart estimate (a price change or promotion end
  /// that this terminal's catalog had not seen yet). The server total is the one charged.
  String? _priceNotice;
  bool _needsHelp = false;
  Timer? _poll;
  Timer? _close;
  DateTime? _verifyStarted;

  ApiClient get _api => widget.state.api;
  bool get _simUi => (widget.state.config?.simulation ?? false) && AppConfig.allowSimulationUi;

  @override
  void initState() {
    super.initState();
    _createOrder();
  }

  @override
  void dispose() {
    _poll?.cancel();
    _close?.cancel();
    super.dispose();
  }

  void _set(VoidCallback f) {
    if (mounted) setState(f);
  }

  Future<void> _createOrder() async {
    if (widget.state.offline) {
      setState(() => _message = 'Sem conexão segura: pagamentos estão bloqueados até a API responder.');
      return;
    }
    _set(() {
      _step = _Step.creating;
      _message = null;
    });
    try {
      final o = await _api.post('/v1/orders', widget.cart.toRequest(), _orderKey) as Map<String, dynamic>;
      final repriced = o['subtotalMinor'] is int && o['subtotalMinor'] != widget.cart.estimatedTotalMinor;
      if (repriced) unawaited(widget.state.refreshCatalog().catchError((_) {}));
      _set(() {
        _priceNotice = repriced
            ? 'Os preços foram atualizados: o carrinho mostrava ${formatBrl(widget.cart.estimatedTotalMinor)}. Confira o total antes de pagar.'
            : null;
        _order = o;
        _step = _Step.choose;
      });
    } on ApiException catch (e) {
      if (e.code == 'OPERATOR_REQUIRED') {
        widget.state.operatorExpired();
        if (mounted) Navigator.of(context).pop(false);
        return;
      }
      if (e.code == 'SHIFT_REQUIRED') {
        widget.state.shiftRequired();
        if (mounted) Navigator.of(context).pop(false);
        return;
      }
      if (e.code == 'ACTIVE_ORDER_EXISTS') return _resumeOpenOrder();
      if (e.code == 'DEVICE_MAINTENANCE' || e.code == 'STORE_CLOSED') {
        // Nothing was created: the sale screen explains it. The next heartbeat brings the opening time.
        if (e.code == 'STORE_CLOSED') {
          widget.state.setStore(StoreState(open: false, nextOpening: widget.state.storeState.nextOpening));
        } else {
          widget.state.setMaintenance(true);
        }
        if (mounted) Navigator.of(context).pop(false);
        return;
      }
      if (e.code == 'COUPON_INVALID') {
        // The coupon stopped applying (limit reached, expired, cart changed). Nothing was created:
        // drop it and go back to the cart so the customer decides with the real price.
        widget.cart.removeCoupon('Cupom removido: ${describeCoupon(e)}');
        if (mounted) Navigator.of(context).pop(false);
        return;
      }
      if (e.code == 'PRODUCT_UNAVAILABLE' || e.code == 'INSUFFICIENT_STOCK') {
        unawaited(widget.state.refreshCatalog().catchError((_) {}));
      }
      // Network failure: retrying reuses the same idempotency key, so no duplicate order is created.
      _set(() {
        _step = _Step.failed;
        _message = describeError(e);
      });
    }
  }

  /// A previous order on this device is still open (e.g. app restarted mid-payment).
  Future<void> _resumeOpenOrder() async {
    try {
      final list = await _api.get('/v1/orders') as List;
      final open = list.cast<Map<String, dynamic>>().firstWhere(
            (o) => ['AWAITING_PAYMENT', 'PAYMENT_PENDING', 'PAYMENT_UNKNOWN'].contains(o['status']) || (o['status'] == 'PAID' && o['acknowledged'] != true),
            orElse: () => const {},
          );
      if (open.isEmpty) {
        return _set(() {
          _step = _Step.failed;
          _message = 'Pedido anterior em aberto. Tente novamente.';
        });
      }
      _order = open;
      switch (open['status']) {
        case 'AWAITING_PAYMENT':
          // An abandoned unpaid order: release it and start over with the current cart.
          await _api.post('/v1/orders/${open['id']}/cancel');
          return _createOrder();
        case 'PAID':
          return _acknowledge();
        default:
          return _startVerifying();
      }
    } on ApiException catch (e) {
      _set(() {
        _step = _Step.failed;
        _message = describeError(e);
      });
    }
  }

  Future<void> _pay(String method) async {
    // New key only for a fresh attempt; the previous one (if any) ended DECLINED.
    _payKey = _uuid.v4();
    _payMethod = method;
    await _sendIntent();
  }

  Future<void> _sendIntent() async {
    _set(() {
      _step = _Step.paying;
      _message = null;
    });
    try {
      final p = await _api.post('/v1/orders/${_order!['id']}/payment-intents', {
        'method': _payMethod,
        if (_simUi) 'simulation': {'scenario': _scenario},
      }, _payKey) as Map<String, dynamic>;
      switch (p['status']) {
        case 'CONFIRMED':
          return _acknowledge();
        case 'DECLINED':
        case 'CANCELLED':
          return _set(() {
            _step = _Step.choose;
            _message = 'Pagamento não aprovado. Escolha outra forma ou tente novamente.';
          });
        default:
          return _startVerifying();
      }
    } on ApiException catch (e) {
      if (e.code == 'OPERATOR_REQUIRED') {
        // The attempt was not created (operator check happens first). Ask for sign-in.
        widget.state.operatorExpired();
        if (mounted) Navigator.of(context).pop(false);
        return;
      }
      if (e.code == 'SHIFT_REQUIRED') {
        widget.state.shiftRequired();
        if (mounted) Navigator.of(context).pop(false);
        return;
      }
      if (e.code == 'PAYMENT_METHOD_UNAVAILABLE' || e.code == 'VALIDATION_FAILED') {
        return _set(() {
          _step = _Step.choose;
          _message = describeError(e);
        });
      }
      // Timeout, connection drop, PAYMENT_BLOCKED, server error: the charge may exist. Never retry; verify.
      return _startVerifying();
    }
  }

  void _startVerifying() {
    _verifyStarted = DateTime.now();
    _set(() {
      _step = _Step.verifying;
      _needsHelp = false;
    });
    _poll?.cancel();
    _poll = Timer.periodic(const Duration(seconds: 4), (_) => _checkOrder());
    _checkOrder();
  }

  Future<void> _checkOrder() async {
    try {
      final o = await _api.get('/v1/orders/${_order!['id']}') as Map<String, dynamic>;
      _order = o;
      switch (o['status']) {
        case 'PAID':
          _poll?.cancel();
          return _acknowledge();
        case 'AWAITING_PAYMENT':
          // The server/provider concluded the last attempt was not paid.
          _poll?.cancel();
          return _set(() {
            _step = _Step.choose;
            _message = 'O pagamento não foi concluído. Você pode tentar novamente.';
          });
        case 'CANCELLED':
          _poll?.cancel();
          return _set(() {
            _step = _Step.failed;
            _message = 'Pedido cancelado.';
          });
      }
    } catch (_) {
      // Keep polling; the device never decides the outcome.
    }
    if (_verifyStarted != null && DateTime.now().difference(_verifyStarted!) > const Duration(seconds: 30)) {
      _set(() => _needsHelp = true);
    }
  }

  Future<void> _acknowledge() async {
    try {
      final o = await _api.post('/v1/orders/${_order!['id']}/acknowledge') as Map<String, dynamic>;
      _order = o;
    } catch (_) {
      // Paid is already final on the server; acknowledgement is retried on the next open-order check.
    }
    widget.cart.clear();
    _set(() => _step = _Step.paid);
    _close = Timer(const Duration(seconds: 12), _done);
  }

  Future<void> _cancel() async {
    final id = _order?['id'];
    if (id != null && _step == _Step.choose) {
      try {
        await _api.post('/v1/orders/$id/cancel');
      } on ApiException catch (e) {
        if (e.code == 'CANNOT_CANCEL') return _startVerifying();
      }
    }
    if (mounted) Navigator.of(context).pop(false);
  }

  void _done() {
    if (mounted) Navigator.of(context).pop(true);
  }

  @override
  Widget build(BuildContext context) {
    final total = _order?['totalMinor'] as int?;
    return PopScope(
      canPop: false,
      child: Scaffold(
        backgroundColor: Brand.cream100,
        body: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 720),
              child: Padding(padding: const EdgeInsets.all(24), child: _body(context, total)),
            ),
          ),
        ),
      ),
    );
  }

  Widget _body(BuildContext context, int? total) {
    final t = Theme.of(context).textTheme;
    switch (_step) {
      case _Step.creating:
        return _centered(const CircularProgressIndicator(), 'Registrando seu pedido…');
      case _Step.failed:
        return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Icon(Icons.error_outline, size: 64, color: Brand.danger),
          const SizedBox(height: 12),
          Text(_message ?? 'Erro', textAlign: TextAlign.center, style: t.titleLarge),
          const SizedBox(height: 24),
          if (_order == null) FilledButton(onPressed: _createOrder, child: const Text('Tentar novamente')),
          const SizedBox(height: 10),
          OutlinedButton(onPressed: () => Navigator.of(context).pop(false), child: const Text('Voltar')),
        ]);
      case _Step.choose:
        final methods = widget.state.config?.paymentMethods ?? const [];
        return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text('Pedido nº ${_order!['serviceNumber']}', style: t.titleMedium?.copyWith(color: Brand.ink600)),
          const SizedBox(height: 4),
          if (((_order!['discountMinor'] as int?) ?? 0) > 0) ...[
            Text('Subtotal ${formatBrl(_order!['subtotalMinor'] as int)}', style: t.titleMedium),
            Text('Cupom ${_order!['couponCode']}: −${formatBrl(_order!['discountMinor'] as int)}',
                style: t.titleMedium?.copyWith(color: Brand.positiveInk)),
            const SizedBox(height: 4),
          ],
          Text('Total ${formatBrl(total ?? 0)}', style: t.displaySmall),
          const SizedBox(height: 4),
          const Text('Valor calculado pelo servidor.', style: TextStyle(color: Brand.ink600)),
          if (_priceNotice != null)
            Container(
              margin: const EdgeInsets.only(top: 10),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: Brand.cautionBg, borderRadius: BorderRadius.circular(12)),
              child: Text(_priceNotice!, style: t.bodyLarge?.copyWith(color: Brand.cautionInk)),
            ),
          if (_order!['fulfillment'] != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(_order!['fulfillment'] == 'DINE_IN' ? 'Comer aqui' : 'Para levar', style: t.titleMedium),
            ),
          if (_message != null) ErrorText(_message),
          const SizedBox(height: 24),
          if (methods.isEmpty)
            const ErrorText('Nenhuma forma de pagamento está habilitada neste ambiente. A integração com TEF/PSP aguarda homologação.'),
          for (final m in methods)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: FilledButton.icon(
                onPressed: () => _pay(m),
                icon: Icon(_methodIcons[m] ?? Icons.payments, size: 28),
                label: Text(_methodLabels[m] ?? m),
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(72)),
              ),
            ),
          if (_simUi) _simulationPicker(),
          const SizedBox(height: 8),
          OutlinedButton(onPressed: _cancel, child: const Text('Cancelar pedido')),
        ]);
      case _Step.paying:
        return _centered(const CircularProgressIndicator(), 'Processando pagamento (${_methodLabels[_payMethod] ?? ''})…\nNão feche esta tela.');
      case _Step.verifying:
        return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Center(child: SizedBox(width: 56, height: 56, child: CircularProgressIndicator(strokeWidth: 5))),
          const SizedBox(height: 20),
          Text('Confirmando o pagamento…', textAlign: TextAlign.center, style: t.headlineSmall),
          const SizedBox(height: 8),
          const Text(
            'Ainda não temos a resposta final. Não pague novamente: uma nova cobrança fica bloqueada até a confirmação.',
            textAlign: TextAlign.center,
            style: TextStyle(color: Brand.ink600, fontSize: 16),
          ),
          if (_needsHelp) ...[
            const SizedBox(height: 18),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(color: Brand.amber100, borderRadius: BorderRadius.circular(12)),
              child: Text(
                'Chame um atendente e informe o pedido nº ${_order?['serviceNumber'] ?? '—'}. '
                'A equipe consulta o provedor pelo painel.',
                textAlign: TextAlign.center,
                style: const TextStyle(fontWeight: FontWeight.w700, color: Color(0xFF6B4610), fontSize: 16),
              ),
            ),
          ],
        ]);
      case _Step.paid:
        return Column(mainAxisSize: MainAxisSize.min, children: [
          const Icon(Icons.check_circle, size: 72, color: Brand.forest700),
          const SizedBox(height: 12),
          Text('Pagamento aprovado', style: t.headlineSmall),
          const SizedBox(height: 18),
          const Text('Sua senha', style: TextStyle(color: Brand.ink600, fontSize: 18)),
          Text('${_order?['serviceNumber'] ?? ''}',
              style: const TextStyle(fontSize: 96, fontWeight: FontWeight.w800, color: Brand.forest800, height: 1.05)),
          if ((_order?['payments'] as List?)?.any((p) => p['simulated'] == true) ?? false)
            const Padding(padding: EdgeInsets.only(top: 6), child: Pill('PAGAMENTO SIMULADO', bg: Color(0xFFECE4F7), fg: Color(0xFF5B3F8C))),
          const SizedBox(height: 28),
          FilledButton(onPressed: _done, child: const Text('Concluir')),
        ]);
    }
  }

  Widget _simulationPicker() => Container(
        margin: const EdgeInsets.only(top: 4, bottom: 8),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        decoration: BoxDecoration(color: const Color(0xFFECE4F7), borderRadius: BorderRadius.circular(10)),
        child: Row(children: [
          const Text('Cenário do simulador:', style: TextStyle(color: Color(0xFF5B3F8C), fontWeight: FontWeight.w700)),
          const SizedBox(width: 12),
          Expanded(
            child: DropdownButton<String>(
              value: _scenario,
              isExpanded: true,
              underline: const SizedBox.shrink(),
              items: [for (final s in _scenarios) DropdownMenuItem(value: s, child: Text(s, overflow: TextOverflow.ellipsis))],
              onChanged: (v) => setState(() => _scenario = v ?? 'approved'),
            ),
          ),
        ]),
      );

  Widget _centered(Widget icon, String text) => Column(mainAxisSize: MainAxisSize.min, children: [
        icon,
        const SizedBox(height: 18),
        Text(text, textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleLarge),
      ]);
}
