/**
 * Kom igång (v88): enheten minns om den senast användes av en PT eller en
 * klient, så att rätt panel öppnas direkt nästa gång. Bara ordet "pt" eller
 * "client" sparas (localStorage) – inget om personen.
 */
export type StartRole = "client" | "pt"
export const START_ROLE_KEY = "coavira:start-role"
/** Sätts före första målningen när ett minne finns, så att väljaren inte blinkar förbi. */
export const START_REMEMBERED_CLASS = "start-remembered"
/** v89: "1" när panelen ska öppnas direkt nästa gång; "0" när man backade ut till valet. */
export const START_OPEN_KEY = "coavira:start-open"
export const START_ROLE_SCRIPT = `try{var r=localStorage.getItem("${START_ROLE_KEY}");if((r==="pt"||r==="client")&&localStorage.getItem("${START_OPEN_KEY}")!=="0")document.documentElement.classList.add("${START_REMEMBERED_CLASS}")}catch(e){}`

export function readStartRole(): StartRole | null {
  try {
    const v = window.localStorage.getItem(START_ROLE_KEY)
    return v === "pt" || v === "client" ? v : null
  } catch {
    return null
  }
}

/** Rollen som ska öppnas direkt – null om man senast backade ut till valet. */
export function readStartRoleToOpen(): StartRole | null {
  try {
    return window.localStorage.getItem(START_OPEN_KEY) === "0" ? null : readStartRole()
  } catch {
    return null
  }
}

/** v89: bakåtpilen – stanna på valet även efter omladdning (rollen minns fortfarande för "Senast"). */
export function forgetStartPanel() {
  try {
    window.localStorage.setItem(START_OPEN_KEY, "0")
  } catch {
    // ignoreras
  }
}

export function rememberStartRole(role: StartRole) {
  try {
    window.localStorage.setItem(START_ROLE_KEY, role)
    window.localStorage.setItem(START_OPEN_KEY, "1")
  } catch {
    // Privat läge e.d. – väljaren visas som vanligt.
  }
}
