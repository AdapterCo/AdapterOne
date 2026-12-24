import { Module, type DynamicModule } from '@nestjs/common';
import type { PaymentProvider } from '@adapter/payment-adapters';
import { AdminController } from './admin/admin.controller.js';
import { AuditService } from './audit/audit.service.js';
import { AdminAuthController } from './auth/admin-auth.controller.js';
import { AdminAuthService } from './auth/admin-auth.service.js';
import { AdminGuard, DeviceGuard } from './auth/guards.js';
import { TeamService } from './team/team.service.js';
import { CatalogSigner } from './catalog/catalog-signer.js';
import { CatalogImportService } from './catalog/catalog-import.service.js';
import { ProductImagesService } from './catalog/product-images.service.js';
import { CatalogService } from './catalog/catalog.service.js';
import { CouponsService } from './coupons/coupons.service.js';
import { RateLimiter } from './common/rate-limit.js';
import { CONFIG, PAYMENT_PROVIDER } from './common/tokens.js';
import type { Config } from './config.js';
import { Db } from './db/db.js';
import { DevicesController } from './devices/devices.controller.js';
import { DevicesService } from './devices/devices.service.js';
import { ShiftService } from './devices/shift.service.js';
import { CompanyService } from './company/company.service.js';
import { HealthController } from './health.controller.js';
import { JobsService } from './jobs.service.js';
import { SuspendedSalesService } from './orders/suspended-sales.service.js';
import { OperatorSalesController, OrdersController, SuspendedSalesController } from './orders/orders.controller.js';
import { OrdersService } from './orders/orders.service.js';
import { PaymentsService } from './payments/payments.service.js';

@Module({})
export class AppModule {
  static register(cfg: Config, db: Db, provider: PaymentProvider): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, AdminAuthController, AdminController, DevicesController, OrdersController, SuspendedSalesController, OperatorSalesController],
      providers: [
        { provide: CONFIG, useValue: cfg },
        { provide: Db, useValue: db },
        { provide: PAYMENT_PROVIDER, useValue: provider },
        RateLimiter, AuditService, CatalogSigner, AdminAuthService, TeamService, AdminGuard, DeviceGuard,
        DevicesService, ShiftService, CompanyService, CatalogService, CatalogImportService, ProductImagesService, CouponsService, OrdersService, SuspendedSalesService, PaymentsService, JobsService,
      ],
    };
  }
}
