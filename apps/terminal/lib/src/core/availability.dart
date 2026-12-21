/// CAT-011: weekly availability windows, as sent in the signed catalog (branch local time).
/// Display only: the server re-checks channel and time at quote/order and refuses with PRODUCT_UNAVAILABLE.
library;

class AvailabilityWindow {
  const AvailabilityWindow(this.weekday, this.startMinute, this.endMinute);

  /// 0 = Sunday … 6 = Saturday (same as the API).
  final int weekday;
  final int startMinute;

  /// Exclusive; 1440 = end of day.
  final int endMinute;

  static List<AvailabilityWindow> listFromJson(Object? j) => j is List
      ? [
          for (final w in j)
            if (w is Map && w['weekday'] is int && w['startMinute'] is int && w['endMinute'] is int)
              AvailabilityWindow(w['weekday'] as int, w['startMinute'] as int, w['endMinute'] as int),
        ]
      : const [];
}

/// Dart: Monday = 1 … Sunday = 7  →  API: Sunday = 0 … Saturday = 6.
int apiWeekday(DateTime t) => t.weekday % 7;

int minuteOfDay(DateTime t) => t.hour * 60 + t.minute;

/// No windows = always available.
bool isAvailableAt(List<AvailabilityWindow> ws, DateTime local) {
  if (ws.isEmpty) return true;
  final d = apiWeekday(local), m = minuteOfDay(local);
  return ws.any((w) => w.weekday == d && m >= w.startMinute && m < w.endMinute);
}

String hhmm(int minute) => minute >= 1440 ? '24:00' : '${(minute ~/ 60).toString().padLeft(2, '0')}:${(minute % 60).toString().padLeft(2, '0')}';

/// Short label for the product card, or null when the product has no time restriction.
/// e.g. "Hoje: 11:00–15:00, 18:00–23:00" or "Não disponível hoje".
String? todayLabel(List<AvailabilityWindow> ws, DateTime local) {
  if (ws.isEmpty) return null;
  final today = ws.where((w) => w.weekday == apiWeekday(local)).toList()..sort((a, b) => a.startMinute - b.startMinute);
  if (today.isEmpty) return 'Não disponível hoje';
  return 'Hoje: ${today.map((w) => '${hhmm(w.startMinute)}–${hhmm(w.endMinute)}').join(', ')}';
}
