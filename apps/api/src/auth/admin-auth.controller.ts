import { Body, Controller, Get, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import {
  AdminLoginRequest, AdminMfaRotationConfirmRequest, AdminMfaRotationStartRequest, AdminMfaVerifyRequest,
  AdminPasswordChangeRequest, SelectTenantRequest,
} from '@adapter/contracts';
import type { FastifyRequest } from 'fastify';
import { parse } from '../common/validation.js';
import { AdminAuthService } from './admin-auth.service.js';
import { AdminGuard } from './guards.js';
import { AllowPendingPasswordChange, Principal, type AdminPrincipal } from './principal.js';

@Controller('v1/admin/auth')
export class AdminAuthController {
  constructor(private readonly auth: AdminAuthService) {}

  @Post('login') @HttpCode(200)
  login(@Body() body: unknown, @Req() req: FastifyRequest) {
    const b = parse(AdminLoginRequest, body);
    return this.auth.login(b.email, b.password, req.ip);
  }

  @Post('mfa') @HttpCode(200)
  mfa(@Body() body: unknown, @Req() req: FastifyRequest) {
    const b = parse(AdminMfaVerifyRequest, body);
    return this.auth.verifyMfa(b.challengeToken, b.code, req.ip);
  }

  @Post('tenant') @HttpCode(200) @UseGuards(AdminGuard) @AllowPendingPasswordChange()
  tenant(@Principal() p: AdminPrincipal, @Body() body: unknown) {
    return this.auth.selectTenant(p, parse(SelectTenantRequest, body).tenantId);
  }

  @Get('session') @UseGuards(AdminGuard) @AllowPendingPasswordChange()
  session(@Principal() p: AdminPrincipal) { return this.auth.session(p); }

  @Post('logout') @HttpCode(200) @UseGuards(AdminGuard) @AllowPendingPasswordChange()
  async logout(@Principal() p: AdminPrincipal) { await this.auth.logout(p); return { ok: true }; }

  @Post('password') @HttpCode(200) @UseGuards(AdminGuard) @AllowPendingPasswordChange()
  async password(@Principal() p: AdminPrincipal, @Body() body: unknown) {
    const b = parse(AdminPasswordChangeRequest, body);
    await this.auth.changePassword(p, b.currentPassword, b.newPassword);
    return { ok: true };
  }

  @Post('mfa/rotation') @HttpCode(200) @UseGuards(AdminGuard)
  mfaRotation(@Principal() p: AdminPrincipal, @Body() body: unknown) {
    const b = parse(AdminMfaRotationStartRequest, body);
    return this.auth.startMfaRotation(p, b.currentPassword, b.code);
  }

  @Post('mfa/rotation/confirm') @HttpCode(200) @UseGuards(AdminGuard)
  async mfaRotationConfirm(@Principal() p: AdminPrincipal, @Body() body: unknown) {
    await this.auth.confirmMfaRotation(p, parse(AdminMfaRotationConfirmRequest, body).code);
    return { ok: true };
  }
}
