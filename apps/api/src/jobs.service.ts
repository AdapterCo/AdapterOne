import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import type { Config } from './config.js';
import { CONFIG } from './common/tokens.js';
import { OrdersService } from './orders/orders.service.js';
import { PaymentsService } from './payments/payments.service.js';

/** Periodic recovery: stale PENDING payments are queried, stale reservations released. Single-instance MVP. */
@Injectable()
export class JobsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Jobs');
  private timer?: NodeJS.Timeout;
  private running = false;
  constructor(private readonly payments: PaymentsService, private readonly orders: OrdersService, @Inject(CONFIG) private readonly cfg: Config) {}

  onApplicationBootstrap() {
    if (!this.cfg.jobs) return;
    this.timer = setInterval(() => void this.tick(), 30_000);
    this.timer.unref();
    void this.tick();
  }
  onApplicationShutdown() { if (this.timer) clearInterval(this.timer); }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const p = await this.payments.recoverStale();
      const o = await this.orders.expireStale();
      if (p || o) this.log.log(`recovered payments=${p} expiredOrders=${o}`);
    } catch (e) {
      this.log.error(`job failed: ${(e as Error).name}`);
    } finally {
      this.running = false;
    }
  }
}
