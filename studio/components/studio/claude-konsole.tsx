"use client"

import { useEffect, useRef, useState } from "react"
import Image from "next/image"
import { AppWindow, ArrowUp, ChevronDown, FilePlus2, Folder, FolderOpen, Laptop, Loader2, Mic, PanelRightClose, PanelRightOpen, Plus, ScanSearch, Square, X } from "lucide-react"

import { ClaudeAntwort } from "./claude-konsole-antwort"
import { Abschnitt, bloecke, FrageKarte, FreigabeKarte, KleineWahl, SchrittGruppe } from "./claude-konsole-teile"
import { KonsoleVorschauFenster } from "./claude-konsole-vorschau"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogBody } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectItemContent,
  SelectItemDescription,
  SelectItemText,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  cancelVocals,
  loadVocalsStatus,
  startTranscript,
} from "@/generation/actions"
import {
  BILD_MAX_BYTES,
  CLAUDE_EFFORT,
  CLAUDE_MODELLE,
  CLAUDE_ORDNER,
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
type Beitrag = { id: string; frage: string; events: KonsoleEreignis[]; dateien?: KonsoleDatei[]; bilder?: { url: string; name: string }[] }
const euro = (value: number) =>
  value.toLocaleString("de-DE", { style: "currency", currency: "EUR" })
const fehlerText = (error: unknown) =>
  error instanceof Error ? error.message : "Die Aktion ist fehlgeschlagen."
const decimal = (value: string) => Number(value.trim().replace(",", "."))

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
  const [rate, setRate] = useState("0,86")
  const [budget, setBudget] = useState("100")
  const [secret, setSecret] = useState("")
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
  // Website-Vorschau (früher im Bereich „Code“) und gespeicherter Änderungsverlauf des Ordners
  const [vorschau, setVorschau] = useState(false)
  const [vorschauNeu, setVorschauNeu] = useState(0)
  const [verlauf, setVerlauf] = useState<KonsoleVerlaufEintrag[]>([])
  const [websiteDialog, setWebsiteDialog] = useState(false)
  const [websiteName, setWebsiteName] = useState("")
  const [websiteText, setWebsiteText] = useState("")
  const [vergleich, setVergleich] = useState<{ pfad: string; daten: KonsoleVergleich } | null>(null)
  const [pegel, setPegel] = useState(0)
  const [clock, setClock] = useState<number | null>(null)
  const [aufnahme, setAufnahme] = useState(false)
  const [diktat, setDiktat] = useState<string | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const bottom = useRef<HTMLDivElement>(null)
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

  const applyStand = (next: KonsoleStand) => {
    setStand(next)
    setRate(String(next.rate).replace(".", ","))
    setBudget(String(next.budget_eur).replace(".", ","))
  }
  useEffect(() => {
    let current = true
    mounted.current = true
    const objectUrls = urls.current
    const generation = speechGeneration
    const clockTimer = setInterval(() => setClock(Date.now()), 1000)
    const panelFrame = requestAnimationFrame(() => setPanel(window.matchMedia("(min-width: 1024px)").matches))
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
        }
        setBeitraege((before) => {
          const existing = before.find((item) => item.id === jobId)
          return existing
            ? before.map((item) =>
                item.id === jobId
                  ? { ...item, events: appendEvents(item.events, events), dateien: next.dateien }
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
        if (next.status !== "laeuft") {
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
    bottom.current?.scrollIntoView({ block: "nearest", behavior: "instant" })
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
  const settingsDirty =
    !!stand &&
    (decimal(rate) !== stand.rate || decimal(budget) !== stand.budget_eur)
  const blocked = busy || laeuft || !!diktat || aufnahme || !stand
  const send = () => {
    if (blocked || !prompt.trim()) return
    void action(async () => {
      if (settingsDirty) {
        if (!rate.trim() || !budget.trim())
          throw new Error("Bitte Kurs und Budget ausfüllen.")
        applyStand(
          await api<KonsoleStand>("einstellungen", {
            rate: decimal(rate),
            budget_eur: decimal(budget),
          })
        )
      }
      const paths: string[] = []
      for (const image of bilder) {
        const saved = await api<{ pfad: string }>("bild", {
          ordner,
          name: image.file.name,
          daten: await base64(image.file),
        })
        paths.push(saved.pfad)
      }
      const started = await api<{ id: string }>("senden", {
        prompt,
        modell,
        effort,
        modus,
        ordner,
        session,
        quelle,
        bilder: paths,
      })
      index.current = 0
      latestSeenJob.current = started.id
      setBeitraege((before) => [
        ...before,
        { id: started.id, frage: prompt, events: [], bilder: bilder.map(image => ({ url: image.url, name: image.file.name })) },
      ])
      if (!session) setChatTitel("Neuer Chat")
      setLaeuft(true)
      setJobId(started.id)
      setPrompt("")
      cursor.current = { start: 0, end: 0 }
      // Keep previews in the message until this chat is cleared or unmounted.
      setBilder([])
    })
  }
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
    setPegel(0)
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
        const measure = () => {
          if (!mounted.current || generation !== speechGeneration.current || context.state === "closed") return
          analyser.getByteTimeDomainData(samples)
          const rms = Math.sqrt(samples.reduce((sum, v) => sum + ((v - 128) / 128) ** 2, 0) / samples.length)
          setPegel(Math.min(100, Math.round(rms * 400)))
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
        setPegel(0)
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
      setPegel(0)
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
      if (event.code === "KeyD" && event.altKey && event.shiftKey && !event.repeat && !blocked) {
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

  const neuerProjektChat = (next: string) => {
    setOrdner(next); setPfadEntwurf(next)
    setSession(undefined); setChatTitel(undefined); setQuelle("konsole"); setKopie(false)
    setJobId(null); index.current = 0
    setFreigaben([]); setVergleich(null); setZugang("abo"); setAboReset(undefined); setKontext(undefined)
    clearBeitraege(); setFehler(null)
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
    clearBeitraege(); setVergleich(null); setFehler(null); setFreigaben([]); setKontext(undefined)
  }
  const alleChats = [...chats.studio, ...chats.konsole]
  const aktuellerChat = alleChats.find(chat => chat.id === session && chat.quelle === quelle)
  const aktuellerTitel = aktuellerChat?.titel || chatTitel || (session ? "Aktueller Chat" : "Neuer Chat")
  const chatWert = session ? `${quelle}:${session}` : null
  const progress = stand && stand.budget_eur > 0 ? stand.spent_usd * stand.rate / stand.budget_eur : 1
  const remainingSeconds = aboReset && clock ? Math.max(0, Math.ceil(aboReset - clock / 1000)) : null
  const countdown = remainingSeconds === null ? "Reset-Zeit unbekannt" : `${Math.floor(remainingSeconds / 3600)}:${String(Math.floor(remainingSeconds % 3600 / 60)).padStart(2, "0")}:${String(remainingSeconds % 60).padStart(2, "0")}`
  const manualApi = stand?.api_vorzeitig === true
  const apiActive = manualApi || (laeuft ? zugang === "api" : remainingSeconds !== null && remainingSeconds > 0)
  const usage = stand?.abo_nutzung?.[modell]
  const usageTitle = usage
    ? `${Math.round(usage.auslastung * 100)} % Abo-Auslastung · zuletzt vom Claude-Client gemeldet: ${new Date(usage.gemeldet).toLocaleString("de-DE")}${usage.reset && clock && usage.reset * 1000 <= clock ? " · Reset-Zeit erreicht; neue Meldung ausstehend" : ""}`
    : "Die Abo-Auslastung wurde hier noch nicht vom offiziellen Claude-Client gemeldet. Sie wird nach einer Abo-Anfrage angezeigt."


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
          <li className="flex min-w-0 items-center gap-2">
            <Folder aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate" title={ordner}>{ordner.replace(/^\/home\/[^/]+/, "~")}</span>
            <Button variant="ghost" size="icon-sm" disabled={blocked} aria-label="Projektordner auswählen" title="Projektordner auswählen" onClick={() => { setPfadEntwurf(ordner); setPfadDialog(true) }}><FolderOpen aria-hidden="true" /></Button>
          </li>
        </ul>
        <div className="mt-2 flex flex-wrap gap-1" aria-label="Ordner-Schnellwahl">
          {[["KI-Studio", CLAUDE_ORDNER], ["Studio-Code", `${CLAUDE_ORDNER}/studio`], ["Blender", `${CLAUDE_ORDNER}/blender`]].map(([label, folder]) => (
            <Button key={folder} variant="ghost" size="xs" aria-pressed={ordner === folder} className={ordner === folder ? "bg-white/10" : ""} disabled={blocked} onClick={() => neuerProjektChat(folder)}>{label}</Button>
          ))}
        </div>
        {kopie && <p className="mt-2 text-xs text-muted-foreground">Läuft als Kopie – der Chat in der Desktop-App bleibt unverändert.</p>}
      </Abschnitt>

      <Abschnitt titel="Zugang" rechts={
        <span tabIndex={0} title={usageTitle} aria-label={`${apiActive ? "API-Guthaben" : "Abo"}. ${usageTitle}`}
          className={apiActive ? "rounded-full bg-orange-400/15 px-2 py-0.5 text-xs text-orange-300" : "rounded-full bg-emerald-400/15 px-2 py-0.5 text-xs text-emerald-300"}>
          {apiActive ? `API · ${manualApi ? "vorzeitig" : countdown}` : "Abo"}
        </span>}>
        <p className="text-xs text-muted-foreground">
          {usage ? `Abo-Auslastung ${Math.round(usage.auslastung * 100)} % (gemeldet ${new Date(usage.gemeldet).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })})` : "Abo-Auslastung: noch keine Meldung"}
          {aboReset && !manualApi ? ` · Abo wieder ab ${new Date(aboReset * 1000).toLocaleString("de-DE")}` : ""}
        </p>
        <Button
          variant="outline" size="sm" className="mt-2 w-full"
          aria-pressed={manualApi}
          disabled={busy || laeuft || !stand || (!manualApi && (!stand.schluessel || progress >= 1))}
          title={!stand?.schluessel && !manualApi ? "Zuerst den eigenen API-Schlüssel unten speichern." : !manualApi && progress >= 1 ? "API-Budget aufgebraucht." : "Wechselt ab der nächsten Anfrage; startet keinen Auftrag."}
          onClick={() => void action(async () => { setStand(await api<KonsoleStand>("api-modus", { aktiv: !manualApi })) })}
        >
          {manualApi ? "Abo wieder bevorzugen" : "API vorzeitig aktivieren"}
        </Button>
        {manualApi && <p role="status" className="mt-2 text-xs text-orange-300">API vorzeitig aktiv. Dein Abo bleibt frei, bis du zurückschaltest.</p>}
      </Abschnitt>

      <Abschnitt titel="Kontext" rechts={<span className="text-xs tabular-nums text-muted-foreground">{kontextProzent !== null ? `${kontextProzent} %` : kontext ? `${Math.round(kontext.benutzt / 1000)} Tsd. Tokens` : "–"}</span>}>
        <div role="meter" aria-label="Kontext belegt" aria-valuemin={0} aria-valuemax={100} aria-valuenow={kontextProzent ?? 0} className="h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className={`h-full rounded-full ${kontextProzent !== null && kontextProzent >= 80 ? "bg-amber-400" : "bg-sky-400"}`} style={{ width: `${kontextProzent ?? 0}%` }} />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{kontext ? `${kontext.benutzt.toLocaleString("de-DE")} Tokens belegt${kontext.fenster ? ` von ${kontext.fenster.toLocaleString("de-DE")}` : ""}` : "Wird nach der ersten Antwort angezeigt."}</p>
      </Abschnitt>

      <Abschnitt titel="API-Kosten">
        <dl className="grid grid-cols-2 gap-y-1 text-sm tabular-nums" aria-live="polite">
          <dt className="text-muted-foreground">Letzte Anfrage</dt><dd className="text-right">{stand ? euro(stand.letzte_usd * stand.rate) : "…"}</dd>
          <dt className="text-muted-foreground">Heute</dt><dd className="text-right">{stand ? euro(stand.heute_usd * stand.rate) : "…"}</dd>
          <dt className="text-muted-foreground">Insgesamt</dt><dd className="text-right">{stand ? `${euro(stand.spent_usd * stand.rate)} / ${euro(stand.budget_eur)}` : "…"}</dd>
        </dl>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10"><div className={`h-full rounded-full ${progress >= 1 ? "bg-red-400" : progress >= 0.8 ? "bg-yellow-400" : "bg-emerald-400"}`} style={{ width: `${Math.min(100, progress * 100)}%` }} /></div>
        {progress >= 0.8 && <p role="status" className={progress >= 1 ? "mt-2 text-xs text-red-300" : "mt-2 text-xs text-yellow-300"}>
          {progress >= 1 ? "API-Budget aufgebraucht – API-Fallback gesperrt. Dein Abo bleibt nutzbar." : "80 % des API-Budgets sind verbraucht."}
        </p>}
        <details className="mt-2 text-xs">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Kurs und Budget</summary>
          <div className="mt-2 flex items-end gap-2">
            <label className="w-20 text-muted-foreground">$→€<Input value={rate} onChange={(event) => setRate(event.target.value)} inputMode="decimal" disabled={busy || laeuft} /></label>
            <label className="w-24 text-muted-foreground">Budget (€)<Input value={budget} onChange={(event) => setBudget(event.target.value)} inputMode="decimal" disabled={busy || laeuft} /></label>
            <Button variant="outline" size="sm" disabled={busy || laeuft || !stand || !settingsDirty} onClick={() => void action(async () => {
              if (!rate.trim() || !budget.trim()) throw new Error("Bitte Kurs und Budget ausfüllen.")
              applyStand(await api<KonsoleStand>("einstellungen", { rate: decimal(rate), budget_eur: decimal(budget) }))
            })}>Speichern</Button>
          </div>
          <p className="mt-2 text-muted-foreground">Nur API-Nutzung dieser Seite; das Abo wird hier nicht berechnet. Das Budget ist eine lokale Schätzung. Echter Kostenstopp: Ausgabenlimit in der Anthropic-Console, Auto-Reload aus.</p>
        </details>
      </Abschnitt>

      <Abschnitt titel="API-Schlüssel" rechts={<span className="text-xs text-muted-foreground">{stand?.schluessel ? `gesetzt (…${stand.ende})` : "nicht gesetzt"}</span>}>
        <div className="flex items-end gap-2">
          {!stand?.schluessel && (
            <Input type="password" aria-label="Eigener Anthropic-API-Schlüssel" placeholder="sk-ant-…" value={secret} onChange={(event) => setSecret(event.target.value)} autoComplete="off" spellCheck={false} disabled={busy || laeuft} />
          )}
          {!stand?.schluessel ? (
            <Button variant="outline" size="sm" disabled={!secret.trim() || busy || laeuft} onClick={() => void action(async () => {
              const next = await api<KonsoleStand>("schluessel", { schluessel: secret }); setSecret(""); applyStand(next)
            })}>Speichern</Button>
          ) : (
            <Button variant="ghost" size="sm" disabled={busy || laeuft} onClick={() => void action(async () => { applyStand(await api<KonsoleStand>("schluessel-weg")); setSecret("") })}>Entfernen</Button>
          )}
        </div>
      </Abschnitt>

      <Abschnitt titel="Änderungen" rechts={<span className="text-xs text-muted-foreground">{verlauf.length ? `${verlauf.length} Anfragen` : ""}</span>}>
        {!verlauf.length ? (
          <p className="text-xs text-muted-foreground">{modus === "bearbeiten" ? "In diesem Ordner hat Claude noch nichts geändert." : "Chat-Modus: Claude ändert keine Dateien. Frühere Änderungen in diesem Ordner erscheinen hier."}</p>
        ) : (
          <ul className="space-y-3">
            {verlauf.map((eintrag) => (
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
    </>
  )

  return (
    <section aria-label="Claude-Konsole" className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Kopfzeile wie in der Desktop-App: Chattitel mit Auswahl links, Zugang und Seitenmenü rechts */}
        <header className="flex h-12 shrink-0 items-center gap-1 border-b border-white/10 px-3">
          <Select
            value={chatWert}
            disabled={blocked}
            onValueChange={(value) => {
              if (blocked) return
              const chat = alleChats.find(item => `${item.quelle}:${item.id}` === value)
              if (chat) chooseChat(chat)
            }}
          >
            <SelectTrigger
              bare
              aria-label={`Aktueller Chat: ${aktuellerTitel}. Chat auswählen`}
              title={aktuellerTitel}
              className="flex h-8 min-w-0 max-w-[min(32rem,60vw)] items-center gap-1.5 rounded-md px-2 text-sm font-medium transition-colors hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-white/60 disabled:opacity-60"
            >
              <span className="min-w-0 truncate">{aktuellerTitel}</span>
              <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </SelectTrigger>
            <SelectContent align="start" className="max-h-96 w-96 max-w-[calc(100vw-2rem)]">
              {chatWert && !aktuellerChat && <SelectItem value={chatWert}>{aktuellerTitel}</SelectItem>}
              <SelectGroup>
                <SelectGroupLabel>Konsolen-Chats</SelectGroupLabel>
                {!chats.konsole.length && <SelectItem value="konsole-leer" disabled>Noch keine gespeicherten Konsolen-Chats</SelectItem>}
                {chats.konsole.map(chat => (
                  <SelectItem key={chat.id} value={`konsole:${chat.id}`} label={chat.titel}>
                    <SelectItemContent className="min-w-0">
                      <SelectItemText className="truncate">{chat.titel}</SelectItemText>
                      <SelectItemDescription>{new Date(chat.datum).toLocaleString("de-DE")} · {euro(chat.kosten_usd * (stand?.rate ?? 0.86))}</SelectItemDescription>
                    </SelectItemContent>
                  </SelectItem>
                ))}
              </SelectGroup>
              <SelectGroup>
                <SelectGroupLabel>Chats aus dem KI-Studio (als Kopie fortsetzen)</SelectGroupLabel>
                {!chats.studio.length && <SelectItem value="studio-leer" disabled>Keine lokalen Projekt-Chats gefunden</SelectItem>}
                {chats.studio.map(chat => (
                  <SelectItem key={chat.id} value={`studio:${chat.id}`} label={chat.titel}>
                    <SelectItemContent className="min-w-0">
                      <SelectItemText className="truncate">{chat.titel}</SelectItemText>
                      <SelectItemDescription>{new Date(chat.datum).toLocaleString("de-DE")}</SelectItemDescription>
                    </SelectItemContent>
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Button variant="ghost" size="icon-sm" aria-label="Neuer Chat" title="Neuer Chat" disabled={blocked} onClick={neuerChat}><Plus aria-hidden="true" /></Button>
          <div className="ml-auto flex items-center gap-1">
            <span
              title={usageTitle}
              className={apiActive ? "rounded-full bg-orange-400/15 px-2 py-0.5 text-xs text-orange-300" : "rounded-full bg-emerald-400/15 px-2 py-0.5 text-xs text-emerald-300"}
            >
              {apiActive ? `API-Guthaben${manualApi ? "" : ` · ${countdown}`}` : "Abo"}
            </span>
            <Button variant="ghost" size="icon-sm" aria-pressed={vorschau} aria-label={vorschau ? "Website-Vorschau schließen" : "Website-Vorschau öffnen"} title="Website-Vorschau des Projektordners" className={vorschau ? "bg-white/10" : ""} onClick={() => setVorschau(!vorschau)}>
              <AppWindow aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-pressed={panel} aria-label={panel ? "Seitenmenü schließen" : "Seitenmenü öffnen"} title="Umgebung, Kosten, Kontext und Änderungen" onClick={() => setPanel(!panel)}>
              {panel ? <PanelRightClose aria-hidden="true" /> : <PanelRightOpen aria-hidden="true" />}
            </Button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto" role="log" aria-label="Chatverlauf" aria-live="polite">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
            {!beitraege.length && (
              <div className="py-16 text-center">
                <p className="text-lg font-medium">Was soll Claude tun?</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {modus === "chat" ? "Chat-Modus: Claude liest und erklärt, ändert aber nichts." : "Bearbeiten-Modus: Claude darf Dateien ändern; jede wird vorher gesichert."}
                  {" "}Ordner: {ordner.replace(/^\/home\/[^/]+/, "~")}
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  <Button variant="outline" size="sm" disabled={blocked} onClick={() => { setModus("chat"); setPrompt(PRUEF_AUFTRAG); requestAnimationFrame(() => field.current?.focus()) }}><ScanSearch aria-hidden="true" />Code prüfen</Button>
                  <Button variant="outline" size="sm" disabled={blocked} onClick={() => { setWebsiteName(""); setWebsiteText(""); setWebsiteDialog(true) }}><FilePlus2 aria-hidden="true" />Neue Website anlegen</Button>
                  <Button variant="outline" size="sm" onClick={() => setVorschau(true)}><AppWindow aria-hidden="true" />Vorschau öffnen</Button>
                </div>
              </div>
            )}
            {beitraege.map((beitrag) => {
              const teile = bloecke(beitrag.events)
              const aktiv = laeuft && beitrag.id === jobId
              return (
                <article key={beitrag.id} className="flex flex-col gap-3 text-sm">
                  <div className="ml-auto flex max-w-[85%] flex-col items-end gap-2">
                    {!!beitrag.bilder?.length && <div className="flex flex-wrap justify-end gap-2" aria-label="Bilder zur Anfrage">
                      {beitrag.bilder.map(image => <Image key={image.url} unoptimized src={image.url} alt={image.name} width={160} height={160} className="max-h-40 max-w-56 rounded-lg object-contain" />)}
                    </div>}
                    <p className="rounded-2xl bg-white/[0.07] px-4 py-2.5 break-words whitespace-pre-wrap">{beitrag.frage}</p>
                  </div>
                  {teile.map((teil, i) => teil.art === "text"
                    ? <ClaudeAntwort key={i} text={teil.text} />
                    : teil.art === "schritte"
                      ? <SchrittGruppe key={i} events={teil.events} aktiv={aktiv && i === teile.length - 1 && !freigaben.length} />
                      : <p key={i} className={teil.art === "fehler" ? "rounded-lg border border-red-400/30 bg-red-400/5 p-2 text-xs whitespace-pre-wrap text-red-300" : "text-xs whitespace-pre-wrap text-muted-foreground"}>{teil.text}</p>)}
                  {!!beitrag.dateien?.length && (
                    <button type="button" onClick={() => setPanel(true)} className="self-start rounded-md border border-white/10 px-2 py-1 text-xs text-muted-foreground hover:text-foreground">
                      {beitrag.dateien.length === 1 ? "1 Datei geändert" : `${beitrag.dateien.length} Dateien geändert`} · Vergleich und Rücknahme im Seitenmenü
                    </button>
                  )}
                  {aktiv && teile.at(-1)?.art !== "schritte" && (
                    <p className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Loader2 aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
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

        <div className="shrink-0 px-4 pb-3">
          <div className="mx-auto w-full max-w-3xl">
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
              className="rounded-2xl border border-white/15 bg-white/[0.04] px-3 pt-3 pb-2 shadow-lg focus-within:border-white/30"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => { event.preventDefault(); addImages(Array.from(event.dataTransfer.files)) }}
            >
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
                disabled={busy || laeuft || !!diktat || aufnahme}
                className="max-h-64 min-h-10 w-full resize-none bg-transparent px-1 text-sm outline-none [field-sizing:content] placeholder:text-muted-foreground"
                placeholder={aufnahme ? "Hört zu …" : diktat ?? "Antworten oder neue Aufgabe …"}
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
              <div className="flex items-center gap-1">
                <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(event) => { addImages(Array.from(event.target.files ?? [])); event.target.value = "" }} />
                <Button variant="ghost" size="icon-sm" aria-label="Bilder hinzufügen" title="Bilder hinzufügen (PNG, JPG, WebP, bis 10 MB, höchstens 12)" disabled={busy || laeuft} onClick={() => picker.current?.click()}><Plus /></Button>
                {(diktat || aufnahme) && <Button variant="ghost" size="sm" onClick={stopDictation}>Diktat abbrechen</Button>}
                {aufnahme && (
                  <div role="meter" aria-label="Mikrofonpegel" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pegel} className="ml-auto flex h-5 items-center gap-0.5">
                    {Array.from({ length: 14 }, (_, i) => {
                      const nah = 1 - Math.abs(i - 6.5) / 7
                      return <span key={i} className="w-0.5 rounded-full bg-foreground/70" style={{ height: `${Math.max(2, Math.round(pegel / 100 * 20 * (0.35 + nah)))}px` }} />
                    })}
                  </div>
                )}
                <Button
                  variant="ghost" size="icon-sm"
                  className={`${aufnahme ? "" : "ml-auto"} ${aufnahme ? "bg-sky-500/20 text-sky-300" : ""}`}
                  disabled={busy || laeuft || !!diktat}
                  aria-pressed={aufnahme}
                  aria-label={aufnahme ? "Aufnahme beenden und transkribieren" : "Diktieren"}
                  title={aufnahme ? "Aufnahme beenden – Whisper schreibt den Text" : "Diktieren (oder Alt + Umschalt + D gedrückt halten, Esc bricht ab)"}
                  onClick={() => void record()}
                >
                  {aufnahme ? <Square /> : <Mic />}
                </Button>
                {laeuft ? (
                  <Button variant="outline" size="icon-sm" className="rounded-full" aria-label="Stopp" title="Anfrage stoppen" disabled={busy} onClick={() => void action(async () => { await api("stopp", { id: jobId }) })}><Square /></Button>
                ) : (
                  <Button size="icon-sm" className="rounded-full bg-foreground text-background hover:bg-foreground/85" aria-label="Senden" title="Senden (Enter)" disabled={blocked || !prompt.trim()} onClick={send}>
                    {busy ? <Loader2 className="motion-safe:animate-spin" /> : <ArrowUp />}
                  </Button>
                )}
              </div>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-0.5">
              <KleineWahl titel="Modell" value={modell} onChange={setModell} disabled={blocked} items={CLAUDE_MODELLE.map(item => ({ value: item.id, label: item.titel }))} />
              <KleineWahl titel="Thinking-Grad" value={effort} onChange={setEffort} disabled={blocked} items={CLAUDE_EFFORT.map((value, i) => ({ value, label: ["Niedrig", "Mittel", "Hoch", "Sehr hoch", "Maximum"][i] }))} />
              <KleineWahl titel="Modus" value={modus} onChange={(value) => setModus(value === "bearbeiten" ? "bearbeiten" : "chat")} disabled={blocked} items={[
                { value: "chat", label: "Chat (nur lesen)", beschreibung: "Claude kann lesen, suchen und im Web nachsehen. Keine Dateiänderung, keine Shell-Befehle." },
                { value: "bearbeiten", label: "Bearbeiten", beschreibung: "Dateien werden einzeln vor jeder Änderung gesichert. Shell-Befehle brauchen eine Vollsicherung." },
              ]} />
              <span className="ml-auto truncate px-2 text-[11px] text-muted-foreground">Enter senden · Shift+Enter neue Zeile</span>
            </div>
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
          <button type="button" aria-label="Seitenmenü schließen" className="fixed inset-0 z-20 bg-black/40 lg:hidden" onClick={() => setPanel(false)} />
          <aside aria-label="Seitenmenü" className="fixed inset-y-0 right-0 z-30 w-80 max-w-[90vw] overflow-y-auto border-l border-white/10 bg-[#141414] px-4 py-3 lg:static lg:z-auto lg:max-w-none lg:bg-transparent">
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
