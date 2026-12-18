import type { CsvMapping } from '@/lib/db/schema'
import { detectHeader, parseCsv, splitCsv } from '@/lib/expenses/csv'
import { fingerprintRows, normalizeDescription } from '@/lib/expenses/fingerprint'
import { parseMoneyToCents, parseStatementDate } from '@/lib/expenses/money'
import { looksLikeOfx, parseOfx } from '@/lib/expenses/ofx'
import { describe, expect, it } from 'vitest'

describe('parseMoneyToCents', () => {
  it.each([
    ['12.34', 1234],
    ['-12.34', -1234],
    ['$1,234.56', 123456],
    ['(45.10)', -4510],
    ['12.00-', -1200],
    ['$-7.5', -750],
    ['.99', 99],
    ['3', 300],
    ['1.005', 101],
    ['1.004', 100],
    ['+5.00', 500]
  ])('%s → %i', (raw, cents) => {
    expect(parseMoneyToCents(raw)).toBe(cents)
  })

  it.each(['', 'abc', '1.234,56', '12,34', '$', '1,23.00'])('rejects %j', (raw) => {
    expect(parseMoneyToCents(raw)).toBeNull()
  })
})

describe('parseStatementDate', () => {
  it.each([
    ['2026-12-01', 'auto', '2026-12-01'],
    ['2026-12-01T10:00:00', 'auto', '2026-12-01'],
    ['12/01/2026', 'auto', '2026-12-01'],
    ['1/5/26', 'auto', '2026-01-05'],
    ['25/12/2026', 'auto', '2026-12-25'],
    ['01/12/2026', 'dmy', '2026-12-01'],
    ['20261201', 'auto', '2026-12-01']
  ] as const)('%s (%s) → %s', (raw, fmt, want) => {
    expect(parseStatementDate(raw, fmt)).toBe(want)
  })

  it('rejects impossible dates', () => {
    expect(parseStatementDate('02/30/2026')).toBeNull()
    expect(parseStatementDate('hello')).toBeNull()
  })
})

describe('splitCsv', () => {
  it('handles quotes, escaped quotes, embedded commas/newlines, CRLF and BOM', () => {
    const text = '﻿Date,Description,Amount\r\n12/01/2026,"MARRIOTT, ""DT""\nNOLA",-120.00\r\n'
    expect(splitCsv(text)).toEqual([
      ['Date', 'Description', 'Amount'],
      ['12/01/2026', 'MARRIOTT, "DT"\nNOLA', '-120.00']
    ])
  })

  it('detects tab and semicolon delimiters', () => {
    expect(splitCsv('a\tb\n1\t2')).toEqual([
      ['a', 'b'],
      ['1', '2']
    ])
    expect(splitCsv('a;b\n1;2')).toEqual([
      ['a', 'b'],
      ['1', '2']
    ])
  })
})

describe('detectHeader', () => {
  it('skips a bank preamble', () => {
    const text =
      'Account Summary\nBeginning balance,100\nDate,Description,Amount\n12/01/2026,X,-1\n'
    expect(detectHeader(text).headers).toEqual(['Date', 'Description', 'Amount'])
  })
})

describe('parseCsv', () => {
  const single: CsvMapping = {
    date: 'Date',
    description: 'Description',
    amount: 'Amount',
    dateFormat: 'auto',
    invertAmount: false
  }

  it('parses a single signed amount column', () => {
    const text = [
      'Date,Description,Amount',
      '12/01/2026,MARRIOTT NEW ORLEANS,-450.00',
      '12/02/2026,SQUARE DEPOSIT,"1,200.00"',
      '12/03/2026,ZERO ROW,0.00'
    ].join('\n')
    const r = parseCsv(text, single)
    expect(r.issues).toEqual([])
    expect(r.rows).toEqual([
      {
        postedOn: '2026-12-01',
        description: 'MARRIOTT NEW ORLEANS',
        amountCents: -45000,
        externalId: null
      },
      {
        postedOn: '2026-12-02',
        description: 'SQUARE DEPOSIT',
        amountCents: 120000,
        externalId: null
      }
    ])
  })

  it('parses separate debit/credit columns (header matched case-insensitively, after a preamble)', () => {
    const mapping: CsvMapping = {
      date: 'posting date',
      description: 'Details',
      debit: 'Debit',
      credit: 'Credit',
      dateFormat: 'auto',
      invertAmount: false
    }
    const text = [
      'Statement for card 1234',
      'Posting Date,Details,Debit,Credit',
      '2026-12-05,SHELL OIL 123,45.10,',
      '2026-12-06,PAYMENT THANK YOU,,500.00',
      'bad-date,X,1.00,'
    ].join('\n')
    const r = parseCsv(text, mapping)
    expect(r.rows.map((x) => x.amountCents)).toEqual([-4510, 50000])
    expect(r.issues).toHaveLength(1)
    expect(r.issues[0]?.line).toBe(5)
  })

  it('inverts card exports that list charges as positive', () => {
    const r = parseCsv('Date,Description,Amount\n12/01/2026,HOTEL,120.00', {
      ...single,
      invertAmount: true
    })
    expect(r.rows[0]?.amountCents).toBe(-12000)
  })

  it('reports a missing mapped column instead of throwing', () => {
    const r = parseCsv('When,What,How much\n1/1/2026,X,1', single)
    expect(r.rows).toEqual([])
    expect(r.issues[0]?.message).toMatch(/mapped columns/)
  })
})

const OFX_SGML = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:USASCII

<OFX>
<SIGNONMSGSRSV1><SONRS><STATUS><CODE>0<SEVERITY>INFO</STATUS><DTSERVER>20261210</SONRS></SIGNONMSGSRSV1>
<BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>USD
<BANKTRANLIST>
<DTSTART>20261201<DTEND>20261210
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261201120000[-6:CST]
<TRNAMT>-120.50
<FITID>2026120100001
<NAME>MARRIOTT NOLA
<MEMO>HOTEL &amp; SUITES
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261202
<TRNAMT>1500.00
<FITID>2026120200002
<NAME>SQUARE INC
</STMTTRN>
</BANKTRANLIST>
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`

const OFX_XML = `<?xml version="1.0" encoding="UTF-8"?>
<?OFX OFXHEADER="200" VERSION="220" SECURITY="NONE"?>
<OFX>
  <CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS>
    <BANKTRANLIST>
      <STMTTRN>
        <TRNTYPE>DEBIT</TRNTYPE>
        <DTPOSTED>20261205000000.000</DTPOSTED>
        <TRNAMT>-45.10</TRNAMT>
        <FITID>FIT-9</FITID>
        <NAME>SHELL OIL 57444</NAME>
        <MEMO>SHELL OIL 57444</MEMO>
      </STMTTRN>
    </BANKTRANLIST>
  </CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1>
</OFX>`

// QFX = OFX 1.x with an Intuit block.
const QFX = OFX_SGML.replace('<OFX>', '<OFX>\n<INTU.BID>3000\n')

describe('parseOfx', () => {
  it('parses OFX 1.x SGML (unclosed leaf tags, entities, memo appended)', () => {
    const r = parseOfx(OFX_SGML)
    expect(r.issues).toEqual([])
    expect(r.rows).toEqual([
      {
        postedOn: '2026-12-01',
        description: 'MARRIOTT NOLA HOTEL & SUITES',
        amountCents: -12050,
        externalId: '2026120100001'
      },
      {
        postedOn: '2026-12-02',
        description: 'SQUARE INC',
        amountCents: 150000,
        externalId: '2026120200002'
      }
    ])
  })

  it('parses OFX 2.x XML credit-card statements (memo not duplicated)', () => {
    expect(parseOfx(OFX_XML).rows).toEqual([
      {
        postedOn: '2026-12-05',
        description: 'SHELL OIL 57444',
        amountCents: -4510,
        externalId: 'FIT-9'
      }
    ])
  })

  it('parses QFX', () => {
    expect(looksLikeOfx(QFX)).toBe(true)
    expect(parseOfx(QFX).rows).toHaveLength(2)
  })

  it('rejects non-OFX text', () => {
    expect(looksLikeOfx('Date,Description,Amount')).toBe(false)
    expect(parseOfx('Date,Amount').issues[0]?.message).toMatch(/Not an OFX/)
  })
})

describe('fingerprintRows', () => {
  const row = (d: string, desc: string, cents: number, fitid: string | null = null) => ({
    postedOn: d,
    description: desc,
    amountCents: cents,
    externalId: fitid
  })

  it('uses the FITID when present', () => {
    expect(fingerprintRows([row('2026-12-01', 'X', -1, 'ABC')])).toEqual(['fitid:ABC'])
  })

  it('is stable for a re-imported file (0 new rows)', () => {
    const file = [row('2026-12-01', 'Marriott  NOLA', -100), row('2026-12-02', 'Shell', -50)]
    const first = new Set(fingerprintRows(file))
    const again = fingerprintRows(file.map((r) => ({ ...r })))
    expect(again.filter((f) => !first.has(f))).toHaveLength(0)
  })

  it('keeps two identical same-day charges', () => {
    const prints = fingerprintRows([
      row('2026-12-01', 'STARBUCKS', -575),
      row('2026-12-01', 'starbucks', -575)
    ])
    expect(new Set(prints).size).toBe(2)
  })

  it('normalizes descriptions', () => {
    expect(normalizeDescription('  Marriott*NOLA  #123 ')).toBe('MARRIOTT NOLA 123')
  })
})
