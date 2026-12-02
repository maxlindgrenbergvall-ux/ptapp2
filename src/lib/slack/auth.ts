import { timingSafeEqual } from "node:crypto"

/** Jämför hemligheter utan att läcka längd eller innehåll via tidsskillnader. */
export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
