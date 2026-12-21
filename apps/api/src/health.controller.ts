import { Controller, Get, Inject } from '@nestjs/common';
import { API_VERSION } from '@adapter/contracts';
import type { PaymentProvider } from '@adapter/payment-adapters';
import { PinPadPending, PrinterPending, ScannerPending } from '@adapter/peripheral-adapters';
import { PAYMENT_PROVIDER } from './common/tokens.js';
import { Db } from './db/db.js';

@Controller('health')
export class HealthController {
  constructor(private readonly db: Db, @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider) {}

  @Get()
  async health() {
    await this.db.pool.query('SELECT 1');
    const caps = this.provider.capabilities();
    const peripherals = await Promise.all([new PinPadPending(), new PrinterPending(), new ScannerPending()].map(async (adapter) => ({
      ...adapter.capabilities(),
      health: await adapter.checkHealth(),
    })));
    return { status: 'ok', version: API_VERSION, paymentProvider: caps.providerId, simulation: caps.simulated, peripherals };
  }
}
