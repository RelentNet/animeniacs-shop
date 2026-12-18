import { parseMoneyToCents, parseStatementDate } from './money'
import type { ParseResult, ParsedTxn } from './types'

/**
 * PURE OFX / QFX parser. Handles both OFX 1.x (SGML: leaf tags are NOT closed,
 * e.g. `<TRNAMT>-12.34`) and OFX 2.x (XML: `<TRNAMT>-12.34</TRNAMT>`); QFX is
 * OFX with an Intuit header. We only read the `<STMTTRN>` blocks (bank AND
 * credit-card statements use them). The text is untrusted; nothing here
 * evaluates or renders it.
 */

export function looksLikeOfx(text: string): boolean {
  const head = text.slice(0, 4000)
  return /OFXHEADER/i.test(head) || /<OFX>/i.test(text.slice(0, 20000)) || /<\?OFX/i.test(head)
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&amp;/gi, '&')
}

/** Leaf value: `<TAG>value` up to the next tag or line break (SGML or XML). */
function leaf(block: string, tag: string): string | null {
  const m = new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i').exec(block)
  if (!m) return null
  const v = decodeEntities((m[1] ?? '').trim())
  return v === '' ? null : v
}

export function parseOfx(text: string): ParseResult {
  if (!looksLikeOfx(text)) {
    return { rows: [], issues: [{ line: 1, message: 'Not an OFX/QFX file.' }] }
  }
  const rows: ParsedTxn[] = []
  const issues: ParseResult['issues'] = []
  const blocks = text.split(/<STMTTRN>/i).slice(1)
  blocks.forEach((raw, i) => {
    const block = raw.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0] ?? ''
    const n = i + 1
    const dt = leaf(block, 'DTPOSTED') ?? leaf(block, 'DTUSER')
    const postedOn = dt ? parseStatementDate(dt.slice(0, 8), 'ymd') : null
    if (!postedOn) {
      issues.push({ line: n, message: `Transaction ${n}: unreadable date` })
      return
    }
    const amount = parseMoneyToCents(leaf(block, 'TRNAMT'))
    if (amount === null) {
      issues.push({ line: n, message: `Transaction ${n}: unreadable amount` })
      return
    }
    if (amount === 0) return
    const name = leaf(block, 'NAME') ?? leaf(block, 'PAYEE') ?? ''
    const memo = leaf(block, 'MEMO') ?? ''
    const description =
      [name, memo && !name.toUpperCase().includes(memo.toUpperCase()) ? memo : '']
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 500) || '(no description)'
    rows.push({
      postedOn,
      description,
      amountCents: amount,
      externalId: leaf(block, 'FITID')?.slice(0, 255) ?? null
    })
  })
  return { rows, issues }
}
