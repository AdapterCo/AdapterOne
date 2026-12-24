import { Body, Controller, Get, Headers, HttpCode, Param, Post, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { DeviceEnrollRequest, DeviceHeartbeatRequest, DeviceTokenRequest, OperatorSignInRequest } from '@adapter/contracts';
import type { FastifyRequest } from 'fastify';
import { DeviceGuard } from '../auth/guards.js';
import { Principal, type DevicePrincipal } from '../auth/principal.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { ProductImagesService } from '../catalog/product-images.service.js';
import { parse } from '../common/validation.js';
import { DevicesService } from './devices.service.js';
import { ShiftService } from './shift.service.js';

@Controller('v1')
export class DevicesController {
  constructor(private readonly devices: DevicesService, private readonly catalog: CatalogService, private readonly shifts: ShiftService,
    private readonly images: ProductImagesService) {}

  @Post('devices/enroll')
  enroll(@Body() body: unknown, @Req() req: FastifyRequest) {
    return this.devices.enroll(parse(DeviceEnrollRequest, body), req.ip, String(req.id));
  }

  @Post('devices/token') @HttpCode(200)
  token(@Body() body: unknown, @Req() req: FastifyRequest) {
    const b = parse(DeviceTokenRequest, body);
    return this.devices.token(b.deviceId, b.deviceSecret, req.ip);
  }

  @Get('device/config') @UseGuards(DeviceGuard)
  config(@Principal() p: DevicePrincipal) { return this.devices.config(p); }

  @Post('device/heartbeat') @HttpCode(200) @UseGuards(DeviceGuard)
  heartbeat(@Principal() p: DevicePrincipal, @Body() body: unknown) {
    return this.devices.heartbeat(p, parse(DeviceHeartbeatRequest, body));
  }

  @Get('device/shift') @UseGuards(DeviceGuard)
  currentShift(@Principal() p: DevicePrincipal, @Headers('x-operator-token') op: unknown) { return this.shifts.current(p, op); }

  @Post('device/shift/open') @UseGuards(DeviceGuard)
  openShift(@Principal() p: DevicePrincipal, @Headers('x-operator-token') op: unknown, @Req() req: FastifyRequest) { return this.shifts.open(p, op, String(req.id)); }

  @Post('device/shift/close') @HttpCode(200) @UseGuards(DeviceGuard)
  closeShift(@Principal() p: DevicePrincipal, @Headers('x-operator-token') op: unknown, @Req() req: FastifyRequest) { return this.shifts.close(p, op, String(req.id)); }

  @Post('device/operator-sessions') @UseGuards(DeviceGuard)
  operatorSignIn(@Principal() p: DevicePrincipal, @Body() body: unknown, @Req() req: FastifyRequest) {
    return this.devices.operatorSignIn(p, parse(OperatorSignInRequest, body).accessCode, String(req.id));
  }

  @Post('device/operator-sessions/end') @HttpCode(200) @UseGuards(DeviceGuard)
  operatorSignOut(@Principal() p: DevicePrincipal) { return this.devices.operatorSignOut(p); }

  @Get('catalog') @UseGuards(DeviceGuard)
  snapshot(@Principal() p: DevicePrincipal) { return this.catalog.snapshot(p); }

  @Get('device/product-images/:sha256') @UseGuards(DeviceGuard)
  async productImage(@Principal() p: DevicePrincipal, @Param('sha256') sha256: string) {
    return new StreamableFile(await this.images.forDevice(p, sha256), { type: 'image/jpeg' });
  }
}
