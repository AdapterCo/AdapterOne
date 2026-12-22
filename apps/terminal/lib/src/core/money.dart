/// Basis points as a percent: 1000 -> "10%", 1250 -> "12,5%".
String formatPercentBp(int bp) {
  final whole = bp ~/ 100, frac = bp % 100;
  if (frac == 0) return '$whole%';
  final f = frac % 10 == 0 ? '${frac ~/ 10}' : frac.toString().padLeft(2, '0');
  return '$whole,$f%';
}

/// BRL amounts are integer centavos everywhere; this is the only formatting point.
String formatBrl(int minor) {
  final negative = minor < 0;
  final abs = minor.abs();
  final reais = abs ~/ 100;
  final cents = (abs % 100).toString().padLeft(2, '0');
  final digits = reais.toString();
  final buf = StringBuffer();
  for (var i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 == 0) buf.write('.');
    buf.write(digits[i]);
  }
  return '${negative ? '-' : ''}R\$ $buf,$cents';
}
