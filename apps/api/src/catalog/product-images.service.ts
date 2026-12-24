import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PRODUCT_IMAGE } from '@adapter/contracts';
import { AuditService } from '../audit/audit.service.js';
import type { DevicePrincipal, TenantAdmin } from '../auth/principal.js';
import { AppError, notFound } from '../common/errors.js';
import { Db, type Client } from '../db/db.js';
import { cleanJpeg } from './jpeg.js';

/** CAT-005: one photo per product, stored clean and addressed by its hash. */
@Injectable()
export class ProductImagesService {
  constructor(private readonly db: Db, private readonly audit: AuditService) {}

  /** Serializes changes to the photo of one product; 404 also for another tenant's product (RLS). */
  private async lock(c: Client, id: string) {
    if (!(await c.query('SELECT 1 FROM products WHERE id = $1 FOR UPDATE', [id])).rowCount) throw notFound();
  }

  private async changed(c: Client, p: TenantAdmin, action: string, id: string, cid: string, detail: Record<string, unknown>) {
    await c.query('UPDATE catalog_versions SET version = version + 1, updated_at = now()');
    await this.audit.record(c, p.tenantId, { type: 'USER', id: p.userId }, action, 'product', id, cid, detail);
  }

  async set(p: TenantAdmin, id: string, body: unknown, cid: string) {
    if (!Buffer.isBuffer(body)) throw new AppError('UNSUPPORTED_MEDIA_TYPE', 415, 'Send the photo as image/jpeg');
    const img = cleanJpeg(body);
    if (!img) throw new AppError('VALIDATION_FAILED', 400, 'Not a valid JPEG image');
    if (img.data.length > PRODUCT_IMAGE.maxBytes) throw new AppError('PAYLOAD_TOO_LARGE', 413);
    const { minSide, maxSide } = PRODUCT_IMAGE;
    if (Math.min(img.width, img.height) < minSide || Math.max(img.width, img.height) > maxSide) {
      throw new AppError('VALIDATION_FAILED', 400, `Each side must have ${minSide} to ${maxSide} pixels`);
    }
    const sha256 = createHash('sha256').update(img.data).digest('hex');
    return this.db.tx({ tenantId: p.tenantId, userId: p.userId }, async c => {
      await this.lock(c, id);
      const view = { sha256, width: img.width, height: img.height };
      if ((await c.query('SELECT 1 FROM product_images WHERE product_id = $1 AND sha256 = $2', [id, sha256])).rowCount) return view;
      await c.query(
        `INSERT INTO product_images(tenant_id, product_id, sha256, width, height, data) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (tenant_id, product_id) DO UPDATE SET sha256 = EXCLUDED.sha256, width = EXCLUDED.width,
           height = EXCLUDED.height, data = EXCLUDED.data, updated_at = now()`,
        [p.tenantId, id, sha256, img.width, img.height, img.data]);
      await this.changed(c, p, 'PRODUCT_IMAGE_SET', id, cid, { sha256 });
      return view;
    });
  }

  async remove(p: TenantAdmin, id: string, cid: string) {
    return this.db.tx({ tenantId: p.tenantId, userId: p.userId }, async c => {
      await this.lock(c, id);
      const r = (await c.query('DELETE FROM product_images WHERE product_id = $1 RETURNING sha256', [id])).rows[0];
      if (!r) throw notFound();
      await this.changed(c, p, 'PRODUCT_IMAGE_REMOVED', id, cid, { sha256: r.sha256 });
      return { id };
    });
  }

  async forAdmin(p: TenantAdmin, id: string): Promise<Buffer> {
    return this.db.tx({ tenantId: p.tenantId, userId: p.userId }, async c => {
      const r = (await c.query('SELECT data FROM product_images WHERE product_id = $1', [id])).rows[0];
      if (!r) throw notFound();
      return r.data;
    });
  }

  /** By content hash, so a terminal can only get exactly what the signed catalog announced. */
  async forDevice(p: DevicePrincipal, sha256: string): Promise<Buffer> {
    if (!/^[0-9a-f]{64}$/.test(sha256)) throw notFound();
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const r = (await c.query('SELECT data FROM product_images WHERE sha256 = $1 LIMIT 1', [sha256])).rows[0];
      if (!r) throw notFound();
      return r.data;
    });
  }
}
