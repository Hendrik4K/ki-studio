"use client"

import { useEffect, useRef, useState } from "react"
import {
  ArrowRight,
  ClipboardCopy,
  GripVertical,
  Loader2,
  PenLine,
  RefreshCw,
  Sparkles,
  Undo2,
  X,
} from "lucide-react"

import { loadSongwriter, startSongwriter } from "@/generation/actions"
import { stopMusic, useMusicJob, watchMusic } from "@/lib/studio/music-job"
import { cn } from "@/lib/utils"

import { FadeScroll } from "./fade-scroll"
import { PillSelect } from "./studio-prompt-box"

/**
 * Musik › Songtexter: a language model on this PC (Ollama, gemma4:26b-a4b by default) writes song
 * lyrics from a theme, a genre (twelve families, 118 genres with what they sound like in words),
 * moods, perspective, rhyme scheme and a structure that can be rearranged by dragging. "Normal"
 * writes clean and radio-friendly, "Ohne Filter" has four levels of harshness. Sections can be
 * rewritten one by one, the whole text revised with a wish. Genre profiles and prompts come from
 * the "Music Generator" by EdgeBird-Lab (MIT).
 */

export type SongwriterApply = (song: { titel: string; stil: string; lyrics: string; sprache: string }) => void

type Family = { name: string; guide: string; structure: string[]; genres: { name: string; guide: string }[] }

type Catalog = {
  families: Family[]
  sections: Record<string, string>
  moods: string[]
  perspectives: string[]
  rhymes: string[]
  heat: { name: string; hint: string }[]
  modelle: { name: string; gb: number }[]
  standard: string
}

type Parsed = { titel: string; stil: string; sections: { name: string; lines: string[] }[] }

type Running = { id: string; modus: "neu" | "ueberarbeiten" | "abschnitt"; abschnitt?: string }

const SAVE_KEY = "musik.songtexter"

/** "Titel: …", "Stil: …", then "[Section]" blocks – what the songwriter answers. */
function parseSong(raw: string): Parsed {
  const out: Parsed = { titel: "", stil: "", sections: [] }
  let current: Parsed["sections"][number] | null = null
  for (const line of raw.replace(/\r/g, "").split("\n")) {
    const text = line.trim()
    const title = /^\*{0,2}titel:\*{0,2}\s*(.*)$/i.exec(text)
    const style = /^\*{0,2}stil:\*{0,2}\s*(.*)$/i.exec(text)
    const head = /^\[([^\]]+)\]$/.exec(text)
    if (title && !out.sections.length) out.titel = title[1]!.trim()
    else if (style && !out.sections.length) out.stil = style[1]!.trim()
    else if (head) {
      current = { name: head[1]!.trim(), lines: [] }
      out.sections.push(current)
    } else if (current) current.lines.push(line.trimEnd())
  }
  for (const section of out.sections) {
    while (section.lines.length && !section.lines[0]!.trim()) section.lines.shift()
    while (section.lines.length && !section.lines.at(-1)!.trim()) section.lines.pop()
  }
  return out
}

const lyricsOf = (parsed: Parsed) =>
  parsed.sections.map((s) => `[${s.name}]\n${s.lines.join("\n")}`).join("\n\n")

const rawOf = (parsed: Parsed) =>
  `Titel: ${parsed.titel}\nStil: ${parsed.stil}\n\n${lyricsOf(parsed)}`

export function Songwriter({ onApply, languages }: { onApply: SongwriterApply; languages: string[] }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [loadError, setLoadError] = useState("")
  const [tone, setTone] = useState<"clean" | "explicit">("clean")
  const [heat, setHeat] = useState(2)
  const [model, setModel] = useState("")
  const [theme, setTheme] = useState("")
  const [family, setFamily] = useState("")
  const [genre, setGenre] = useState("")
  const [ownGenre, setOwnGenre] = useState("")
  const [language, setLanguage] = useState("Deutsch")
  const [moods, setMoods] = useState<string[]>([])
  const [perspective, setPerspective] = useState("")
  const [rhyme, setRhyme] = useState("")
  const [title, setTitle] = useState("")
  const [extra, setExtra] = useState("")
  const [creativity, setCreativity] = useState(0.8)
  const [structure, setStructure] = useState<string[]>([])
  const [song, setSong] = useState<Parsed | null>(null)
  const [history, setHistory] = useState<Parsed[]>([])
  const [hints, setHints] = useState<string[]>([])
  const [wish, setWish] = useState("")
  const [running, setRunning] = useState<Running | null>(null)
  const [error, setError] = useState("")
  const [copied, setCopied] = useState(false)
  const drag = useRef<number | null>(null)

  const job = useMusicJob((state) => state.jobs.find((j) => j.id === running?.id) ?? null)
  const ended = useMusicJob((state) => state.ended)

  useEffect(() => {
    loadSongwriter()
      .then((answer) => {
        const info = answer as Catalog
        setCatalog(info)
        setModel((current) => current || info.standard)
      })
      .catch((caught: unknown) => setLoadError(caught instanceof Error ? caught.message : String(caught)))
    const timer = window.setTimeout(() => {
      try {
        const saved = JSON.parse(window.localStorage.getItem(SAVE_KEY) ?? "{}") as Partial<{
          tone: "clean" | "explicit"; heat: number; family: string; genre: string; language: string; moods: string[]
          perspective: string; rhyme: string; structure: string[]; theme: string; song: string
        }>
        if (saved.tone) setTone(saved.tone)
        if (saved.heat) setHeat(saved.heat)
        if (saved.family) setFamily(saved.family)
        if (saved.genre) setGenre(saved.genre)
        if (saved.language) setLanguage(saved.language)
        if (saved.moods) setMoods(saved.moods)
        if (saved.perspective) setPerspective(saved.perspective)
        if (saved.rhyme) setRhyme(saved.rhyme)
        if (saved.structure) setStructure(saved.structure)
        if (saved.theme) setTheme(saved.theme)
        if (saved.song) setSong(parseSong(saved.song))
      } catch {
        // storage blocked or broken: the defaults
      }
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  // remember the choices and the last text for the next visit (only in this browser)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          SAVE_KEY,
          JSON.stringify({ tone, heat, family, genre, language, moods, perspective, rhyme, structure, theme, song: song ? rawOf(song) : "" })
        )
      } catch {
        // storage blocked: only for this visit
      }
    }, 300)
    return () => window.clearTimeout(timer)
  }, [tone, heat, family, genre, language, moods, perspective, rhyme, structure, theme, song])

  // the written text arrives: a new song, the revised one, or one section
  const seen = useRef(0)
  useEffect(() => {
    if (!ended || ended.count === seen.current || !running || ended.job.id !== running.id) return
    seen.current = ended.count
    const done = ended.job
    window.setTimeout(() => {
      setRunning(null)
      if (done.status === "failed") setError(done.fehler ?? "Der Songtexter hat nicht geschrieben.")
      if (done.status !== "completed") return
      const text = String((done.ergebnis as { text?: string } | undefined)?.text ?? "")
      setHints(done.hinweise ?? [])
      if (running.modus === "abschnitt" && song) {
        const lines = text
          .replace(/\r/g, "")
          .split("\n")
          .filter((line) => !/^\s*\[[^\]]+\]\s*$/.test(line) && !/^\s*(titel|stil):/i.test(line))
        while (lines.length && !lines[0]!.trim()) lines.shift()
        while (lines.length && !lines.at(-1)!.trim()) lines.pop()
        setHistory((h) => [...h, song].slice(-20))
        setSong({ ...song, sections: song.sections.map((s) => (s.name === running.abschnitt ? { ...s, lines } : s)) })
      } else {
        const parsed = parseSong(text)
        if (!parsed.sections.length) {
          setError("Die Antwort hatte keine Abschnitte – bitte noch einmal schreiben lassen.")
          return
        }
        if (song) setHistory((h) => [...h, song].slice(-20))
        setSong(parsed)
      }
    }, 0)
  }, [ended, running, song])

  const families = catalog?.families ?? []
  const currentFamily = families.find((f) => f.name === family)
  const sections = Object.keys(catalog?.sections ?? {})

  const start = (body: Record<string, unknown>, next: Running["modus"], abschnitt?: string) => {
    setError("")
    startSongwriter({
      ...body,
      modus: next,
      ton: tone,
      haerte: heat,
      modell: model,
      sprache: language,
      kreativitaet: creativity,
    })
      .then((answer) => {
        const id = (answer as { id: string }).id
        setRunning({ id, modus: next, abschnitt })
        watchMusic(id, "texter", "Songtext")
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : String(caught)))
  }

  const write = () =>
    start(
      {
        thema: theme,
        familie: family,
        genre,
        eigenes_genre: ownGenre,
        stimmungen: moods,
        perspektive: perspective,
        reim: rhyme,
        titel: title,
        extra,
        aufbau: structure,
      },
      "neu"
    )

  const current = song ? { lyrics: lyricsOf(song), titel: song.titel, stil: song.stil } : null
  const revise = (text: string) => current && start({ ...current, wunsch: text }, "ueberarbeiten")
  const rewrite = (name: string) => current && start({ ...current, abschnitt: name, wunsch: wish }, "abschnitt")

  const pickFamily = (name: string) => {
    setFamily(name)
    setGenre("")
    const found = families.find((f) => f.name === name)
    if (found) setStructure(found.structure)
  }

  const busy = !!running
  const field = "rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm text-foreground outline-none placeholder:text-q-text-tertiary focus:border-primary/60"
  const chip = (on: boolean) =>
    cn(
      "rounded-full border px-2.5 py-1 text-xs",
      on ? "border-primary/50 bg-primary/15 text-foreground" : "border-white/10 text-q-text-secondary hover:bg-white/10 hover:text-foreground"
    )

  return (
    <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <FadeScroll className="min-h-0">
        <div className="flex flex-col gap-4 pr-2 pb-4">
          {loadError ? <p className="text-sm text-red-300">{loadError}</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-full border border-white/10 p-0.5 text-xs" role="group" aria-label="Betriebsart">
              {(
                [
                  ["clean", "Normal"],
                  ["explicit", "Ohne Filter"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={tone === value}
                  onClick={() => setTone(value)}
                  title={value === "clean" ? "Jugendfrei und radiotauglich" : "Derbe Sprache in vier Härtegraden – nichts mit Minderjährigen"}
                  className={cn("rounded-full px-3 py-1", tone === value ? "bg-white/15 text-foreground" : "text-q-text-secondary hover:text-foreground")}
                >
                  {label}
                </button>
              ))}
            </div>
            {catalog?.modelle.length ? (
              <PillSelect
                label="Sprachmodell"
                value={model}
                onValueChange={setModel}
                start={<PenLine className="size-3.5" />}
                options={catalog.modelle.map((m) => ({
                  value: m.name,
                  label: m.name,
                  suffix: `${m.gb.toLocaleString("de-DE")} GB`,
                  description: m.name === catalog.standard ? "schreibt Deutsch am besten (getestet)" : "lokal über Ollama",
                }))}
              />
            ) : null}
            <select value={language} onChange={(event) => setLanguage(event.target.value)} aria-label="Sprache des Textes" className={cn(field, "py-1")}>
              {languages.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          {tone === "explicit" && catalog ? (
            <label className="flex flex-col gap-1.5">
              <span className="flex items-center justify-between text-xs">
                <span className="font-medium tracking-wide text-muted-foreground uppercase">Härtegrad</span>
                <span className="text-foreground">{catalog.heat[heat - 1]?.name}</span>
              </span>
              <input type="range" min={1} max={4} step={1} value={heat} onChange={(event) => setHeat(Number(event.target.value))} className="accent-[var(--primary)]" />
              <span className="text-[11px] text-q-text-tertiary">{catalog.heat[heat - 1]?.hint}</span>
            </label>
          ) : null}
          <textarea
            value={theme}
            onChange={(event) => setTheme(event.target.value.slice(0, 1000))}
            placeholder="Worum geht es? Zum Beispiel: Montagmorgen im Großraumbüro, der Drucker streikt"
            aria-label="Thema"
            rows={3}
            className={cn(field, "resize-y text-base")}
          />
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Genre</span>
            <div className="flex flex-wrap gap-1.5">
              {families.map((f) => (
                <button key={f.name} type="button" className={chip(family === f.name)} onClick={() => pickFamily(f.name)} title={f.guide}>
                  {f.name}
                </button>
              ))}
            </div>
            {currentFamily ? (
              <div className="flex flex-wrap gap-1.5 rounded-xl border border-white/10 bg-black/20 p-2">
                {currentFamily.genres.map((g) => (
                  <button key={g.name} type="button" className={chip(genre === g.name)} onClick={() => setGenre(genre === g.name ? "" : g.name)} title={g.guide}>
                    {g.name}
                  </button>
                ))}
              </div>
            ) : null}
            <input value={ownGenre} onChange={(event) => setOwnGenre(event.target.value.slice(0, 120))} placeholder="oder eigenes Genre, z. B. Hamburger Schule" aria-label="Eigenes Genre" className={field} />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Stimmung</span>
            <div className="flex flex-wrap gap-1.5">
              {(catalog?.moods ?? []).map((mood) => (
                <button
                  key={mood}
                  type="button"
                  className={chip(moods.includes(mood))}
                  onClick={() => setMoods((all) => (all.includes(mood) ? all.filter((m) => m !== mood) : [...all, mood].slice(-3)))}
                >
                  {mood}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium tracking-wide text-muted-foreground uppercase">Perspektive</span>
              <select value={perspective} onChange={(event) => setPerspective(event.target.value)} className={cn(field, "py-1")}>
                {(catalog?.perspectives ?? []).map((p, index) => (
                  <option key={p} value={index === 0 ? "" : p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium tracking-wide text-muted-foreground uppercase">Reimschema</span>
              <select value={rhyme} onChange={(event) => setRhyme(event.target.value)} className={cn(field, "py-1")}>
                {(catalog?.rhymes ?? []).map((r, index) => (
                  <option key={r} value={index === 0 ? "" : r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex flex-col gap-2">
            <span className="flex items-center justify-between text-xs">
              <span className="font-medium tracking-wide text-muted-foreground uppercase">Aufbau (ziehen zum Umsortieren)</span>
              {currentFamily ? (
                <button type="button" onClick={() => setStructure(currentFamily.structure)} className="text-q-text-tertiary hover:text-foreground">
                  Vorschlag für {currentFamily.name}
                </button>
              ) : null}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {structure.map((name, index) => (
                <span
                  key={`${name}-${index}`}
                  draggable
                  onDragStart={() => (drag.current = index)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={() => {
                    const from = drag.current
                    drag.current = null
                    if (from === null || from === index) return
                    setStructure((all) => {
                      const next = [...all]
                      const [moved] = next.splice(from, 1)
                      next.splice(index, 0, moved!)
                      return next
                    })
                  }}
                  className="flex cursor-grab items-center gap-1 rounded-full border border-white/10 bg-white/5 py-0.5 pr-1 pl-1.5 text-xs text-foreground active:cursor-grabbing"
                  title={catalog?.sections[name.replace(/\s+\d+$/, "")]}
                >
                  <GripVertical className="size-3 text-q-text-tertiary" />
                  {name}
                  <button
                    type="button"
                    onClick={() => setStructure((all) => all.filter((_, i) => i !== index))}
                    aria-label={`${name} entfernen`}
                    className="flex size-4 items-center justify-center rounded-full hover:bg-white/10"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ))}
              <select
                value=""
                onChange={(event) => {
                  const name = event.target.value
                  if (!name) return
                  // a second Verse is "Verse 2", like in the genre suggestions
                  const count = structure.filter((s) => s.replace(/\s+\d+$/, "") === name).length
                  setStructure((all) => [...all, count && /^(Verse)$/.test(name) ? `${name} ${count + 1}` : name])
                }}
                aria-label="Abschnitt hinzufügen"
                className={cn(field, "py-0.5 text-xs")}
              >
                <option value="">+ Abschnitt</option>
                {sections.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input value={title} onChange={(event) => setTitle(event.target.value.slice(0, 120))} placeholder="Titel (frei lassen: das Modell wählt)" aria-label="Titel" className={field} />
            <label className="flex flex-col gap-1">
              <span className="flex justify-between text-xs">
                <span className="font-medium tracking-wide text-muted-foreground uppercase">Kreativität</span>
                <span className="tabular-nums">{creativity.toLocaleString("de-DE")}</span>
              </span>
              <input type="range" min={0.3} max={1.3} step={0.05} value={creativity} onChange={(event) => setCreativity(Number(event.target.value))} className="accent-[var(--primary)]" />
            </label>
          </div>
          <textarea
            value={extra}
            onChange={(event) => setExtra(event.target.value.slice(0, 1000))}
            placeholder="Zusatzwünsche, z. B. Name im Refrain, ein bestimmtes Bild, keine Anglizismen"
            aria-label="Zusatzwünsche"
            rows={2}
            className={cn(field, "resize-y")}
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy || !theme.trim() || !catalog}
              onClick={write}
              className="flex items-center gap-2 rounded-full bg-primary px-5 py-2 text-sm font-semibold text-black hover:brightness-110 disabled:opacity-40"
            >
              <Sparkles className="size-4" />
              Text schreiben
            </button>
            {error ? (
              <p className="text-sm text-red-300" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        </div>
      </FadeScroll>

      <div className="flex min-h-0 flex-col gap-3 rounded-[26px] border border-white/10 bg-[#151515] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Songtext</span>
          {busy ? (
            <span className="flex items-center gap-1.5 text-xs text-q-text-secondary">
              <Loader2 className="size-3.5 animate-spin" />
              {job?.status === "in_progress" ? (job.schritt ?? "schreibt") : `wartet${job?.platz ? ` (Platz ${job.platz})` : ""}`}
              <button type="button" onClick={() => stopMusic(running?.id)} className="rounded-full px-2 py-0.5 hover:bg-white/10" aria-label="Schreiben abbrechen">
                Abbrechen
              </button>
            </span>
          ) : null}
          <span className="ml-auto flex items-center gap-1">
            <button
              type="button"
              disabled={!history.length || busy}
              onClick={() => {
                const previous = history.at(-1)
                if (!previous) return
                setHistory((h) => h.slice(0, -1))
                setSong(previous)
              }}
              title="Letzte Änderung zurücknehmen"
              className="flex items-center gap-1 rounded-full px-2 py-1 text-xs text-q-text-secondary hover:bg-white/10 hover:text-foreground disabled:opacity-30"
            >
              <Undo2 className="size-3.5" /> Zurück
            </button>
            <button
              type="button"
              disabled={!song}
              onClick={() => {
                if (!song) return
                void navigator.clipboard.writeText(rawOf(song)).then(() => {
                  setCopied(true)
                  window.setTimeout(() => setCopied(false), 1500)
                })
              }}
              className="flex items-center gap-1 rounded-full px-2 py-1 text-xs text-q-text-secondary hover:bg-white/10 hover:text-foreground disabled:opacity-30"
            >
              <ClipboardCopy className="size-3.5" /> {copied ? "Kopiert" : "Kopieren"}
            </button>
          </span>
        </div>
        <FadeScroll className="min-h-0 flex-1">
          {busy && running?.modus !== "abschnitt" ? (
            <pre className="font-sans text-sm whitespace-pre-wrap text-q-text-secondary">{job?.text || "…"}</pre>
          ) : song ? (
            <div className="flex flex-col gap-3 pr-2">
              <input
                value={song.titel}
                onChange={(event) => setSong({ ...song, titel: event.target.value })}
                aria-label="Titel des Songs"
                className="bg-transparent text-lg font-bold text-foreground outline-none"
              />
              <input
                value={song.stil}
                onChange={(event) => setSong({ ...song, stil: event.target.value })}
                aria-label="Stil-Tags"
                className="bg-transparent text-xs text-q-text-secondary outline-none"
              />
              {song.sections.map((section, index) => (
                <div key={`${section.name}-${index}`} className="group flex flex-col gap-1">
                  <span className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-primary/80">[{section.name}]</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => rewrite(section.name)}
                      title={wish ? `Neu schreiben mit dem Wunsch „${wish}“` : "Diesen Abschnitt neu schreiben"}
                      className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-q-text-tertiary opacity-0 group-hover:opacity-100 hover:bg-white/10 hover:text-foreground focus-visible:opacity-100 disabled:opacity-30"
                    >
                      {busy && running?.abschnitt === section.name ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3" />}
                      neu schreiben
                    </button>
                  </span>
                  <textarea
                    value={section.lines.join("\n")}
                    onChange={(event) =>
                      setSong({
                        ...song,
                        sections: song.sections.map((s, i) => (i === index ? { ...s, lines: event.target.value.split("\n") } : s)),
                      })
                    }
                    aria-label={`Text von ${section.name}`}
                    rows={Math.max(2, section.lines.length)}
                    className="resize-none rounded-lg border border-transparent bg-transparent px-1 text-sm leading-6 text-foreground outline-none hover:border-white/10 focus:border-primary/40"
                  />
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-q-text-tertiary">
              Hier erscheint der Text, sobald er geschrieben wird. Thema eingeben, Genre und Aufbau wählen – das lokale
              Sprachmodell schreibt in einer halben Minute einen ganzen Song.
            </p>
          )}
        </FadeScroll>
        {hints.length && song && !busy ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200" role="status">
            {hints.join(" · ")}
            <button
              type="button"
              onClick={() => revise(`Ersetze diese Stellen durch passende, saubere Alternativen und behalte Reim und Rhythmus: ${hints.join("; ")}`)}
              className="rounded-full border border-amber-300/40 px-2 py-0.5 hover:bg-amber-300/20"
            >
              Glätten
            </button>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
          <input
            value={wish}
            onChange={(event) => setWish(event.target.value.slice(0, 500))}
            placeholder="Wunsch: Klischees raus, stärkere Hook, mehr Humor …"
            aria-label="Wunsch zum Überarbeiten"
            className={cn(field, "min-w-0 flex-1 py-1.5")}
          />
          <button
            type="button"
            disabled={!song || busy || !wish.trim()}
            onClick={() => revise(wish)}
            className="rounded-full border border-white/10 px-3 py-1.5 text-sm text-q-text-secondary hover:bg-white/10 hover:text-foreground disabled:opacity-40"
          >
            Überarbeiten
          </button>
          <button
            type="button"
            disabled={!song || busy}
            onClick={() => song && onApply({ titel: song.titel, stil: song.stil, lyrics: lyricsOf(song), sprache: language })}
            className="flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-black hover:brightness-110 disabled:opacity-40"
          >
            In den Generator <ArrowRight className="size-4" />
          </button>
        </div>
      </div>
    </div>
  )
}
