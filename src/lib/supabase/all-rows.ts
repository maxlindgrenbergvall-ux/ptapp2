/** Supabase svarar med högst 1 000 rader per fråga (inställningen "Max rows"), även om man ber om fler. */
const PAGE = 1000

interface Page<T, E> {
  data: T[] | null
  error: E | null
  status?: number
}

/**
 * Hämtar alla rader, en sida i taget. Utan detta klipps långa listor tyst vid 1 000
 * rader – t.ex. saknades de nyaste chattmeddelandena. Frågan måste ha en entydig
 * sortering (avsluta med primärnyckeln), annars kan rader hoppas över mellan sidorna.
 */
export async function allRows<T, E>(query: (from: number, to: number) => PromiseLike<Page<T, E>>, max = 50_000): Promise<Page<T, E>> {
  const rows: T[] = []
  for (let from = 0; from < max; from += PAGE) {
    const res = await query(from, Math.min(from + PAGE, max) - 1)
    if (res.error || !res.data) return { data: null, error: res.error, status: res.status }
    rows.push(...res.data)
    if (res.data.length < PAGE) break
  }
  return { data: rows, error: null }
}
