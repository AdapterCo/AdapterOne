import 'dart:async';

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../app_state.dart';
import '../core/cart.dart';
import '../core/availability.dart';
import '../core/catalog.dart';
import '../core/money.dart';
import '../core/api.dart';
import '../theme.dart';
import 'checkout.dart';
import 'order_dialogs.dart';
import '../core/store_state.dart';
import 'product_info_dialog.dart';
import 'sales_history.dart';
import 'suspended_dialogs.dart';
import 'widgets.dart';

/// Sale screen shared by kiosk (self-service, touch-first, idle reset) and PDV (assisted, barcode entry).
class SaleScreen extends StatefulWidget {
  const SaleScreen({super.key, required this.state});
  final AppState state;
  @override
  State<SaleScreen> createState() => _SaleScreenState();
}

class _SaleScreenState extends State<SaleScreen> {
  final cart = Cart();

  /// The cart sheet is a separate route: this screen's setState does not reach it, so it listens to this instead.
  final _cartChanged = ValueNotifier<int>(0);

  @override
  void setState(VoidCallback fn) {
    super.setState(fn);
    _cartChanged.value++;
  }
  final _barcode = TextEditingController();
  final _barcodeFocus = FocusNode();
  final _search = TextEditingController();
  final _searchFocus = FocusNode();
  String? _categoryId;

  /// Virtual categories (KUI-007); real category ids are UUIDs, so these cannot collide.
  static const _featuredKey = '_featured';
  static const _bestKey = '_best';
  static const _promoKey = '_promo';
  static const _photoHeight = 160.0;
  bool _attract = true;
  bool _inCheckout = false;
  bool _largeText = false;
  Timer? _idle;
  TextEditingController? _typing;
  String? _toast;
  bool _shiftBusy = false;

  AppState get s => widget.state;
  bool get pdv => s.config?.isPdv ?? false;

  @override
  void initState() {
    super.initState();
    _attract = !pdv;
    HardwareKeyboard.instance.addHandler(_onKey);
    GestureBinding.instance.pointerRouter.addGlobalRoute(_onPointer);
    FocusManager.instance.addListener(_onFocus);
    s.addListener(_onState);
  }

  @override
  void dispose() {
    HardwareKeyboard.instance.removeHandler(_onKey);
    GestureBinding.instance.pointerRouter.removeGlobalRoute(_onPointer);
    FocusManager.instance.removeListener(_onFocus);
    _typing?.removeListener(_touch);
    s.removeListener(_onState);
    _searchFocus.dispose();
    _cartChanged.dispose();
    _idle?.cancel();
    _barcode.dispose();
    _barcodeFocus.dispose();
    _search.dispose();
    super.dispose();
  }

  /// DEV-008: a kiosk put under maintenance drops the cart (it cannot be charged) and any window over it. Never the
  /// checkout: an order that exists runs to its end, and [_checkout] cleans up afterwards.
  void _onState() {
    if (pdv || !s.maintenance || _inCheckout || !mounted || (_attract && cart.isEmpty)) return;
    Navigator.of(context).popUntil((r) => r.isFirst);
    setState(() {
      _resetSale();
      _attract = true;
    });
  }

  bool get _canCharge => !cart.isEmpty && !s.offline && !s.maintenance && (!pdv || s.shift != null);
  bool get _canSuspend => pdv && s.shift != null && !cart.isEmpty && !s.offline;

  /// POS-013: shortcuts of the POS sale screen. They do what a visible, enabled button does, and nothing while a dialog
  /// or the checkout is on top: no key ever approves a payment or dismisses an error there.
  bool _onKey(KeyEvent e) {
    if (e is! KeyDownEvent || !pdv || !mounted || !(ModalRoute.of(context)?.isCurrent ?? true)) return false;
    final k = HardwareKeyboard.instance;
    if (k.isControlPressed || k.isAltPressed || k.isMetaPressed || k.isShiftPressed) return false;
    final VoidCallback? action;
    switch (e.logicalKey) {
      case LogicalKeyboardKey.f1:
        action = _showShortcuts;
      case LogicalKeyboardKey.f2:
        action = _searchFocus.requestFocus;
      case LogicalKeyboardKey.f3:
        action = _barcodeFocus.requestFocus;
      case LogicalKeyboardKey.f4:
        action = _canSuspend ? _suspend : null;
      case LogicalKeyboardKey.f6:
        action = s.shift != null && !s.offline && !s.maintenance ? _resume : null;
      case LogicalKeyboardKey.f7:
        action = s.offline ? null : _history;
      case LogicalKeyboardKey.f9:
        action = _canCharge ? _checkout : null;
      default:
        return false;
    }
    action?.call();
    return true;
  }

  Future<void> _showShortcuts() async {
    await showDialog<void>(context: context, builder: (_) => const ShortcutsDialog());
    if (mounted) _barcodeFocus.requestFocus();
  }

  Future<void> _history() async {
    await showDialog<void>(context: context, builder: (_) => SalesHistoryDialog(api: s.api));
    if (mounted) _barcodeFocus.requestFocus();
  }

  /// Touches inside a dialog or the cart sheet count too: they are other routes, outside this screen's widgets.
  void _onPointer(PointerEvent e) {
    if (e is PointerDownEvent) _touch();
  }

  /// Typing counts as well: the on-screen keyboard belongs to the system and sends no touches here. Follows whichever text
  /// field has the focus, in this screen or in a window over it.
  void _onFocus() {
    final field = FocusManager.instance.primaryFocus?.context?.findAncestorStateOfType<EditableTextState>()?.widget.controller;
    if (field == _typing) return;
    _typing?.removeListener(_touch);
    _typing = field?..addListener(_touch);
  }

  /// Kiosk: abandoned carts are cleared after 90 s without interaction, with any window left open over them. Never during
  /// the checkout: an order that exists runs to its end.
  void _touch() {
    if (pdv || _attract || _inCheckout) return;
    _idle?.cancel();
    _idle = Timer(const Duration(seconds: 90), () {
      if (!mounted || _inCheckout) return;
      Navigator.of(context).popUntil((r) => r.isFirst);
      setState(() {
        _attract = true;
        _resetSale();
      });
    });
  }

  /// The next customer starts clean: no cart, search or filter left from the previous one.
  void _resetSale() {
    cart.clear();
    _search.clear();
    _categoryId = null;
  }

  /// KSEL-004: a product with option groups opens the chooser first; cancelling adds nothing.
  Future<bool> _add(CatalogVariant v, String name, [CatalogProduct? p]) async {
    _touch();
    var modifiers = const <ModifierOption>[];
    final groups = p?.modifierGroups ?? const <ModifierGroup>[];
    if (groups.isNotEmpty) {
      final chosen = await showDialog<List<ModifierOption>>(
        context: context,
        builder: (_) => ModifierDialog(title: name, basePriceMinor: v.currentPriceMinor, groups: groups),
      );
      if (chosen == null || !mounted) return false;
      modifiers = chosen;
      _touch();
    }
    final ok = cart.add(v, name, modifiers: modifiers);
    setState(() => _toast = ok ? null : 'Quantidade máxima disponível atingida para $name.');
    return ok;
  }

  void _inc(CartLine l) {
    _touch();
    final ok = cart.increment(l);
    setState(() => _toast = ok ? null : 'Quantidade máxima disponível atingida para ${l.productName}.');
  }

  Future<void> _editNote(CartLine l) async {
    _touch();
    final text = await showDialog<String>(context: context, builder: (_) => NoteDialog(productName: l.productName, initial: l.note));
    if (text == null || !mounted) return;
    setState(() => cart.setNote(l, text));
  }

  void _showInfo(CatalogProduct p, VoidCallback? onAdd) {
    _touch();
    showDialog<void>(context: context, builder: (_) => ProductInfoDialog(product: p, photo: s.images.file(p.image), onAdd: onAdd));
  }

  void _scan(String code) {
    final c = s.catalog;
    if (c == null || code.trim().isEmpty) return;
    final v = c.byBarcode(code.trim());
    _barcode.clear();
    _barcodeFocus.requestFocus();
    if (v == null) return setState(() => _toast = 'Código $code não encontrado no catálogo.');
    final p = c.productOf(v.id);
    if (p != null && !p.availableAt(DateTime.now())) {
      final hours = todayLabel(p.availability, DateTime.now());
      return setState(() => _toast = '${p.name} está fora do horário de venda${hours == null ? '' : ' ($hours)'}.');
    }
    _add(v, p?.name ?? v.name, p);
  }

  /// Asks the server to price the cart with the code. Only a server quote fills in the discount.
  Future<void> _couponDialog() async {
    final c = await showDialog<Map<String, dynamic>>(
      context: context,
      builder: (_) => _CouponDialog(api: s.api, items: cart.toRequestItems(), initialCode: cart.couponCode ?? ''),
    );
    if (!mounted) return;
    setState(() {
      if (c != null) cart.applyCouponQuote(c['code'] as String, c['discountMinor'] as int, (c['description'] as String?) ?? '');
    });
  }

  int get _cartTotal => cart.estimatedTotalMinor - (cart.couponDiscountMinor ?? 0);

  Widget _couponRow() {
    if (cart.couponCode == null) {
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (cart.couponNotice != null) Text(cart.couponNotice!, style: const TextStyle(color: Brand.danger)),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: cart.isEmpty || s.offline ? null : _couponDialog,
            icon: const Icon(Icons.local_offer_outlined),
            label: const Text('Tenho um cupom'),
          ),
        ),
      ]);
    }
    final d = cart.couponDiscountMinor;
    return Row(children: [
      const Icon(Icons.local_offer, size: 18, color: Brand.positiveInk),
      const SizedBox(width: 6),
      Expanded(
        child: Text(
          d == null ? 'Cupom ${cart.couponCode} · desconto calculado ao finalizar' : 'Cupom ${cart.couponCode}',
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(color: Brand.positiveInk, fontWeight: FontWeight.w600),
        ),
      ),
      if (d != null) Text('−${formatBrl(d)}', style: const TextStyle(color: Brand.positiveInk, fontWeight: FontWeight.w700)),
      IconButton(
        tooltip: 'Remover cupom',
        onPressed: () => setState(() => cart.removeCoupon()),
        icon: const Icon(Icons.close, size: 18),
      ),
    ]);
  }

  Future<void> _checkout() async {
    if (pdv && s.shift == null) {
      setState(() => _toast = 'Abra o turno antes de iniciar uma venda.');
      return;
    }
    // KUI-008: once per cart, and only when there is something to offer.
    if (!pdv && !cart.suggested && s.catalog != null) {
      final items = suggestionsFor(cart, s.catalog!, DateTime.now());
      if (items.isNotEmpty) {
        cart.suggested = true;
        final go = await showDialog<bool>(
          context: context,
          builder: (_) => SuggestionsDialog(
            items: items,
            photoOf: (p) => s.images.file(p.image),
            onAdd: (p, v) => _add(v, p.variants.length > 1 ? '${p.name} · ${v.name}' : p.name, p),
          ),
        );
        if (go != true || !mounted || !_canCharge) return;
      }
    }
    // KEND-004: ask once per cart; kept if the customer comes back from checkout.
    if (cart.fulfillment == null) {
      final choice = await showDialog<FulfillmentChoice>(context: context, builder: (_) => FulfillmentDialog(initialNote: cart.orderNote));
      if (choice == null || !mounted) return;
      cart.fulfillment = choice.fulfillment;
      cart.orderNote = choice.note;
    }
    _idle?.cancel();
    _inCheckout = true;
    final paid = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => CheckoutScreen(state: s, cart: cart), fullscreenDialog: true),
    );
    _inCheckout = false;
    if (!mounted) return;
    final notice = cart.couponNotice;
    if (paid != true && notice != null) {
      // Visible in both layouts (the narrow one has no cart panel to show the notice in).
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(notice), duration: const Duration(seconds: 6)));
    }
    setState(() {
      if (paid == true || (!pdv && (s.maintenance || !s.storeState.open))) {
        _resetSale();
        _attract = !pdv;
      }
    });
    // Back with the cart (not paid): count again, or an abandoned cart would wait for the next touch.
    _touch();
    unawaited(s.refreshCatalog().catchError((_) {}));
    if (pdv) _barcodeFocus.requestFocus();
  }

  /// POS-008: the cart only leaves the screen after the server confirmed it is stored.
  Future<void> _suspend() async {
    final ok = await showDialog<bool>(context: context, barrierDismissible: false, builder: (_) => SuspendSaleDialog(api: s.api, cart: cart));
    if (!mounted) return;
    if (ok == true) {
      setState(() {
        _resetSale();
        _toast = null;
      });
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Venda suspensa.')));
    }
    _barcodeFocus.requestFocus();
  }

  Future<void> _resume() async {
    final r = await showDialog<Map<String, dynamic>>(context: context, builder: (_) => SuspendedSalesDialog(api: s.api, canResume: cart.isEmpty));
    if (r == null || !mounted) return;
    try {
      await s.refreshCatalog();
    } catch (_) {
      // The current catalog is still valid for display; the server decides at checkout.
    }
    if (!mounted || s.catalog == null) return;
    late final int missing;
    setState(() => missing = cart.restore(Map<String, dynamic>.from(r['sale'] as Map), s.catalog!));
    final text = missing == 0
        ? 'Venda recuperada. Confira os preços atuais.'
        : 'Venda recuperada sem $missing ${missing == 1 ? 'unidade que não está mais disponível' : 'unidades que não estão mais disponíveis'}.';
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text), duration: Duration(seconds: missing == 0 ? 4 : 10)));
    _barcodeFocus.requestFocus();
  }

  Future<void> _changeShift({required bool open}) async {
    if (_shiftBusy) return;
    setState(() {
      _shiftBusy = true;
      _toast = null;
    });
    try {
      if (open) {
        await s.openShift();
      } else {
        await s.closeShift();
      }
    } on ApiException catch (e) {
      if (e.code == 'SHIFT_REQUIRED') s.shiftRequired();
      if (e.code == 'DEVICE_MAINTENANCE') s.setMaintenance(true);
      if (mounted) setState(() => _toast = describeError(e));
    } finally {
      if (mounted) setState(() => _shiftBusy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final catalog = s.catalog;
    if (!pdv && s.maintenance) return const MaintenanceScreen();
    // MORG-002: whoever already has items may finish (the server gives 10 minutes); an abandoned cart is cleared by [_idle].
    if (!pdv && !s.storeState.open && (_attract || cart.isEmpty)) return StoreClosedScreen(next: s.storeState.nextOpening);
    if (_attract) return _AttractScreen(state: s, onStart: () => setState(() { _attract = false; _touch(); }));
    final categories = [...?catalog?.categories]..sort((a, b) => a.sortOrder.compareTo(b.sortOrder));
    // KUI-007: "Destaques" and "Mais pedidos" are virtual categories over the same catalog.
    final pool = switch (_categoryId) {
      _featuredKey => catalog?.featured ?? const <CatalogProduct>[],
      _bestKey => catalog?.bestSellers ?? const <CatalogProduct>[],
      _promoKey => catalog?.onPromotionAt(DateTime.now()) ?? const <CatalogProduct>[],
      _ => catalog?.products ?? const <CatalogProduct>[],
    };
    final products = searchCatalog(pool, query: _search.text, categoryId: _categoryId == null || _categoryId!.startsWith('_') ? null : _categoryId);
    return MediaQuery(
      data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(_largeText ? 1.18 : 1.0)),
      child: Scaffold(
        body: SafeArea(
          child: LayoutBuilder(builder: (context, box) {
            final wide = box.maxWidth >= 900;
            final menu = Column(children: [
              _header(),
              if (s.offline) _banner('Sem conexão: vendas pausadas até o servidor responder.', Brand.danger),
              if (!pdv && !s.storeState.open) _banner('A loja fechou. Finalize seu pedido agora.', Brand.danger),
              if (s.maintenance) _banner('Equipamento em manutenção: vendas novas bloqueadas. Você ainda pode suspender a venda e fechar o turno.', Brand.danger),
              if (pdv) _barcodeField(),
              _searchField(),
              _categoryBar(categories),
              Expanded(child: _grid(products, wide ? box.maxWidth - 380 : box.maxWidth)),
              if (!wide) _miniCart(),
            ]);
            if (!wide) return menu;
            return Row(children: [Expanded(child: menu), SizedBox(width: 380, child: _cartPanel())]);
          }),
        ),
      ),
    );
  }

  static final _headerButton = TextButton.styleFrom(foregroundColor: Brand.cream50, iconColor: Brand.cream50, disabledForegroundColor: Colors.white38, disabledIconColor: Colors.white38);

  Widget _header() {
    final cfg = s.config;
    return Container(
      color: Brand.forest800,
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
      // Brand + text size on the first row; status and operator controls wrap below so narrow phones
      // never squeeze the brand to zero width or overflow horizontally.
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Row(children: [
          Expanded(child: BrandTitle(subtitle: '${cfg?.tenantName ?? ''} · ${cfg?.branchName ?? ''}', light: true)),
          IconButton(
            tooltip: _largeText ? 'Reduzir texto' : 'Aumentar texto',
            onPressed: () => setState(() => _largeText = !_largeText),
            icon: Icon(_largeText ? Icons.text_decrease : Icons.text_increase, color: Brand.cream50),
          ),
        ]),
        const SizedBox(height: 8),
        Wrap(spacing: 8, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
        if (cfg?.simulation ?? false) const Pill('SIMULAÇÃO', bg: Color(0xFFECE4F7), fg: Color(0xFF5B3F8C), icon: Icons.science),
        Pill(s.offline ? 'OFFLINE' : 'ONLINE', bg: s.offline ? Brand.dangerBg : Brand.positiveBg, fg: s.offline ? Brand.danger : Brand.positiveInk, icon: s.offline ? Icons.cloud_off : Icons.cloud_done),
        if (cfg?.peripherals.any((p) => p['status'] != 'READY') ?? false)
          const Pill('PERIFÉRICOS PENDENTES', bg: Brand.cautionBg, fg: Brand.cautionInk, icon: Icons.warning_amber),
        if (pdv) ...[
          Pill(s.operatorName ?? '', bg: Brand.forest700, fg: Brand.cream50, icon: Icons.person),
          if (s.shift == null)
            TextButton.icon(onPressed: _shiftBusy ? null : () => _changeShift(open: true), icon: const Icon(Icons.play_arrow, color: Brand.cream50), label: const Text('Abrir turno', style: TextStyle(color: Brand.cream50)))
          else
            TextButton.icon(onPressed: _shiftBusy ? null : () => _changeShift(open: false), icon: const Icon(Icons.stop, color: Brand.cream50), label: const Text('Fechar turno', style: TextStyle(color: Brand.cream50))),
          if (s.shift != null) ...[
            TextButton.icon(
              onPressed: _canSuspend ? _suspend : null,
              icon: const Icon(Icons.pause_circle_outline),
              label: const Text('Suspender venda'),
              style: _headerButton,
            ),
            TextButton.icon(onPressed: s.offline || s.maintenance ? null : _resume, icon: const Icon(Icons.history), label: const Text('Vendas suspensas'), style: _headerButton),
          ],
          TextButton.icon(onPressed: s.offline ? null : _history, icon: const Icon(Icons.receipt_long_outlined), label: const Text('Minhas vendas'), style: _headerButton),
          IconButton(tooltip: 'Atalhos do teclado (F1)', onPressed: _showShortcuts, icon: const Icon(Icons.keyboard_outlined, color: Brand.cream100)),
          IconButton(
            tooltip: 'Encerrar sessão do operador',
            onPressed: s.operatorSignOut,
            icon: const Icon(Icons.logout, color: Brand.cream100),
          ),
        ],
        ]),
      ]),
    );
  }

  Widget _banner(String text, Color color) => Semantics(
        liveRegion: true,
        label: text,
        child: Container(
        width: double.infinity,
        color: color,
        padding: const EdgeInsets.all(10),
        child: Text(text, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
      ));

  Widget _barcodeField() => Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
        child: TextField(
          controller: _barcode,
          focusNode: _barcodeFocus,
          autofocus: true,
          decoration: const InputDecoration(prefixIcon: Icon(Icons.qr_code_scanner), hintText: 'Leia o código de barras ou digite o SKU e tecle Enter'),
          onSubmitted: _scan,
        ),
      );

  Widget _searchField() => Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
        child: TextField(
          controller: _search,
          focusNode: _searchFocus,
          textInputAction: TextInputAction.search,
          decoration: InputDecoration(prefixIcon: const Icon(Icons.search), hintText: pdv ? 'Buscar produto, SKU ou código' : 'Buscar produtos', suffixIcon: _search.text.isEmpty ? null : IconButton(tooltip: 'Limpar busca', onPressed: () => setState(_search.clear), icon: const Icon(Icons.clear))),
          onChanged: (_) => setState(() {}),
        ),
      );

  Widget _categoryBar(List<CatalogCategory> cats) => SizedBox(
        height: 64,
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          children: [
            _chip('Tudo', _categoryId == null, () => setState(() => _categoryId = null)),
            if (s.catalog?.featured.isNotEmpty ?? false)
              _chip('★ Destaques', _categoryId == _featuredKey, () => setState(() => _categoryId = _featuredKey)),
            if (s.catalog?.onPromotionAt(DateTime.now()).isNotEmpty ?? false)
              _chip('Promoções', _categoryId == _promoKey, () => setState(() => _categoryId = _promoKey)),
            if (s.catalog?.bestSellers.isNotEmpty ?? false)
              _chip('Mais pedidos', _categoryId == _bestKey, () => setState(() => _categoryId = _bestKey)),
            for (final c in cats) _chip(c.name, _categoryId == c.id, () => setState(() => _categoryId = c.id)),
          ],
        ),
      );

  Widget _chip(String label, bool selected, VoidCallback onTap) => Padding(
        padding: const EdgeInsets.only(right: 8),
        child: ChoiceChip(
          label: Text(label, style: TextStyle(fontWeight: FontWeight.w700, color: selected ? Brand.cream50 : Brand.forest800)),
          selected: selected,
          onSelected: (_) => onTap(),
          selectedColor: Brand.forest800,
          backgroundColor: Brand.cream50,
          showCheckmark: false,
          side: const BorderSide(color: Brand.cream200),
        ),
      );

  Widget _grid(List<CatalogProduct> products, double width) {
    if (s.catalog == null) return const Center(child: CircularProgressIndicator());
    if (products.isEmpty) {
      final query = _search.text.trim();
      return Center(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Text(query.isEmpty ? 'Nenhum produto disponível.' : 'Nenhum produto encontrado para “$query”.'),
          if (query.isNotEmpty) ...[
            const SizedBox(height: 12),
            OutlinedButton.icon(onPressed: () => setState(_search.clear), icon: const Icon(Icons.clear), label: const Text('Limpar busca')),
          ],
        ]),
      );
    }
    final columns = (width / 240).floor().clamp(1, 5);
    final tiles = [for (final p in products) for (final v in p.variants) (p, v)];
    // CAT-005: one height for the whole grid; without any photo the cards stay compact.
    final photos = products.any((p) => p.image != null);
    return GridView.builder(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: columns, mainAxisSpacing: 12, crossAxisSpacing: 12, mainAxisExtent: photos ? 160 + _photoHeight : 200),
      itemCount: tiles.length,
      itemBuilder: (_, i) {
        final (p, v) = tiles[i];
        // CAT-011: outside the product's hours it cannot be added (the server refuses it anyway).
        final now = DateTime.now();
        final closed = !p.availableAt(now);
        final hours = todayLabel(p.availability, now);
        final soldOut = v.available <= 0 || closed;
        // PRICE-002: shown on the device clock; the server charges what is active when the order is placed.
        final promo = v.promotionAt(now);
        // PRICE-003: one line for hours and quantity discount together, so the card keeps its height.
        // PRICE-007: a happy hour still to come today is announced on the same line.
        // PRICE-006: "Leve 3, pague 2" on the same line.
        final extra = [?hours, ?v.happyHourLabelAt(now), ?p.quantityDiscountLabel, ?p.multibuy?.label].join(' · ');
        final price = promo?.priceMinor ?? v.priceMinor;
        final name = p.variants.length > 1 ? '${p.name} · ${v.name}' : p.name;
        // Over the photo when there is one, else on the first line of the card.
        final badges = Row(children: [
        if (!photos) Container(
          width: 44,
          height: 44,
          decoration: BoxDecoration(color: Brand.forest100, borderRadius: BorderRadius.circular(12)),
          alignment: Alignment.center,
          child: Text(p.name.characters.first.toUpperCase(),
              style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: Brand.forest700)),
        ),
        if (!photos) const SizedBox(width: 8),
        // KSEL-008: a real, declared warning is visible before opening the details.
        if (p.combo) ...[
          const Pill('Combo', bg: Brand.forest100, fg: Brand.forest700),
          const SizedBox(width: 4),
        ],
        if (p.featured) ...[
          const Icon(Icons.star_rounded, color: Brand.cautionInk, size: 22, semanticLabel: 'Destaque'),
          const SizedBox(width: 4),
        ],
        if (p.hasAllergenWarning) const Pill('Alergênicos', bg: Brand.cautionBg, fg: Brand.cautionInk, icon: Icons.warning_amber_rounded),
        const Spacer(),
        if (p.hasConsumerInfo)
          IconButton(
            tooltip: 'Informações de ${p.name}',
            onPressed: () => _showInfo(p, soldOut || s.offline ? null : () => _add(v, name, p)),
            style: photos ? IconButton.styleFrom(backgroundColor: Colors.white.withValues(alpha: 0.9)) : null,
            icon: const Icon(Icons.info_outline, color: Brand.forest700),
          ),
        ]);
        return Semantics(
          button: !soldOut && !s.offline,
          enabled: !soldOut && !s.offline,
          label: '$name, ${promo == null ? '' : 'em promoção, de ${formatBrl(v.priceMinor)} por '}${formatBrl(price)}${p.hasAllergenWarning ? ', contém alergênicos declarados' : ''}${closed ? ', fora do horário' : soldOut ? ', esgotado' : s.offline ? ', indisponível sem conexão' : ', adicionar ao pedido'}',
          child: Card(
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: soldOut || s.offline ? null : () => _add(v, name, p),
            child: Column(children: [
              if (photos)
                SizedBox(
                  height: _photoHeight,
                  child: Stack(fit: StackFit.expand, children: [
                    ProductPhoto(file: s.images.file(p.image), name: p.name),
                    Positioned(left: 12, right: 8, top: 6, child: badges),
                  ]),
                ),
              Expanded(child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                if (!photos) ...[badges, const SizedBox(height: 10)],
                Text(name, maxLines: 2, overflow: TextOverflow.ellipsis, style: Theme.of(context).textTheme.titleMedium),
                Text(p.description, maxLines: extra.isEmpty ? 2 : 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Brand.ink600, fontSize: 13)),
                if (extra.isNotEmpty)
                  Text(extra, maxLines: 1, overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: closed ? Brand.cautionInk : hours == null ? Brand.forest700 : Brand.ink600, fontSize: 13, fontWeight: FontWeight.w600)),
                const Spacer(),
                Row(children: [
                  if (promo == null)
                    Text(formatBrl(price), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: Brand.forest800))
                  else
                    Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                      Text(formatBrl(v.priceMinor),
                          style: const TextStyle(fontSize: 13, color: Brand.ink600, decoration: TextDecoration.lineThrough)),
                      Text(formatBrl(price), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: Brand.forest700)),
                    ]),
                  if (promo != null) ...[
                    const SizedBox(width: 8),
                    Flexible(child: Pill(promo.label.isEmpty ? 'Promoção' : promo.label, bg: Brand.forest100, fg: Brand.forest700)),
                  ],
                  const Spacer(),
                  closed
                      ? const Pill('Fora do horário', bg: Brand.cautionBg, fg: Brand.cautionInk)
                      : soldOut
                      ? const Pill('Esgotado')
                      : const Icon(Icons.add_circle, color: Brand.amber500, size: 32),
                ]),
              ]),
            )),
            ]),
          ),
          ),
        );
      },
    );
  }

  Widget _cartLines() => cart.isEmpty
      ? const Center(child: Text('Seu pedido está vazio.', style: TextStyle(color: Brand.ink600)))
      : ListView.separated(
          itemCount: cart.lines.length,
          separatorBuilder: (_, _) => const Divider(height: 1, color: Brand.cream200),
          itemBuilder: (_, i) {
            final l = cart.lines[i];
            return Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Row(children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(l.productName, style: const TextStyle(fontWeight: FontWeight.w700)),
                    if (l.modifiersLabel != null)
                      Text(l.modifiersLabel!, maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Brand.ink600)),
                    if (l.note != null)
                      Text(l.note!, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontStyle: FontStyle.italic, color: Brand.ink600)),
                    Text(formatBrl(l.subtotalMinor), style: const TextStyle(color: Brand.ink600)),
                    if (cart.quantityTierOf(l) case final t?)
                      Text('Leve mais, pague menos: -${formatBrl(cart.quantityDiscountMinorOf(l))} (${formatPercentBp(t.percentBp)})',
                          style: const TextStyle(color: Brand.forest700, fontWeight: FontWeight.w600)),
                    if (cart.multibuyByLine()[l] case final m?)
                      Text('${l.variant.multibuy!.label}: ${m.freeUnits} grátis -${formatBrl(m.discountMinor)}',
                          style: const TextStyle(color: Brand.forest700, fontWeight: FontWeight.w600)),
                  ]),
                ),
                IconButton(
                  tooltip: l.note == null ? 'Adicionar observação' : 'Editar observação',
                  onPressed: () => _editNote(l),
                  icon: Icon(l.note == null ? Icons.edit_note : Icons.sticky_note_2_outlined),
                ),
                Semantics(label: 'Remover uma unidade de ${l.productName}', button: true, child: IconButton(onPressed: () => setState(() => cart.decrementLine(l)), icon: const Icon(Icons.remove_circle_outline))),
                Text('${l.quantity}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                Semantics(label: 'Adicionar uma unidade de ${l.productName}', button: true, child: IconButton(onPressed: () => _inc(l), icon: const Icon(Icons.add_circle_outline))),
              ]),
            );
          },
        );

  Widget _cartFooter() => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (_toast != null) Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(_toast!, style: const TextStyle(color: Brand.danger))),
        _couponRow(),
        Row(children: [
          const Expanded(child: Text('Total estimado', maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: Brand.ink600))),
          Text(formatBrl(_cartTotal), style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800)),
        ]),
        const SizedBox(height: 12),
        FilledButton(
          onPressed: _canCharge ? _checkout : null,
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(64)),
          child: Text(pdv ? 'Cobrar (F9)' : 'Finalizar pedido'),
        ),
        if (!cart.isEmpty) TextButton(onPressed: () => setState(cart.clear), child: const Text('Limpar')),
      ]);

  Widget _cartPanel() => Container(
        decoration: const BoxDecoration(color: Brand.cream50, border: Border(left: BorderSide(color: Brand.cream200))),
        padding: const EdgeInsets.all(20),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(pdv ? 'Venda atual' : 'Seu pedido', style: Theme.of(context).textTheme.headlineSmall),
          const SizedBox(height: 12),
          Expanded(child: _cartLines()),
          _cartFooter(),
        ]),
      );

  Widget _miniCart() => Container(
        color: Brand.cream50,
        padding: const EdgeInsets.all(12),
        child: Row(children: [
          TextButton.icon(
            onPressed: cart.isEmpty
                ? null
                : () => showModalBottomSheet<void>(
                      context: context,
                      backgroundColor: Brand.cream50,
                      builder: (_) => ValueListenableBuilder<int>(
                        valueListenable: _cartChanged,
                        builder: (_, _, _) => Padding(padding: const EdgeInsets.all(16), child: _cartLines()),
                      ),
                    ).then((_) => setState(() {})),
            icon: const Icon(Icons.shopping_bag_outlined),
            label: Text('${cart.count} ${cart.count == 1 ? 'item' : 'itens'} · ${formatBrl(_cartTotal)}'),
          ),
          const Spacer(),
          IconButton(
            tooltip: cart.couponCode == null ? 'Tenho um cupom' : 'Cupom ${cart.couponCode}',
            onPressed: cart.isEmpty || s.offline ? null : _couponDialog,
            icon: Icon(cart.couponCode == null ? Icons.local_offer_outlined : Icons.local_offer, color: cart.couponCode == null ? null : Brand.positiveInk),
          ),
          FilledButton(onPressed: _canCharge ? _checkout : null, child: Text(pdv ? 'Cobrar' : 'Finalizar')),
        ]),
      );
}

class _AttractScreen extends StatelessWidget {
  const _AttractScreen({required this.state, required this.onStart});
  final AppState state;
  final VoidCallback onStart;
  @override
  Widget build(BuildContext context) => GestureDetector(
        onTap: onStart,
        child: Scaffold(
          body: Container(
            decoration: const BoxDecoration(
              gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Brand.forest700, Brand.forest900]),
            ),
            child: Center(
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                const BrandMark(size: 96),
                const SizedBox(height: 28),
                Text(state.config?.tenantName ?? 'Bem-vindo',
                    textAlign: TextAlign.center, style: const TextStyle(color: Brand.cream50, fontSize: 40, fontWeight: FontWeight.w800)),
                const SizedBox(height: 10),
                const Text('Peça e pague aqui, sem fila.', style: TextStyle(color: Brand.forest100, fontSize: 22)),
                const SizedBox(height: 48),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 36, vertical: 18),
                  decoration: BoxDecoration(color: Brand.amber500, borderRadius: BorderRadius.circular(999)),
                  child: const Text('Toque para começar', style: TextStyle(color: Brand.forest900, fontSize: 24, fontWeight: FontWeight.w800)),
                ),
                if (state.config?.simulation ?? false) ...[
                  const SizedBox(height: 28),
                  const Pill('AMBIENTE DE SIMULAÇÃO — sem cobrança real', bg: Color(0xFFECE4F7), fg: Color(0xFF5B3F8C)),
                ],
              ]),
            ),
          ),
        ),
      );
}

/// Owns its text controller, so it is disposed only after the dialog route is gone (not mid-animation).
class _CouponDialog extends StatefulWidget {
  const _CouponDialog({required this.api, required this.items, required this.initialCode});
  final ApiClient api;
  final List<Map<String, Object>> items;
  final String initialCode;
  @override
  State<_CouponDialog> createState() => _CouponDialogState();
}

class _CouponDialogState extends State<_CouponDialog> {
  late final _ctrl = TextEditingController(text: widget.initialCode);
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  Future<void> _apply() async {
    if (_busy) return;
    final code = _ctrl.text.trim().toUpperCase();
    if (code.length < 3) return setState(() => _error = 'Digite o código do cupom.');
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final q = await widget.api.post('/v1/orders/quote', {'items': widget.items, 'couponCode': code}) as Map<String, dynamic>;
      if (mounted) Navigator.of(context).pop(q['coupon'] as Map<String, dynamic>);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = describeCoupon(e);
      });
    }
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: const Text('Cupom de desconto'),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          TextField(
            controller: _ctrl,
            autofocus: true,
            textCapitalization: TextCapitalization.characters,
            textInputAction: TextInputAction.done,
            maxLength: 32,
            decoration: const InputDecoration(labelText: 'Código do cupom'),
            onSubmitted: (_) => _apply(),
          ),
          if (_error != null) Text(_error!, style: const TextStyle(color: Brand.danger)),
        ]),
        actions: [
          TextButton(onPressed: _busy ? null : () => Navigator.of(context).pop(), child: const Text('Cancelar')),
          FilledButton(onPressed: _busy ? null : _apply, child: Text(_busy ? 'Verificando…' : 'Aplicar')),
        ],
      );
}

/// POS-013: the list shown by F1.
class ShortcutsDialog extends StatelessWidget {
  const ShortcutsDialog({super.key});
  static const _keys = [
    ('F1', 'Mostrar estes atalhos'),
    ('F2', 'Buscar produto'),
    ('F3', 'Voltar ao leitor de código de barras'),
    ('F4', 'Suspender venda'),
    ('F6', 'Vendas suspensas'),
    ('F7', 'Minhas vendas'),
    ('F9', 'Cobrar'),
  ];

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: const Text('Atalhos do teclado'),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          for (final (key, what) in _keys)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                SizedBox(width: 48, child: Text(key, style: const TextStyle(fontWeight: FontWeight.w800))),
                SizedBox(width: 280, child: Text(what)),
              ]),
            ),
        ]),
        actions: [TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Fechar'))],
      );
}

/// DEV-008: covers the kiosk until a manager ends the maintenance.
class MaintenanceScreen extends StatelessWidget {
  const MaintenanceScreen({super.key});

  @override
  Widget build(BuildContext context) =>
      const _OutOfService(icon: Icons.build_outlined, title: 'Em manutenção', message: 'Este terminal volta em breve. Procure um atendente, por favor.');
}

/// MORG-002: covers the kiosk outside the opening hours.
class StoreClosedScreen extends StatelessWidget {
  const StoreClosedScreen({super.key, this.next});
  final NextOpening? next;

  @override
  Widget build(BuildContext context) =>
      _OutOfService(icon: Icons.schedule, title: 'Estamos fechados', message: next == null ? 'Volte mais tarde.' : next!.label);
}

class _OutOfService extends StatelessWidget {
  const _OutOfService({required this.icon, required this.title, required this.message});
  final IconData icon;
  final String title;
  final String message;

  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: Brand.forest900,
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(32),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Icon(icon, size: 72, color: Brand.cream50),
              const SizedBox(height: 24),
              Text(title, textAlign: TextAlign.center, style: const TextStyle(color: Brand.cream50, fontSize: 36, fontWeight: FontWeight.w800)),
              const SizedBox(height: 10),
              Text(message, textAlign: TextAlign.center, style: const TextStyle(color: Brand.forest100, fontSize: 20)),
            ]),
          ),
        ),
      );
}
