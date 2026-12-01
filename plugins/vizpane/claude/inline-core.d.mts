export type MermaidBlock = { source: string; start: number; end: number }
export type Cell = { width: number; aspect: number }
export function mermaidBlocks(text: string): MermaidBlock[]
export type ReplyPart = { text: string } | { block: number }
export function splitBlocks(text: string, okFlags: boolean[]): ReplyPart[]
export function fitCells(
  width: number,
  height: number,
  viewport: { columns: number; rows: number },
  cell: Cell,
): { columns: number; rows: number; scale: number }
export function hashSource(text: string): string
export function base64Size(b64: string): number
export type SizeBudget = {
  hold(key: string, size: number): string[]
  touch(key: string): void
  readonly total: number
}
export function sizeBudget(budget: number): SizeBudget
export const LEGIBLE_SCALE: number
export const MAX_COLUMNS: number
export const MAX_ROWS: number
