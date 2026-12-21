import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../app_state.dart';
import '../config.dart';
import '../theme.dart';
import 'widgets.dart';

/// First run: the device is activated with a one-time code generated in the admin panel.
/// No tenant, branch or mode is chosen here — the server binds them to the code.
class EnrollScreen extends StatefulWidget {
  const EnrollScreen({super.key, required this.state});
  final AppState state;
  @override
  State<EnrollScreen> createState() => _EnrollScreenState();
}

class _EnrollScreenState extends State<EnrollScreen> {
  final _code = TextEditingController();
  bool _busy = false;
  String? _error;

  Future<void> _submit() async {
    final code = _code.text.trim().toUpperCase();
    if (!RegExp(r'^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$').hasMatch(code)) {
      setState(() => _error = 'Formato esperado: XXXX-XXXX-XXXX');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.state.enroll(code);
    } catch (e) {
      if (mounted) setState(() => _error = describeError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final revoked = widget.state.phase == Phase.revoked;
    return SetupScaffold(
      subtitle: 'Ativação do equipamento',
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (revoked) ...[
          ErrorText(widget.state.notice),
          const SizedBox(height: 16),
          FilledButton(onPressed: widget.state.acknowledgeRevoked, child: const Text('Ativar novamente')),
        ] else ...[
          Text('Digite o código de ativação gerado no painel (Dispositivos).', style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 16),
          TextField(
            controller: _code,
            autofocus: true,
            textCapitalization: TextCapitalization.characters,
            inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[A-Za-z0-9-]')), LengthLimitingTextInputFormatter(14)],
            style: const TextStyle(fontSize: 26, letterSpacing: 3, fontWeight: FontWeight.w700, fontFamily: 'Consolas'),
            textAlign: TextAlign.center,
            decoration: const InputDecoration(hintText: 'XXXX-XXXX-XXXX'),
            onSubmitted: (_) => _submit(),
          ),
          ErrorText(_error),
          const SizedBox(height: 16),
          FilledButton(onPressed: _busy ? null : _submit, child: Text(_busy ? 'Ativando…' : 'Ativar')),
          const SizedBox(height: 14),
          Text('Servidor: ${AppConfig.apiUrl}', style: const TextStyle(color: Brand.ink600, fontSize: 12.5)),
          if (AppConfig.insecureTransport)
            const Text('Conexão sem TLS — somente para desenvolvimento.', style: TextStyle(color: Brand.danger, fontSize: 12.5)),
        ],
      ]),
    );
  }
}
