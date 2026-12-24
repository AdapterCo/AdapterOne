import { unstable_rethrow } from 'next/navigation';
import { ApiError, apiBytes } from '@/lib/api';

/** CAT-005: product photo for the panel. Authorization is the API's, from the session cookie. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    return new Response(await apiBytes(`/v1/admin/products/${encodeURIComponent(id)}/image`), {
      headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' },
    });
  } catch (e) {
    unstable_rethrow(e);
    return new Response(null, { status: e instanceof ApiError ? e.status : 500 });
  }
}
