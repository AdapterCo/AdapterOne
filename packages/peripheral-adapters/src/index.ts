/**
 * Safe peripheral contracts for terminal hardware.
 *
 * This package declares capabilities and sanitized observations only. It does
 * not implement vendor SDKs, USB protocols, APDU, GPIO, firmware or payment
 * approval. Real drivers require an official contract and homologation.
 */

export type PeripheralKind = 'PIN_PAD' | 'PRINTER' | 'SCANNER';
export type PeripheralStatus = 'READY' | 'NOT_CONFIGURED' | 'DEGRADED' | 'UNAVAILABLE';

export interface PeripheralCapabilities {
  adapterId: string;
  kind: PeripheralKind;
  platform: 'WINDOWS' | 'ANDROID' | 'ANY';
  simulated: boolean;
  functions: readonly string[];
}

export interface PeripheralHealth {
  adapterId: string;
  kind: PeripheralKind;
  status: PeripheralStatus;
  detail: string;
  checkedAt: string;
}

export interface PeripheralAdapter {
  capabilities(): PeripheralCapabilities;
  checkHealth(): Promise<PeripheralHealth>;
}

export class PeripheralUnavailableError extends Error {
  constructor(public readonly adapterId: string, reason: string) {
    super(`${adapterId}: ${reason}`);
    this.name = 'PeripheralUnavailableError';
  }
}

const SAFE_TEXT = /^[A-Za-z0-9._:-]{1,80}$/;

export function sanitizeHealth(raw: PeripheralHealth): PeripheralHealth {
  const status: PeripheralStatus = ['READY', 'NOT_CONFIGURED', 'DEGRADED', 'UNAVAILABLE'].includes(raw.status)
    ? raw.status
    : 'UNAVAILABLE';
  return {
    adapterId: SAFE_TEXT.test(raw.adapterId) ? raw.adapterId : 'UNKNOWN',
    kind: ['PIN_PAD', 'PRINTER', 'SCANNER'].includes(raw.kind) ? raw.kind : 'SCANNER',
    status,
    detail: raw.detail.replace(/[\r\n\t]/g, ' ').slice(0, 240),
    checkedAt: raw.checkedAt,
  };
}

abstract class PendingPeripheral implements PeripheralAdapter {
  abstract capabilities(): PeripheralCapabilities;
  async checkHealth(): Promise<PeripheralHealth> {
    const c = this.capabilities();
    return sanitizeHealth({ adapterId: c.adapterId, kind: c.kind, status: 'NOT_CONFIGURED', detail: 'Adaptador aguardando SDK, contrato e homologação oficial.', checkedAt: new Date().toISOString() });
  }
}

/** Candidate only; no PayGo or Gertec API is fabricated here. */
export class PinPadPending extends PendingPeripheral {
  capabilities(): PeripheralCapabilities {
    return { adapterId: 'PINPAD_PENDING', kind: 'PIN_PAD', platform: 'ANY', simulated: false, functions: [] };
  }
}

export class PrinterPending extends PendingPeripheral {
  capabilities(): PeripheralCapabilities {
    return { adapterId: 'PRINTER_PENDING', kind: 'PRINTER', platform: 'ANY', simulated: false, functions: [] };
  }
}

export class ScannerPending extends PendingPeripheral {
  capabilities(): PeripheralCapabilities {
    return { adapterId: 'SCANNER_HID_PENDING', kind: 'SCANNER', platform: 'ANY', simulated: false, functions: [] };
  }
}

export function assertPeripheralAllowed(adapter: PeripheralAdapter, env: { production: boolean }) {
  if (env.production && adapter.capabilities().simulated) throw new Error('SIMULATED_PERIPHERAL_FORBIDDEN_IN_PRODUCTION');
}
