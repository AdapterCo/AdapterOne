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
