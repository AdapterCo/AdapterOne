/// KSEL-007/008: consumer information exactly as the establishment registered it.
/// Nothing here is inferred: an absent nutrient is "not informed", never zero.
library;

const allergenLabels = <String, String>{
  'GLUTEN': 'Glúten',
  'LACTOSE': 'Lactose',
  'WHEAT': 'Trigo',
  'RYE': 'Centeio',
  'BARLEY': 'Cevada',
  'OATS': 'Aveia',
  'CRUSTACEANS': 'Crustáceos',
  'EGGS': 'Ovos',
  'FISH': 'Peixes',
  'PEANUTS': 'Amendoim',
  'SOY': 'Soja',
  'MILK': 'Leite',
  'ALMONDS': 'Amêndoa',
  'HAZELNUTS': 'Avelã',
  'CASHEWS': 'Castanha-de-caju',
  'BRAZIL_NUTS': 'Castanha-do-pará',
  'MACADAMIAS': 'Macadâmia',
  'WALNUTS': 'Nozes',
  'PECANS': 'Pecã',
  'PISTACHIOS': 'Pistache',
  'PINE_NUTS': 'Pinoli',
  'CHESTNUTS': 'Castanhas',
  'NATURAL_LATEX': 'Látex natural',
};

/// Unknown codes (a newer server) are shown as-is rather than hidden: hiding an allergen is the unsafe choice.
String allergenLabel(String code) => allergenLabels[code] ?? code;

enum NutrientUnit { kcal, decigrams, milligrams }

class Nutrient {
  const Nutrient(this.key, this.label, this.unit, {this.indent = false});
  final String key;
  final String label;
  final NutrientUnit unit;
  final bool indent;
}

/// Display order of the table (keys match the API contract).
const nutrients = <Nutrient>[
  Nutrient('energyKcal', 'Valor energético', NutrientUnit.kcal),
  Nutrient('carbohydratesDg', 'Carboidratos', NutrientUnit.decigrams),
  Nutrient('totalSugarsDg', 'Açúcares totais', NutrientUnit.decigrams, indent: true),
  Nutrient('addedSugarsDg', 'Açúcares adicionados', NutrientUnit.decigrams, indent: true),
  Nutrient('proteinsDg', 'Proteínas', NutrientUnit.decigrams),
  Nutrient('totalFatDg', 'Gorduras totais', NutrientUnit.decigrams),
  Nutrient('saturatedFatDg', 'Gorduras saturadas', NutrientUnit.decigrams, indent: true),
  Nutrient('transFatDg', 'Gorduras trans', NutrientUnit.decigrams, indent: true),
  Nutrient('fiberDg', 'Fibras alimentares', NutrientUnit.decigrams),
  Nutrient('sodiumMg', 'Sódio', NutrientUnit.milligrams),
];

/// 285 dg → "28,5 g"; 120 dg → "12 g". Integer arithmetic only.
String formatNutrient(NutrientUnit unit, int value) => switch (unit) {
      NutrientUnit.kcal => '$value kcal',
      NutrientUnit.milligrams => '$value mg',
      NutrientUnit.decigrams => value % 10 == 0 ? '${value ~/ 10} g' : '${value ~/ 10},${value % 10} g',
    };

class ProductNutrition {
  ProductNutrition(this.portion, this.values);
  final String portion;

  /// Only informed nutrients, keyed by API name.
  final Map<String, int> values;

  /// Rows to display, in table order, skipping anything not informed.
  List<(Nutrient, String)> get rows => [
        for (final n in nutrients)
          if (values[n.key] != null) (n, formatNutrient(n.unit, values[n.key]!)),
      ];

  static ProductNutrition? fromJson(Object? j) {
    if (j is! Map) return null;
    final portion = j['portion'];
    if (portion is! String || portion.isEmpty) return null;
    return ProductNutrition(portion, {
      for (final n in nutrients)
        if (j[n.key] is int) n.key: j[n.key] as int,
    });
  }
}

List<String> codesFromJson(Object? j) => j is List ? [for (final x in j) if (x is String) x] : const [];
