"use client"

import { useEffect, useRef, useState } from "react"
import Image from "next/image"
import { AppWindow, ArrowUp, FilePlus2, Folder, FolderOpen, KeyRound, Laptop, ListPlus, Loader2, Mic, PanelLeftOpen, PanelRightClose, PanelRightOpen, Pencil, Plus, ScanSearch, Send, Square, SquarePen, Trash2, X, Zap } from "lucide-react"

import { ClaudeAntwort } from "./claude-konsole-antwort"
import { KonsoleChatliste } from "./claude-konsole-chatliste"
import { Abschnitt, bloecke, ClaudeStern, FrageKarte, FreigabeKarte, KleineWahl, SchrittGruppe } from "./claude-konsole-teile"
import { KonsoleVorschauFenster } from "./claude-konsole-vorschau"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogBody } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  cancelVocals,
  loadVocalsStatus,
  startTranscript,
} from "@/generation/actions"
import {
  BILD_MAX_BYTES,
  BUDGET_USD,
  CLAUDE_EFFORT,
  CLAUDE_MODELLE,
  CLAUDE_ORDNER,
  EFFORT_TEXT,
  type KonsoleEreignis,
  type KonsoleJob,
  type KonsoleModus,
  type KonsoleStand,
  type KonsoleChat,
  type KonsoleDatei,
  type KonsoleFreigabe,
  type KonsoleKontext,
  type KonsoleVerlaufEintrag,
  type KonsoleVorschau,
  type KonsoleVergleich,
} from "@/lib/studio/claude-konsole-contract"
import type { AssetLibraryItem } from "@/lib/studio/uploads"

type Bild = { id: string; file: File; url: string }
// kosten: echte API-Kosten dieser Anfrage aus Claude Codes `total_cost_usd` (derselbe Wert wie im Kostenbuch), nur bei API-Nutzung.
type Beitrag = { id: string; frage: string; events: KonsoleEreignis[]; dateien?: KonsoleDatei[]; bilder?: { url: string; name: string }[]; kosten?: number }
// Warteschlange für Nachrichten, die während einer laufenden Anfrage geschrieben werden.
type Warte = { id: string; text: string; status: "wartend" | "sendet" | "bearbeitung" | "fertig" | "fehler"; job?: string; hinweis?: string }
const WARTE_TEXT: Record<Warte["status"], string> = { wartend: "Wartend", sendet: "Wird gesendet", bearbeitung: "In Bearbeitung", fertig: "Abgeschlossen", fehler: "Fehlgeschlagen" }
const WARTE_STIL: Record<Warte["status"], string> = {
  wartend: "bg-white/10 text-foreground/80", sendet: "bg-sky-400/15 text-sky-300", bearbeitung: "bg-teal-400/15 text-teal-300",
  fertig: "bg-emerald-400/15 text-emerald-300", fehler: "bg-red-400/15 text-red-300",
}
const usd = (value: number) =>
  value.toLocaleString("de-DE", { style: "currency", currency: "USD" })
const fehlerText = (error: unknown) =>
  error instanceof Error ? error.message : "Die Aktion ist fehlgeschlagen."
const eingabeFokus = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.getAttribute("role") === "combobox")
// Tonwelle: neueste Werte rechts, nach links wandernd und ausblendend.
function welleZeichnen(canvas: HTMLCanvasElement | null, werte: number[], max: number) {
  const ctx = canvas?.getContext("2d")
  if (!canvas || !ctx) return
  const { width: w, height: h } = canvas
  ctx.clearRect(0, 0, w, h)
  if (!werte.length) return
  const schritt = w / (max - 1)
  const start = w - (werte.length - 1) * schritt
  const verlauf = ctx.createLinearGradient(0, 0, w, 0)
  verlauf.addColorStop(0, "rgba(248,113,113,0)")
  verlauf.addColorStop(0.45, "rgba(248,113,113,0.45)")
  verlauf.addColorStop(1, "rgba(254,202,202,1)")
  ctx.fillStyle = verlauf
  const mitte = h / 2
  const punkt = (i: number, seite: 1 | -1) => [start + i * schritt, mitte + seite * Math.max(0.75, werte[i] * (mitte - 1))] as const
  ctx.beginPath()
  ctx.moveTo(...punkt(0, -1))
  for (let i = 1; i < werte.length; i++) {
    const [x0, y0] = punkt(i - 1, -1), [x1, y1] = punkt(i, -1)
    ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2)
  }
  ctx.lineTo(...punkt(werte.length - 1, -1))
  for (let i = werte.length - 1; i > 0; i--) {
    const [x0, y0] = punkt(i, 1), [x1, y1] = punkt(i - 1, 1)
    ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2)
  }
  ctx.lineTo(...punkt(0, 1))
  ctx.closePath()
  ctx.fill()
}
const WELLE_MAX = 110

class ApiFehler extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function api<T>(
  aktion: string,
  daten: Record<string, unknown> = {}
): Promise<T> {
  const response = await fetch("/api/claude-konsole", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ aktion, ...daten }),
    cache: "no-store",
  })
  const payload: unknown = await response.json()
  if (!response.ok)
    throw new ApiFehler(
      payload && typeof payload === "object" && "error" in payload
        ? String(payload.error)
        : "Die Claude-Konsole antwortet nicht.",
      response.status
    )
  return payload as T
}
const vorschauLaden = (ordner: string) => api<KonsoleVorschau>("vorschau", { ordner })
const PRUEF_AUFTRAG = "Bitte prüfe den Code in diesem Projektordner gründlich, ohne etwas zu ändern: Fehler, kaputte Links und Pfade, Barrierefreiheit, Darstellung auf dem Handy, Sicherheit und unnötig komplizierte Stellen. Gib mir eine nach Wichtigkeit sortierte Liste mit Datei, Problem in einfachen Worten und Vorschlag."
function base64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(",")[1])
    reader.onerror = () =>
      reject(new Error("Das Bild konnte nicht gelesen werden."))
    reader.readAsDataURL(file)
  })
}
function appendEvents(before: KonsoleEreignis[], incoming: KonsoleEreignis[]) {
  const next = before.map((event) => ({ ...event }))
  for (const event of incoming) {
    const last = next.at(-1)
    if (event.art === "text" && last?.art === "text") last.text += event.text
    else next.push({ ...event })
  }
  return next
}

export function ClaudeKonsole({
  upload,
}: {
  upload: (file: File) => Promise<AssetLibraryItem>
}) {
  const [stand, setStand] = useState<KonsoleStand | null>(null)
  const [secret, setSecret] = useState("")
  const [schluesselOffen, setSchluesselOffen] = useState(false)
  // „Alles erlauben“: nie gespeichert, bei neuem Chat/Ordner wieder aus, nur im Bearbeiten-Modus wirksam.
  const [auto, setAuto] = useState(false)
  const [warteschlange, setWarteschlange] = useState<Warte[]>([])
  const [schlangePause, setSchlangePause] = useState(false)
  const [bearbeitet, setBearbeitet] = useState<{ id: string; text: string } | null>(null)
  const [laufInfo, setLaufInfo] = useState<{ modus: KonsoleModus; auto: boolean; effort: string } | null>(null)
  const [kurzInfo, setKurzInfo] = useState<string | null>(null)
  const [prompt, setPrompt] = useState("")
  const [modell, setModell] = useState<string>("claude-sonnet-5-5")
  const [effort, setEffort] = useState<string>("medium")
  // Sicherer Standard: Chat ändert nichts. Bearbeiten sichert jede Datei vor der Änderung.
  const [modus, setModus] = useState<KonsoleModus>("chat")
  const [ordner, setOrdner] = useState(CLAUDE_ORDNER)
  const [pfadDialog, setPfadDialog] = useState(false)
  const [pfadEntwurf, setPfadEntwurf] = useState(CLAUDE_ORDNER)
  const [bilder, setBilder] = useState<Bild[]>([])
  const [beitraege, setBeitraege] = useState<Beitrag[]>([])
  const [jobId, setJobId] = useState<string | null>(null)
  const [session, setSession] = useState<string | undefined>()
  const [chatTitel, setChatTitel] = useState<string | undefined>()
  const [zugang, setZugang] = useState<"abo" | "api">("abo")
  const [aboReset, setAboReset] = useState<number | undefined>()
  const [laeuft, setLaeuft] = useState(false)
  const [busy, setBusy] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)
  const [chats, setChats] = useState<{ studio: KonsoleChat[]; konsole: KonsoleChat[] }>({ studio: [], konsole: [] })
  const [quelle, setQuelle] = useState<"studio" | "konsole">("konsole")
  const [kopie, setKopie] = useState(false)
  const [freigaben, setFreigaben] = useState<KonsoleFreigabe[]>([])
  const [kontext, setKontext] = useState<KonsoleKontext | undefined>()
  // Seitenmenü: auf breiten Fenstern offen, auf schmalen erst auf Wunsch.
  const [panel, setPanel] = useState(false)
  // Chatliste links wie in der Desktop-App: auf breiten Fenstern offen, auf schmalen als Überlagerung.
  const [liste, setListe] = useState(false)
  // Website-Vorschau (früher im Bereich „Code“) und gespeicherter Änderungsverlauf des Ordners
  const [vorschau, setVorschau] = useState(false)
  const [vorschauNeu, setVorschauNeu] = useState(0)
  const [verlauf, setVerlauf] = useState<KonsoleVerlaufEintrag[]>([])
  const [websiteDialog, setWebsiteDialog] = useState(false)
  const [websiteName, setWebsiteName] = useState("")
  const [websiteText, setWebsiteText] = useState("")
  const [vergleich, setVergleich] = useState<{ pfad: string; daten: KonsoleVergleich } | null>(null)
  const [clock, setClock] = useState<number | null>(null)
  const [aufnahme, setAufnahme] = useState(false)
  const [diktat, setDiktat] = useState<string | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const bottom = useRef<HTMLDivElement>(null)
  // Nur mitscrollen, wenn man schon unten ist – wer hochscrollt, um zu lesen, bleibt dort.
  const amEnde = useRef(true)
  const recorder = useRef<MediaRecorder | null>(null)
  const audio = useRef<AudioContext | null>(null)
  const meter = useRef<number | null>(null)
  const hold = useRef(false)
  const holdStarting = useRef(false)
  const streamRef = useRef<MediaStream | null>(null)
  const speechJob = useRef<string | null>(null)
  const speechGeneration = useRef(0)
  const cursor = useRef({ start: 0, end: 0 })
  const urls = useRef(new Set<string>())
  const mounted = useRef(false)
  const index = useRef(0)
  const hydration = useRef(false)
  const latestSeenJob = useRef<string | null>(null)
  const welle = useRef<number[]>([])
  const welleCanvas = useRef<HTMLCanvasElement | null>(null)
  const schlangeStartet = useRef(false)
  const kurzTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const applyStand = (next: KonsoleStand) => setStand(next)
  const zeigeKurz = (text: string) => {
    setKurzInfo(text)
    if (kurzTimer.current) clearTimeout(kurzTimer.current)
    kurzTimer.current = setTimeout(() => setKurzInfo(null), 2200)
  }
  useEffect(() => {
    let current = true
    mounted.current = true
    const objectUrls = urls.current
    const generation = speechGeneration
    const clockTimer = setInterval(() => setClock(Date.now()), 1000)
    const panelFrame = requestAnimationFrame(() => {
      setPanel(window.matchMedia("(min-width: 1280px)").matches)
      setListe(window.matchMedia("(min-width: 1024px)").matches)
    })
    void api<{ studio: KonsoleChat[]; konsole: KonsoleChat[] }>("chats").then(next => {
      if (current) setChats(next)
    }).catch((error: unknown) => { if (current) setFehler(fehlerText(error)) })
    void api<KonsoleStand>("stand")
      .then((next) => {
        if (!current) return
        applyStand(next)
        latestSeenJob.current = next.job
        if (next.job) {
          hydration.current = true
          setLaeuft(true)
          setJobId(next.job)
        }
      })
      .catch((error: unknown) => {
        if (current) setFehler(fehlerText(error))
      })
    return () => {
      current = false
      clearInterval(clockTimer)
      cancelAnimationFrame(panelFrame)
      if (meter.current !== null) cancelAnimationFrame(meter.current)
      void audio.current?.close().catch(() => undefined)
      mounted.current = false
      generation.current++
      if (recorder.current) recorder.current.onstop = null
      if (recorder.current?.state === "recording") recorder.current.stop()
      streamRef.current?.getTracks().forEach((track) => track.stop())
      if (speechJob.current)
        void cancelVocals(speechJob.current).catch(() => undefined)
      objectUrls.forEach((url) => URL.revokeObjectURL(url))
      objectUrls.clear()
    }
  }, [])

  useEffect(() => {
    if (!jobId) return
    let current = true
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        const next = await api<KonsoleJob>("status", {
          id: jobId,
          seit: index.current,
        })
        if (!current) return
        const events =
          next.basis > index.current
            ? [
                {
                  art: "hinweis" as const,
                  text: "Ältere Ausgaben sind nicht mehr im Serverpuffer.",
                },
                ...next.ereignisse,
              ]
            : next.ereignisse
        index.current = next.naechster
        if (hydration.current) {
          hydration.current = false
          setSession(next.session)
          setQuelle("konsole")
          setChatTitel(next.chat_titel ?? "Neuer Chat")
          setOrdner(next.ordner)
          setPfadEntwurf(next.ordner)
          setModell(next.modell)
          setEffort(next.effort)
          setModus(next.modus === "bearbeiten" ? "bearbeiten" : "chat")
          setAuto(next.modus === "bearbeiten" && next.auto === true)
        }
        setBeitraege((before) => {
          const existing = before.find((item) => item.id === jobId)
          return existing
            ? before.map((item) =>
                item.id === jobId
                  ? { ...item, events: appendEvents(item.events, events), dateien: next.dateien, kosten: next.status !== "laeuft" && next.zugang === "api" && typeof next.kosten_usd === "number" ? next.kosten_usd : undefined }
                  : item
              )
            : [
                ...before,
                {
                  id: jobId,
                  frage: next.prompt,
                  events: appendEvents([], events),
                  dateien: next.dateien,
                },
              ]
        })
        if (next.abo_nutzung) setStand(before => before ? {
          ...before, abo_nutzung: { ...before.abo_nutzung, [next.modell]: next.abo_nutzung! },
        } : before)
        if (next.chat_titel) setChatTitel(next.chat_titel)
        setFreigaben(next.freigaben ?? [])
        if (next.kontext) setKontext(next.kontext)
        setKopie(next.kopie ?? false)
        setZugang(next.zugang)
        setAboReset(next.abo_reset)
        setLaeuft(next.status === "laeuft")
        setLaufInfo(next.status === "laeuft" ? { modus: next.modus, auto: next.auto === true, effort: next.effort } : null)
        if (next.status !== "laeuft") {
          // Nachrichten dieser Anfrage (auch nachgeschobene) abschließen; nach Stopp/Fehler pausiert die Warteschlange.
          const ende = next.status === "fertig" ? "fertig" : "fehler"
          setWarteschlange(before => before.map(item => item.status === "bearbeitung" && item.job === jobId ? { ...item, status: ende } : item))
          if (ende === "fehler") setSchlangePause(true)
          setTimeout(() => setWarteschlange(before => before.filter(item => item.status !== "fertig")), 4000)
          setVorschauNeu(n => n + 1)
          setSession(next.session)
          setQuelle("konsole")
          if (
            next.status === "gestoppt" &&
            !events.some((event) => event.art === "hinweis")
          )
            setFehler("Die Anfrage wurde gestoppt.")
          try {
            const [fresh, list] = await Promise.all([
              api<KonsoleStand>("stand"),
              api<{ studio: KonsoleChat[]; konsole: KonsoleChat[] }>("chats"),
            ])
            if (current) { applyStand(fresh); setChats(list) }
          } catch (error) {
            if (current) setFehler(fehlerText(error))
          }
          return
        }
      } catch (error) {
        if (!current) return
        if (error instanceof ApiFehler && error.status === 404) {
          setLaeuft(false)
          setJobId(null)
          setSession(undefined); setChatTitel(undefined)
          setFehler(fehlerText(error))
          return
        }
        setFehler(
          `${fehlerText(error)} Die Verbindung wird erneut versucht; Stopp bleibt verfügbar.`
        )
      }
      if (current) timer = setTimeout(() => void poll(), 600)
    }
    void poll()
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [jobId])

  // Also show jobs started by Codex while this page is already open.
  useEffect(() => {
    if (busy || laeuft) return
    let current = true
    let refreshing = false
    const refresh = async () => {
      if (refreshing) return
      refreshing = true
      try {
        const next = await api<KonsoleStand>("stand")
        if (!current) return
        setStand(next)
        if (next.job && next.job !== latestSeenJob.current) {
          latestSeenJob.current = next.job
          index.current = 0
          hydration.current = true
          setJobId(next.job)
          setLaeuft(true)
        }
      } catch { /* The foreground actions retain their own visible error handling. */ }
      finally { refreshing = false }
    }
    const timer = setInterval(() => void refresh(), 3000)
    return () => { current = false; clearInterval(timer) }
  }, [busy, laeuft])

  useEffect(() => {
    let current = true
    api<{ verlauf: KonsoleVerlaufEintrag[] }>("verlauf", { ordner })
      .then(next => { if (current) setVerlauf(next.verlauf) })
      .catch(() => { if (current) setVerlauf([]) })
    return () => { current = false }
  }, [ordner, vorschauNeu])

  useEffect(() => {
    if (amEnde.current) bottom.current?.scrollIntoView({ block: "nearest", behavior: "instant" })
  }, [beitraege])

  const action = async (run: () => Promise<void>) => {
    setBusy(true)
    setFehler(null)
    try {
      await run()
    } catch (error) {
      setFehler(fehlerText(error))
    } finally {
      setBusy(false)
    }
  }
  const clearBeitraege = () => {
    amEnde.current = true
    for (const beitrag of beitraege)
      for (const image of beitrag.bilder ?? []) {
        URL.revokeObjectURL(image.url)
        urls.current.delete(image.url)
      }
    setBeitraege([])
  }
  const addImages = (files: File[]) => {
    if (busy || laeuft) return
    const added: Bild[] = []
    for (const file of files) {
      if (
        !/^image\/(png|jpeg|webp)$/.test(file.type) ||
        file.size > BILD_MAX_BYTES ||
        !file.size
      ) {
        setFehler("Nur PNG, JPG oder WebP, höchstens 10 MB je Bild.")
        continue
      }
      const url = URL.createObjectURL(file)
      urls.current.add(url)
      added.push({ id: crypto.randomUUID(), file, url })
    }
    setBilder((before) => {
      const all = [...before, ...added]
      all.slice(12).forEach((image) => {
        URL.revokeObjectURL(image.url)
        urls.current.delete(image.url)
      })
      return all.slice(0, 12)
    })
    if (bilder.length + added.length > 12)
      setFehler("Höchstens zwölf Bilder je Anfrage.")
  }
  const removeImage = (image: Bild) => {
    URL.revokeObjectURL(image.url)
    urls.current.delete(image.url)
    setBilder((before) => before.filter((item) => item.id !== image.id))
  }
  const blocked = busy || laeuft || !!diktat || aufnahme || !stand
  // Das Eingabefeld bleibt während laufender Anfragen nutzbar (Warteschlange).
  const eingabeGesperrt = busy || !!diktat || aufnahme || !stand
  const autoAktiv = modus === "bearbeiten" && auto
  const starten = async (text: string, mitBildern: Bild[]) => {
    const paths: string[] = []
    for (const image of mitBildern) {
        const saved = await api<{ pfad: string }>("bild", {
          ordner,
          name: image.file.name,
          daten: await base64(image.file),
        })
        paths.push(saved.pfad)
    }
    const started = await api<{ id: string }>("senden", {
      prompt: text,
      modell,
      effort,
      modus,
      auto: autoAktiv,
      ordner,
      session,
      quelle,
      bilder: paths,
    })
    index.current = 0
    latestSeenJob.current = started.id
    amEnde.current = true
    setBeitraege((before) => [
      ...before,
      { id: started.id, frage: text, events: [], bilder: mitBildern.map(image => ({ url: image.url, name: image.file.name })) },
    ])
    if (!session) setChatTitel("Neuer Chat")
    setLaufInfo({ modus, auto: autoAktiv, effort })
    setLaeuft(true)
    setJobId(started.id)
    return started.id
  }
  const schlangeOffen = warteschlange.some(item => item.status === "wartend" || item.status === "sendet")
  const send = () => {
    const text = prompt.trim()
    if (!text || eingabeGesperrt) return
    // Läuft schon etwas (oder warten noch Nachrichten), kommt die neue Nachricht in die Warteschlange.
    if (laeuft || schlangeOffen) {
      if (bilder.length) { setFehler("Bilder bitte nach dem Ende der laufenden Anfrage senden. Dein Text bleibt im Feld."); return }
      setWarteschlange(before => [...before, { id: crypto.randomUUID(), text, status: "wartend" }])
      setPrompt("")
      cursor.current = { start: 0, end: 0 }
      return
    }
    if (blocked) return
    void action(async () => {
      await starten(prompt, bilder)
      setPrompt("")
      cursor.current = { start: 0, end: 0 }
      // Keep previews in the message until this chat is cleared or unmounted.
      setBilder([])
    })
  }
  const warteSetzen = (id: string, patch: Partial<Warte>) =>
    setWarteschlange(before => before.map(item => item.id === id ? { ...item, ...patch } : item))
  // „Jetzt senden“: in die laufende Sitzung einfügen (natives stream-json). Geht das nicht, bleibt sie wartend.
  const jetztSenden = (item: Warte) => {
    if (!laeuft || !jobId) {
      setWarteschlange(before => [item, ...before.filter(entry => entry.id !== item.id)])
      setSchlangePause(false)
      return
    }
    const ziel = jobId
    warteSetzen(item.id, { status: "sendet", hinweis: undefined })
    void api("nachschieben", { id: ziel, prompt: item.text })
      .then(() => warteSetzen(item.id, { status: "bearbeitung", job: ziel }))
      .catch((error: unknown) => warteSetzen(item.id, { status: "wartend", hinweis: fehlerText(error) }))
  }
  // Warteschlange abarbeiten: immer nur die erste wartende Nachricht, erst wenn nichts mehr läuft.
  useEffect(() => {
    if (laeuft || busy || !stand || schlangePause || schlangeStartet.current) return
    const naechste = warteschlange.find(item => item.status === "wartend" || item.status === "sendet")
    if (!naechste || naechste.status !== "wartend" || bearbeitet?.id === naechste.id) return
    const timer = setTimeout(() => {
      if (schlangeStartet.current) return
      schlangeStartet.current = true
      warteSetzen(naechste.id, { status: "sendet", hinweis: undefined })
      void starten(naechste.text, [])
        .then(id => warteSetzen(naechste.id, { status: "bearbeitung", job: id }))
        .catch((error: unknown) => { warteSetzen(naechste.id, { status: "fehler", hinweis: fehlerText(error) }); setSchlangePause(true) })
        .finally(() => { schlangeStartet.current = false })
    }, 300)
    return () => clearTimeout(timer)
  })
  const stopDictation = () => {
    speechGeneration.current++
    if (recorder.current) recorder.current.onstop = null
    if (recorder.current?.state === "recording") recorder.current.stop()
    streamRef.current?.getTracks().forEach((track) => track.stop())
    setAufnahme(false)
    hold.current = false
    holdStarting.current = false
    if (meter.current !== null) cancelAnimationFrame(meter.current)
    void audio.current?.close().catch(() => undefined)
    audio.current = null
    welle.current = []
    setDiktat(null)
    if (speechJob.current)
      void cancelVocals(speechJob.current).catch((error: unknown) =>
        setFehler(fehlerText(error))
      )
    speechJob.current = null
  }
  const recognize = async (file: File, generation: number) => {
    const current = () =>
      mounted.current && generation === speechGeneration.current
    setDiktat("Aufnahme wird hochgeladen …")
    try {
      const asset = await upload(file)
      if (!current()) return
      const answer = (await startTranscript({
        url: asset.src,
        name: file.name,
        modell: "whisper",
        zeitstempel: false,
        probe: true,
      })) as { id: string }
      if (!current()) {
        void cancelVocals(answer.id).catch(() => undefined)
        return
      }
      speechJob.current = answer.id
      for (;;) {
        setDiktat("Whisper: wartet auf die Spracherkennung …")
        await new Promise((resolve) => setTimeout(resolve, 1000))
        if (!current()) return
        const job = (await loadVocalsStatus(answer.id)) as {
          status?: string
          schritt?: string
          fehler?: string
          ergebnis?: { text?: string }
        }
        if (!current()) return
        if (job.status === "completed") {
          const text = job.ergebnis?.text?.trim()
          if (!text) throw new Error("Whisper hat keinen Text erkannt.")
          const { start, end } = cursor.current
          setPrompt(
            (before) => before.slice(0, start) + text + before.slice(end)
          )
          const position = start + text.length
          cursor.current = { start: position, end: position }
          requestAnimationFrame(() => {
            field.current?.focus()
            field.current?.setSelectionRange(position, position)
          })
          break
        }
        if (job.fehler || job.status === "failed" || job.status === "canceled")
          throw new Error(
            job.fehler ?? "Die Spracherkennung wurde abgebrochen."
          )
      }
    } catch (error) {
      if (current()) setFehler(fehlerText(error))
    } finally {
      if (current()) {
        speechJob.current = null
        setDiktat(null)
      }
    }
  }
  const record = async () => {
    if (aufnahme) {
      recorder.current?.stop()
      return
    }
    const generation = ++speechGeneration.current
    setFehler(null)
    setDiktat("Mikrofon wird geöffnet …")
    try {
      if (
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined"
      )
        throw new Error(
          "Diktieren braucht einen Browser mit Mikrofonzugriff über localhost oder HTTPS."
        )
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!mounted.current || generation !== speechGeneration.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      streamRef.current = stream
      try {
        const context = new AudioContext()
        audio.current = context
        const analyser = context.createAnalyser()
        analyser.fftSize = 256
        context.createMediaStreamSource(stream).connect(analyser)
        const samples = new Uint8Array(analyser.frequencyBinCount)
        welle.current = []
        let geglaettet = 0
        // Ohne React-Neuzeichnen: jeder Bildschirmtakt schiebt einen Pegelwert rechts in die Welle.
        const measure = () => {
          if (!mounted.current || generation !== speechGeneration.current || context.state === "closed") return
          analyser.getByteTimeDomainData(samples)
          const rms = Math.sqrt(samples.reduce((sum, v) => sum + ((v - 128) / 128) ** 2, 0) / samples.length)
          geglaettet = geglaettet * 0.55 + Math.min(1, rms * 4) * 0.45
          welle.current.push(geglaettet)
          if (welle.current.length > WELLE_MAX) welle.current.shift()
          welleZeichnen(welleCanvas.current, welle.current, WELLE_MAX)
          meter.current = requestAnimationFrame(measure)
        }
        meter.current = requestAnimationFrame(measure)
      } catch { /* Recording remains available if the browser has no level meter. */ }
      const mime = ["audio/webm", "audio/ogg", "audio/mp4"].find((type) =>
        MediaRecorder.isTypeSupported(type)
      )
      const rec = new MediaRecorder(
        stream,
        mime ? { mimeType: mime } : undefined
      )
      recorder.current = rec
      const chunks: Blob[] = []
      rec.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data)
      }
      rec.onerror = () => {
        stopDictation()
        setFehler("Die Mikrofonaufnahme ist fehlgeschlagen.")
      }
      rec.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        if (!mounted.current || generation !== speechGeneration.current) return
        setAufnahme(false)
        if (meter.current !== null) cancelAnimationFrame(meter.current)
        void audio.current?.close().catch(() => undefined)
        audio.current = null
        welle.current = []
        const type = rec.mimeType || "audio/webm"
        const extension = type.includes("ogg")
          ? "ogg"
          : type.includes("mp4")
            ? "m4a"
            : "webm"
        void recognize(
          new File(chunks, `Diktat-${Date.now()}.${extension}`, { type }),
          generation
        )
      }
      rec.start()
      if (hold.current === false && holdStarting.current) rec.stop()
      holdStarting.current = false
      setDiktat(null)
      setAufnahme(true)
    } catch (error) {
      streamRef.current?.getTracks().forEach((track) => track.stop())
      if (meter.current !== null) cancelAnimationFrame(meter.current)
      void audio.current?.close().catch(() => undefined)
      audio.current = null
      welle.current = []
      holdStarting.current = false
      if (mounted.current && generation === speechGeneration.current) {
        setDiktat(null)
        setFehler(fehlerText(error))
      }
    }
  }

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.key === "Escape" && (aufnahme || diktat)) {
        event.preventDefault(); stopDictation()
      }
      if (event.key === "Escape" && schluesselOffen) {
        event.preventDefault(); setSchluesselOffen(false); setSecret("")
      }
      // Ziffernblock 1–5 = Denkstufe, nur wenn gerade kein Textfeld den Fokus hat (sonst normale Ziffern).
      const ziffer = /^Numpad([1-5])$/.exec(event.code)
      if (ziffer && !event.altKey && !event.ctrlKey && !event.metaKey && !event.repeat && !eingabeFokus(event.target) && stand && !busy) {
        event.preventDefault()
        const stufe = CLAUDE_EFFORT[Number(ziffer[1]) - 1]
        setEffort(stufe)
        zeigeKurz(`Denkstufe: ${EFFORT_TEXT[stufe]}${laeuft ? " – gilt ab der nächsten Nachricht" : ""}`)
      }
      if (event.code === "KeyD" && event.altKey && event.shiftKey && !event.repeat && !eingabeGesperrt) {
        event.preventDefault()
        hold.current = true
        holdStarting.current = true
        void record()
      }
    }
    const up = (event: KeyboardEvent) => {
      if (event.code === "KeyD" && hold.current) {
        event.preventDefault(); hold.current = false
        if (recorder.current?.state === "recording") recorder.current.stop()
      }
    }
    const blur = () => {
      if (hold.current) { hold.current = false; if (recorder.current?.state === "recording") recorder.current.stop() }
    }
    window.addEventListener("keydown", down)
    window.addEventListener("keyup", up)
    window.addEventListener("blur", blur)
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur) }
  })

  // Neue Sitzung: „Alles erlauben“ aus, Warteschlange leer (nichts wird unbemerkt mitgenommen).
  const sitzungZuruecksetzen = () => {
    setAuto(false); setWarteschlange([]); setSchlangePause(false); setBearbeitet(null)
  }
  const neuerProjektChat = (next: string) => {
    setOrdner(next); setPfadEntwurf(next)
    setSession(undefined); setChatTitel(undefined); setQuelle("konsole"); setKopie(false)
    setJobId(null); index.current = 0
    setFreigaben([]); setVergleich(null); setZugang("abo"); setAboReset(undefined); setKontext(undefined)
    clearBeitraege(); setFehler(null); sitzungZuruecksetzen()
  }
  const pfadUebernehmen = () => {
    if (blocked || !pfadEntwurf.trim()) return
    void action(async () => {
      const next = await api<{ ordner: string }>("projektordner", { ordner: pfadEntwurf.trim() })
      if (next.ordner !== ordner) neuerProjektChat(next.ordner)
      else setPfadEntwurf(next.ordner)
      setPfadDialog(false)
      setStand(before => before ? { ...before, ordner: [...new Set([...before.ordner, next.ordner])] } : before)
    })
  }
  const chooseChat = (chat: KonsoleChat) => {
    setChatTitel(chat.titel)
    setSession(chat.id); setQuelle(chat.quelle); setKopie(chat.quelle === "studio" || !!chat.kopie)
    setOrdner(chat.ordner); setPfadEntwurf(chat.ordner); setJobId(null); index.current = 0
    clearBeitraege(); setVergleich(null); setFehler(null); setFreigaben([]); setKontext(undefined); sitzungZuruecksetzen()
  }
  const alleChats = [...chats.studio, ...chats.konsole]
  const aktuellerChat = alleChats.find(chat => chat.id === session && chat.quelle === quelle)
  const aktuellerTitel = aktuellerChat?.titel || chatTitel || (session ? "Aktueller Chat" : "Neuer Chat")
  const chatWert = session ? `${quelle}:${session}` : null
  const budgetUsd = stand?.budget_usd ?? BUDGET_USD
  const progress = stand ? stand.spent_usd / budgetUsd : 1
  const remainingSeconds = aboReset && clock ? Math.max(0, Math.ceil(aboReset - clock / 1000)) : null
  const countdown = remainingSeconds === null ? "Reset-Zeit unbekannt" : `${Math.floor(remainingSeconds / 3600)}:${String(Math.floor(remainingSeconds % 3600 / 60)).padStart(2, "0")}:${String(remainingSeconds % 60).padStart(2, "0")}`
  const manualApi = stand?.api_vorzeitig === true
  const apiActive = manualApi || (laeuft ? zugang === "api" : remainingSeconds !== null && remainingSeconds > 0)
  const usage = stand?.abo_nutzung?.[modell]
  const usageTitle = usage
    ? `${Math.round(usage.auslastung * 100)} % Abo-Auslastung · zuletzt vom Claude-Client gemeldet: ${new Date(usage.gemeldet).toLocaleString("de-DE")}${usage.reset && clock && usage.reset * 1000 <= clock ? " · Reset-Zeit erreicht; neue Meldung ausstehend" : ""}`
    : "Die Abo-Auslastung wurde hier noch nicht vom offiziellen Claude-Client gemeldet. Sie wird nach einer Abo-Anfrage angezeigt."


  // Schalter oben: wählt die Vorliebe (API vorzeitig / Abo). Ohne gespeicherten Schlüssel öffnet sich erst das Schlüsselfeld.
  const zugangGesperrt = busy || laeuft || !stand
  const zugangWechseln = (nachApi: boolean) => {
    if (zugangGesperrt || nachApi === manualApi) return
    if (nachApi && !stand?.schluessel) { setSchluesselOffen(true); return }
    void action(async () => { setStand(await api<KonsoleStand>("api-modus", { aktiv: nachApi })) })
  }
  const zugangTitel = apiActive
    ? manualApi ? "API-Guthaben ist gewählt. Dein Abo bleibt frei, bis du auf Abo zurückschaltest." : `Abo-Limit erreicht: diese Sitzung nutzt vorübergehend API-Guthaben (${countdown}).`
    : `Abo ist aktiv. ${usageTitle}${aboReset && !manualApi ? ` · Abo wieder ab ${new Date(aboReset * 1000).toLocaleString("de-DE")}` : ""}`
  const kontextProzent = kontext?.fenster ? Math.min(100, Math.round(kontext.benutzt / kontext.fenster * 100)) : null
  const neuerChat = () => {
    setSession(undefined); setChatTitel(undefined)
    setQuelle("konsole")
    setKopie(false)
    setFreigaben([])
    setVergleich(null)
    setZugang("abo")
    setAboReset(undefined)
    setKontext(undefined)
    setJobId(null)
    index.current = 0
    sitzungZuruecksetzen()
    clearBeitraege()
    setFehler(null)
  }
  const entscheiden = (item: KonsoleFreigabe, erlauben: boolean, antworten?: Record<string, string>) =>
    void action(async () => {
      await api("freigabe", { id: jobId, anfrage: item.id, erlauben, ...(antworten ? { antworten } : {}) })
      setFreigaben(before => before.filter(entry => entry.id !== item.id))
    })
  const dateiAktion = (beitragId: string, file: KonsoleDatei, art: "vergleich" | "rueckgaengig") =>
    void action(async () => {
      if (art === "vergleich") {
        const daten = await api<KonsoleVergleich>("vergleich", { id: beitragId, datei: file.id, ordner })
        setVergleich({ pfad: file.pfad, daten })
        return
      }
      const next = await api<KonsoleDatei>("rueckgaengig", { id: beitragId, datei: file.id, ordner })
      setBeitraege(before => before.map(item => item.id === beitragId ? { ...item, dateien: item.dateien?.map(entry => entry.id === next.id ? next : entry) } : item))
      setVerlauf(before => before.map(item => item.id === beitragId ? { ...item, dateien: item.dateien.map(entry => entry.id === next.id ? next : entry) } : item))
      setVorschauNeu(n => n + 1)
      setVergleich(null)
    })

  const seitenmenue = (
    <>
      <Abschnitt titel="Umgebung">
        <ul className="space-y-2 text-sm">
          <li className="flex items-center gap-2"><Laptop aria-hidden="true" className="size-4 text-muted-foreground" />Dieser Computer</li>
          <li>
            {/* Die ganze Zeile öffnet die Ordnerauswahl; während einer laufenden Anfrage gesperrt. */}
            <button
              type="button" disabled={blocked}
              aria-label={`Projektordner: ${ordner}. Ordner auswählen`}
              title={blocked ? "Ordnerwechsel erst nach Ende der laufenden Anfrage" : "Projektordner auswählen"}
              onClick={() => { setPfadEntwurf(ordner); setPfadDialog(true) }}
              className="-mx-1.5 flex w-[calc(100%+0.75rem)] min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-white/60 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Folder aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{ordner.replace(/^\/home\/[^/]+/, "~")}</span>
              <FolderOpen aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </button>
          </li>
        </ul>
        <div className="mt-2 flex flex-wrap gap-1" aria-label="Ordner-Schnellwahl">
          {[["KI-Studio", CLAUDE_ORDNER], ["Studio-Code", `${CLAUDE_ORDNER}/studio`], ["Blender", `${CLAUDE_ORDNER}/blender`]].map(([label, folder]) => (
            <Button key={folder} variant="ghost" size="xs" aria-pressed={ordner === folder} className={ordner === folder ? "bg-white/10" : ""} disabled={blocked} onClick={() => neuerProjektChat(folder)}>{label}</Button>
          ))}
        </div>
        {kopie && <p className="mt-2 text-xs text-muted-foreground">Läuft als Kopie – der Chat in der Desktop-App bleibt unverändert.</p>}
      </Abschnitt>

      <Abschnitt titel="Kontext" rechts={<span className="text-xs tabular-nums text-muted-foreground">{kontextProzent !== null ? `${kontextProzent} %` : kontext ? `${Math.round(kontext.benutzt / 1000)} Tsd. Tokens` : "–"}</span>}>
        <div role="meter" aria-label="Kontext belegt" aria-valuemin={0} aria-valuemax={100} aria-valuenow={kontextProzent ?? 0} className="h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className={`h-full rounded-full ${kontextProzent !== null && kontextProzent >= 80 ? "bg-amber-400" : "bg-sky-400"}`} style={{ width: `${kontextProzent ?? 0}%` }} />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{kontext ? `${kontext.benutzt.toLocaleString("de-DE")} Tokens belegt${kontext.fenster ? ` von ${kontext.fenster.toLocaleString("de-DE")}` : ""}` : "Wird nach der ersten Antwort angezeigt."}</p>
      </Abschnitt>

      {/* Änderungen: neueste zuerst, scrollt und verschwindet unten weich hinter den API-Kosten. */}
      <div className="min-h-0 flex-1 overflow-y-auto pb-10 [mask-image:linear-gradient(to_bottom,black_calc(100%-3.5rem),transparent)]">
      <Abschnitt titel="Änderungen" rechts={<span className="text-xs text-muted-foreground">{verlauf.length ? `${verlauf.length} Anfragen` : ""}</span>}>
        {!verlauf.length ? (
          <p className="text-xs text-muted-foreground">{modus === "bearbeiten" ? "In diesem Ordner hat Claude noch nichts geändert." : "Chat-Modus: Claude ändert keine Dateien. Frühere Änderungen in diesem Ordner erscheinen hier."}</p>
        ) : (
          <ul className="space-y-3">
            {[...verlauf].sort((a, b) => b.zeit.localeCompare(a.zeit)).map((eintrag) => (
              <li key={eintrag.id} className="text-xs">
                <p className="truncate text-foreground/90" title={eintrag.auftrag}>{eintrag.auftrag || "Anfrage"}</p>
                <p className="mb-1 text-muted-foreground">{new Date(eintrag.zeit).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}</p>
                <ul className="space-y-0.5">
                  {eintrag.dateien.map((file) => (
                    <li key={file.id}>
                      <div className="flex min-w-0 items-center gap-1">
                        <span className={`shrink-0 font-mono ${file.art === "neu" ? "text-emerald-300" : file.art === "geloescht" ? "text-red-300" : "text-amber-300"}`}>{file.art === "neu" ? "+" : file.art === "geloescht" ? "−" : "~"}</span>
                        <span className="min-w-0 flex-1 truncate" title={file.pfad}>{file.pfad}</span>
                        <Button variant="ghost" size="xs" disabled={busy || laeuft} onClick={() => dateiAktion(eintrag.id, file, "vergleich")}>Vergleich</Button>
                        <Button variant="ghost" size="xs" disabled={busy || laeuft || !file.rueckgaengig} title={file.rueckgaengig ? "Auf den Stand vor dieser Anfrage zurücksetzen" : file.hinweis} onClick={() => dateiAktion(eintrag.id, file, "rueckgaengig")}>Zurück</Button>
                      </div>
                      {file.hinweis && <p className="pl-3 text-muted-foreground">{file.hinweis}</p>}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </Abschnitt>
      </div>

      {/* API-Kosten fest unten, auf Höhe des Chatfelds. Lokal berechnet, kein Live-Kontostand von Anthropic. */}
      <section aria-label="API-Kosten" className="mb-10 shrink-0 rounded-2xl border border-white/15 bg-white/[0.04] px-3 py-2.5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-xs font-medium text-muted-foreground">API-Kosten</h2>
          <span className="text-[11px] text-muted-foreground" title="Aus den Abrechnungsmeldungen von Claude Code lokal aufsummiert. Anthropic bietet hier keinen Live-Kontostand an.">lokal berechnet</span>
        </div>
        <div className="mt-1 flex items-baseline justify-between gap-2 tabular-nums" aria-live="polite">
          <span className="text-base font-semibold">{stand ? usd(stand.spent_usd) : "…"} <span className="text-xs font-normal text-muted-foreground">/ {usd(budgetUsd)}</span></span>
          <span className="text-xs text-muted-foreground">noch {stand ? usd(Math.max(0, budgetUsd - stand.spent_usd)) : "…"}</span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10"><div className={`h-full rounded-full ${progress >= 1 ? "bg-red-400" : progress >= 0.8 ? "bg-yellow-400" : "bg-emerald-400"}`} style={{ width: `${Math.min(100, progress * 100)}%` }} /></div>
        <p className="mt-1.5 flex justify-between text-[11px] tabular-nums text-muted-foreground"><span>Heute {stand ? usd(stand.heute_usd) : "…"}</span><span>Letzte {stand ? usd(stand.letzte_usd) : "…"}</span></p>
        {progress >= 0.8 && <p role="status" className={progress >= 1 ? "mt-1 text-[11px] text-red-300" : "mt-1 text-[11px] text-yellow-300"}>
          {progress >= 1 ? "Lokales Budget aufgebraucht: die Konsole startet keine API-Anfragen mehr. Das Abo bleibt nutzbar." : "80 % des lokalen Budgets sind verbraucht."}
        </p>}
        <p className="mt-1 text-[11px] text-muted-foreground" title="Die Konsole gibt Claude Code nur das Restbudget mit (--max-budget-usd) und sperrt API-Anfragen bei 0 $. Das ist eine lokale Schutzgrenze, keine Sperre bei Anthropic. Die echte Grenze ist das Ausgabenlimit in der Anthropic-Console.">
          Automatisch aufladen: Aus (manuell angegeben, nicht live verifiziert)
        </p>
      </section>
    </>
  )

  return (
    <section aria-label="Claude-Konsole" className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
      {liste && (
        <>
          <button type="button" aria-label="Chatliste schließen" className="fixed inset-0 z-20 bg-black/40 lg:hidden" onClick={() => setListe(false)} />
          <aside aria-label="Chatliste" className="fixed inset-y-0 left-0 z-30 w-64 max-w-[85vw] shrink-0 border-r border-white/[0.06] bg-[var(--ck-sidebar)] lg:static lg:z-auto">
            <KonsoleChatliste
              chats={chats}
              aktiv={chatWert}
              gesperrt={blocked}
              laeuft={laeuft}
              onWahl={(chat) => { if (!blocked) { chooseChat(chat); if (!window.matchMedia("(min-width: 1024px)").matches) setListe(false) } }}
              onNeu={() => { if (!blocked) neuerChat() }}
              onSchliessen={() => setListe(false)}
            />
          </aside>
        </>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Kopfzeile wie im Code-Tab der Desktop-App: Chattitel und Ordner links, Zugang und Seitenleisten rechts */}
        <header className="flex h-12 shrink-0 items-center gap-1 px-3">
          {!liste && (
            <>
              <Button variant="ghost" size="icon-sm" aria-label="Chatliste öffnen" title="Chatliste öffnen" onClick={() => setListe(true)}><PanelLeftOpen aria-hidden="true" /></Button>
              <Button variant="ghost" size="icon-sm" aria-label="Neuer Chat" title="Neuer Chat" disabled={blocked} onClick={neuerChat}><SquarePen aria-hidden="true" /></Button>
            </>
          )}
          <h1 className="min-w-0 truncate px-1 text-sm font-medium" title={aktuellerTitel}>{aktuellerTitel}</h1>
          <button
            type="button" disabled={blocked}
            aria-label={`Projektordner: ${ordner}. Ordner auswählen`}
            title={blocked ? "Ordnerwechsel erst nach Ende der laufenden Anfrage" : "Projektordner auswählen"}
            onClick={() => { setPfadEntwurf(ordner); setPfadDialog(true) }}
            className="hidden min-w-0 shrink items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground disabled:cursor-not-allowed sm:flex"
          >
            <Folder aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">{ordner.replace(/^\/home\/[^/]+/, "~")}</span>
          </button>
          <div className="flex-1" />
          {/* Zugang: eine Blase gleitet zwischen API-Guthaben (Ton-Orange) und Abo (türkis). Zeigt den tatsächlich aktiven Zugang. */}
          <div role="radiogroup" aria-label="Zugang" title={zugangTitel} className="relative grid w-[17rem] max-w-[40vw] shrink grid-cols-[1.35fr_1fr] rounded-lg bg-white/[0.06] p-0.5 text-xs">
            <span aria-hidden="true" className={`pointer-events-none absolute inset-y-0.5 rounded-md transition-[left,width,background-color] duration-300 ease-out motion-reduce:transition-none ${apiActive ? "left-0.5 w-[calc(57.4%-0.25rem)] bg-[var(--ck-ton)]" : "left-[57.4%] w-[calc(42.6%-0.125rem)] bg-teal-600"}`} />
            <div className="relative flex min-w-0 items-center">
              <button type="button" role="radio" aria-checked={apiActive} disabled={zugangGesperrt}
                onClick={() => zugangWechseln(true)}
                className={`min-w-0 flex-1 truncate rounded-md py-1 pl-2 text-center transition-colors disabled:cursor-not-allowed ${apiActive ? "font-medium text-white" : "text-[var(--ck-ton-hell)] hover:text-foreground"}`}>
                API-Guthaben{apiActive && !manualApi ? ` · ${countdown}` : ""}
              </button>
              <button type="button" aria-label={stand?.schluessel ? `API-Schlüssel ändern (gespeichert, endet auf …${stand.ende})` : "API-Schlüssel eingeben"}
                title={stand?.schluessel ? `API-Schlüssel gespeichert (…${stand.ende}) – ändern oder entfernen` : "API-Schlüssel eingeben"}
                onClick={() => { setSecret(""); setSchluesselOffen(true) }}
                className={`mr-0.5 grid size-6 shrink-0 place-items-center rounded-md transition-colors hover:bg-black/20 focus-visible:outline-2 focus-visible:outline-white/60 ${apiActive ? "text-white" : stand?.schluessel ? "text-[var(--ck-ton-hell)]" : "text-[var(--ck-ton-hell)]/60"}`}>
                <KeyRound aria-hidden="true" className="size-3.5" />
              </button>
            </div>
            <button type="button" role="radio" aria-checked={!apiActive} disabled={zugangGesperrt}
              onClick={() => zugangWechseln(false)}
              className={`relative rounded-md py-1 text-center transition-colors disabled:cursor-not-allowed ${!apiActive ? "font-medium text-white" : "text-teal-400 hover:text-foreground"}`}>
              Abo
            </button>
          </div>
          <div className="flex items-center gap-0.5 pl-1">
            <Button variant="ghost" size="icon-sm" aria-pressed={vorschau} aria-label={vorschau ? "Website-Vorschau schließen" : "Website-Vorschau öffnen"} title="Website-Vorschau des Projektordners" className={vorschau ? "bg-white/10" : ""} onClick={() => setVorschau(!vorschau)}>
              <AppWindow aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-pressed={panel} aria-label={panel ? "Seitenmenü schließen" : "Seitenmenü öffnen"} title="Umgebung, Kosten, Kontext und Änderungen" onClick={() => setPanel(!panel)}>
              {panel ? <PanelRightClose aria-hidden="true" /> : <PanelRightOpen aria-hidden="true" />}
            </Button>
          </div>
        </header>

        <div
          className="min-h-0 flex-1 overflow-y-auto"
          role="log"
          aria-label="Chatverlauf"
          aria-live="polite"
          onScroll={(event) => {
            const el = event.currentTarget
            amEnde.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
          }}
        >
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-7 px-6 pt-4 pb-10">
            {!beitraege.length && (
              <div className="py-20 text-center">
                <ClaudeStern className="mx-auto mb-4 size-8" />
                <p className="text-2xl font-normal tracking-tight">Was soll Claude tun?</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {modus === "chat" ? "Chat-Modus: Claude liest und erklärt, ändert aber nichts." : "Bearbeiten-Modus: Claude darf Dateien ändern; jede wird vorher gesichert."}
                  {" "}Ordner: {ordner.replace(/^\/home\/[^/]+/, "~")}
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  <Button variant="outline" size="sm" className="rounded-full" disabled={blocked} onClick={() => { setModus("chat"); setPrompt(PRUEF_AUFTRAG); requestAnimationFrame(() => field.current?.focus()) }}><ScanSearch aria-hidden="true" />Code prüfen</Button>
                  <Button variant="outline" size="sm" className="rounded-full" disabled={blocked} onClick={() => { setWebsiteName(""); setWebsiteText(""); setWebsiteDialog(true) }}><FilePlus2 aria-hidden="true" />Neue Website anlegen</Button>
                  <Button variant="outline" size="sm" className="rounded-full" onClick={() => setVorschau(true)}><AppWindow aria-hidden="true" />Vorschau öffnen</Button>
                </div>
              </div>
            )}
            {beitraege.map((beitrag) => {
              const teile = bloecke(beitrag.events)
              const aktiv = laeuft && beitrag.id === jobId
              return (
                <article key={beitrag.id} className="flex flex-col gap-3 text-[15px] leading-7">
                  <div className="ml-auto flex max-w-[85%] flex-col items-end gap-2">
                    {!!beitrag.bilder?.length && <div className="flex flex-wrap justify-end gap-2" aria-label="Bilder zur Anfrage">
                      {beitrag.bilder.map(image => <Image key={image.url} unoptimized src={image.url} alt={image.name} width={160} height={160} className="max-h-40 max-w-56 rounded-lg object-contain" />)}
                    </div>}
                    <p className="rounded-2xl bg-[var(--ck-blase)] px-4 py-2 break-words whitespace-pre-wrap">{beitrag.frage}</p>
                  </div>
                  {teile.map((teil, i) => teil.art === "text"
                    ? <ClaudeAntwort key={i} text={teil.text} />
                    : teil.art === "schritte"
                      ? <SchrittGruppe key={i} events={teil.events} aktiv={aktiv && i === teile.length - 1 && !freigaben.length} />
                      : <p key={i} className={teil.art === "fehler" ? "rounded-lg border border-red-400/30 bg-red-400/5 px-3 py-2 text-[13px] leading-6 whitespace-pre-wrap text-red-300" : "text-xs leading-5 whitespace-pre-wrap text-muted-foreground"}>{teil.text}</p>)}
                  {beitrag.kosten !== undefined && (
                    <p className="-mt-2 self-end text-[11px] tabular-nums text-[var(--ck-ton-hell)]/80" title="Tatsächliche API-Kosten dieser Anfrage laut Claude Code (alle Schritte zusammen). Einzelne Schritte meldet Claude Code nicht mit Preis.">
                      API-Kosten dieser Anfrage: {usd(beitrag.kosten)}
                    </p>
                  )}
                  {!!beitrag.dateien?.length && (
                    <button type="button" onClick={() => setPanel(true)} className="self-start rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground">
                      {beitrag.dateien.length === 1 ? "1 Datei geändert" : `${beitrag.dateien.length} Dateien geändert`} · Vergleich und Rücknahme im Seitenmenü
                    </button>
                  )}
                  {aktiv && teile.at(-1)?.art !== "schritte" && (
                    <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
                      <ClaudeStern laeuft={!freigaben.length} className="size-4" />
                      {freigaben.length ? "Wartet auf dich …" : "Claude arbeitet …"}
                    </p>
                  )}
                </article>
              )
            })}
            {freigaben.map(item => item.fragen?.length
              ? <FrageKarte key={item.id} item={item} disabled={busy} onAntwort={(antworten) => entscheiden(item, !!antworten, antworten ?? undefined)} />
              : <FreigabeKarte key={item.id} item={item} disabled={busy} onEntscheidung={(erlauben) => entscheiden(item, erlauben)} />)}
            <div ref={bottom} />
          </div>
        </div>

        <div className="shrink-0 px-6 pb-3">
          <div className={`relative mx-auto w-full max-w-3xl ${schluesselOffen ? "min-h-48" : ""}`}>
            {schluesselOffen && (
              // Schlüsselfeld liegt groß über Chatfeld und Diktierbereich. Der Schlüssel bleibt verdeckt und geht nur an den lokalen Server.
              <div role="dialog" aria-modal="false" aria-labelledby="claude-schluessel-titel" className="absolute inset-0 z-10 flex flex-col justify-center gap-3 rounded-2xl border border-orange-400/40 bg-[#1c1712] px-5 py-4 shadow-xl">
                <div className="flex items-center gap-2">
                  <KeyRound aria-hidden="true" className="size-5 text-orange-400" />
                  <h2 id="claude-schluessel-titel" className="text-base font-semibold">API-Schlüssel hier eingeben</h2>
                  <span className="ml-auto text-xs text-muted-foreground">{stand?.schluessel ? `Gespeichert: …${stand.ende}` : "Noch kein Schlüssel gespeichert"}</span>
                </div>
                <Input
                  type="password" autoFocus aria-label="Anthropic-API-Schlüssel" placeholder={stand?.schluessel ? "Neuen Schlüssel eingeben (ersetzt den alten)" : "sk-ant-…"}
                  value={secret} onChange={(event) => setSecret(event.target.value)} autoComplete="off" spellCheck={false}
                  className="h-12 text-base" disabled={busy || laeuft}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && secret.trim() && !busy && !laeuft) {
                      event.preventDefault()
                      void action(async () => { const next = await api<KonsoleStand>("schluessel", { schluessel: secret }); setSecret(""); applyStand(next); setSchluesselOffen(false) })
                    }
                  }}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <p className="min-w-0 flex-1 text-xs text-muted-foreground">{laeuft ? "Schlüssel erst nach Ende der laufenden Anfrage ändern." : "Wird privat auf diesem PC gespeichert (nur für dich lesbar) und nie vollständig angezeigt."}</p>
                  {stand?.schluessel && <Button variant="ghost" size="sm" className="text-red-300" disabled={busy || laeuft} onClick={() => void action(async () => { applyStand(await api<KonsoleStand>("schluessel-weg")); setSecret(""); setSchluesselOffen(false) })}>Entfernen</Button>}
                  <Button variant="ghost" size="sm" onClick={() => { setSecret(""); setSchluesselOffen(false) }}>Abbrechen</Button>
                  <Button size="sm" className="bg-orange-500 text-white hover:bg-orange-500/85" disabled={!secret.trim() || busy || laeuft} onClick={() => void action(async () => {
                    const next = await api<KonsoleStand>("schluessel", { schluessel: secret }); setSecret(""); applyStand(next); setSchluesselOffen(false)
                  })}>Speichern</Button>
                </div>
              </div>
            )}
            {fehler && (
              <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-red-400/30 bg-red-400/5 p-2 text-sm text-red-300" role="alert">
                <span className="min-w-0 flex-1">{fehler}</span>
                {!stand && (
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => void action(async () => {
                    const next = await api<KonsoleStand>("stand")
                    applyStand(next)
                    if (next.job) { hydration.current = true; setLaeuft(true); setJobId(next.job) }
                  })}>Verbindung erneut prüfen</Button>
                )}
                <Button variant="ghost" size="icon-xs" aria-label="Meldung schließen" onClick={() => setFehler(null)}><X aria-hidden="true" /></Button>
              </div>
            )}
            <div
              className="rounded-[20px] border border-white/10 bg-[var(--ck-feld)] px-3 pt-3 pb-2 shadow-[0_4px_24px_rgba(0,0,0,0.25)] transition-colors focus-within:border-white/20"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => { event.preventDefault(); addImages(Array.from(event.dataTransfer.files)) }}
            >
              {!!warteschlange.length && (
                <div className="mb-2">
                  {schlangePause && warteschlange.some(item => item.status === "wartend") && (
                    <p role="status" className="mb-1 flex items-center gap-2 text-xs text-yellow-300">
                      Warteschlange angehalten (Anfrage gestoppt oder fehlgeschlagen).
                      <Button variant="ghost" size="xs" onClick={() => setSchlangePause(false)}>Fortsetzen</Button>
                    </p>
                  )}
                  <ul aria-label="Warteschlange" className="max-h-40 space-y-1 overflow-y-auto">
                    {warteschlange.map(item => {
                      const offen = item.status === "wartend"
                      return (
                        <li key={item.id} className="rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5 text-xs">
                          <div className="flex items-start gap-2">
                            <span className={`mt-px shrink-0 rounded-full px-1.5 py-px text-[10px] font-medium ${WARTE_STIL[item.status]}`}>
                              {item.status === "sendet" && <Loader2 aria-hidden="true" className="mr-1 inline size-2.5 motion-safe:animate-spin" />}
                              {WARTE_TEXT[item.status]}
                            </span>
                            {bearbeitet?.id === item.id ? (
                              <textarea aria-label="Wartende Nachricht bearbeiten" autoFocus value={bearbeitet.text} rows={2} maxLength={100_000}
                                onChange={(event) => setBearbeitet({ id: item.id, text: event.target.value })}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && bearbeitet.text.trim()) { event.preventDefault(); warteSetzen(item.id, { text: bearbeitet.text.trim() }); setBearbeitet(null) }
                                  if (event.key === "Escape") { event.stopPropagation(); setBearbeitet(null) }
                                }}
                                className="min-w-0 flex-1 resize-none rounded border border-white/15 bg-transparent px-1.5 py-1 text-xs outline-none focus:border-white/30" />
                            ) : (
                              <span className="line-clamp-2 min-w-0 flex-1 break-words whitespace-pre-wrap" title={item.text}>{item.text}</span>
                            )}
                            <div className="flex shrink-0 items-center gap-0.5">
                              {bearbeitet?.id === item.id ? (
                                <>
                                  <Button variant="ghost" size="xs" disabled={!bearbeitet.text.trim()} onClick={() => { warteSetzen(item.id, { text: bearbeitet.text.trim() }); setBearbeitet(null) }}>Übernehmen</Button>
                                  <Button variant="ghost" size="xs" onClick={() => setBearbeitet(null)}>Abbrechen</Button>
                                </>
                              ) : offen ? (
                                <>
                                  <Button variant="ghost" size="xs" className="text-teal-300" title={laeuft ? "Claude bekommt die Nachricht sofort in die laufende Arbeit; nichts wird abgebrochen." : "Als Nächstes senden"} onClick={() => jetztSenden(item)}><Send aria-hidden="true" />Jetzt senden</Button>
                                  <Button variant="ghost" size="icon-xs" aria-label="Nachricht bearbeiten" title="Bearbeiten" onClick={() => setBearbeitet({ id: item.id, text: item.text })}><Pencil aria-hidden="true" /></Button>
                                  <Button variant="ghost" size="icon-xs" aria-label="Nachricht entfernen" title="Entfernen" onClick={() => setWarteschlange(before => before.filter(entry => entry.id !== item.id))}><Trash2 aria-hidden="true" /></Button>
                                </>
                              ) : item.status === "fehler" ? (
                                <Button variant="ghost" size="icon-xs" aria-label="Nachricht entfernen" title="Entfernen" onClick={() => setWarteschlange(before => before.filter(entry => entry.id !== item.id))}><X aria-hidden="true" /></Button>
                              ) : null}
                            </div>
                          </div>
                          {item.hinweis && <p className="mt-1 pl-1 text-[11px] text-muted-foreground">{item.hinweis}</p>}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}
              {!!bilder.length && (
                <div aria-label="Hinzugefügte Bilder" className="mb-2 flex flex-wrap gap-2">
                  {bilder.map((image) => (
                    <div key={image.id} className="relative size-16">
                      <Image unoptimized src={image.url} alt={image.file.name} width={64} height={64} className="size-16 rounded-lg object-cover" />
                      <Button variant="outline" size="icon-xs" className="absolute -top-1 -right-1" aria-label={`${image.file.name} entfernen`} disabled={busy || laeuft} onClick={() => removeImage(image)}><X /></Button>
                    </div>
                  ))}
                </div>
              )}
              <textarea
                id="claude-anfrage"
                ref={field}
                value={prompt}
                rows={1}
                maxLength={100_000}
                aria-label="Deine Anfrage. Bilder hier ablegen oder einfügen."
                disabled={eingabeGesperrt}
                className="max-h-64 min-h-12 w-full resize-none bg-transparent px-1.5 text-[15px] leading-6 outline-none [field-sizing:content] placeholder:text-muted-foreground/80"
                placeholder={aufnahme ? "Hört zu …" : diktat ?? (laeuft ? "Weitere Nachricht – kommt in die Warteschlange …" : "Antworten oder neue Aufgabe …")}
                onChange={(event) => setPrompt(event.target.value)}
                onSelect={(event) => { cursor.current = { start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd } }}
                onPaste={(event) => {
                  const files = Array.from(event.clipboardData.files)
                  if (files.length) { event.preventDefault(); addImages(files) }
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send() }
                }}
              />
              {/* Werkzeugleiste im Feld wie in der Desktop-App: links Anhänge und Modus, rechts Modell, Denken, Diktat und Senden. */}
              <div className="flex flex-wrap items-center gap-0.5">
                <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(event) => { addImages(Array.from(event.target.files ?? [])); event.target.value = "" }} />
                <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="Bilder hinzufügen" title="Bilder hinzufügen (PNG, JPG, WebP, bis 10 MB, höchstens 12)" disabled={busy || laeuft} onClick={() => picker.current?.click()}><Plus /></Button>
                {/* Diese Wahl gilt für die nächste Nachricht; die laufende Anfrage behält ihre Einstellungen (siehe Hinweis unten). */}
                <KleineWahl titel="Modus" value={modus} onChange={(value) => { const next = value === "bearbeiten" ? "bearbeiten" : "chat"; setModus(next); if (next === "chat") setAuto(false) }} disabled={busy || !stand} items={[
                  { value: "chat", label: "Chat (nur lesen)", beschreibung: "Claude kann lesen, suchen und im Web nachsehen. Keine Dateiänderung, keine Shell-Befehle." },
                  { value: "bearbeiten", label: "Bearbeiten", beschreibung: "Dateien werden einzeln vor jeder Änderung gesichert. Shell-Befehle brauchen eine Vollsicherung." },
                ]} />
                <Button
                  variant="ghost" size="xs" aria-pressed={autoAktiv} disabled={busy || !stand || modus !== "bearbeiten"}
                  title={modus !== "bearbeiten"
                    ? "Nur im Bearbeiten-Modus möglich. Im Chat-Modus bleibt alles nur lesend."
                    : autoAktiv
                      ? "An: Lesen, Dateien anlegen/ändern, Entwicklungsbefehle und Tests im Projektordner laufen ohne Rückfrage. Heikles (sudo, Downloads, Internet, Löschen mit rm -r, git push, Geheimnisse, Pfade außerhalb) fragt weiter. Gilt ab der nächsten Nachricht."
                      : "Aus: Claude fragt vor Befehlen nach. Einschalten, damit normale Projektarbeit ohne Rückfrage läuft."}
                  onClick={() => setAuto(!auto)}
                  className={autoAktiv ? "bg-amber-500/90 font-semibold text-black hover:bg-amber-500" : "text-muted-foreground"}
                >
                  <Zap aria-hidden="true" />Alles erlauben{autoAktiv ? " · an" : ""}
                </Button>
                {(diktat || aufnahme) && <Button variant="ghost" size="sm" onClick={stopDictation}>Diktat abbrechen</Button>}
                <div className="flex-1" />
                {aufnahme && (
                  // Tonwelle: wandert von rechts nach links und blendet links weich aus.
                  <canvas ref={welleCanvas} width={360} height={48} role="img" aria-label="Aufnahme läuft – Tonwelle" className="h-6 w-[180px] max-w-[40vw]" />
                )}
                <KleineWahl titel="Modell" value={modell} onChange={setModell} disabled={busy || !stand} items={CLAUDE_MODELLE.map(item => ({ value: item.id, label: item.titel }))} />
                <KleineWahl titel="Thinking-Grad (Ziffernblock 1–5)" value={effort} onChange={setEffort} disabled={busy || !stand} items={CLAUDE_EFFORT.map((value, i) => ({ value, label: `${EFFORT_TEXT[value]} · Num ${i + 1}` }))} />
                <Button
                  variant="ghost" size="icon-sm"
                  className={aufnahme ? "bg-red-500/25 text-red-300 shadow-[0_0_12px_2px_rgba(239,68,68,0.55)] ring-1 ring-red-400/60 hover:bg-red-500/35 motion-safe:animate-pulse" : "text-muted-foreground"}
                  disabled={busy || !!diktat}
                  aria-pressed={aufnahme}
                  aria-label={aufnahme ? "Aufnahme beenden und transkribieren" : "Diktieren"}
                  title={aufnahme ? "Aufnahme beenden – Whisper schreibt den Text" : "Diktieren (oder Alt + Umschalt + D gedrückt halten, Esc bricht ab)"}
                  onClick={() => void record()}
                >
                  {aufnahme ? <Square /> : <Mic />}
                </Button>
                {laeuft ? (
                  <>
                    {!!prompt.trim() && (
                      <Button size="icon-sm" className="ml-0.5 rounded-lg bg-[var(--ck-ton)] text-white hover:bg-[var(--ck-ton-hell)]" aria-label="In die Warteschlange" title="In die Warteschlange (Enter) – wird nach der laufenden Anfrage gesendet oder per „Jetzt senden“ sofort" disabled={eingabeGesperrt} onClick={send}><ListPlus /></Button>
                    )}
                    <Button variant="outline" size="icon-sm" className="ml-0.5 rounded-lg" aria-label="Stopp" title="Anfrage stoppen" disabled={busy} onClick={() => void action(async () => { await api("stopp", { id: jobId }) })}><Square className="fill-current" /></Button>
                  </>
                ) : (
                  <Button size="icon-sm" className="ml-0.5 rounded-lg bg-[var(--ck-ton)] text-white hover:bg-[var(--ck-ton-hell)] disabled:bg-white/10 disabled:text-muted-foreground disabled:opacity-100" aria-label="Senden" title="Senden (Enter)" disabled={eingabeGesperrt || !prompt.trim()} onClick={send}>
                    {busy ? <Loader2 className="motion-safe:animate-spin" /> : <ArrowUp />}
                  </Button>
                )}
              </div>
            </div>
            <p role="status" className="mt-1.5 truncate px-2 text-center text-[11px] text-muted-foreground">
              {kurzInfo
                ? <span className="font-medium text-foreground">{kurzInfo}</span>
                : laeuft && laufInfo
                  ? `Läuft: ${laufInfo.modus === "bearbeiten" ? "Bearbeiten" : "Chat"}${laufInfo.auto ? " · Alles erlauben" : ""} · ${EFFORT_TEXT[laufInfo.effort as keyof typeof EFFORT_TEXT] ?? laufInfo.effort} · Enter reiht ein`
                  : "Enter senden · Shift+Enter neue Zeile"}
            </p>
          </div>
        </div>
      </div>

      {vorschau && (
        <div className="fixed inset-0 z-40 flex bg-background lg:static lg:z-auto lg:flex-[1.2]">
          <KonsoleVorschauFenster ordner={ordner} neuLaden={vorschauNeu} laden={vorschauLaden} onSchliessen={() => setVorschau(false)} />
        </div>
      )}

      {panel && (
        <>
          <button type="button" aria-label="Seitenmenü schließen" className="fixed inset-0 z-20 bg-black/40 xl:hidden" onClick={() => setPanel(false)} />
          <aside aria-label="Seitenmenü" className="fixed inset-y-0 right-0 z-30 flex w-80 max-w-[90vw] shrink-0 flex-col overflow-hidden border-l border-white/[0.06] bg-[var(--ck-sidebar)] px-4 pt-3 xl:static xl:z-auto xl:max-w-none">
            {seitenmenue}
          </aside>
        </>
      )}

      <Dialog open={pfadDialog} onOpenChange={setPfadDialog}>
        <DialogContent size="md">
          <DialogHeader><DialogTitle>Projektordner auswählen</DialogTitle><DialogDescription>Wähle einen gespeicherten Ordner oder gib einen anderen lokalen Projektpfad ein.</DialogDescription></DialogHeader>
          <DialogBody>
            <Wahl titel="Gespeicherte Projektordner" value={pfadEntwurf} onChange={setPfadEntwurf} disabled={blocked} items={[...new Set([ordner, ...(stand?.ordner ?? []), pfadEntwurf])].filter(Boolean).map(value => ({ value, label: value }))} />
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <label className="min-w-0 flex-1 text-xs text-muted-foreground" htmlFor="claude-projektpfad">
                Projektpfad ändern
                <Input
                  id="claude-projektpfad"
                  value={pfadEntwurf}
                  disabled={blocked}
                  onChange={(event) => setPfadEntwurf(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); pfadUebernehmen() } }}
                  placeholder="/home/hendrik/ki-studio/mein-projekt"
                  spellCheck={false}
                />
              </label>
              <Button variant="outline" disabled={blocked || !pfadEntwurf.trim() || pfadEntwurf.trim() === ordner} onClick={pfadUebernehmen}>Pfad übernehmen</Button>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Auch andere lokale Projektordner sind möglich. Der Ordner muss bereits existieren. Ein anderer Pfad beginnt erst nach erfolgreicher Prüfung einen neuen Chat.</p>
            {fehler && <p role="alert" className="mt-2 text-sm text-red-300">{fehler}</p>}
          </DialogBody>
        </DialogContent>
      </Dialog>

      <Dialog open={websiteDialog} onOpenChange={setWebsiteDialog}>
        <DialogContent size="md">
          <DialogHeader><DialogTitle>Neue Website anlegen</DialogTitle><DialogDescription>Legt einen leeren Ordner unter Ergebnisse/KI-Websites an und öffnet ihn im Bearbeiten-Modus. Claude baut die Website, sobald du die Anfrage abschickst.</DialogDescription></DialogHeader>
          <DialogBody>
            <label className="block text-xs text-muted-foreground" htmlFor="claude-website-name">
              Name der Website
              <Input id="claude-website-name" value={websiteName} maxLength={60} onChange={(event) => setWebsiteName(event.target.value)} placeholder="Zum Beispiel: Fotostudio Göpel" />
            </label>
            <label className="mt-3 block text-xs text-muted-foreground" htmlFor="claude-website-text">
              Worum geht es? (Seiten, Stil, Farben)
              <textarea id="claude-website-text" value={websiteText} rows={4} maxLength={4000} onChange={(event) => setWebsiteText(event.target.value)}
                placeholder="Zum Beispiel: Startseite, Galerie und Kontakt; hell und freundlich, Akzentfarbe Blau."
                className="mt-1 w-full resize-y rounded-md border border-white/10 bg-transparent p-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            </label>
            {fehler && <p role="alert" className="mt-2 text-sm text-red-300">{fehler}</p>}
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setWebsiteDialog(false)}>Abbrechen</Button>
              <Button variant="outline" disabled={blocked || !websiteName.trim()} onClick={() => void action(async () => {
                const next = await api<{ ordner: string }>("website-neu", { name: websiteName })
                neuerProjektChat(next.ordner)
                setStand(before => before ? { ...before, ordner: [...new Set([...before.ordner, next.ordner])] } : before)
                setModus("bearbeiten")
                setPrompt(`Lege in diesem leeren Ordner eine neue Website „${websiteName.trim()}“ an.${websiteText.trim() ? ` ${websiteText.trim()}` : ""}\n\nBitte: eine index.html als Startseite, eigene CSS- und JavaScript-Dateien, deutsch, responsiv und barrierearm, ohne Build-Werkzeug und nur mit relativen Pfaden, damit die Vorschau funktioniert.`)
                setWebsiteDialog(false)
                setVorschau(true)
                requestAnimationFrame(() => field.current?.focus())
              })}>Ordner anlegen</Button>
            </div>
          </DialogBody>
        </DialogContent>
      </Dialog>

      <Dialog open={!!vergleich} onOpenChange={(open) => { if (!open) setVergleich(null) }}>
        <DialogContent size="lg">
          <DialogHeader><DialogTitle className="break-all">{vergleich?.pfad}</DialogTitle><DialogDescription>{vergleich?.daten.hinweis ?? "Vorher und nachher im Vergleich."}</DialogDescription></DialogHeader>
          <DialogBody>
            <div className="grid gap-2 sm:grid-cols-2">{([["Vorher", vergleich?.daten.vorher], ["Nachher", vergleich?.daten.nachher]] as const).map(([label, text]) => <div key={label}><p className="text-xs font-medium">{label}</p><pre className="mt-1 max-h-[60vh] overflow-auto rounded bg-black/20 p-2 text-xs">{text === null ? "Kein Textvergleich verfügbar." : text || "(Datei fehlt)"}</pre></div>)}</div>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </section>
  )
}

function Wahl({
  titel,
  value,
  onChange,
  disabled,
  items,
}: {
  titel: string
  value: string
  onChange: (value: string) => void
  disabled: boolean
  items: { value: string; label: string }[]
}) {
  return (
    <div className="min-w-0 text-xs text-muted-foreground">
      <span>{titel}</span>
      <Select
        value={value}
        onValueChange={(next) => {
          if (next) onChange(next)
        }}
        disabled={disabled}
        items={items}
      >
        <SelectTrigger
          aria-label={titel}
          className="mt-1 w-full min-w-0 text-left"
        >
          <SelectValue className="truncate" />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
