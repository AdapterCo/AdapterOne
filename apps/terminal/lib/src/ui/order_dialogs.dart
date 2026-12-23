import 'package:flutter/material.dart';

import '../core/cart.dart';
import '../core/catalog.dart';
import '../core/money.dart';
import '../theme.dart';

/// KSEL-004: choose a product's options before adding it. Returns the chosen options in group order, or null when
/// cancelled. "Adicionar" is enabled only when every group's minimum is met; a group never exceeds its maximum.
class ModifierDialog extends StatefulWidget {
  const ModifierDialog({super.key, required this.title, required this.basePriceMinor, required this.groups});
  final String title;
  final int basePriceMinor;
  final List<ModifierGroup> groups;
  @override
  State<ModifierDialog> createState() => _ModifierDialogState();
}

class _ModifierDialogState extends State<ModifierDialog> {
  final Map<String, List<String>> _picked = {};

  List<String> _of(ModifierGroup g) => _picked[g.id] ??= [];

  void _toggle(ModifierGroup g, ModifierOption o) => setState(() {
        final list = _of(g);
        if (g.single) {
          list
            ..clear()
            ..add(o.id);
        } else if (list.contains(o.id)) {
          list.remove(o.id);
        } else if (list.length < g.maxSelect) {
          list.add(o.id);
        }
      });

  bool get _complete => widget.groups.every((g) => _of(g).length >= g.minSelect && _of(g).length <= g.maxSelect);

  List<ModifierOption> get _chosen => [
        for (final g in widget.groups)
          for (final o in g.options)
            if (_of(g).contains(o.id)) o,
      ];

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final total = widget.basePriceMinor + _chosen.fold<int>(0, (s, o) => s + o.priceMinor);
    return AlertDialog(
      title: Text(widget.title),
      content: SizedBox(
        width: 520,
        child: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            for (final g in widget.groups) ...[
              Padding(
                padding: const EdgeInsets.only(top: 12, bottom: 4),
                child: Row(children: [
                  Expanded(child: Text(g.name, style: t.titleMedium?.copyWith(fontWeight: FontWeight.w800))),
                  Text(g.rule, style: TextStyle(color: g.minSelect > 0 && _of(g).length < g.minSelect ? Brand.cautionInk : Brand.ink600)),
                ]),
              ),
              for (final o in g.options)
                _OptionTile(
                  label: o.soldOut ? '${o.name} (esgotado)' : o.name,
                  price: o.priceMinor > 0 ? '+ ${formatBrl(o.priceMinor)}' : null,
                  selected: _of(g).contains(o.id),
                  radio: g.single,
                  // At the maximum, unchosen boxes are disabled so the rule is visible rather than silently ignored.
                  // KSEL-006: a sold-out combo item cannot be picked (the server checks the stock anyway).
                  enabled: !o.soldOut && (g.single || _of(g).contains(o.id) || _of(g).length < g.maxSelect),
                  onTap: () => _toggle(g, o),
                ),
            ],
          ]),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancelar')),
        FilledButton(
          onPressed: _complete ? () => Navigator.of(context).pop(_chosen) : null,
          child: Text('Adicionar · ${formatBrl(total)}'),
        ),
      ],
    );
  }
}

class _OptionTile extends StatelessWidget {
  const _OptionTile({required this.label, required this.price, required this.selected, required this.radio, required this.enabled, required this.onTap});
  final String label;
  final String? price;
  final bool selected;
  final bool radio;
  final bool enabled;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        selected: selected,
        enabled: enabled,
        label: '$label${price == null ? '' : ', $price'}',
        excludeSemantics: true,
        child: InkWell(
          onTap: enabled ? onTap : null,
          borderRadius: BorderRadius.circular(12),
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 52),
            child: Row(children: [
              Icon(
                radio
                    ? (selected ? Icons.radio_button_checked : Icons.radio_button_unchecked)
                    : (selected ? Icons.check_box : Icons.check_box_outline_blank),
                color: enabled ? Brand.forest700 : Brand.cream200,
              ),
              const SizedBox(width: 12),
              Expanded(child: Text(label, style: TextStyle(fontSize: 17, color: enabled ? Brand.ink900 : Brand.ink600))),
              if (price != null) Text(price!, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
            ]),
          ),
        ),
      );
}

/// Edits a line note (KSEL-005). Returns the new text ('' clears it) or null when cancelled.
/// Owns its controller so it is disposed only after the route is gone.
class NoteDialog extends StatefulWidget {
  const NoteDialog({super.key, required this.productName, this.initial});
  final String productName;
  final String? initial;
  @override
  State<NoteDialog> createState() => _NoteDialogState();
}

class _NoteDialogState extends State<NoteDialog> {
  late final _ctrl = TextEditingController(text: widget.initial ?? '');

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  void _save() => Navigator.of(context).pop(_ctrl.text);

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: Text('Observação · ${widget.productName}'),
        content: TextField(
          controller: _ctrl,
          autofocus: true,
          maxLength: 140,
          textInputAction: TextInputAction.done,
          decoration: const InputDecoration(hintText: 'Ex.: sem cebola, molho à parte'),
          onSubmitted: (_) => _save(),
        ),
        actions: [
          if ((widget.initial ?? '').isNotEmpty) TextButton(onPressed: () => Navigator.of(context).pop(''), child: const Text('Remover')),
          TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancelar')),
          FilledButton(onPressed: _save, child: const Text('Salvar')),
        ],
      );
}

/// KEND-004: eat in or take away, plus an optional order note. Returns null when cancelled.
class FulfillmentDialog extends StatefulWidget {
  const FulfillmentDialog({super.key, this.initialNote});
  final String? initialNote;
  @override
  State<FulfillmentDialog> createState() => _FulfillmentDialogState();
}

class FulfillmentChoice {
  const FulfillmentChoice(this.fulfillment, this.note);
  final Fulfillment fulfillment;
  final String? note;
}

class _FulfillmentDialogState extends State<FulfillmentDialog> {
  late final _note = TextEditingController(text: widget.initialNote ?? '');

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Widget _option(Fulfillment f, IconData icon) => Expanded(
        child: FilledButton(
          onPressed: () => Navigator.of(context).pop(FulfillmentChoice(f, cleanNote(_note.text, max: 200))),
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(96)),
          child: Column(mainAxisSize: MainAxisSize.min, children: [Icon(icon, size: 32), const SizedBox(height: 6), Text(f.label)]),
        ),
      );

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: const Text('Como vai ser o seu pedido?'),
        content: SizedBox(
          width: 440,
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [
              _option(Fulfillment.dineIn, Icons.restaurant),
              const SizedBox(width: 12),
              _option(Fulfillment.takeaway, Icons.shopping_bag_outlined),
            ]),
            const SizedBox(height: 16),
            TextField(
              controller: _note,
              maxLength: 200,
              decoration: const InputDecoration(labelText: 'Observação do pedido (opcional)'),
            ),
          ]),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Voltar', style: TextStyle(color: Brand.ink600))),
        ],
      );
}
