import { Inject, Injectable } from '@nestjs/common';
import { createHash, createPrivateKey, createPublicKey, sign, type KeyObject } from 'node:crypto';
import type { Config } from '../config.js';
import { CONFIG } from '../common/tokens.js';

/**
 * Ed25519 signer for offline catalog snapshots. Devices pin the public key received
 * over the authenticated config channel and reject unsigned or tampered caches.
 */
@Injectable()
export class CatalogSigner {
  private readonly key: KeyObject;
  readonly publicKeyBase64: string;
  readonly keyId: string;
  constructor(@Inject(CONFIG) cfg: Config) {
    this.key = createPrivateKey(cfg.catalogSigningKeyPem);
    const spki = createPublicKey(this.key).export({ type: 'spki', format: 'der' });
    const raw = spki.subarray(spki.length - 32);
    this.publicKeyBase64 = raw.toString('base64');
    this.keyId = createHash('sha256').update(raw).digest('hex').slice(0, 16);
  }
  sign(payload: string): string {
    return sign(null, Buffer.from(payload, 'utf8'), this.key).toString('base64');
  }
}
