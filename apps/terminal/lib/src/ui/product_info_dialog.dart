import 'dart:io';

import 'package:flutter/material.dart';

import '../core/catalog.dart';
import '../core/product_info.dart';
import '../theme.dart';
import 'widgets.dart';

/// KSEL-007/008: shows only what the establishment registered. Missing data is stated as such, never guessed.
class ProductInfoDialog extends StatelessWidget {
  const ProductInfoDialog({super.key, required this.product, required this.onAdd, this.photo});
  final File? photo;
  final CatalogProduct product;

  /// Null when the product cannot be added now (sold out / offline).
  final VoidCallback? onAdd;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final p = product;
    final n = p.nutrition;
    return AlertDialog(
      title: Text(p.name),
      content: SizedBox(
        width: 460,
        child: SingleChildScrollView(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            if (photo != null) ...[
              ClipRRect(
                borderRadius: BorderRadius.circular(12),
                child: SizedBox(height: 220, width: double.infinity, child: ProductPhoto(file: photo, name: p.name)),
              ),
              const SizedBox(height: 16),
            ],
            if (p.description.isNotEmpty) ...[Text(p.description, style: t.bodyLarge), const SizedBox(height: 16)],
            Text('Alergênicos', style: t.titleMedium),
            const SizedBox(height: 6),
            if (!p.hasAllergenWarning)
              const Text('O estabelecimento não declarou alergênicos para este produto. Em caso de dúvida, consulte um atendente.',
                  style: TextStyle(color: Brand.ink600))
            else ...[
              if (p.allergens.isNotEmpty) _AllergenBox(title: 'Contém', codes: p.allergens),
              if (p.mayContain.isNotEmpty) ...[
                if (p.allergens.isNotEmpty) const SizedBox(height: 8),
                _AllergenBox(title: 'Pode conter', codes: p.mayContain),
              ],
            ],
            const SizedBox(height: 20),
            Text('Informação nutricional', style: t.titleMedium),
            const SizedBox(height: 6),
            if (n == null)
              const Text('Não cadastrada pelo estabelecimento.', style: TextStyle(color: Brand.ink600))
            else ...[
              Text('Porção: ${n.portion}', style: const TextStyle(color: Brand.ink600)),
              const SizedBox(height: 6),
              Table(
                columnWidths: const {0: FlexColumnWidth(), 1: IntrinsicColumnWidth()},
                border: const TableBorder(horizontalInside: BorderSide(color: Brand.cream200)),
                children: [
                  for (final (nutrient, value) in n.rows)
                    TableRow(children: [
                      Padding(
                        padding: EdgeInsets.fromLTRB(nutrient.indent ? 16 : 0, 6, 12, 6),
                        child: Text(nutrient.label),
                      ),
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 6),
                        child: Text(value, textAlign: TextAlign.right, style: const TextStyle(fontWeight: FontWeight.w700)),
                      ),
                    ]),
                ],
              ),
              const SizedBox(height: 6),
              const Text('Itens não listados não foram informados.', style: TextStyle(color: Brand.ink600, fontSize: 12.5)),
            ],
          ]),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Fechar')),
        if (onAdd != null)
          FilledButton.icon(
            onPressed: () {
              Navigator.of(context).pop();
              onAdd!();
            },
            icon: const Icon(Icons.add),
            label: const Text('Adicionar'),
          ),
      ],
    );
  }
}

class _AllergenBox extends StatelessWidget {
  const _AllergenBox({required this.title, required this.codes});
  final String title;
  final List<String> codes;
  @override
  Widget build(BuildContext context) => Container(
        width: double.infinity,
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: Brand.cautionBg, borderRadius: BorderRadius.circular(12)),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Icon(Icons.warning_amber_rounded, color: Brand.cautionInk),
          const SizedBox(width: 8),
          Expanded(
            child: Text.rich(TextSpan(children: [
              TextSpan(text: '$title: ', style: const TextStyle(fontWeight: FontWeight.w800, color: Brand.cautionInk)),
              TextSpan(text: codes.map(allergenLabel).join(', '), style: const TextStyle(color: Brand.ink)),
            ])),
          ),
        ]),
      );
}
