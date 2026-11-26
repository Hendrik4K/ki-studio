import type { PersistStorage, StorageValue } from "zustand/middleware"

/**
 * Where the Fashion-Werkstatt keeps its workflows: in the KI-Studio on this PC
 * (~/ki-studio/werkstatt-ablaeufe.json, written by the bridge), not in the browser – every
 * browser and window sees the same workflows.
 *
 * Until the studio's copy has been read, nothing is written: a browser that starts with the
 * default recipes must never overwrite the saved workflows. Changes are sent a moment later in
 * one piece (a run patches its blocks many times a second), and once more when the page closes.
 *
 * Several windows (and browsers) work on the same workflows: each one remembers a fingerprint of
 * every workflow and every entry as the studio last had them for it, and tells the bridge which
 * ones it changed itself. The bridge takes only those from it and keeps its own copy of all the
 * others – a window that is behind never writes another window's newer results back.
 *
 * Before this, every browser kept its own copy in localStorage. The first time a browser loads
 * this, the workflows only it knows are handed over to the studio once; its old copy stays in
 * localStorage untouched, as a backup.
 */

const ROUTE = "/api/werkstatt-ablaeufe"
/** set in a browser once its own workflows went over to the studio */
const HANDED_OVER = "ki.fashion-werkstatt.ins-studio"
const DELAY = 400

type Saved = {
  state: {
    entries?: { id: string }[]
    flows?: Record<string, unknown>
  } & Record<string, unknown>
  version?: number
}

/** this window (one page load) – the studio's copy says which window wrote it last */
const WINDOW = Math.random().toString(36).slice(2, 10)
/** a window that wrote within this many seconds is still at work (a hidden one writes slowly) */
const ALIVE_S = 90
/** this tab's window before a reload (sessionStorage keeps it for the tab, not for other tabs):
    its run, its last write and its sign of life are this window's own – a reload while a step
    computed takes the step's job up again instead of waiting for a window that is gone */
const VORIGES = "ki.fashion-werkstatt.voriges-fenster"
let voriges: string | null | undefined
let vorigesGemerkt = false

function vorigesFenster(): string | null {
  if (voriges === undefined)
    try {
      voriges = sessionStorage.getItem(VORIGES)
      // read once: a tab duplicated later must not count this tab's old window as its own
      sessionStorage.removeItem(VORIGES)
    } catch {
      voriges = null
    }
  return voriges
}

/** on leaving (a reload): the next page load of this tab knows this window was its own */
function vorigesMerken() {
  if (vorigesGemerkt || typeof window === "undefined") return
  vorigesGemerkt = true
  vorigesFenster()
  window.addEventListener("pagehide", () => {
    try {
      sessionStorage.setItem(VORIGES, WINDOW)
    } catch {
      // without sessionStorage a reload waits as before
    }
  })
  // back from the browser's page cache: this window lives on, nothing to hand over
  window.addEventListener("pageshow", (event) => {
    if (event.persisted)
      try {
        sessionStorage.removeItem(VORIGES)
      } catch {
        // nothing
      }
  })
}

let loaded = false
/** who wrote the studio's copy last, and when (seconds) – as last read */
let lastWriter: { fenster?: string; geaendert?: number; laeufer?: string[] } = {}
/** the last state the studio has – the same again is not sent */
let saved: string | null = null
let pending: string | null = null
let timer: number | undefined
let leaving = false
/** when the studio's copy this window builds on was written (seconds) – another window that wrote
    since makes the bridge merge instead of overwrite */
let basis: number | undefined
/** each workflow and entry as the studio last had it for this window (a fingerprint) – what
    differs now was changed here; an entry missing now was deleted here */
let prints: { flows: Map<string, string>; entries: Map<string, string> } = {
  flows: new Map(),
  entries: new Map(),
}
/** called when the bridge kept a newer copy of something from another window */
let newer: (() => void) | undefined
let lastNewer = 0

/** What loading itself changes (the progress of a block at work, a question nobody waits for any
    more) does not count as a change of this window. */
const print = (value: unknown) =>
  JSON.stringify(value, (key, v) =>
    key === "progress" || key === "question" ? undefined : v
  )

function printsOf(json: string | null) {
  const flows = new Map<string, string>()
  const entries = new Map<string, string>()
  if (json)
    try {
      const value = JSON.parse(json) as Saved
      for (const [id, flow] of Object.entries(value.state?.flows ?? {}))
        flows.set(id, print(flow))
      for (const entry of value.state?.entries ?? [])
        entries.set(entry.id, print(entry))
    } catch {
      // nothing known: everything counts as changed here
    }
  return { flows, entries }
}

/** What goes to the studio: the whole state, the window, what it builds on, and which workflows and
    entries it changed or deleted itself – the bridge keeps its own copy of everything else. */
function payload(body: string) {
  const now = printsOf(body)
  const changed = (was: Map<string, string>, is: Map<string, string>) =>
    [...is].filter(([id, value]) => was.get(id) !== value).map(([id]) => id)
  const entfernt = [...prints.entries.keys()].filter(
    (id) => !now.entries.has(id)
  )
  return `{"fenster":"${WINDOW}","basis":${basis ?? null},"entfernt":${JSON.stringify(entfernt)},"geaendert_ablaeufe":${JSON.stringify(changed(prints.flows, now.flows))},"geaendert_eintraege":${JSON.stringify(changed(prints.entries, now.entries))},"daten":${body}}`
}

/** The sidebar reads the workflows again when the bridge kept something newer – when it is safe. */
export function whenStudioNewer(handler: (() => void) | undefined) {
  newer = handler
}

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function localCopy(name: string): Saved | null {
  const raw = readLocal(name)
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Saved
    return value?.state ? value : null
  } catch {
    return null
  }
}

/** The workflows of this browser that the studio does not have yet, added to the studio's. */
function withOwn(studio: Saved | null, own: Saved | null): Saved | null {
  if (!own) return studio
  if (!studio) return own
  const entries = [...(studio.state.entries ?? [])]
  const flows = { ...(studio.state.flows ?? {}) }
  let added = false
  for (const entry of own.state.entries ?? []) {
    if (entries.some((e) => e.id === entry.id)) continue
    entries.push(entry)
    const flow = own.state.flows?.[entry.id]
    if (flow) flows[entry.id] = flow
    added = true
  }
  return added
    ? { ...studio, state: { ...studio.state, entries, flows } }
    : studio
}

async function send(body: string): Promise<boolean> {
  try {
    const response = await fetch(ROUTE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload(body),
      keepalive: body.length < 60_000,
    })
    if (!response.ok) return false
    const answer = (await response.json().catch(() => null)) as {
      geaendert?: number
      neuer?: string[]
      neuer_eintraege?: string[]
    } | null
    if (typeof answer?.geaendert === "number") basis = answer.geaendert
    // what this window sent is now the studio's for it – except what the bridge kept newer: that
    // stays "unchanged here", so it is not sent back until this window really changes it
    const sent = printsOf(body)
    const keep = (
      now: Map<string, string>,
      was: Map<string, string>,
      ids?: string[]
    ) => {
      for (const id of ids ?? []) {
        const before = was.get(id)
        if (before === undefined) now.delete(id)
        else now.set(id, before)
      }
    }
    keep(sent.flows, prints.flows, answer?.neuer)
    keep(sent.entries, prints.entries, answer?.neuer_eintraege)
    prints = sent
    // read again (when safe) – not more often than every few seconds, while another window runs
    if (
      (answer?.neuer?.length || answer?.neuer_eintraege?.length) &&
      Date.now() - lastNewer > 3000
    ) {
      lastNewer = Date.now()
      newer?.()
    }
    return true
  } catch {
    return false
  }
}

async function flush() {
  timer = undefined
  const body = pending
  if (body === null) return
  pending = null
  if (body === saved) return
  if (await send(body)) {
    saved = body
    return
  }
  // the bridge is restarting or away: try again shortly – a newer change takes its place
  pending ??= body
  timer ??= window.setTimeout(() => void flush(), 3000)
}

function onLeave() {
  if (pending === null || pending === saved) return
  // the page closes: send what is left in one go, it may outlive the page
  navigator.sendBeacon(
    ROUTE,
    new Blob([payload(pending)], { type: "application/json" })
  )
  saved = pending
  pending = null
}

/** Another window wrote the workflows a moment ago – a run there may still be going: this window
    must not take up its jobs as if they were left over from a reload. */
export function anotherWindowAtWork() {
  const { fenster, geaendert, laeufer } = lastWriter
  // this tab before its reload is no other window (its run ended with the page)
  const fremd = (f: string) => f !== WINDOW && f !== vorigesFenster()
  // a window running a workflow says so every few seconds (runningHere), even while a long step
  // (a Blender render) changes nothing to save – the bridge lists who did lately
  if (laeufer?.some(fremd)) return true
  return (
    !!fenster &&
    fremd(fenster) &&
    !!geaendert &&
    Date.now() / 1000 - geaendert < ALIVE_S
  )
}

/** This window runs a workflow (`fertig`: it stopped): told to the bridge every few seconds while
    a run goes on, so a second window or a reloaded one does not run the same jobs again. */
export function runningHere(fertig = false) {
  void fetch("/api/werkstatt-laeufer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fenster: WINDOW, fertig }),
    keepalive: fertig,
  }).catch(() => undefined)
}

/** Something not yet in the studio – reading the studio's copy again would lose it. */
export function unsavedWorkshopChanges() {
  return pending !== null || timer !== undefined
}

export function studioStorage<T>(): PersistStorage<T> {
  return {
    getItem: async (name) => {
      // during SSR nothing is read: the browser loads the workflows itself
      if (typeof window === "undefined") return null
      vorigesMerken()
      let studio: Saved | null
      try {
        const response = await fetch(ROUTE, { cache: "no-store" })
        if (!response.ok) throw new Error(String(response.status))
        const answer = (await response.json()) as {
          daten?: Saved | null
          fenster?: string
          geaendert?: number
          laeufer?: string[]
        }
        studio = answer.daten ?? null
        lastWriter = {
          fenster: answer.fenster,
          geaendert: answer.geaendert,
          laeufer: answer.laeufer,
        }
        basis = answer.geaendert
      } catch {
        // the bridge cannot be reached: show this browser's old copy, but write nothing – the
        // next time the window comes to the front, the studio's copy is read again
        loaded = false
        return localCopy(name) as StorageValue<T> | null
      }
      // everything as the studio has it now: nothing of it is changed here yet
      prints = printsOf(studio ? JSON.stringify(studio) : null)
      let value = studio
      if (!readLocal(HANDED_OVER)) {
        value = withOwn(studio, localCopy(name))
        const handed = value === studio || (await send(JSON.stringify(value)))
        if (handed)
          try {
            localStorage.setItem(HANDED_OVER, new Date().toISOString())
          } catch {
            // a browser without storage hands over again next time – harmless
          }
      }
      // a handover that did not get through: this browser's own workflows still count as changed
      // here and go with the next save
      saved = value ? JSON.stringify(value) : null
      loaded = true
      return value as StorageValue<T> | null
    },
    setItem: (_name, value) => {
      if (!loaded) return
      if (!leaving) {
        leaving = true
        window.addEventListener("pagehide", onLeave)
      }
      // at most DELAY after the first change, however many follow – a run changes its blocks every
      // second, and a hidden window's timers come late: waiting for a quiet moment would never send
      pending = JSON.stringify(value)
      timer ??= window.setTimeout(() => void flush(), DELAY)
    },
    // a browser never deletes the studio's workflows
    removeItem: () => undefined,
  }
}
