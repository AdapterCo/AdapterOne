/**
 * Adapter One — public API contracts.
 *
 * Source of truth for request/response shapes shared by apps/api, apps/admin
 * and (via generated OpenAPI/JSON Schema) apps/terminal.
 *
 * Rules encoded here (see docs/04-dados-api.md):
 * - Money is BRL in integer minor units (centavos). No floats.
 * - Identifiers are UUID. Timestamps are ISO-8601 UTC strings.
 * - Clients never send price, total, tenant, role, device, account or financial status.
 *   Request schemas are `strict`, so such fields are rejected instead of silently ignored.
 */
import { z } from 'zod';

export const API_VERSION = '0.2.0';

// ---------- primitives ----------
export const Uuid = z.uuid();
export const IsoDateTime = z.iso.datetime({ offset: false });
export const MoneyMinor = z.int().min(0).max(100_000_000);
export const PositiveMoneyMinor = z.int().min(1).max(10_000_000);
export const Quantity = z.int().min(1).max(99);
export const IdempotencyKey = z.string().regex(/^[A-Za-z0-9_-]{16,128}$/);
export const Currency = z.literal('BRL');

export const DeviceMode = z.enum(['KIOSK', 'PDV']);
/** Coupon code as typed by the customer; normalized to upper case. The discount is always computed by the API. */
export const CouponCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{2,31}$/);
export const DevicePlatform = z.enum(['WINDOWS', 'ANDROID']);
export const DeviceStatus = z.enum(['ACTIVE', 'REVOKED']);
export const MembershipRole = z.enum(['OWNER', 'MANAGER', 'SUPERVISOR']);
export const PaymentMethod = z.enum(['PIX', 'DEBIT', 'CREDIT']);

export const OrderStatus = z.enum([
  'DRAFT', 'RESERVED', 'AWAITING_PAYMENT', 'PAYMENT_PENDING', 'PAYMENT_UNKNOWN',
  'PAID', 'CANCELLED', 'REFUND_PENDING', 'REFUNDED',
]);
export const PaymentStatus = z.enum([
  'CREATED', 'PENDING', 'AUTHORIZED', 'CONFIRMATION_PENDING', 'CONFIRMED',
  'DECLINED', 'CANCELLED', 'UNKNOWN', 'REVERSAL_PENDING', 'REVERSED',
]);
/** Statuses where a new charge for the same order MUST NOT be started. */
export const BLOCKING_PAYMENT_STATUSES = [
  'CREATED', 'PENDING', 'AUTHORIZED', 'CONFIRMATION_PENDING', 'UNKNOWN', 'REVERSAL_PENDING',
] as const;

export const ErrorCode = z.enum([
  'VALIDATION_FAILED', 'UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT',
  'IDEMPOTENCY_CONFLICT', 'ACTIVE_ORDER_EXISTS', 'INSUFFICIENT_STOCK', 'PRODUCT_UNAVAILABLE',
  'PAYMENT_BLOCKED', 'PAYMENT_METHOD_UNAVAILABLE', 'CANNOT_CANCEL', 'MFA_REQUIRED',
  'INVALID_MFA_CODE', 'TOO_MANY_ATTEMPTS', 'RATE_LIMITED', 'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE', 'INTERNAL_ERROR', 'OPERATOR_REQUIRED', 'NOT_PAID', 'DEVICE_REVOKED',
    'VERSION_CONFLICT', 'SHIFT_REQUIRED', 'COUPON_INVALID', 'PASSWORD_CHANGE_REQUIRED', 'DEVICE_MAINTENANCE', 'STORE_CLOSED',
]);
export const ApiError = z.object({
  error: ErrorCode,
  message: z.string().max(300).optional(),
  correlationId: z.string().max(80),
  issues: z.array(z.object({ path: z.string(), message: z.string() })).max(50).optional(),
});

// ---------- admin auth ----------
export const AdminLoginRequest = z.strictObject({
  email: z.email().max(254),
  password: z.string().min(12).max(256),
});
export const AdminLoginResponse = z.object({
  stage: z.enum(['MFA_REQUIRED', 'MFA_ENROLLMENT_REQUIRED']),
  challengeToken: z.string(),
  /** Only present on MFA_ENROLLMENT_REQUIRED: otpauth:// URI, shown once. */
  otpauthUri: z.string().optional(),
  expiresAt: IsoDateTime,
});
export const AdminMfaVerifyRequest = z.strictObject({
  challengeToken: z.string().min(32).max(128),
  code: z.string().regex(/^\d{6}$/),
});
export const Membership = z.object({ tenantId: Uuid, tenantName: z.string(), role: MembershipRole });
export const AdminSession = z.object({
  accessToken: z.string(),
  expiresAt: IsoDateTime,
  user: z.object({ id: Uuid, email: z.string(), name: z.string() }),
  memberships: z.array(Membership),
  activeTenantId: Uuid.nullable(),
  /** GUAUTH-007: true after an operator-issued password; only the password change is allowed until then. */
  mustChangePassword: z.boolean(),
  /** Null while the account still uses the password it was created with. */
  passwordChangedAt: IsoDateTime.nullable(),
});
/** At least 12 characters; the server also refuses the current password and the e-mail. */
export const AdminPasswordChangeRequest = z.strictObject({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(12).max(128),
});
/** MFA rotation, step 1: current password and a code from the current authenticator. */
export const AdminMfaRotationStartRequest = z.strictObject({
  currentPassword: z.string().min(1).max(256),
  code: z.string().regex(/^\d{6}$/),
});
/** The new secret, shown once; it only replaces the current one after a code from it is confirmed. */
export const AdminMfaRotationStart = z.object({
  otpauthUri: z.string(),
  secret: z.string(),
  expiresAt: IsoDateTime,
});
export const AdminMfaRotationConfirmRequest = z.strictObject({ code: z.string().regex(/^\d{6}$/) });
export const SelectTenantRequest = z.strictObject({ tenantId: Uuid });

// ---------- panel team (STAFF-001/004) ----------
/** Owners are created and recovered on the server only, never through the API. */
export const InvitableRole = z.enum(['MANAGER', 'SUPERVISOR']);
export const MemberInviteRequest = z.strictObject({
  email: z.email().max(254),
  name: z.string().trim().min(2).max(120),
  role: InvitableRole,
});
/** The token is returned once; the panel turns it into a link that is valid for 48 hours and a single use. */
export const MemberInviteCreated = z.object({ id: Uuid, token: z.string(), expiresAt: IsoDateTime });
export const MemberUpdateRequest = z.strictObject({
  role: InvitableRole.optional(),
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
}).refine(b => b.role !== undefined || b.status !== undefined, 'Nothing to change');
export const Team = z.object({
  members: z.array(z.object({
    userId: Uuid, name: z.string(), email: z.string(), role: MembershipRole, status: z.enum(['ACTIVE', 'DISABLED']),
    self: z.boolean(), createdAt: IsoDateTime, lastAccessAt: IsoDateTime.nullable(),
  })),
  invites: z.array(z.object({
    id: Uuid, name: z.string(), email: z.string(), role: InvitableRole, expiresAt: IsoDateTime, expired: z.boolean(),
  })),
});
const InviteToken = z.string().regex(/^[A-Za-z0-9_-]{32,128}$/);
export const InviteStartRequest = z.strictObject({ token: InviteToken });
/** The authenticator key is shown to the invited person only; each start replaces it. */
export const InviteStart = z.object({
  tenantName: z.string(), name: z.string(), email: z.string(), role: InvitableRole, expiresAt: IsoDateTime,
  secret: z.string(), otpauthUri: z.string(),
});
export const InviteAcceptRequest = z.strictObject({
  token: InviteToken,
  password: z.string().min(12).max(128),
  code: z.string().regex(/^\d{6}$/),
});

// ---------- tenancy ----------
/** CAT-011: weekly window in the branch's local time, [startMinute, endMinute). 0 = Sunday. */
export const AvailabilityWindow = z.strictObject({
  weekday: z.int().min(0).max(6),
  startMinute: z.int().min(0).max(1439),
  endMinute: z.int().min(1).max(1440),
}).refine(w => w.endMinute > w.startMinute, 'endMinute must be after startMinute (split periods that cross midnight)');
/** Empty = always available. Overlapping windows on the same day are refused. */
export const AvailabilityList = z.array(AvailabilityWindow).max(28).superRefine((ws, ctx) => {
  const sorted = [...ws].sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute);
  for (let i = 1; i < sorted.length; i++) {
    const [a, b] = [sorted[i - 1]!, sorted[i]!];
    if (a.weekday === b.weekday && b.startMinute < a.endMinute) ctx.addIssue({ code: 'custom', message: `Overlapping windows on weekday ${a.weekday}` });
  }
}).transform(ws => [...ws].sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute));
export const BranchCreateRequest = z.strictObject({
  name: z.string().trim().min(2).max(120),
  code: z.string().regex(/^[A-Z0-9-]{2,20}$/),
  timezone: z.string().regex(/^[A-Za-z_]+\/[A-Za-z_\/]+$/).max(64).default('America/Sao_Paulo'),
});
/** CNPJ without punctuation: 12 letters or digits plus 2 check digits (modulo 11 over ASCII - 48, numeric or alphanumeric). */
export function isCnpj(v: string): boolean {
  if (!/^[0-9A-Z]{12}\d{2}$/.test(v) || /^(.)\1+$/.test(v)) return false;
  const digit = (n: number) => {
    let sum = 0;
    for (let i = n - 1, w = 2; i >= 0; i--, w = w === 9 ? 2 : w + 1) sum += (v.charCodeAt(i) - 48) * w;
    return sum % 11 < 2 ? 0 : 11 - (sum % 11);
  };
  return digit(12) === Number(v[12]) && digit(13) === Number(v[13]);
}
const DetailText = (min: number, max: number) => z.string().trim().min(min).max(max).regex(/^[^\p{Cc}]*$/u, 'Control characters are not allowed').nullable();
const Digits = (re: RegExp) => z.string().max(30).transform(v => v.replace(/[\s().+-]/g, '')).pipe(z.string().regex(re)).nullable();
/** MORG-001/003: as declared by the owner; null = not informed. Punctuation is removed. */
export const BusinessDetails = z.strictObject({
  legalName: DetailText(2, 150),
  taxId: z.string().max(30).transform(v => v.replace(/[\s./-]/g, '').toUpperCase()).pipe(z.string().refine(isCnpj, 'Invalid CNPJ')).nullable(),
  phone: Digits(/^\d{10,11}$/),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()).nullable(),
  postalCode: Digits(/^\d{8}$/),
  street: DetailText(1, 120), number: DetailText(1, 20), complement: DetailText(1, 60), district: DetailText(1, 80), city: DetailText(1, 80),
  state: z.enum(['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO']).nullable(),
});
const nameOrDetails = (b: { name?: unknown; details?: unknown }) => b.name !== undefined || b.details !== undefined;
/** `details` replaces the whole record. */
export const CompanyUpdateRequest = z.strictObject({ name: z.string().trim().min(2).max(120).optional(), details: BusinessDetails.optional() })
  .refine(nameOrDetails, 'Nothing to change');
/** PAY-016: closes an incident after a human decision. It never changes the payment. */
export const IncidentResolveRequest = z.strictObject({
  note: z.string().trim().min(5).max(300).regex(/^[^\p{Cc}]*$/u, 'Control characters are not allowed'),
});
export const BranchUpdateRequest = z.strictObject({ name: z.string().trim().min(2).max(120).optional(), details: BusinessDetails.optional() })
  .refine(nameOrDetails, 'Nothing to change');

export const Branch = z.object({
  id: Uuid, name: z.string(), code: z.string(), timezone: z.string(),
  status: z.enum(['ACTIVE', 'INACTIVE']), createdAt: IsoDateTime,
  /** MORG-002: opening hours in the branch timezone; empty = always open. */
  hours: z.array(AvailabilityWindow),
});
/** MORG-002: replaces the opening hours. Outside them kiosks start no sale; the POS, with an operator, is not limited. */
export const BranchHoursRequest = z.strictObject({ hours: AvailabilityList });
/** Computed by the server in the branch timezone, so a wrong device clock does not matter. */
export const StoreState = z.object({
  open: z.boolean(),
  nextOpening: z.object({ daysAhead: z.int().min(0).max(7), weekday: z.int().min(0).max(6), startMinute: z.int().min(0).max(1439) }).nullable(),
});

// ---------- devices ----------
export const EnrollmentCodeCreateRequest = z.strictObject({
  branchId: Uuid,
  mode: DeviceMode,
  name: z.string().trim().min(2).max(80),
});
export const EnrollmentCodeResponse = z.object({
  id: Uuid,
  /** Shown once. Stored only as a hash. */
  code: z.string(),
  expiresAt: IsoDateTime,
});
export const DeviceEnrollRequest = z.strictObject({
  code: z.string().regex(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/),
  platform: DevicePlatform,
  appVersion: z.string().regex(/^\d+\.\d+\.\d+([+-][A-Za-z0-9.]+)?$/).max(40),
});
export const DeviceTokenRequest = z.strictObject({
  deviceId: Uuid,
  deviceSecret: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
export const DeviceToken = z.object({ accessToken: z.string(), expiresAt: IsoDateTime });
export const DeviceEnrollResponse = z.object({
  deviceId: Uuid,
  /** Long-lived credential. Must be kept in OS secure storage; never logged. */
  deviceSecret: z.string(),
  token: DeviceToken,
});
export const DeviceConfig = z.object({
  deviceId: Uuid,
  tenantName: z.string(),
  branchName: z.string(),
  mode: DeviceMode,
  paymentMethods: z.array(PaymentMethod),
  /** True only when the server runs the development simulator. Never in production. */
  simulation: z.boolean(),
  catalogPublicKey: z.string(),
  /** DEV-008: no new sales on this device until a manager ends it. */
  maintenance: z.boolean(),
  store: StoreState,
  serverTime: IsoDateTime,
});
export const Device = z.object({
  id: Uuid, branchId: Uuid, name: z.string(), mode: DeviceMode, platform: DevicePlatform,
  status: DeviceStatus, appVersion: z.string().nullable(), lastSeenAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
  maintenanceSince: IsoDateTime.nullable(), maintenanceReason: z.string().nullable(),
  /** An order is still open on the device (awaiting, pending or uncertain payment, or paid and not finished). */
  openOrder: z.boolean(),
});
/** DEV-008: the reason is internal (One Manager and audit); the device shows a generic message. */
export const DeviceMaintenanceRequest = z.strictObject({
  reason: z.string().trim().min(3).max(120).regex(/^[^\p{Cc}]+$/u).optional(),
});
export const DeviceHeartbeatResponse = z.object({ ok: z.literal(true), serverTime: IsoDateTime, maintenance: z.boolean(), store: StoreState });
export const DeviceHeartbeatRequest = z.strictObject({
  appVersion: z.string().max(40),
  pinpad: z.enum(['READY', 'NOT_CONFIGURED', 'ERROR', 'UNKNOWN']),
  printer: z.enum(['READY', 'NOT_CONFIGURED', 'ERROR', 'UNKNOWN']),
  scanner: z.enum(['READY', 'NOT_CONFIGURED', 'ERROR', 'UNKNOWN']),
  connectivity: z.enum(['ONLINE', 'OFFLINE', 'DEGRADED']),
  pendingLocalEvents: z.int().min(0).max(100000),
});

// ---------- operators (PDV) ----------
export const OperatorCreateRequest = z.strictObject({
  name: z.string().trim().min(2).max(80),
  branchId: Uuid.nullable(),
  /** Staff access code for PDV sign-in (not a card PIN). Stored only as a keyed HMAC, never returned. */
  accessCode: z.string().regex(/^\d{6,12}$/),
});
export const OperatorSignInRequest = z.strictObject({ accessCode: z.string().regex(/^\d{6,12}$/) });
export const OperatorSession = z.object({ operatorToken: z.string(), operatorName: z.string(), expiresAt: IsoDateTime });
export const Shift = z.object({ id: Uuid, branchId: Uuid, deviceId: Uuid, operatorId: Uuid, status: z.enum(['OPEN', 'CLOSED']), openedAt: IsoDateTime, closedAt: IsoDateTime.nullable() });
// ---------- coupons (KEND-002, PRICE-005, PRICE-009) ----------
export const CouponCreateRequest = z.strictObject({
  code: CouponCode,
  description: z.string().trim().max(120).default(''),
  kind: z.enum(['PERCENT', 'FIXED']),
  /** PERCENT only: basis points, 1000 = 10%. */
  percentBp: z.int().min(1).max(10_000).optional(),
  /** FIXED only: centavos. */
  amountMinor: PositiveMoneyMinor.optional(),
  /** PERCENT only: cap in centavos. */
  maxDiscountMinor: PositiveMoneyMinor.optional(),
  minSubtotalMinor: MoneyMinor.default(0),
  channels: z.array(DeviceMode).min(1).max(2),
  branchId: Uuid.nullable().default(null),
  startsAt: IsoDateTime.nullable().default(null),
  endsAt: IsoDateTime.nullable().default(null),
  maxUses: z.int().min(1).max(1_000_000).nullable().default(null),
}).superRefine((c, ctx) => {
  if (c.kind === 'PERCENT' && (c.percentBp === undefined || c.amountMinor !== undefined)) ctx.addIssue({ code: 'custom', path: ['percentBp'], message: 'PERCENT requires percentBp only' });
  if (c.kind === 'FIXED' && (c.amountMinor === undefined || c.percentBp !== undefined || c.maxDiscountMinor !== undefined)) ctx.addIssue({ code: 'custom', path: ['amountMinor'], message: 'FIXED requires amountMinor only' });
  if (c.startsAt && c.endsAt && c.startsAt >= c.endsAt) ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'endsAt must be after startsAt' });
});
export const Coupon = z.object({
  id: Uuid, code: z.string(), description: z.string(), kind: z.enum(['PERCENT', 'FIXED']),
  percentBp: z.int().nullable(), amountMinor: z.int().nullable(), maxDiscountMinor: z.int().nullable(), minSubtotalMinor: MoneyMinor,
  channels: z.array(DeviceMode), branchId: Uuid.nullable(), startsAt: IsoDateTime.nullable(), endsAt: IsoDateTime.nullable(),
  maxUses: z.int().nullable(), usesCount: z.int(), active: z.boolean(), createdAt: IsoDateTime,
});

/** STAFF-003 listing. The access code is never part of any response. */
export const Operator = z.object({
  id: Uuid, name: z.string(), branchId: Uuid.nullable(), branchName: z.string().nullable(),
  status: z.enum(['ACTIVE', 'DISABLED']), createdAt: IsoDateTime, activeSessions: z.number().int().nonnegative(), openShiftId: Uuid.nullable(),
});
/** SHIFT-002: only CONFIRMED payments are money received; amounts are integer centavos. */
export const ShiftSummary = z.object({
  shift: Shift.extend({ operatorName: z.string(), deviceName: z.string(), branchName: z.string(), closedByUserId: Uuid.nullable() }),
  orders: z.object({ paid: z.number().int(), cancelled: z.number().int(), uncertain: z.number().int(), open: z.number().int(), refunds: z.number().int() }),
  payments: z.array(z.object({ method: z.enum(['PIX', 'DEBIT', 'CREDIT']), count: z.number().int(), amountMinor: z.number().int(), simulated: z.boolean() })),
  receivedMinor: z.number().int(),
  includesSimulated: z.boolean(),
});

// ---------- catalog ----------
export const CategoryUpsert = z.strictObject({
  name: z.string().trim().min(2).max(60),
  sortOrder: z.int().min(0).max(10000).default(0),
  active: z.boolean().default(true),
});
export const VariantUpsert = z.strictObject({
  sku: z.string().regex(/^[A-Z0-9._-]{2,40}$/),
  barcode: z.string().regex(/^\d{8,14}$/).nullable().default(null),
  name: z.string().trim().min(1).max(80),
  active: z.boolean().default(true),
});
const someField = (b: object) => Object.values(b).some(v => v !== undefined);
/** CAT-002/010: an inactive category hides its products from terminals and orders; nothing is deleted. */
export const CategoryUpdateRequest = z.strictObject({
  name: z.string().trim().min(2).max(60).optional(),
  sortOrder: z.int().min(0).max(10000).optional(),
  active: z.boolean().optional(),
}).refine(someField, 'Nothing to change');
/** CAT-007: one more size, flavour or colour of a product, sold with its own SKU, price and stock. */
export const VariantCreateRequest = z.strictObject({
  sku: z.string().regex(/^[A-Z0-9._-]{2,40}$/),
  barcode: z.string().regex(/^\d{8,14}$/).nullable().default(null),
  name: z.string().trim().min(1).max(80),
});
/** The SKU is fixed: it identifies the item in spreadsheets and in past orders. */
export const VariantUpdateRequest = z.strictObject({
  name: z.string().trim().min(1).max(80).optional(),
  /** null removes the barcode; absent keeps it. */
  barcode: z.string().regex(/^\d{8,14}$/).nullable().optional(),
  active: z.boolean().optional(),
}).refine(someField, 'Nothing to change');
/** KSEL-008: declared allergens. Closed list; the establishment declares, the system never infers. */
export const Allergen = z.enum([
  'GLUTEN', 'LACTOSE', 'WHEAT', 'RYE', 'BARLEY', 'OATS', 'CRUSTACEANS', 'EGGS', 'FISH', 'PEANUTS', 'SOY', 'MILK',
  'ALMONDS', 'HAZELNUTS', 'CASHEWS', 'BRAZIL_NUTS', 'MACADAMIAS', 'WALNUTS', 'PECANS', 'PISTACHIOS', 'PINE_NUTS',
  'CHESTNUTS', 'NATURAL_LATEX',
]);
const AllergenList = z.array(Allergen).max(23).transform(a => [...new Set(a)].sort());
const Decigrams = z.int().min(0).max(99999).nullable().optional();
/**
 * KSEL-007: nutrition per declared portion, as registered. Grams in decigrams (12.5 g = 125), sodium in mg,
 * energy in kcal. Absent/null nutrient = not informed (never shown as zero).
 */
export const Nutrition = z.strictObject({
  portion: z.string().trim().min(1).max(60),
  energyKcal: z.int().min(0).max(9999).nullable().optional(),
  carbohydratesDg: Decigrams, totalSugarsDg: Decigrams, addedSugarsDg: Decigrams, proteinsDg: Decigrams,
  totalFatDg: Decigrams, saturatedFatDg: Decigrams, transFatDg: Decigrams, fiberDg: Decigrams,
  sodiumMg: z.int().min(0).max(99999).nullable().optional(),
}).refine(n => Object.entries(n).some(([k, v]) => k !== 'portion' && v != null), 'Inform at least one nutrient');
const ChannelList = z.array(z.enum(['KIOSK', 'PDV'])).min(1).max(2).transform(a => [...new Set(a)].sort());

const productInfoRefine = (b: { allergens?: string[]; mayContain?: string[] }, ctx: z.RefinementCtx) => {
  const both = (b.allergens ?? []).filter(a => (b.mayContain ?? []).includes(a));
  if (both.length) ctx.addIssue({ code: 'custom', path: ['mayContain'], message: `Declared as both "contains" and "may contain": ${both.join(', ')}` });
};
/** KSEL-006: a COMBO has no stock of its own; its option groups point at catalog items (components). */
export const ProductKind = z.enum(['STANDARD', 'COMBO']);
export const ProductCreateRequest = z.strictObject({
  categoryId: Uuid,
  /** Fixed at creation. */
  kind: ProductKind.default('STANDARD'),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(400).default(''),
  active: z.boolean().default(true),
  variants: z.array(VariantUpsert).min(1).max(30),
  allergens: AllergenList.default([]),
  mayContain: AllergenList.default([]),
  nutrition: Nutrition.nullable().default(null),
  channels: ChannelList.default(['KIOSK', 'PDV']),
  availability: AvailabilityList.default([]),
  /** KUI-007: shown under "Destaques" on terminals. */
  featured: z.boolean().default(false),
}).superRefine(productInfoRefine);
export const ProductUpdateRequest = z.strictObject({
  expectedVersion: z.int().min(1),
  categoryId: Uuid.optional(),
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(400).optional(),
  active: z.boolean().optional(),
  /** Replace the whole list when present. Both lists are validated together, so send both when changing either. */
  allergens: AllergenList.optional(),
  mayContain: AllergenList.optional(),
  /** null clears the nutrition table; absent keeps it. */
  nutrition: Nutrition.nullable().optional(),
  /** CAT-011: replaced when present. */
  channels: ChannelList.optional(),
  availability: AvailabilityList.optional(),
  featured: z.boolean().optional(),
  /** KUI-008 / CAT-009: products the kiosk suggests with this one, in order; replaced when present. */
  relatedProductIds: z.array(Uuid).max(4).refine(a => new Set(a).size === a.length, 'Repeated product').optional(),
}).superRefine(productInfoRefine);
/** CAT-004: batch import. One line per item, keyed by SKU; blank cells keep the current value. */
export const CatalogImportColumn = z.enum(['sku', 'nome', 'categoria', 'descricao', 'codigo_barras', 'preco', 'ativo', 'estoque_inicial']);
export const CatalogImportRequest = z.strictObject({
  /** Prices and initial stock are applied to this branch. */
  branchId: Uuid,
  /** The API refuses bodies above 64 KB; larger catalogs go in several files. */
  csv: z.string().min(1).max(48_000),
  /** true = validate and report only. */
  dryRun: z.boolean(),
});
export const CatalogImportIssue = z.object({
  line: z.int().min(1), column: CatalogImportColumn.nullable(),
  code: z.enum(['MALFORMED_CSV', 'EMPTY_FILE', 'UNKNOWN_COLUMN', 'DUPLICATE_COLUMN', 'MISSING_COLUMN', 'TOO_MANY_ROWS', 'TOO_MANY_CELLS',
    'REQUIRED', 'INVALID', 'DUPLICATE_IN_FILE', 'BARCODE_IN_USE', 'SHARED_PRODUCT', 'CATALOG_LIMIT', 'NO_PRICE', 'STOCK_IGNORED']),
  value: z.string().nullable(),
});
export const CatalogImportReport = z.object({
  /** true only when every line was written; any error means nothing was. */
  applied: z.boolean(),
  totalRows: z.int(), created: z.int(), updated: z.int(), unchanged: z.int(),
  newCategories: z.array(z.string()),
  errorCount: z.int(), errors: z.array(CatalogImportIssue), warnings: z.array(CatalogImportIssue),
  changes: z.array(z.object({
    line: z.int(), sku: z.string(), name: z.string(), action: z.enum(['CREATE', 'UPDATE', 'UNCHANGED']), fields: z.array(CatalogImportColumn),
    previousPriceMinor: MoneyMinor.nullable(), priceMinor: MoneyMinor.nullable(),
  })),
});
export const PriceSetRequest = z.strictObject({
  branchId: Uuid,
  variantId: Uuid,
  amountMinor: PositiveMoneyMinor,
});
export const StockAdjustRequest = z.strictObject({
  branchId: Uuid,
  variantId: Uuid,
  delta: z.int().min(-100000).max(100000).refine(v => v !== 0, 'delta must not be zero'),
  reason: z.string().trim().min(3).max(200),
});

/** PRICE-002: promotional price for one variant at one branch, [startsAt, endsAt). */
export const PromotionCreateRequest = z.strictObject({
  branchId: Uuid,
  variantId: Uuid,
  amountMinor: PositiveMoneyMinor,
  label: z.string().trim().max(40).regex(/^[^\p{Cc}]*$/u, 'Control characters are not allowed').default(''),
  startsAt: IsoDateTime,
  endsAt: IsoDateTime,
  /** PRICE-007 happy hour: weekly windows (branch local time) inside the period. Empty = the whole period. */
  hours: AvailabilityList.default([]),
}).superRefine((p, ctx) => {
  const start = Date.parse(p.startsAt), end = Date.parse(p.endsAt);
  if (end <= start) ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'endsAt must be after startsAt' });
  else if (end - start > 366 * 86_400_000) ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'A promotion lasts at most 366 days' });
});
/** PRICE-002: scheduled change of the regular branch price, applied by the server once effectiveAt is reached. */
export const PriceChangeCreateRequest = z.strictObject({
  branchId: Uuid,
  variantId: Uuid,
  amountMinor: PositiveMoneyMinor,
  effectiveAt: IsoDateTime,
});
/** Catalog view of a promotion that has not ended. The server charges LEAST(regular, promotion) while it is active. */
export const CatalogPromotion = z.object({
  priceMinor: PositiveMoneyMinor, label: z.string(), startsAt: IsoDateTime, endsAt: IsoDateTime,
  /** PRICE-007: weekly windows in the branch timezone; empty = the whole period. */
  hours: z.array(AvailabilityWindow).max(28),
});
export const CatalogVariant = z.object({
  id: Uuid, sku: z.string(), barcode: z.string().nullable(), name: z.string(),
  /** Regular branch price. */
  priceMinor: PositiveMoneyMinor, available: z.int().min(0),
  /** PRICE-002: promotions not yet ended, by start; terminals pick the one active on their clock for display. */
  promotions: z.array(CatalogPromotion).max(10),
});
/** KSEL-004: a group of options for one product, e.g. "Adicionais" (0..3) or "Ponto da carne" (exactly 1). */
export const CatalogModifierGroup = z.object({
  id: Uuid, name: z.string(), minSelect: z.int().min(0).max(10), maxSelect: z.int().min(1).max(10),
  options: z.array(z.object({
    id: Uuid, name: z.string(), priceMinor: MoneyMinor,
    /** KSEL-006: catalog item this choice consumes (combos), or null for a plain option. */
    componentVariantId: Uuid.nullable(),
    /** Stock of the component at this branch (display only), or null for a plain option. */
    available: z.int().nullable(),
  })).max(30),
});
export const ModifierGroupCreateRequest = z.strictObject({
  productId: Uuid,
  name: z.string().trim().min(1).max(40).regex(/^[^\p{Cc}]*$/u, 'Control characters are not allowed'),
  minSelect: z.int().min(0).max(10).default(0),
  maxSelect: z.int().min(1).max(10),
  sortOrder: z.int().min(0).max(1000).default(0),
}).refine(g => g.minSelect <= g.maxSelect, { path: ['minSelect'], message: 'minSelect must be <= maxSelect' });
export const ModifierCreateRequest = z.strictObject({
  groupId: Uuid,
  name: z.string().trim().min(1).max(40).regex(/^[^\p{Cc}]*$/u, 'Control characters are not allowed'),
  /** Extra charged per unit; 0 for removals ("sem cebola"). */
  priceMinor: z.int().min(0).max(100000).default(0),
  /** KSEL-006: only on combos. A variant of a regular (non-combo) product; one unit is consumed per combo. */
  componentVariantId: Uuid.nullable().default(null),
  sortOrder: z.int().min(0).max(1000).default(0),
});
/** PRICE-003: "a partir de N unidades do produto, X% de desconto" (percent in basis points; 1000 = 10%). */
export const QuantityDiscountCreateRequest = z.strictObject({
  productId: Uuid,
  minQuantity: z.int().min(2).max(99),
  percentBp: z.int().min(1).max(9000),
});
export const CatalogQuantityDiscount = z.object({ minQuantity: z.int(), percentBp: z.int() });
/** PRICE-006: "leve X, pague Y" (per product; X 2..20, 1 <= Y < X). The cheapest eligible units are the free ones. */
export const MultibuyOfferCreateRequest = z.strictObject({
  productId: Uuid,
  buyQuantity: z.int().min(2).max(20),
  payQuantity: z.int().min(1).max(19),
}).refine(v => v.payQuantity < v.buyQuantity, { message: 'payQuantity must be less than buyQuantity', path: ['payQuantity'] });
export const CatalogMultibuy = z.object({ buyQuantity: z.int(), payQuantity: z.int() });
/** CAT-005: limits of a product photo (JPEG). The panel resizes before sending; the API enforces them. */
export const PRODUCT_IMAGE = { maxBytes: 200 * 1024, minSide: 100, maxSide: 1200 } as const;
/** The file is fetched by hash from /v1/device/product-images/{sha256} and must match it. */
export const ProductImage = z.object({
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  width: z.int().min(PRODUCT_IMAGE.minSide).max(PRODUCT_IMAGE.maxSide),
  height: z.int().min(PRODUCT_IMAGE.minSide).max(PRODUCT_IMAGE.maxSide),
});
export const CatalogProduct = z.object({
  id: Uuid, categoryId: Uuid, name: z.string(), description: z.string(),
  /** KSEL-006: COMBO = choose components in the option groups; its variants' `available` derives from them. */
  kind: ProductKind,
  allergens: z.array(Allergen), mayContain: z.array(Allergen), nutrition: Nutrition.nullable(),
  /** CAT-011: empty = always. The server enforces it at quote/order time; terminals use it for display. */
  availability: z.array(AvailabilityWindow),
  featured: z.boolean(),
  /** KSEL-004: active groups with their active options, by sort order. */
  modifierGroups: z.array(CatalogModifierGroup).max(10),
  /** PRICE-003: active tiers by minQuantity; the highest reached by the product's units in the order applies. */
  quantityDiscounts: z.array(CatalogQuantityDiscount).max(5),
  /** PRICE-006: active offer or null. Never together with quantityDiscounts on the same product. */
  multibuy: CatalogMultibuy.nullable(),
  /** CAT-005: null = no photo. */
  image: ProductImage.nullable(),
  /** KUI-008: chosen by the establishment, in order; only products of this same catalog. */
  relatedProductIds: z.array(Uuid).max(4),
  variants: z.array(CatalogVariant),
});
export const CatalogPayload = z.object({
  tenantId: Uuid,
  branchId: Uuid,
  version: z.int().min(0),
  issuedAt: IsoDateTime,
  /** IANA zone of the branch; availability windows are in this local time. */
  timezone: z.string(),
  categories: z.array(z.object({ id: Uuid, name: z.string(), sortOrder: z.int() })),
  products: z.array(CatalogProduct),
  /**
   * KUI-007: products of this catalog most sold at this branch (paid orders, last 30 days, at least 3 units),
   * best first. Aggregated counts only; computed when the snapshot is issued.
   */
  bestSellers: z.array(Uuid).max(6),
});
/** Signed snapshot: signature is Ed25519 (base64) over the UTF-8 bytes of `payload` (a JSON string). */
export const SignedCatalog = z.object({
  payload: z.string(),
  signature: z.string(),
  keyId: z.string(),
});

// ---------- orders ----------
/** Customer free text (KSEL-005): trimmed, no control characters, blank = absent. Never interpreted, only shown. */
const FreeText = (max: number) => z.string().trim().max(max).regex(/^[^\p{Cc}]*$/u, 'Control characters are not allowed')
  .transform(v => (v === '' ? undefined : v));
export const Fulfillment = z.enum(['DINE_IN', 'TAKEAWAY']);
export const OrderLineRequest = z.strictObject({
  variantId: Uuid, quantity: Quantity, note: FreeText(140).optional(),
  /** KSEL-004: chosen options (add-ons, removals). The server checks them against the product's groups and prices them. */
  modifierIds: z.array(Uuid).max(20).optional(),
});
export const QuoteRequest = z.strictObject({
  items: z.array(OrderLineRequest).min(1).max(50),
  couponCode: CouponCode.optional(),
  /** KEND-004: eat in or take away. */
  fulfillment: Fulfillment.optional(),
  note: FreeText(200).optional(),
});
export const OrderCreateRequest = QuoteRequest;
/** POS-008: a cart put aside at the counter. Never a price; the server computes everything again when it is sold. */
export const SuspendSaleRequest = z.strictObject({ label: FreeText(40).optional(), sale: QuoteRequest });
export const SuspendedSale = z.object({
  id: Uuid, label: z.string().nullable(), summary: z.string(), units: z.int().min(1), operatorName: z.string(), createdAt: IsoDateTime,
});
export const ResumedSale = z.object({ id: Uuid, label: z.string().nullable(), sale: QuoteRequest });
export const OrderItem = z.object({
  variantId: Uuid, sku: z.string(), name: z.string(), quantity: Quantity,
  unitPriceMinor: PositiveMoneyMinor, subtotalMinor: MoneyMinor, note: z.string().nullable(),
  /** PRICE-002: regular price when a promotion lowered unitPriceMinor, else null. Snapshot at order time. */
  regularUnitPriceMinor: PositiveMoneyMinor.nullable(),
  /** KSEL-004: options chosen, snapshot at order time; their sum per unit is already in unitPriceMinor. */
  modifiers: z.array(z.object({ id: Uuid, group: z.string(), name: z.string(), priceMinor: MoneyMinor })),
  /** PRICE-003: discount on this line (already out of the order subtotal; line net = subtotalMinor - this). */
  quantityDiscountMinor: MoneyMinor,
  quantityDiscountPercentBp: z.int().nullable(),
  /** PRICE-006: free units in this line and their value (line net = subtotalMinor - quantityDiscountMinor - this). */
  multibuyFreeUnits: z.int().min(0),
  multibuyDiscountMinor: MoneyMinor,
});
export const AppliedCoupon = z.object({ code: z.string(), description: z.string(), discountMinor: PositiveMoneyMinor });
export const Quote = z.object({
  items: z.array(OrderItem), subtotalMinor: MoneyMinor, discountMinor: MoneyMinor, coupon: AppliedCoupon.nullable(),
  totalMinor: MoneyMinor, currency: Currency, catalogVersion: z.int(),
});
export const Payment = z.object({
  id: Uuid, orderId: Uuid, method: PaymentMethod, status: PaymentStatus,
  amountMinor: MoneyMinor, provider: z.string(), providerReference: z.string().nullable(),
  resultCode: z.string().nullable(), simulated: z.boolean(), createdAt: IsoDateTime, updatedAt: IsoDateTime,
});
export const Order = z.object({
  id: Uuid, branchId: Uuid, deviceId: Uuid, channel: DeviceMode, status: OrderStatus,
  serviceNumber: z.int(), businessDate: z.string(), subtotalMinor: MoneyMinor, discountMinor: MoneyMinor,
  couponCode: z.string().nullable(), totalMinor: MoneyMinor, currency: Currency,
  fulfillment: Fulfillment.nullable(), note: z.string().nullable(),
  items: z.array(OrderItem), payments: z.array(Payment), acknowledged: z.boolean(),
  createdAt: IsoDateTime, updatedAt: IsoDateTime,
});
/** One Manager order search. Dates are business days of each store; `before` is the last order of the previous page. */
export const AdminOrdersQuery = z.strictObject({
  branchId: Uuid.optional(), status: OrderStatus.optional(), channel: DeviceMode.optional(),
  from: z.iso.date().optional(), to: z.iso.date().optional(),
  number: z.string().regex(/^[1-9]\d{0,8}$/).transform(Number).optional(),
  before: Uuid.optional(), limit: z.string().regex(/^([1-9]|[1-4]\d|50)$/).transform(Number).optional(),
}).refine(q => !q.from || !q.to || q.from <= q.to, { path: ['to'], message: 'Must not be before "from"' });
export const AdminOrders = z.object({ orders: z.array(Order).max(50), hasMore: z.boolean() });
/** One order for One Manager: snapshot, who sold it and everything that happened to it, oldest first. */
export const AdminOrderDetail = Order.extend({
  branchName: z.string(), timezone: z.string(), deviceName: z.string(), operatorName: z.string().nullable(), shiftId: Uuid.nullable(),
  incidents: z.array(z.object({ id: Uuid, kind: z.string(), status: z.enum(['OPEN', 'RESOLVED']) })),
  timeline: z.array(z.object({
    id: Uuid, action: z.string(), actorType: z.enum(['USER', 'DEVICE', 'OPERATOR', 'SYSTEM']), actorName: z.string().nullable(),
    detail: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])), createdAt: IsoDateTime,
  })),
});
/** POS-012: the signed-in operator's own sales in the branch, one business day at a time (today and the 30 days before). */
export const OperatorSalesQuery = z.strictObject({
  date: z.iso.date().optional(),
  number: z.string().regex(/^[1-9]\d{0,8}$/).transform(Number).optional(),
});
export const OperatorSale = z.object({
  id: Uuid, serviceNumber: z.int(), status: OrderStatus, totalMinor: MoneyMinor, units: z.int(), deviceName: z.string(), createdAt: IsoDateTime,
});
export const OperatorSales = z.object({
  businessDate: z.string(), today: z.string(), oldest: z.string(), sales: z.array(OperatorSale).max(100),
  /** There are more sales that day: search by number. */
  hasMore: z.boolean(),
});
export const SimulationScenario = z.enum([
  'approved', 'declined', 'unknown', 'unknown_then_approved', 'unknown_then_declined', 'timeout',
]);
export const PaymentIntentRequest = z.strictObject({
  method: PaymentMethod,
  /** Development simulator only; rejected by the server when simulation is disabled. */
  simulation: z.strictObject({ scenario: SimulationScenario }).optional(),
});

// ---------- audit ----------
export const AuditEvent = z.object({
  id: Uuid, actorType: z.enum(['USER', 'DEVICE', 'OPERATOR', 'SYSTEM']), actorId: z.string().nullable(),
  action: z.string(), entityType: z.string(), entityId: z.string().nullable(),
  correlationId: z.string().nullable(), createdAt: IsoDateTime,
});

export type AdminLoginRequest = z.infer<typeof AdminLoginRequest>;
export type AdminLoginResponse = z.infer<typeof AdminLoginResponse>;
export type AdminMfaVerifyRequest = z.infer<typeof AdminMfaVerifyRequest>;
export type AdminSession = z.infer<typeof AdminSession>;
export type AdminPasswordChangeRequest = z.infer<typeof AdminPasswordChangeRequest>;
export type AdminMfaRotationStartRequest = z.infer<typeof AdminMfaRotationStartRequest>;
export type AdminMfaRotationStart = z.infer<typeof AdminMfaRotationStart>;
export type AdminMfaRotationConfirmRequest = z.infer<typeof AdminMfaRotationConfirmRequest>;
export type Branch = z.infer<typeof Branch>;
export type BranchHoursRequest = z.infer<typeof BranchHoursRequest>;
export type StoreState = z.infer<typeof StoreState>;
export type BusinessDetails = z.infer<typeof BusinessDetails>;
export type CompanyUpdateRequest = z.infer<typeof CompanyUpdateRequest>;
export type IncidentResolveRequest = z.infer<typeof IncidentResolveRequest>;
export type BranchUpdateRequest = z.infer<typeof BranchUpdateRequest>;
export type BranchCreateRequest = z.infer<typeof BranchCreateRequest>;
export type EnrollmentCodeCreateRequest = z.infer<typeof EnrollmentCodeCreateRequest>;
export type EnrollmentCodeResponse = z.infer<typeof EnrollmentCodeResponse>;
export type DeviceEnrollRequest = z.infer<typeof DeviceEnrollRequest>;
export type DeviceEnrollResponse = z.infer<typeof DeviceEnrollResponse>;
export type DeviceTokenRequest = z.infer<typeof DeviceTokenRequest>;
export type DeviceToken = z.infer<typeof DeviceToken>;
export type DeviceConfig = z.infer<typeof DeviceConfig>;
export type Device = z.infer<typeof Device>;
export type DeviceMaintenanceRequest = z.infer<typeof DeviceMaintenanceRequest>;
export type DeviceHeartbeatRequest = z.infer<typeof DeviceHeartbeatRequest>;
export type OperatorCreateRequest = z.infer<typeof OperatorCreateRequest>;
export type OperatorSession = z.infer<typeof OperatorSession>;
export type CategoryUpsert = z.infer<typeof CategoryUpsert>;
export type CategoryUpdateRequest = z.infer<typeof CategoryUpdateRequest>;
export type VariantCreateRequest = z.infer<typeof VariantCreateRequest>;
export type VariantUpdateRequest = z.infer<typeof VariantUpdateRequest>;
export type ProductCreateRequest = z.infer<typeof ProductCreateRequest>;
export type ProductKind = z.infer<typeof ProductKind>;
export type ProductUpdateRequest = z.infer<typeof ProductUpdateRequest>;
export type Nutrition = z.infer<typeof Nutrition>;
export type AvailabilityWindow = z.infer<typeof AvailabilityWindow>;
export type CatalogImportColumn = z.infer<typeof CatalogImportColumn>;
export type CatalogImportRequest = z.infer<typeof CatalogImportRequest>;
export type CatalogImportIssue = z.infer<typeof CatalogImportIssue>;
export type CatalogImportReport = z.infer<typeof CatalogImportReport>;
export type PriceSetRequest = z.infer<typeof PriceSetRequest>;
export type PromotionCreateRequest = z.infer<typeof PromotionCreateRequest>;
export type PriceChangeCreateRequest = z.infer<typeof PriceChangeCreateRequest>;
export type ModifierGroupCreateRequest = z.infer<typeof ModifierGroupCreateRequest>;
export type ModifierCreateRequest = z.infer<typeof ModifierCreateRequest>;
export type QuantityDiscountCreateRequest = z.infer<typeof QuantityDiscountCreateRequest>;
export type CatalogQuantityDiscount = z.infer<typeof CatalogQuantityDiscount>;
export type MultibuyOfferCreateRequest = z.infer<typeof MultibuyOfferCreateRequest>;
export type CatalogMultibuy = z.infer<typeof CatalogMultibuy>;
export type StockAdjustRequest = z.infer<typeof StockAdjustRequest>;
export type CatalogPayload = z.infer<typeof CatalogPayload>;
export type SignedCatalog = z.infer<typeof SignedCatalog>;
export type QuoteRequest = z.infer<typeof QuoteRequest>;
export type CouponCreateRequest = z.infer<typeof CouponCreateRequest>;
export type Quote = z.infer<typeof Quote>;
export type OrderItem = z.infer<typeof OrderItem>;
export type Order = z.infer<typeof Order>;
export type Payment = z.infer<typeof Payment>;
export type PaymentIntentRequest = z.infer<typeof PaymentIntentRequest>;
export type PaymentMethod = z.infer<typeof PaymentMethod>;
export type PaymentStatus = z.infer<typeof PaymentStatus>;
export type OrderStatus = z.infer<typeof OrderStatus>;
export type DeviceMode = z.infer<typeof DeviceMode>;
export type MembershipRole = z.infer<typeof MembershipRole>;
export type MemberInviteRequest = z.infer<typeof MemberInviteRequest>;
export type MemberUpdateRequest = z.infer<typeof MemberUpdateRequest>;
export type SimulationScenario = z.infer<typeof SimulationScenario>;
export type AuditEvent = z.infer<typeof AuditEvent>;
export type ApiError = z.infer<typeof ApiError>;
export type AdminOrdersQuery = z.infer<typeof AdminOrdersQuery>;
export type OperatorSalesQuery = z.infer<typeof OperatorSalesQuery>;
export type SuspendSaleRequest = z.infer<typeof SuspendSaleRequest>;
export type ErrorCode = z.infer<typeof ErrorCode>;
