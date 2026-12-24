/**
 * Generates packages/contracts/openapi/openapi.json and json-schema/*.json
 * from the zod contracts. Output is deterministic and committed so that
 * clients that cannot import TypeScript (Flutter) can consume it.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import * as C from '../src/index.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const schemas: Record<string, z.ZodType> = {
  ApiError: C.ApiError, AdminLoginRequest: C.AdminLoginRequest, AdminLoginResponse: C.AdminLoginResponse,
  AdminMfaVerifyRequest: C.AdminMfaVerifyRequest, AdminSession: C.AdminSession, SelectTenantRequest: C.SelectTenantRequest,
  AdminPasswordChangeRequest: C.AdminPasswordChangeRequest, AdminMfaRotationStartRequest: C.AdminMfaRotationStartRequest,
  AdminMfaRotationStart: C.AdminMfaRotationStart, AdminMfaRotationConfirmRequest: C.AdminMfaRotationConfirmRequest,
  MemberInviteRequest: C.MemberInviteRequest, MemberInviteCreated: C.MemberInviteCreated, MemberUpdateRequest: C.MemberUpdateRequest, Team: C.Team,
  InviteStartRequest: C.InviteStartRequest, InviteStart: C.InviteStart, InviteAcceptRequest: C.InviteAcceptRequest,
  BranchCreateRequest: C.BranchCreateRequest, Branch: C.Branch,
  EnrollmentCodeCreateRequest: C.EnrollmentCodeCreateRequest, EnrollmentCodeResponse: C.EnrollmentCodeResponse,
  DeviceEnrollRequest: C.DeviceEnrollRequest, DeviceEnrollResponse: C.DeviceEnrollResponse,
  DeviceTokenRequest: C.DeviceTokenRequest, DeviceToken: C.DeviceToken, DeviceConfig: C.DeviceConfig, Device: C.Device,
  DeviceHeartbeatRequest: C.DeviceHeartbeatRequest, OperatorCreateRequest: C.OperatorCreateRequest,
  OperatorSignInRequest: C.OperatorSignInRequest, OperatorSession: C.OperatorSession,
  CategoryUpdateRequest: C.CategoryUpdateRequest, VariantCreateRequest: C.VariantCreateRequest, VariantUpdateRequest: C.VariantUpdateRequest,
  CategoryUpsert: C.CategoryUpsert, ProductCreateRequest: C.ProductCreateRequest, CatalogImportRequest: C.CatalogImportRequest, CatalogImportReport: C.CatalogImportReport, ProductUpdateRequest: C.ProductUpdateRequest,
  PriceSetRequest: C.PriceSetRequest, StockAdjustRequest: C.StockAdjustRequest, CatalogPayload: C.CatalogPayload,
  CompanyUpdateRequest: C.CompanyUpdateRequest, BranchUpdateRequest: C.BranchUpdateRequest, IncidentResolveRequest: C.IncidentResolveRequest,
  BranchHoursRequest: C.BranchHoursRequest, StoreState: C.StoreState,
  DeviceMaintenanceRequest: C.DeviceMaintenanceRequest, DeviceHeartbeatResponse: C.DeviceHeartbeatResponse,
  AdminOrders: C.AdminOrders, AdminOrderDetail: C.AdminOrderDetail,
  OperatorSale: C.OperatorSale, OperatorSales: C.OperatorSales,
  SuspendSaleRequest: C.SuspendSaleRequest, SuspendedSale: C.SuspendedSale, ResumedSale: C.ResumedSale,
  ProductImage: C.ProductImage, Allergen: C.Allergen, Nutrition: C.Nutrition, AvailabilityWindow: C.AvailabilityWindow,
  PromotionCreateRequest: C.PromotionCreateRequest, PriceChangeCreateRequest: C.PriceChangeCreateRequest, CatalogModifierGroup: C.CatalogModifierGroup, ModifierGroupCreateRequest: C.ModifierGroupCreateRequest, ModifierCreateRequest: C.ModifierCreateRequest, QuantityDiscountCreateRequest: C.QuantityDiscountCreateRequest, CatalogQuantityDiscount: C.CatalogQuantityDiscount, CatalogPromotion: C.CatalogPromotion,
  SignedCatalog: C.SignedCatalog, QuoteRequest: C.QuoteRequest, Quote: C.Quote, OrderCreateRequest: C.OrderCreateRequest,
  Order: C.Order, Payment: C.Payment, PaymentIntentRequest: C.PaymentIntentRequest, AuditEvent: C.AuditEvent,
  Shift: C.Shift, Operator: C.Operator, ShiftSummary: C.ShiftSummary,
  Coupon: C.Coupon, CouponCreateRequest: C.CouponCreateRequest, AppliedCoupon: C.AppliedCoupon,
};

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (name: string) => ({ content: { 'application/json': { schema: ref(name) } } });
const errors = {
  '400': { description: 'Validation failed', ...json('ApiError') },
  '401': { description: 'Unauthenticated', ...json('ApiError') },
  '403': { description: 'Forbidden', ...json('ApiError') },
  '404': { description: 'Not found (also returned for objects of another tenant)', ...json('ApiError') },
  '409': { description: 'State or idempotency conflict', ...json('ApiError') },
  '429': { description: 'Rate limited', ...json('ApiError') },
};
const idem = { name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string', pattern: '^[A-Za-z0-9_-]{16,128}$' } };
const operatorHeader = { name: 'X-Operator-Token', in: 'header', required: false, schema: { type: 'string' }, description: 'Required for PDV devices.' };
type Op = { summary: string; security: string; body?: string; ok: string | null; status?: string; params?: object[] };
const op = (o: Op) => ({
  summary: o.summary,
  security: o.security === 'none' ? [] : [{ [o.security]: [] }],
  ...(o.params ? { parameters: o.params } : {}),
  ...(o.body ? { requestBody: { required: true, ...json(o.body) } } : {}),
  responses: { [o.status ?? '200']: o.ok ? { description: 'OK', ...json(o.ok) } : { description: 'OK' }, ...errors },
});
const idParam = (name = 'id') => ({ name, in: 'path', required: true, schema: { type: 'string', format: 'uuid' } });
const branchQuery = { name: 'branchId', in: 'query', required: false, schema: { type: 'string', format: 'uuid' }, description: 'Only this store.' };
const jpeg = { 'image/jpeg': { schema: { type: 'string', format: 'binary' } } };
const jpegOk = { responses: { '200': { description: 'OK', content: jpeg }, ...errors } };

const paths = {
  '/v1/admin/auth/login': { post: op({ summary: 'Password step of admin login (MFA always required next)', security: 'none', body: 'AdminLoginRequest', ok: 'AdminLoginResponse' }) },
  '/v1/admin/auth/mfa': { post: op({ summary: 'Verify TOTP and obtain session', security: 'none', body: 'AdminMfaVerifyRequest', ok: 'AdminSession' }) },
  '/v1/admin/auth/tenant': { post: op({ summary: 'Bind session to a tenant the user is a member of', security: 'admin', body: 'SelectTenantRequest', ok: 'AdminSession' }) },
  '/v1/admin/auth/session': { get: op({ summary: 'Current admin session', security: 'admin', ok: 'AdminSession' }) },
  '/v1/admin/auth/logout': { post: op({ summary: 'Revoke session', security: 'admin', ok: null }) },
  '/v1/admin/auth/password': { post: op({ summary: 'Change own password; revokes the other sessions', security: 'admin', body: 'AdminPasswordChangeRequest', ok: null }) },
  '/v1/admin/auth/mfa/rotation': { post: op({ summary: 'Start MFA rotation: new secret, pending until confirmed', security: 'admin', body: 'AdminMfaRotationStartRequest', ok: 'AdminMfaRotationStart' }) },
  '/v1/admin/auth/mfa/rotation/confirm': { post: op({ summary: 'Confirm the new MFA secret; revokes the other sessions', security: 'admin', body: 'AdminMfaRotationConfirmRequest', ok: null }) },
  '/v1/admin/auth/invite/start': { post: op({ summary: 'Open a team invite: company, role and a new MFA secret', security: 'none', body: 'InviteStartRequest', ok: 'InviteStart' }) },
  '/v1/admin/auth/invite/accept': { post: op({ summary: 'Create the account from the invite (own password and MFA code)', security: 'none', body: 'InviteAcceptRequest', ok: null }) },
  '/v1/admin/members': { get: op({ summary: 'Panel team and open invites (OWNER)', security: 'admin', ok: 'Team' }) },
  '/v1/admin/members/{id}': { patch: op({ summary: 'Change role or access of a manager/supervisor (OWNER); blocking revokes the sessions', security: 'admin', body: 'MemberUpdateRequest', ok: null, params: [idParam()] }) },
  '/v1/admin/member-invites': { post: op({ summary: 'Invite a manager or supervisor (OWNER); replaces an open invite for the same e-mail', security: 'admin', body: 'MemberInviteRequest', ok: 'MemberInviteCreated', status: '201' }) },
  '/v1/admin/member-invites/{id}/revoke': { post: op({ summary: 'Cancel an open invite (OWNER)', security: 'admin', ok: null, params: [idParam()] }) },
  '/v1/admin/branches': { get: op({ summary: 'List branches', security: 'admin', ok: 'Branch' }), post: op({ summary: 'Create branch', security: 'admin', body: 'BranchCreateRequest', ok: 'Branch', status: '201' }) },
  '/v1/admin/company': {
    get: op({ summary: 'Registration data of the company and of its stores', security: 'admin', ok: null }),
    patch: op({ summary: 'Change the display name or replace the registration data of the company (OWNER)', security: 'admin', body: 'CompanyUpdateRequest', ok: null }),
  },
  '/v1/admin/branches/{id}': { patch: op({ summary: 'Rename a store or replace its registration data (OWNER)', security: 'admin', body: 'BranchUpdateRequest', ok: null, params: [idParam()] }) },
  '/v1/admin/branches/{id}/hours': { put: op({ summary: 'Replace the opening hours (OWNER/MANAGER); outside them kiosks start no sale', security: 'admin', body: 'BranchHoursRequest', ok: 'Branch', params: [idParam()] }) },
  '/v1/admin/devices': { get: op({ summary: 'List devices', security: 'admin', ok: 'Device', params: [branchQuery] }) },
  '/v1/admin/shifts': { get: op({ summary: 'List POS shifts for operational audit', security: 'admin', ok: 'Shift', params: [branchQuery] }) },
  '/v1/admin/devices/enrollment-codes': { post: op({ summary: 'Create one-time enrollment code (OWNER/MANAGER)', security: 'admin', body: 'EnrollmentCodeCreateRequest', ok: 'EnrollmentCodeResponse', status: '201' }) },
  '/v1/admin/devices/{id}/revoke': { post: op({ summary: 'Revoke device credentials immediately', security: 'admin', ok: 'Device', params: [idParam()] }) },
  '/v1/admin/devices/{id}/maintenance': { post: op({ summary: 'Block new sales on the device (OWNER/MANAGER); an order already created runs to its end', security: 'admin', body: 'DeviceMaintenanceRequest', ok: 'Device', params: [idParam()] }) },
  '/v1/admin/devices/{id}/maintenance/end': { post: op({ summary: 'Allow sales on the device again (OWNER/MANAGER)', security: 'admin', ok: 'Device', params: [idParam()] }) },
  '/v1/admin/operators': { get: op({ summary: 'List PDV operators (never returns access codes)', security: 'admin', ok: 'Operator', params: [branchQuery] }), post: op({ summary: 'Create PDV operator', security: 'admin', body: 'OperatorCreateRequest', ok: null, status: '201' }) },
  '/v1/admin/coupons': { get: op({ summary: 'List coupons', security: 'admin', ok: 'Coupon', params: [branchQuery] }), post: op({ summary: 'Create coupon (OWNER/MANAGER); discount is always computed by the API', security: 'admin', body: 'CouponCreateRequest', ok: 'Coupon', status: '201' }) },
  '/v1/admin/coupons/{id}/disable': { post: op({ summary: 'Disable coupon: no new uses; existing orders keep their snapshot', security: 'admin', ok: 'Coupon', params: [idParam()] }) },
  '/v1/admin/coupons/{id}/enable': { post: op({ summary: 'Enable coupon', security: 'admin', ok: 'Coupon', params: [idParam()] }) },
  '/v1/admin/operators/{id}/disable': { post: op({ summary: 'Block operator and revoke live sessions (OWNER/MANAGER)', security: 'admin', ok: null, params: [idParam()] }) },
  '/v1/admin/operators/{id}/enable': { post: op({ summary: 'Unblock operator (OWNER/MANAGER)', security: 'admin', ok: null, params: [idParam()] }) },
  '/v1/admin/shifts/{id}/summary': { get: op({ summary: 'Shift sales summary: confirmed totals per method, uncertain orders separate', security: 'admin', ok: 'ShiftSummary', params: [idParam()] }) },
  '/v1/admin/shifts/{id}/close': { post: op({ summary: 'Administrative shift close; refused while a payment is uncertain', security: 'admin', ok: 'Shift', params: [idParam()] }) },
  '/v1/admin/categories': { get: op({ summary: 'List categories', security: 'admin', ok: null }), post: op({ summary: 'Create category', security: 'admin', body: 'CategoryUpsert', ok: null, status: '201' }) },
  '/v1/admin/categories/{id}': { patch: op({ summary: 'Rename, reorder, activate or deactivate a category', security: 'admin', body: 'CategoryUpdateRequest', ok: null, params: [idParam()] }) },
  '/v1/admin/products/{id}/variants': { post: op({ summary: 'Add a variant (size, flavour, colour)', security: 'admin', body: 'VariantCreateRequest', ok: null, status: '201', params: [idParam()] }) },
  '/v1/admin/variants/{id}': { patch: op({ summary: 'Change the name or barcode of a variant, activate or deactivate it', security: 'admin', body: 'VariantUpdateRequest', ok: null, params: [idParam()] }) },
  '/v1/admin/catalog/import': { post: op({ summary: 'Validate (dryRun) or import catalog items from CSV, all or nothing', security: 'admin', body: 'CatalogImportRequest', ok: 'CatalogImportReport' }) },
  '/v1/admin/catalog/export': { get: op({ summary: 'Export catalog items as CSV for one branch (?branchId=)', security: 'admin', ok: null }) },
  '/v1/admin/products': { get: op({ summary: 'List products with variants, prices and stock', security: 'admin', ok: null }), post: op({ summary: 'Create product with variants', security: 'admin', body: 'ProductCreateRequest', ok: null, status: '201' }) },
  '/v1/admin/products/{id}': { patch: op({ summary: 'Update product (optimistic version)', security: 'admin', body: 'ProductUpdateRequest', ok: null, params: [idParam()] }) },
  '/v1/admin/products/{id}/image': {
    get: { ...op({ summary: 'Product photo', security: 'admin', ok: null, params: [idParam()] }), ...jpegOk },
    put: { ...op({ summary: 'Set or replace the product photo (OWNER/MANAGER); metadata is removed', security: 'admin', ok: 'ProductImage', params: [idParam()] }), requestBody: { required: true, content: jpeg } },
    delete: op({ summary: 'Remove the product photo (OWNER/MANAGER)', security: 'admin', ok: null, params: [idParam()] }),
  },
  '/v1/admin/promotions': { get: op({ summary: 'List promotions not ended more than 30 days ago', security: 'admin', ok: null, params: [branchQuery] }), post: op({ summary: 'Create promotional price (OWNER/MANAGER); never above the regular price, no overlap', security: 'admin', body: 'PromotionCreateRequest', ok: null, status: '201' }) },
  '/v1/admin/products/{id}/modifiers': { get: op({ summary: 'Modifier groups and options of a product, inactive included', security: 'admin', ok: null, params: [idParam()] }) },
  '/v1/admin/modifier-groups': { post: op({ summary: 'Create a modifier group for a product (OWNER/MANAGER)', security: 'admin', body: 'ModifierGroupCreateRequest', ok: null, status: '201' }) },
  '/v1/admin/modifier-groups/{id}/{action}': { post: op({ summary: 'Enable or disable a modifier group (action = enable | disable)', security: 'admin', ok: null, params: [idParam(), { name: 'action', in: 'path', required: true, schema: { type: 'string', enum: ['enable', 'disable'] } }] }) },
  '/v1/admin/modifiers': { post: op({ summary: 'Create an option in a modifier group (OWNER/MANAGER)', security: 'admin', body: 'ModifierCreateRequest', ok: null, status: '201' }) },
  '/v1/admin/products/{id}/quantity-discounts': { get: op({ summary: 'Quantity discount tiers of a product, inactive included', security: 'admin', ok: null, params: [idParam()] }) },
  '/v1/admin/quantity-discounts': { post: op({ summary: 'Create a quantity discount tier (OWNER/MANAGER)', security: 'admin', body: 'QuantityDiscountCreateRequest', ok: null, status: '201' }) },
  '/v1/admin/quantity-discounts/{id}/disable': { post: op({ summary: 'Disable a quantity discount tier (OWNER/MANAGER)', security: 'admin', ok: null, params: [idParam()] }) },
  '/v1/admin/modifiers/{id}/{action}': { post: op({ summary: 'Enable or disable an option (action = enable | disable)', security: 'admin', ok: null, params: [idParam(), { name: 'action', in: 'path', required: true, schema: { type: 'string', enum: ['enable', 'disable'] } }] }) },
  '/v1/admin/price-changes': { get: op({ summary: 'List pending and recent scheduled regular-price changes', security: 'admin', ok: null, params: [branchQuery] }), post: op({ summary: 'Schedule a regular-price change (OWNER/MANAGER); applied by the server at effectiveAt', security: 'admin', body: 'PriceChangeCreateRequest', ok: null, status: '201' }) },
  '/v1/admin/price-changes/{id}/cancel': { post: op({ summary: 'Cancel a pending scheduled price change', security: 'admin', ok: null, params: [idParam()] }) },
  '/v1/admin/promotions/{id}/cancel': { post: op({ summary: 'End a promotion now; existing orders keep their snapshot', security: 'admin', ok: null, params: [idParam()] }) },
  '/v1/admin/prices': { put: op({ summary: 'Set branch price for variant', security: 'admin', body: 'PriceSetRequest', ok: null }) },
  '/v1/admin/stock/adjustments': { post: op({ summary: 'Append stock adjustment', security: 'admin', body: 'StockAdjustRequest', ok: null, status: '201' }) },
  '/v1/admin/orders': { get: op({ summary: 'Search orders, newest first', security: 'admin', ok: 'AdminOrders', params: [branchQuery,
    ...([['status', C.OrderStatus], ['channel', C.DeviceMode]] as const).map(([name, e]) => ({ name, in: 'query', required: false, schema: { type: 'string', enum: e.options } })),
    ...['from', 'to'].map(name => ({ name, in: 'query', required: false, schema: { type: 'string', format: 'date' }, description: 'Business day of the store, inclusive.' })),
    { name: 'number', in: 'query', required: false, schema: { type: 'integer', minimum: 1 }, description: 'Service number.' },
    { name: 'before', in: 'query', required: false, schema: { type: 'string', format: 'uuid' }, description: 'Last order of the previous page.' },
    { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 50, default: 50 } },
  ] }) },
  '/v1/admin/orders/{id}': { get: op({ summary: 'One order with its payments, incidents and history', security: 'admin', ok: 'AdminOrderDetail', params: [idParam()] }) },
  '/v1/admin/payments/{id}/query': { post: op({ summary: 'Query provider for an uncertain payment (never forces a result)', security: 'admin', ok: 'Payment', params: [idParam()] }) },
  '/v1/admin/incidents': { get: op({ summary: 'Payment incidents, open first', security: 'admin', ok: null, params: [branchQuery] }) },
  '/v1/admin/incidents/{id}/resolve': { post: op({ summary: 'Close an incident with a note (OWNER/MANAGER); refused while its payment is uncertain, and never changes it', security: 'admin', body: 'IncidentResolveRequest', ok: null, params: [idParam()] }) },
  '/v1/admin/overview': { get: op({ summary: "Today's paid orders and revenue, by the business day of each store, and open incidents", security: 'admin', ok: null, params: [branchQuery] }) },
  '/v1/admin/audit': { get: op({ summary: 'Tenant audit trail', security: 'admin', ok: 'AuditEvent' }) },
  '/v1/devices/enroll': { post: op({ summary: 'Enroll device with one-time code', security: 'none', body: 'DeviceEnrollRequest', ok: 'DeviceEnrollResponse', status: '201' }) },
  '/v1/devices/token': { post: op({ summary: 'Exchange device credential for short-lived access token', security: 'none', body: 'DeviceTokenRequest', ok: 'DeviceToken' }) },
  '/v1/device/config': { get: op({ summary: 'Device configuration', security: 'device', ok: 'DeviceConfig' }) },
  '/v1/device/heartbeat': { post: op({ summary: 'Device health report', security: 'device', body: 'DeviceHeartbeatRequest', ok: 'DeviceHeartbeatResponse' }) },
  '/v1/device/operator-sessions': { post: op({ summary: 'PDV operator sign-in', security: 'device', body: 'OperatorSignInRequest', ok: 'OperatorSession', status: '201' }) },
  '/v1/device/operator-sessions/end': { post: op({ summary: 'End the current PDV operator session', security: 'device', ok: null, params: [operatorHeader] }) },
  '/v1/device/shift': { get: op({ summary: 'Get the current open shift for this PDV operator', security: 'device', ok: 'Shift', params: [operatorHeader] }) },
  '/v1/device/shift/open': { post: op({ summary: 'Open or reuse the current PDV shift', security: 'device', ok: 'Shift', status: '201', params: [operatorHeader] }) },
  '/v1/device/shift/close': { post: op({ summary: 'Close the PDV shift after financial reconciliation', security: 'device', ok: 'Shift', params: [operatorHeader] }) },
  '/v1/catalog': { get: op({ summary: 'Signed catalog snapshot for the device branch', security: 'device', ok: 'SignedCatalog' }) },
  '/v1/device/product-images/{sha256}': { get: { ...op({ summary: 'Product photo by content hash, as announced in the signed catalog', security: 'device', ok: null, params: [{ name: 'sha256', in: 'path', required: true, schema: { type: 'string', pattern: '^[0-9a-f]{64}$' } }] }), ...jpegOk } },
  '/v1/device/suspended-sales': {
    get: op({ summary: 'Suspended sales of the branch, last 24 hours (POS)', security: 'device', ok: 'SuspendedSale', params: [operatorHeader] }),
    post: op({ summary: 'Suspend the current cart; refused while this device has an open order', security: 'device', body: 'SuspendSaleRequest', ok: 'SuspendedSale', status: '201', params: [idem, operatorHeader] }),
  },
  '/v1/device/suspended-sales/{id}/resume': { post: op({ summary: 'Take a suspended sale; only one POS gets it', security: 'device', ok: 'ResumedSale', params: [idParam(), idem, operatorHeader] }) },
  '/v1/device/suspended-sales/{id}/discard': { post: op({ summary: 'Discard a suspended sale', security: 'device', ok: 'ResumedSale', params: [idParam(), idem, operatorHeader] }) },
  '/v1/device/sales': { get: op({ summary: "The signed-in operator's own sales in the branch for one business day (?date=YYYY-MM-DD, ?number=)", security: 'device', ok: 'OperatorSales', params: [operatorHeader] }) },
  '/v1/device/sales/{id}': { get: op({ summary: "One of the signed-in operator's own sales", security: 'device', ok: 'Order', params: [idParam(), operatorHeader] }) },
  '/v1/orders/quote': { post: op({ summary: 'Authoritative price quote', security: 'device', body: 'QuoteRequest', ok: 'Quote', params: [operatorHeader] }) },
  '/v1/orders': { get: op({ summary: 'Active/recent orders of this device', security: 'device', ok: 'Order', params: [operatorHeader] }), post: op({ summary: 'Create order and reserve stock', security: 'device', body: 'OrderCreateRequest', ok: 'Order', status: '201', params: [idem, operatorHeader] }) },
  '/v1/orders/{id}': { get: op({ summary: 'Get order of this device', security: 'device', ok: 'Order', params: [idParam(), operatorHeader] }) },
  '/v1/orders/{id}/cancel': { post: op({ summary: 'Cancel unpaid order and release stock', security: 'device', ok: 'Order', params: [idParam(), operatorHeader] }) },
  '/v1/orders/{id}/acknowledge': { post: op({ summary: 'Confirm paid receipt was displayed', security: 'device', ok: 'Order', params: [idParam(), operatorHeader] }) },
  '/v1/orders/{id}/payment-intents': { post: op({ summary: 'Start payment attempt', security: 'device', body: 'PaymentIntentRequest', ok: 'Payment', status: '201', params: [idParam(), idem, operatorHeader] }) },
};

const toSchema = (s: z.ZodType) => {
  const js = z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
  return js;
};
const doc = {
  openapi: '3.1.0',
    info: { title: 'Adapter One API', version: C.API_VERSION, description: 'Generated from packages/contracts. Do not edit by hand.' },
  servers: [{ url: 'http://127.0.0.1:3000', description: 'Local development' }],
  components: {
    securitySchemes: {
      admin: { type: 'http', scheme: 'bearer', description: 'Opaque admin session token (MFA verified)' },
      device: { type: 'http', scheme: 'bearer', description: 'Opaque short-lived device access token' },
    },
    schemas: Object.fromEntries(Object.entries(schemas).map(([k, s]) => {
      const js = toSchema(s);
      delete js.$schema;
      return [k, js];
    })),
  },
  paths,
};

mkdirSync(resolve(root, 'openapi'), { recursive: true });
mkdirSync(resolve(root, 'json-schema'), { recursive: true });
writeFileSync(resolve(root, 'openapi/openapi.json'), JSON.stringify(doc, null, 2) + '\n');
for (const [k, s] of Object.entries(schemas)) {
  writeFileSync(resolve(root, `json-schema/${k}.json`), JSON.stringify(toSchema(s), null, 2) + '\n');
}
console.log(`Generated OpenAPI with ${Object.keys(paths).length} paths and ${Object.keys(schemas).length} schemas.`);
