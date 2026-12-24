import 'availability.dart' show hhmm;

/// MORG-002: whether the store is open, computed by the server in the branch timezone.
class StoreState {
  const StoreState({required this.open, this.nextOpening});

  /// A server that does not send it has no opening hours: open.
  factory StoreState.fromJson(Object? j) => j is! Map || j['open'] != false
      ? const StoreState(open: true)
      : StoreState(open: false, nextOpening: NextOpening.fromJson(j['nextOpening']));

  final bool open;
  final NextOpening? nextOpening;

  @override
  bool operator ==(Object other) => other is StoreState && other.open == open && other.nextOpening?.label == nextOpening?.label;
  @override
  int get hashCode => Object.hash(open, nextOpening?.label);
}

class NextOpening {
  const NextOpening(this.daysAhead, this.weekday, this.startMinute);

  static NextOpening? fromJson(Object? j) =>
      j is Map && j['daysAhead'] is int && j['weekday'] is int && j['startMinute'] is int && (j['weekday'] as int) >= 0 && (j['weekday'] as int) < 7
          ? NextOpening(j['daysAhead'] as int, j['weekday'] as int, j['startMinute'] as int)
          : null;

  final int daysAhead;

  /// 0 = Sunday, as in the API.
  final int weekday;
  final int startMinute;

  static const _days = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

  String get label => switch (daysAhead) {
        0 => 'Abrimos hoje às ${hhmm(startMinute)}.',
        1 => 'Abrimos amanhã às ${hhmm(startMinute)}.',
        _ => 'Abrimos ${_days[weekday]} às ${hhmm(startMinute)}.',
      };
}
