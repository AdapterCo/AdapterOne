import 'dart:io';

import 'package:flutter/material.dart';

import '../core/api.dart';

import '../theme.dart';

/// Adapter One mark: accent tile with the product's a. signature.
class BrandMark extends StatelessWidget {
  const BrandMark({super.key, this.size = 40});
  final double size;
  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: Brand.brandAccent, borderRadius: BorderRadius.circular(size * .25)),
        child: Text('a.', style: TextStyle(color: Brand.brandDeep, fontSize: size * .62, fontWeight: FontWeight.w800, letterSpacing: -size * .05, height: 1)),
      );
}

class BrandTitle extends StatelessWidget {
  const BrandTitle({super.key, required this.subtitle, this.light = false});
  final String subtitle;
  final bool light;
  @override
  Widget build(BuildContext context) {
    final fg = light ? Brand.cream50 : Brand.forest900;
    return Row(mainAxisSize: MainAxisSize.min, children: [
      const BrandMark(size: 40),
      const SizedBox(width: 12),
      Flexible(child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
      Text('Adapter One', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: fg, letterSpacing: -0.5)),
        Text(subtitle.toUpperCase(), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11.5, letterSpacing: 1.2, color: fg.withValues(alpha: 0.7))),
      ])),
    ]);
  }
}

class Pill extends StatelessWidget {
  const Pill(this.text, {super.key, this.bg = Brand.cream200, this.fg = Brand.ink600, this.icon});
  final String text;
  final Color bg;
  final Color fg;
  final IconData? icon;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(999)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          if (icon != null) ...[Icon(icon, size: 14, color: fg), const SizedBox(width: 4)],
          Flexible(child: Text(text, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: fg, fontWeight: FontWeight.w700, fontSize: 12.5))),
        ]),
      );
}

/// Full-bleed forest background used by setup screens.
class SetupScaffold extends StatelessWidget {
  const SetupScaffold({super.key, required this.child, this.subtitle = 'One Kiosk'});
  final Widget child;
  final String subtitle;
  @override
  Widget build(BuildContext context) => Scaffold(
        body: Container(
          decoration: const BoxDecoration(
            gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Brand.forest700, Brand.forest900]),
          ),
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 460),
                child: Container(
                  padding: const EdgeInsets.fromLTRB(28, 28, 28, 24),
                  decoration: BoxDecoration(
                    color: Brand.cream50,
                    borderRadius: BorderRadius.circular(18),
                    boxShadow: const [BoxShadow(color: Color(0x55000000), blurRadius: 40, offset: Offset(0, 16))],
                  ),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
                    Align(alignment: Alignment.centerLeft, child: BrandTitle(subtitle: subtitle)),
                    const SizedBox(height: 22),
                    child,
                  ]),
                ),
              ),
            ),
          ),
        ),
      );
}

class ErrorText extends StatelessWidget {
  const ErrorText(this.text, {super.key});
  final String? text;
  @override
  Widget build(BuildContext context) => text == null
      ? const SizedBox.shrink()
      : Semantics(
          liveRegion: true,
          label: text,
          child: Container(
          margin: const EdgeInsets.only(top: 12),
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: const Color(0xFFF8DCD8), borderRadius: BorderRadius.circular(10)),
          child: Text(text!, style: const TextStyle(color: Brand.danger, fontWeight: FontWeight.w600)),
        ));
}

String describeError(Object e) {
  final code = e is Exception ? e.toString() : '';
  const map = {
    'NETWORK_TIMEOUT': 'O servidor não respondeu a tempo.',
    'NETWORK_ERROR': 'Sem conexão com o servidor.',
    'UNAUTHENTICATED': 'Código inválido, expirado ou já utilizado.',
    'VALIDATION_FAILED': 'Dados inválidos.',
    'TOO_MANY_ATTEMPTS': 'Muitas tentativas. Aguarde alguns minutos.',
    'RATE_LIMITED': 'Muitas tentativas. Aguarde um pouco.',
    'PRODUCT_UNAVAILABLE': 'Um item não está mais disponível. O cardápio foi atualizado.',
    'INSUFFICIENT_STOCK': 'Estoque insuficiente para um dos itens.',
    'PAYMENT_METHOD_UNAVAILABLE': 'Forma de pagamento indisponível neste equipamento.',
    'FORBIDDEN': 'Operação não permitida neste equipamento.',
    'COUPON_INVALID': 'Cupom não aplicável.',
    'STORE_CLOSED': 'A loja está fechada no momento.',
    'DEVICE_MAINTENANCE': 'Este equipamento está em manutenção.',
  };
  for (final entry in map.entries) {
    if (code.contains(entry.key)) return entry.value;
  }
  return 'Não foi possível concluir. Tente novamente.';
}

/// Customer-facing text for COUPON_INVALID. The API puts the reason code in `message`.
String describeCoupon(ApiException e) {
  const reasons = {
    'NOT_FOUND': 'Cupom não encontrado.',
    'NOT_STARTED': 'Este cupom ainda não está valendo.',
    'EXPIRED': 'Este cupom expirou.',
    'CHANNEL': 'Este cupom não vale neste tipo de atendimento.',
    'BRANCH': 'Este cupom não vale nesta loja.',
    'MIN_SUBTOTAL': 'O pedido ainda não atingiu o valor mínimo do cupom.',
    'EXHAUSTED': 'Este cupom já atingiu o limite de usos.',
    'ZERO_TOTAL': 'O cupom não pode cobrir o valor total do pedido.',
    'NO_DISCOUNT': 'O cupom não gera desconto para este pedido.',
  };
  if (e.code == 'COUPON_INVALID') return reasons[e.message] ?? 'Cupom não aplicável.';
  if (e.code == 'VALIDATION_FAILED') return 'Código de cupom inválido.';
  return describeError(e);
}

/// CAT-005: product photo filling its box, or the product's initial while there is none (or it cannot be decoded).
class ProductPhoto extends StatelessWidget {
  const ProductPhoto({super.key, required this.file, required this.name});
  final File? file;
  final String name;

  @override
  Widget build(BuildContext context) {
    final initial = Container(
      color: Brand.forest100,
      alignment: Alignment.center,
      child: ExcludeSemantics(
        child: Text(name.characters.first.toUpperCase(), style: const TextStyle(fontSize: 44, fontWeight: FontWeight.w800, color: Brand.forest700)),
      ),
    );
    final f = file;
    if (f == null) return initial;
    return Image.file(f, fit: BoxFit.cover, excludeFromSemantics: true, gaplessPlayback: true, errorBuilder: (_, _, _) => initial);
  }
}
