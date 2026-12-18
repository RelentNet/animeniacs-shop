'use client'

import { StatusLine, SubmitButton } from '@/app/(admin)/admin/_components/ui'
import type { ActionState } from '@/app/(admin)/admin/_components/ui-classes'
import { suggestCon } from '@/lib/expenses/cons'
import { formatTenths, mileageValueCents, tripMilesTenths } from '@/lib/expenses/mileage'
import { formatMoney } from '@/lib/expenses/money'
import { useEffect, useRef, useState } from 'react'
import { useFormState } from 'react-dom'
import { createTripAction } from '../actions'

export interface TripConOption {
  id: string
  name: string
  startDate: string
  endDate: string
}

function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date())
}

/**
 * Mobile-first trip logger: big single-column fields, numeric keypads, a live
 * miles/value readout, and a warning when the trip's year has no IRS rate.
 */
export function TripForm({
  cons,
  rates,
  lastVehicle
}: {
  cons: TripConOption[]
  rates: Record<number, string>
  lastVehicle: string
}) {
  const [state, action] = useFormState<ActionState, FormData>(createTripAction, {})
  const ref = useRef<HTMLFormElement>(null)
  const [tripOn, setTripOn] = useState(today())
  const [useOdometer, setUseOdometer] = useState(false)
  const [miles, setMiles] = useState('')
  const [odoStart, setOdoStart] = useState('')
  const [odoEnd, setOdoEnd] = useState('')
  const [roundTrip, setRoundTrip] = useState(true)
  const [conId, setConId] = useState(suggestCon(today(), cons) ?? '')
  const [conTouched, setConTouched] = useState(false)

  useEffect(() => {
    if (state.ok) {
      ref.current?.reset()
      setMiles('')
      setOdoStart('')
      setOdoEnd('')
    }
  }, [state])

  const year = Number(tripOn.slice(0, 4))
  const rate = rates[year] ?? null
  const computed = tripMilesTenths(
    useOdometer
      ? { odometerStart: odoStart || null, odometerEnd: odoEnd || null, roundTrip }
      : { miles, roundTrip }
  )
  const value = computed.tenths !== undefined ? mileageValueCents(computed.tenths, rate) : null

  const label = 'field-label mb-1'
  const input = 'field-input !py-3 text-base'
  return (
    <form ref={ref} action={action} className="mx-auto grid max-w-md gap-4">
      <label>
        <span className={label}>Date</span>
        <input
          name="tripOn"
          type="date"
          required
          value={tripOn}
          onChange={(e) => {
            setTripOn(e.target.value)
            if (!conTouched) setConId(suggestCon(e.target.value, cons) ?? '')
          }}
          className={input}
        />
      </label>
      {!rate && (
        <p className="alert alert-warn">
          No IRS rate for {Number.isFinite(year) ? year : 'this year'} yet. The trip is saved, but
          it has no value until you add the rate below.
        </p>
      )}
      <label>
        <span className={label}>From</span>
        <input name="fromPlace" required maxLength={200} defaultValue="Studio" className={input} />
      </label>
      <label>
        <span className={label}>To</span>
        <input
          name="toPlace"
          required
          maxLength={200}
          placeholder="Convention center"
          className={input}
        />
      </label>
      <label>
        <span className={label}>Purpose</span>
        <input
          name="purpose"
          required
          maxLength={300}
          placeholder="Con load-in"
          className={input}
        />
      </label>

      <div className="flex gap-2 text-sm">
        <button
          type="button"
          onClick={() => setUseOdometer(false)}
          className={useOdometer ? 'btn-ghost flex-1' : 'btn-neon flex-1'}
        >
          Miles
        </button>
        <button
          type="button"
          onClick={() => setUseOdometer(true)}
          className={useOdometer ? 'btn-neon flex-1' : 'btn-ghost flex-1'}
        >
          Odometer
        </button>
      </div>
      {useOdometer ? (
        <div className="grid grid-cols-2 gap-3">
          <label>
            <span className={label}>Start</span>
            <input
              name="odometerStart"
              inputMode="decimal"
              required
              value={odoStart}
              onChange={(e) => setOdoStart(e.target.value)}
              className={input}
            />
          </label>
          <label>
            <span className={label}>End</span>
            <input
              name="odometerEnd"
              inputMode="decimal"
              required
              value={odoEnd}
              onChange={(e) => setOdoEnd(e.target.value)}
              className={input}
            />
          </label>
        </div>
      ) : (
        <label>
          <span className={label}>Miles (one way)</span>
          <input
            name="miles"
            inputMode="decimal"
            required
            value={miles}
            onChange={(e) => setMiles(e.target.value)}
            className={input}
          />
        </label>
      )}
      <label className="flex items-center gap-3 text-base text-bone">
        <input
          type="checkbox"
          name="roundTrip"
          checked={roundTrip}
          onChange={(e) => setRoundTrip(e.target.checked)}
          className="h-5 w-5"
        />
        Round trip (doubles the miles)
      </label>
      <p className="font-mono text-sm text-muted">
        {computed.tenths !== undefined
          ? `${formatTenths(computed.tenths)} mi${value !== null ? ` · ${formatMoney(value)}` : ''}`
          : '—'}
      </p>

      <label>
        <span className={label}>Con (optional)</span>
        <select
          name="conId"
          value={conId}
          onChange={(e) => {
            setConId(e.target.value)
            setConTouched(true)
          }}
          className={input}
        >
          <option value="">— none —</option>
          {cons.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.startDate})
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className={label}>Vehicle (optional)</span>
        <input name="vehicle" maxLength={100} defaultValue={lastVehicle} className={input} />
      </label>
      <SubmitButton className="btn-neon !py-3 text-base">Log trip</SubmitButton>
      <StatusLine state={state} />
    </form>
  )
}
