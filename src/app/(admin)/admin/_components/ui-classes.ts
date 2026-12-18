/**
 * Shared table/class constants + types for the expenses / mileage / cons admin
 * pages. Plain module (no 'use client') so server components can import it.
 */
export const th = 'px-3 py-2 text-left font-medium whitespace-nowrap text-muted'
export const thNum = 'px-3 py-2 text-right font-medium whitespace-nowrap text-muted'
export const td = 'px-3 py-2 align-top'
export const tdNum = 'px-3 py-2 text-right font-mono whitespace-nowrap align-top'
export const tableClass = 'w-full border-collapse text-sm'
export const rowClass = 'border-t border-line'

export interface ActionState {
  ok?: string
  error?: string
}

/** A select option list entry. */
export interface Option {
  id: string
  name: string
}
