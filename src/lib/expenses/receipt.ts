import 'server-only'
import sharp from 'sharp'

/**
 * Receipt intake (spec §3.3). Receipts are PRIVATE: the result is stored in
 * Postgres (bytea) and served only by the admin-gated route — never written to
 * disk or the public uploads volume. Images are re-encoded (which also strips
 * metadata such as GPS) to WebP no larger than 1600px; PDFs are kept as-is up to
 * 5 MB after a magic-byte check. The client-sent MIME type is not trusted.
 */

export const MAX_IMAGE_INPUT_BYTES = 15 * 1024 * 1024
export const MAX_PDF_BYTES = 5 * 1024 * 1024
const MAX_EDGE = 1600

export class ReceiptError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ReceiptError'
  }
}

export interface ProcessedReceipt {
  mime: 'image/webp' | 'application/pdf'
  bytes: Buffer
}

export async function processReceipt(file: File): Promise<ProcessedReceipt> {
  if (file.size === 0) throw new ReceiptError('The receipt file is empty.')
  if (file.size > MAX_IMAGE_INPUT_BYTES) throw new ReceiptError('Receipt is larger than 15 MB.')
  const input = Buffer.from(await file.arrayBuffer())

  if (input.subarray(0, 5).toString('latin1') === '%PDF-') {
    if (input.length > MAX_PDF_BYTES) throw new ReceiptError('PDF receipts must be 5 MB or less.')
    return { mime: 'application/pdf', bytes: input }
  }

  try {
    const bytes = await sharp(input, { limitInputPixels: 80_000_000 })
      .rotate() // honor EXIF orientation before metadata is dropped
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer()
    return { mime: 'image/webp', bytes }
  } catch {
    throw new ReceiptError('Unsupported receipt. Upload a JPEG, PNG, WebP or PDF.')
  }
}
