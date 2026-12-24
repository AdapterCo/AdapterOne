import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Req, StreamableFile, UseGuards } from '@nestjs/common';
import {
  BranchCreateRequest, BranchHoursRequest, BranchUpdateRequest, CompanyUpdateRequest, CatalogImportRequest, CategoryUpdateRequest, CategoryUpsert, VariantCreateRequest, VariantUpdateRequest, CouponCreateRequest, DeviceMaintenanceRequest, EnrollmentCodeCreateRequest, IncidentResolveRequest, MemberInviteRequest, MemberUpdateRequest, OperatorCreateRequest,
  AdminOrdersQuery,
  ModifierCreateRequest, ModifierGroupCreateRequest, MultibuyOfferCreateRequest, QuantityDiscountCreateRequest, PriceChangeCreateRequest, PriceSetRequest, PromotionCreateRequest, ProductCreateRequest, ProductUpdateRequest, StockAdjustRequest,
} from '@adapter/contracts';
import type { FastifyRequest } from 'fastify';
import { AuditService } from '../audit/audit.service.js';
import { AdminGuard } from '../auth/guards.js';
import { Principal, Roles, type TenantAdmin } from '../auth/principal.js';
import { CatalogImportService } from '../catalog/catalog-import.service.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { ProductImagesService } from '../catalog/product-images.service.js';
import { parse, uuidParam } from '../common/validation.js';
import { notFound } from '../common/errors.js';
import { CouponsService } from '../coupons/coupons.service.js';
import { Db } from '../db/db.js';
import { DevicesService } from '../devices/devices.service.js';
import { CompanyService } from '../company/company.service.js';
import { ShiftService } from '../devices/shift.service.js';
import { OrdersService } from '../orders/orders.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import { TeamService } from '../team/team.service.js';

/**
 * Tenant administration. Every route requires an MFA-verified, tenant-bound session.
 * Authorization is per action (role) and per object (RLS + tenant-scoped queries).
 * There is deliberately no endpoint that sets a payment or order to paid.
 */
/** "enable" | "disable" path segment; anything else is a 404 like an unknown route. */
function toggle(action: string): boolean {
  if (action === 'enable') return true;
  if (action === 'disable') return false;
  throw notFound();
}

/** Store filter of the listings. It only narrows what the company's session can already see; a malformed id is not found. */
const branchFilter = (v?: string) => (v ? uuidParam(v) : undefined);

@Controller('v1/admin')
@UseGuards(AdminGuard)
export class AdminController {
  constructor(
    private readonly db: Db,
    private readonly catalog: CatalogService,
    private readonly devices: DevicesService,
    private readonly shifts: ShiftService,
    private readonly company: CompanyService,
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
    private readonly audit: AuditService,
    private readonly coupons: CouponsService,
    private readonly imports: CatalogImportService,
    private readonly images: ProductImagesService,
    private readonly team: TeamService,
  ) {}

  // ---------- panel team (STAFF-001/004): owner only ----------
  @Get('members') @Roles('OWNER')
  listTeam(@Principal() p: TenantAdmin) { return this.team.list(p); }

  @Patch('members/:id') @Roles('OWNER')
  updateMember(@Principal() p: TenantAdmin, @Param('id') id: string, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.team.update(p, uuidParam(id), parse(MemberUpdateRequest, b), String(r.id));
  }

  @Post('member-invites') @Roles('OWNER')
  inviteMember(@Principal() p: TenantAdmin, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.team.invite(p, parse(MemberInviteRequest, b), String(r.id));
  }

  @Post('member-invites/:id/revoke') @HttpCode(200) @Roles('OWNER')
  revokeInvite(@Principal() p: TenantAdmin, @Param('id') id: string, @Req() r: FastifyRequest) {
    return this.team.revokeInvite(p, uuidParam(id), String(r.id));
  }

  // ---------- coupons (KEND-002, PRICE-005, PRICE-009) ----------
  @Get('coupons') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  listCoupons(@Principal() p: TenantAdmin, @Query('branchId') branchId?: string) { return this.coupons.list(p, branchFilter(branchId)); }

  @Post('coupons') @Roles('OWNER', 'MANAGER')
  createCoupon(@Principal() p: TenantAdmin, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.coupons.create(p, parse(CouponCreateRequest, b), String(r.id));
  }

  @Post('coupons/:id/disable') @HttpCode(200) @Roles('OWNER', 'MANAGER')
  disableCoupon(@Principal() p: TenantAdmin, @Param('id') id: string, @Req() r: FastifyRequest) {
    return this.coupons.setActive(p, uuidParam(id), false, String(r.id));
  }

  @Post('coupons/:id/enable') @HttpCode(200) @Roles('OWNER', 'MANAGER')
  enableCoupon(@Principal() p: TenantAdmin, @Param('id') id: string, @Req() r: FastifyRequest) {
    return this.coupons.setActive(p, uuidParam(id), true, String(r.id));
  }

  // ---------- registration data (MORG-001/003) ----------
  @Get('company') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  getCompany(@Principal() p: TenantAdmin) { return this.company.get(p); }

  @Patch('company') @Roles('OWNER')
  updateCompany(@Principal() p: TenantAdmin, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.company.update(p, parse(CompanyUpdateRequest, b), String(r.id));
  }

  @Patch('branches/:id') @Roles('OWNER')
  updateBranch(@Principal() p: TenantAdmin, @Param('id') id: string, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.company.updateBranch(p, uuidParam(id), parse(BranchUpdateRequest, b), String(r.id));
  }

  @Get('branches') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  branches(@Principal() p: TenantAdmin) { return this.catalog.listBranches(p); }

  @Post('branches') @Roles('OWNER')
  createBranch(@Principal() p: TenantAdmin, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.catalog.createBranch(p, parse(BranchCreateRequest, b), String(r.id));
  }

  @Put('branches/:id/hours') @Roles('OWNER', 'MANAGER')
  branchHours(@Principal() p: TenantAdmin, @Param('id') id: string, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.catalog.setBranchHours(p, uuidParam(id), parse(BranchHoursRequest, b).hours, String(r.id));
  }

  @Get('devices') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  listDevices(@Principal() p: TenantAdmin, @Query('branchId') branchId?: string) { return this.devices.list(p, branchFilter(branchId)); }

  @Get('shifts') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  listShifts(@Principal() p: TenantAdmin, @Query('branchId') branchId?: string) {
    return this.shifts.adminList(p, branchFilter(branchId));
  }

  @Post('devices/enrollment-codes') @Roles('OWNER', 'MANAGER')
  enrollmentCode(@Principal() p: TenantAdmin, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.devices.createEnrollmentCode(p, parse(EnrollmentCodeCreateRequest, b), String(r.id));
  }

  @Post('devices/:id/revoke') @HttpCode(200) @Roles('OWNER', 'MANAGER')
  revoke(@Principal() p: TenantAdmin, @Param('id') id: string, @Req() r: FastifyRequest) {
    return this.devices.revoke(p, uuidParam(id), String(r.id));
  }

  @Post('devices/:id/maintenance') @HttpCode(200) @Roles('OWNER', 'MANAGER')
  startMaintenance(@Principal() p: TenantAdmin, @Param('id') id: string, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.devices.setMaintenance(p, uuidParam(id), true, parse(DeviceMaintenanceRequest, b ?? {}), String(r.id));
  }

  @Post('devices/:id/maintenance/end') @HttpCode(200) @Roles('OWNER', 'MANAGER')
  endMaintenance(@Principal() p: TenantAdmin, @Param('id') id: string, @Req() r: FastifyRequest) {
    return this.devices.setMaintenance(p, uuidParam(id), false, {}, String(r.id));
  }

  @Get('operators') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  listOperators(@Principal() p: TenantAdmin, @Query('branchId') branchId?: string) { return this.devices.listOperators(p, branchFilter(branchId)); }

  @Post('operators/:id/disable') @HttpCode(200) @Roles('OWNER', 'MANAGER')
  disableOperator(@Principal() p: TenantAdmin, @Param('id') id: string, @Req() r: FastifyRequest) {
    return this.devices.setOperatorStatus(p, uuidParam(id), 'DISABLED', String(r.id));
  }

  @Post('operators/:id/enable') @HttpCode(200) @Roles('OWNER', 'MANAGER')
  enableOperator(@Principal() p: TenantAdmin, @Param('id') id: string, @Req() r: FastifyRequest) {
    return this.devices.setOperatorStatus(p, uuidParam(id), 'ACTIVE', String(r.id));
  }

  @Get('shifts/:id/summary') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  shiftSummary(@Principal() p: TenantAdmin, @Param('id') id: string) { return this.shifts.summary(p, uuidParam(id)); }

  @Post('shifts/:id/close') @HttpCode(200) @Roles('OWNER', 'MANAGER')
  closeShift(@Principal() p: TenantAdmin, @Param('id') id: string, @Req() r: FastifyRequest) {
    return this.shifts.adminClose(p, uuidParam(id), String(r.id));
  }

  @Post('operators') @Roles('OWNER', 'MANAGER')
  createOperator(@Principal() p: TenantAdmin, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.devices.createOperator(p, parse(OperatorCreateRequest, b), String(r.id));
  }

  @Get('categories') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  categories(@Principal() p: TenantAdmin) { return this.catalog.listCategories(p); }

  @Post('categories') @Roles('OWNER', 'MANAGER')
  createCategory(@Principal() p: TenantAdmin, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.catalog.createCategory(p, parse(CategoryUpsert, b), String(r.id));
  }

  @Patch('categories/:id') @Roles('OWNER', 'MANAGER')
  updateCategory(@Principal() p: TenantAdmin, @Param('id') id: string, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.catalog.updateCategory(p, uuidParam(id), parse(CategoryUpdateRequest, b), String(r.id));
  }

  @Post('products/:id/variants') @Roles('OWNER', 'MANAGER')
  createVariant(@Principal() p: TenantAdmin, @Param('id') id: string, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.catalog.createVariant(p, uuidParam(id), parse(VariantCreateRequest, b), String(r.id));
  }

  @Patch('variants/:id') @Roles('OWNER', 'MANAGER')
  updateVariant(@Principal() p: TenantAdmin, @Param('id') id: string, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.catalog.updateVariant(p, uuidParam(id), parse(VariantUpdateRequest, b), String(r.id));
  }

  // ---------- batch import/export (CAT-004) ----------
  @Post('catalog/import') @HttpCode(200) @Roles('OWNER', 'MANAGER')
  importCatalog(@Principal() p: TenantAdmin, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.imports.run(p, parse(CatalogImportRequest, b), String(r.id));
  }

  @Get('catalog/export') @Roles('OWNER', 'MANAGER')
  exportCatalog(@Principal() p: TenantAdmin, @Query('branchId') branchId: string, @Req() r: FastifyRequest) {
    return this.imports.export(p, uuidParam(branchId), String(r.id));
  }

  @Get('products') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  products(@Principal() p: TenantAdmin) { return this.catalog.listProducts(p); }

  @Post('products') @Roles('OWNER', 'MANAGER')
  createProduct(@Principal() p: TenantAdmin, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.catalog.createProduct(p, parse(ProductCreateRequest, b), String(r.id));
  }

  @Patch('products/:id') @Roles('OWNER', 'MANAGER')
  updateProduct(@Principal() p: TenantAdmin, @Param('id') id: string, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.catalog.updateProduct(p, uuidParam(id), parse(ProductUpdateRequest, b), String(r.id));
  }

  // ---------- product photo (CAT-005) ----------
  @Get('products/:id/image') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  async productImage(@Principal() p: TenantAdmin, @Param('id') id: string) {
    return new StreamableFile(await this.images.forAdmin(p, uuidParam(id)), { type: 'image/jpeg' });
  }

  @Put('products/:id/image') @Roles('OWNER', 'MANAGER')
  setProductImage(@Principal() p: TenantAdmin, @Param('id') id: string, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.images.set(p, uuidParam(id), b, String(r.id));
  }

  @Delete('products/:id/image') @Roles('OWNER', 'MANAGER')
  removeProductImage(@Principal() p: TenantAdmin, @Param('id') id: string, @Req() r: FastifyRequest) {
    return this.images.remove(p, uuidParam(id), String(r.id));
  }

  // ---------- promotions (PRICE-002) ----------
  @Get('promotions') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  listPromotions(@Principal() p: TenantAdmin, @Query('branchId') branchId?: string) { return this.catalog.listPromotions(p, branchFilter(branchId)); }

  @Post('promotions') @Roles('OWNER', 'MANAGER')
  createPromotion(@Principal() p: TenantAdmin, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.catalog.createPromotion(p, parse(PromotionCreateRequest, b), String(r.id));
  }

  @Post('promotions/:id/cancel') @HttpCode(200) @Roles('OWNER', 'MANAGER')
  cancelPromotion(@Principal() p: TenantAdmin, @Param('id') id: string, @Req() r: FastifyRequest) {
    return this.catalog.cancelPromotion(p, uuidParam(id), String(r.id));
  }

  // ---------- modifiers (KSEL-004) ----------
  @Get('products/:id/modifiers') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  listModifiers(@Principal() p: TenantAdmin, @Param('id') id: string) { return this.catalog.listModifiers(p, uuidParam(id)); }

  @Get('products/:id/quantity-discounts') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  listQuantityDiscounts(@Principal() p: TenantAdmin, @Param('id') id: string) {
    return this.catalog.listQuantityDiscounts(p, uuidParam(id));
  }

  @Post('quantity-discounts') @Roles('OWNER', 'MANAGER')
  createQuantityDiscount(@Principal() p: TenantAdmin, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.catalog.createQuantityDiscount(p, parse(QuantityDiscountCreateRequest, b), String(r.id));
  }

  @Get('products/:id/multibuy-offers') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  listMultibuyOffers(@Principal() p: TenantAdmin, @Param('id') id: string) {
    return this.catalog.listMultibuyOffers(p, uuidParam(id));
  }

  @Post('multibuy-offers') @Roles('OWNER', 'MANAGER')
  createMultibuyOffer(@Principal() p: TenantAdmin, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.catalog.createMultibuyOffer(p, parse(MultibuyOfferCreateRequest, b), String(r.id));
  }

  @Post('multibuy-offers/:id/disable') @HttpCode(200) @Roles('OWNER', 'MANAGER')
  disableMultibuyOffer(@Principal() p: TenantAdmin, @Param('id') id: string, @Req() r: FastifyRequest) {
    return this.catalog.disableMultibuyOffer(p, uuidParam(id), String(r.id));
  }

  @Post('quantity-discounts/:id/disable') @HttpCode(200) @Roles('OWNER', 'MANAGER')
  disableQuantityDiscount(@Principal() p: TenantAdmin, @Param('id') id: string, @Req() r: FastifyRequest) {
    return this.catalog.disableQuantityDiscount(p, uuidParam(id), String(r.id));
  }

  @Post('modifier-groups') @Roles('OWNER', 'MANAGER')
  createModifierGroup(@Principal() p: TenantAdmin, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.catalog.createModifierGroup(p, parse(ModifierGroupCreateRequest, b), String(r.id));
  }

  @Post('modifier-groups/:id/:action') @HttpCode(200) @Roles('OWNER', 'MANAGER')
  setModifierGroup(@Principal() p: TenantAdmin, @Param('id') id: string, @Param('action') action: string, @Req() r: FastifyRequest) {
    return this.catalog.setModifierActive(p, 'group', uuidParam(id), toggle(action), String(r.id));
  }

  @Post('modifiers') @Roles('OWNER', 'MANAGER')
  createModifier(@Principal() p: TenantAdmin, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.catalog.createModifier(p, parse(ModifierCreateRequest, b), String(r.id));
  }

  @Post('modifiers/:id/:action') @HttpCode(200) @Roles('OWNER', 'MANAGER')
  setModifier(@Principal() p: TenantAdmin, @Param('id') id: string, @Param('action') action: string, @Req() r: FastifyRequest) {
    return this.catalog.setModifierActive(p, 'option', uuidParam(id), toggle(action), String(r.id));
  }

  // ---------- scheduled price changes (PRICE-002) ----------
  @Get('price-changes') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  listPriceChanges(@Principal() p: TenantAdmin, @Query('branchId') branchId?: string) { return this.catalog.listPriceChanges(p, branchFilter(branchId)); }

  @Post('price-changes') @Roles('OWNER', 'MANAGER')
  createPriceChange(@Principal() p: TenantAdmin, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.catalog.createPriceChange(p, parse(PriceChangeCreateRequest, b), String(r.id));
  }

  @Post('price-changes/:id/cancel') @HttpCode(200) @Roles('OWNER', 'MANAGER')
  cancelPriceChange(@Principal() p: TenantAdmin, @Param('id') id: string, @Req() r: FastifyRequest) {
    return this.catalog.cancelPriceChange(p, uuidParam(id), String(r.id));
  }

  @Put('prices') @Roles('OWNER', 'MANAGER')
  setPrice(@Principal() p: TenantAdmin, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.catalog.setPrice(p, parse(PriceSetRequest, b), String(r.id));
  }

  @Post('stock/adjustments') @Roles('OWNER', 'MANAGER')
  adjustStock(@Principal() p: TenantAdmin, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.catalog.adjustStock(p, parse(StockAdjustRequest, b), String(r.id));
  }

  @Get('orders') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  listOrders(@Principal() p: TenantAdmin, @Query() q: unknown) { return this.orders.adminList(p, parse(AdminOrdersQuery, q)); }

  @Get('orders/:id') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  getOrder(@Principal() p: TenantAdmin, @Param('id') id: string) { return this.orders.adminGet(p, uuidParam(id)); }

  @Post('payments/:id/query') @HttpCode(200) @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  queryPayment(@Principal() p: TenantAdmin, @Param('id') id: string, @Req() r: FastifyRequest) {
    return this.payments.query(p, uuidParam(id), String(r.id));
  }

  @Get('incidents') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  incidents(@Principal() p: TenantAdmin, @Query('branchId') branchId?: string) { return this.payments.incidents(p, branchFilter(branchId)); }

  @Post('incidents/:id/resolve') @HttpCode(200) @Roles('OWNER', 'MANAGER')
  resolveIncident(@Principal() p: TenantAdmin, @Param('id') id: string, @Body() b: unknown, @Req() r: FastifyRequest) {
    return this.payments.resolveIncident(p, uuidParam(id), parse(IncidentResolveRequest, b).note, String(r.id));
  }

  @Get('overview') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  overview(@Principal() p: TenantAdmin, @Query('branchId') branchId?: string) { return this.orders.overview(p, branchFilter(branchId)); }

  @Get('audit') @Roles('OWNER', 'MANAGER', 'SUPERVISOR')
  auditTrail(@Principal() p: TenantAdmin) {
    return this.db.tx({ tenantId: p.tenantId }, c => this.audit.list(c, 200));
  }
}
