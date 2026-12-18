import { requireAdmin } from '@/lib/auth/require-admin'
import { getReceipt } from '@/lib/db/queries/expenses'

// Route handlers are NOT covered by the (admin) layout gate — check here.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * Serve a private receipt to an admin. Only our own re-encoded WebP or a PDF is
 * ever stored; headers still lock it down: no sniffing, never cached, and a
 * sandboxed CSP on images. PDFs skip `sandbox` because Chrome's PDF viewer
 * refuses to render a sandboxed document; it runs PDFs in its own isolated
 * viewer, not with our origin's privileges.
 */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  if (!(await requireAdmin())) return new Response('Not authorized.', { status: 403 })
  const receipt = await getReceipt(params.id)
  if (!receipt) return new Response('Not found.', { status: 404 })
  const mime = receipt.mime === 'application/pdf' ? 'application/pdf' : 'image/webp'
  const ext = mime === 'application/pdf' ? 'pdf' : 'webp'
  return new Response(new Uint8Array(receipt.bytes), {
    headers: {
      'Content-Type': mime,
      'Content-Length': String(receipt.bytes.length),
      'Content-Disposition': `inline; filename="receipt-${receipt.id}.${ext}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...(ext === 'webp'
        ? {
            'Content-Security-Policy':
              "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox"
          }
        : {})
    }
  })
}
