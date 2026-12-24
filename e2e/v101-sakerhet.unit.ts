// v101: sidvis hämtning (Supabase ger högst 1 000 rader per fråga) och säkra omdirigeringar.
import { DASHBOARD_PATH, safeNext } from "../src/lib/auth-redirect"
import { allRows } from "../src/lib/supabase/all-rows"

let failed = 0
const check = (ok: boolean, name: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}`)
  if (!ok) failed++
}

async function main() {
  const table = (n: number) => {
    const calls: number[] = []
    return {
      calls,
      query: async (from: number, to: number) => {
        calls.push(from)
        return { data: Array.from({ length: n }, (_, i) => i).slice(from, Math.min(to + 1, from + 1000)), error: null }
      },
    }
  }
  const small = table(12)
  check((await allRows(small.query)).data?.length === 12 && small.calls.length === 1, "kort lista: en enda fråga")
  const big = table(2500)
  const all = (await allRows(big.query)).data
  check(all?.length === 2500 && all.at(-1) === 2499 && new Set(all).size === 2500, "2 500 rader: alla kommer med, inga dubbletter")
  check((await allRows(table(1000).query)).data?.length === 1000, "exakt 1 000 rader")
  check((await allRows(table(5000).query, 1500)).data?.length === 1500, "taket respekteras")
  const err = await allRows(async (from) => (from ? { data: null, error: { code: "x" }, status: 503 } : { data: Array<number>(1000).fill(0), error: null }))
  check(err.data === null && err.error?.code === "x" && err.status === 503, "fel på en senare sida ger fel, inte en halv lista")

  for (const bad of ["https://evil.se", "//evil.se", "/\\evil.se", "/\t/evil.se", "/\n/evil.se", "", null]) check(safeNext(bad) === DASHBOARD_PATH, `stoppas: ${JSON.stringify(bad)}`)
  for (const good of ["/", "/klient/hem?x=1", "/pt#a"]) check(safeNext(good) === good, `tillåts: ${good}`)
  if (failed) process.exit(1)
}
void main()
