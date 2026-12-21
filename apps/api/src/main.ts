import { createApp } from './app.factory.js';
import { loadConfig } from './config.js';

const cfg = loadConfig();
if (!cfg.production && cfg.host !== '127.0.0.1' && cfg.host !== '::1' && process.env.ADAPTER_ALLOW_LAN !== 'true') {
  // Development servers stay on loopback unless explicitly allowed (e.g. Android device on the LAN).
  throw new Error('Refusing to listen on a non-loopback address in development. Set ADAPTER_ALLOW_LAN=true deliberately.');
}
let started;
try {
  started = await createApp(cfg);
} catch (e) {
  // Never dump driver errors (they may include connection details); code + message class only.
  const err = e as { code?: string; message?: string };
  console.error(`API startup failed: ${err.code ?? (err.message?.startsWith('DATABASE_ROLE') ? err.message : 'see code')}`);
  process.exit(1);
}
const { app } = started;
await app.listen(cfg.port, cfg.host);
console.log(`Adapter API ${cfg.env} listening on http://${cfg.host}:${cfg.port} (payment provider: ${cfg.paymentProvider})`);
