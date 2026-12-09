/**
 * Kom igång (v88): enheten minns om den senast användes av en PT eller en
 * klient, så att rätt panel öppnas direkt nästa gång. Bara ordet "pt" eller
 * "client" sparas (localStorage) – inget om personen.
 */
export type StartRole = "client" | "pt"
export const START_ROLE_KEY = "coavira:start-role"
/** Sätts före första målningen när ett minne finns, så att väljaren inte blinkar förbi. */
export const START_REMEMBERED_CLASS = "start-remembered"
export const START_ROLE_SCRIPT = `try{var r=localStorage.getItem("${START_ROLE_KEY}");if(r==="pt"||r==="client")document.documentElement.classList.add("${START_REMEMBERED_CLASS}")}catch(e){}`

export function readStartRole(): StartRole | null {
  try {
    const v = window.localStorage.getItem(START_ROLE_KEY)
    return v === "pt" || v === "client" ? v : null
  } catch {
    return null
  }
}

export function rememberStartRole(role: StartRole) {
  try {
    window.localStorage.setItem(START_ROLE_KEY, role)
  } catch {
    // Privat läge e.d. – väljaren visas som vanligt.
  }
}
