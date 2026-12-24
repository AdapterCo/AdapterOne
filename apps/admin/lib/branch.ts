import 'server-only';
import { cache } from 'react';
import { api } from './api';
import { pickBranch } from './nav.mjs';
import { getBranchPreference } from './session';

export interface Branch { id: string; name: string; timezone: string }

/** Stores of the company and the one picked in the top bar ('' = all). `query` goes at the end of a listing path. */
export const branchScope = cache(async () => {
  const branches = await api<Branch[]>('GET', '/v1/admin/branches');
  const branchId = pickBranch(branches, await getBranchPreference());
  return { branches, branchId, query: branchId ? `?branchId=${branchId}` : '' };
});
