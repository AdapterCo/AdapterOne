import 'package:flutter/material.dart';

import 'src/app_state.dart';
import 'src/theme.dart';
import 'src/ui/enroll_screen.dart';
import 'src/ui/operator_screen.dart';
import 'src/ui/sale_screen.dart';
import 'src/ui/widgets.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  final state = AppState()..boot();
  runApp(AdapterOneTerminalApp(state: state));
}

class AdapterOneTerminalApp extends StatelessWidget {
  const AdapterOneTerminalApp({super.key, required this.state});
  final AppState state;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Adapter One',
      debugShowCheckedModeBanner: false,
      theme: buildTheme(),
      home: ListenableBuilder(
        listenable: state,
        builder: (context, _) => switch (state.phase) {
          Phase.booting => _Booting(state: state),
          Phase.enrollment || Phase.revoked => EnrollScreen(state: state),
          Phase.operatorSignIn => OperatorScreen(state: state),
          // Keyed by operator so a new operator always starts with an empty sale.
          Phase.ready => SaleScreen(key: ValueKey('sale-${state.operatorName}'), state: state),
        },
      ),
    );
  }
}

class _Booting extends StatelessWidget {
  const _Booting({required this.state});
  final AppState state;
  @override
  Widget build(BuildContext context) => SetupScaffold(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          const CircularProgressIndicator(),
          const SizedBox(height: 16),
          Text(state.notice ?? 'Conectando…', textAlign: TextAlign.center),
        ]),
      );
}
