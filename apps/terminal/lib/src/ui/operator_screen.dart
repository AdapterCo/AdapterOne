import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../app_state.dart';
import 'widgets.dart';

/// PDV operator sign-in with a personal numeric access code (validated and rate-limited by the server).
class OperatorScreen extends StatefulWidget {
  const OperatorScreen({super.key, required this.state});
  final AppState state;
  @override
  State<OperatorScreen> createState() => _OperatorScreenState();
}

class _OperatorScreenState extends State<OperatorScreen> {
  final _code = TextEditingController();
  bool _busy = false;
  String? _error;

  Future<void> _submit() async {
    if (_code.text.length < 6) return setState(() => _error = 'O código tem de 6 a 12 dígitos.');
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.state.operatorSignIn(_code.text);
    } catch (e) {
      if (mounted) setState(() => _error = describeError(e));
    } finally {
      _code.clear();
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cfg = widget.state.config;
    return SetupScaffold(
      subtitle: 'One POS · ${cfg?.branchName ?? ''}',
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('Entrada do operador', style: Theme.of(context).textTheme.headlineSmall),
        const SizedBox(height: 6),
        Text(cfg?.tenantName ?? '', style: Theme.of(context).textTheme.titleMedium),
        const SizedBox(height: 16),
        TextField(
          controller: _code,
          autofocus: true,
          obscureText: true,
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(12)],
          style: const TextStyle(fontSize: 26, letterSpacing: 6),
          textAlign: TextAlign.center,
          decoration: const InputDecoration(hintText: 'Código de acesso'),
          onSubmitted: (_) => _submit(),
        ),
        ErrorText(_error),
        const SizedBox(height: 16),
        FilledButton(onPressed: _busy ? null : _submit, child: Text(_busy ? 'Verificando…' : 'Entrar')),
      ]),
    );
  }
}
