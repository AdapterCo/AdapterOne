import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Applied migrations are immutable: the runner refuses to start when a file's checksum differs from the
// one recorded in schema_migrations (MIGRATION_CHECKSUM_MISMATCH). Any change — even a comment or a
// product rename — must go into a NEW migration. Add the hash of each new file here once it is applied.
const FROZEN: Record<string, string> = {
  '0001_init.sql': '4006d83eb3d6307099543d2f786fcf76ea96fbe8fd03e76aa3a7ede6138a5f16',
  '0002_rls_grants.sql': '80cc63bd23fce4c6a7d94034839e78cf0116aca9991fb60e26ed496be46a13e3',
  '0003_shifts.sql': '6eaab241df19e7213e36f9b1f841e41e16b2681474743e25ff6b985bb50cedb5',
  '0004_shift_orders.sql': '7a5a7616cda8fdc457718fdc282e22717d96e974c8cb65f9efb1d7781066035c',
  '0005_coupons.sql': 'ae559b63e22b43c89707a43ce3a1f28fe660cdc7c7de5b8cc8555739eaf4ae6b',
  '0006_order_notes.sql': '006c79dee4659e26fc025c10c1b8644251fe2a2805509ad4f79feb42b3e4c540',
  '0007_product_info.sql': '8be004cbec97a9980c3d9937c7ef73c99f60119ad7d426429b03c9631dd5e400',
  '0008_product_availability.sql': 'f5f25ae24bab0b1a60a06d3c2fdb6b27bfb16eec597e4d853101d207268f1500',
  '0009_featured.sql': '7f6fe73cffd1bfa2b77547a4a25ca3166fced696ffb58f0fb79b859213aea4e4',
  '0010_price_promotions.sql': '0867c5552ce970a5167a80fa2bff5480d991a782f11d2a01045a258e630f19ac',
  '0011_price_changes.sql': 'dfcf207020080a967df42e3d9f2ee00cc1be1d5b8c9d0c1fc913995d83cac91d',
  '0012_modifiers.sql': '60f82ac446546cabe3f74a1472898da364fb1395a0f90cdb4301f45d565c735a',
  '0013_quantity_discounts.sql': '3793f27c8b20f71b482895aae2bbc669282a5c6d066d7c0b11f5b77b7043e445',
  '0014_promotion_hours.sql': '8e1480259832931e4441e8a268ae924694aebe9cc3310dacb385d2611b9b5852',
  '0015_readiness_grant.sql': '81c4602e6c78e389734e4e74496dbdeb47df81972be5c1e6e03aaabf1f03e25f',
  '0016_multibuy_offers.sql': '6036990db161f80941417a494076bdf29cf93214310796d40f41819265b9c7b1',
  '0017_account_security.sql': '57e1264a0e9c3958b01dbc9345f5e17547a73c1f933abe09f75a429f83aaecfa',
  '0018_combos.sql': '63957cafdfb69584617fe7de03a68d03ad2e7a1801bff768125784a853ee0c03',
  '0019_product_images.sql': '93249793c8f944ad70576b9bf0131f63acd870feeaffeb59b501a338e4fa5eb5',
  '0020_suspended_sales.sql': 'b9adf23facd62e402714c888496bd245f9e729fd73025b41994577f20994196c',
  '0021_operator_sales_index.sql': 'e05bbc9bf36b299f0ffeb9871b12e6b40f05c11f4507d1fb99080c939d10bdcb',
  '0022_device_maintenance.sql': 'df8d0265937fe158a9a362148c10f37d4c43285661abb3e2df7d4c91f5e0d4a9',
  '0023_branch_hours.sql': '347ef5af903c2b0a4a2f70af38476f2cd7fa7a18cf10e507848670dd54c5c6f2',
  '0024_member_invites.sql': 'acfe65fb9a43282b6cc35e717a95ad3a41a5135bdd3d73c7ca9b6aca9818ccb8',
  '0025_related_products.sql': 'd3d0c4285b58637043ccddb3682d2c369ebd71f6b0614b2b998df73ef6a9aba3',
  '0026_business_details.sql': 'a5bc4f305f4cc447e99d0a28c0c4552a89c1795ffbdf5c209e7ad70973df23a9',
  '0027_incident_resolution.sql': 'eef3a0415580f6d8388b7d50b57e1e4e413e50f910ceb2f7b9d1177268b47f50',
  '0028_order_search_indexes.sql': '18ee3300205a4727f1290108cd5113fb7bb07c6cfa306a84635facb1f1ce567f',
};

const dir = fileURLToPath(new URL('../../migrations/', import.meta.url));

test('applied migrations are never edited in place', () => {
  for (const [file, hash] of Object.entries(FROZEN)) {
    const actual = createHash('sha256').update(readFileSync(dir + file, 'utf8')).digest('hex');
    assert.equal(actual, hash, `${file} changed after being applied; create a new migration instead`);
  }
});

test('every migration file is registered as frozen', () => {
  const files = readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
  assert.deepEqual(files, Object.keys(FROZEN).sort(), 'register the hash of new migrations in FROZEN');
});
