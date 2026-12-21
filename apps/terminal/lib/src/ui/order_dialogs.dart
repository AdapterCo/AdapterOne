import 'package:flutter/material.dart';

import '../core/cart.dart';
import '../theme.dart';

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
