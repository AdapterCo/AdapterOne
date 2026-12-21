import { Body, Controller, Get, Headers, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import { OrderCreateRequest, PaymentIntentRequest, QuoteRequest } from '@adapter/contracts';
import type { FastifyRequest } from 'fastify';
import { DeviceGuard } from '../auth/guards.js';
import { Principal, type DevicePrincipal } from '../auth/principal.js';
import { idempotencyKey, parse, uuidParam } from '../common/validation.js';
import { PaymentsService } from '../payments/payments.service.js';
import { OrdersService } from './orders.service.js';

@Controller('v1/orders')
@UseGuards(DeviceGuard)
export class OrdersController {
  constructor(private readonly orders: OrdersService, private readonly payments: PaymentsService) {}

  @Post('quote') @HttpCode(200)
  quote(@Principal() p: DevicePrincipal, @Body() body: unknown, @Headers('x-operator-token') op: unknown) {
    return this.orders.quote(p, parse(QuoteRequest, body), op);
  }

  @Get()
  list(@Principal() p: DevicePrincipal, @Headers('x-operator-token') op: unknown) {
    return this.orders.listForDevice(p, op);
  }

  @Post()
  create(@Principal() p: DevicePrincipal, @Body() body: unknown, @Req() req: FastifyRequest) {
    return this.orders.create(p, parse(OrderCreateRequest, body), idempotencyKey(req.headers), req.headers['x-operator-token'], String(req.id));
  }

  @Get(':id')
  get(@Principal() p: DevicePrincipal, @Param('id') id: string, @Headers('x-operator-token') op: unknown) {
    return this.orders.get(p, uuidParam(id), op);
  }

  @Post(':id/cancel') @HttpCode(200)
  cancel(@Principal() p: DevicePrincipal, @Param('id') id: string, @Req() req: FastifyRequest) {
    return this.orders.cancel(p, uuidParam(id), req.headers['x-operator-token'], String(req.id));
  }

  @Post(':id/acknowledge') @HttpCode(200)
  acknowledge(@Principal() p: DevicePrincipal, @Param('id') id: string, @Req() req: FastifyRequest) {
    return this.orders.acknowledge(p, uuidParam(id), req.headers['x-operator-token'], String(req.id));
  }

  @Post(':id/payment-intents')
  pay(@Principal() p: DevicePrincipal, @Param('id') id: string, @Body() body: unknown, @Req() req: FastifyRequest) {
    return this.payments.startIntent(p, uuidParam(id), parse(PaymentIntentRequest, body), idempotencyKey(req.headers), req.headers['x-operator-token'], String(req.id));
  }
}
