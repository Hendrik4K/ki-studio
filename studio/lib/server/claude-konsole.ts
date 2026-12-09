import { spawn } from "node:child_process"
import { constants } from "node:fs"
import * as fs from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { createInterface } from "node:readline"
import { randomUUID } from "node:crypto"

import {
  type KonsoleFrage,
  BILD_MAX_BYTES,
  BUDGET_USD,
  CLAUDE_EFFORT,
  CLAUDE_MODELLE,
  CLAUDE_ORDNER,
  KONSOLE_MODI,
  type KonsoleModus,
  type KonsoleEreignis,
  type KonsoleJob,
  type KonsoleStand,
  type KonsoleAboNutzung,
} from "../studio/claude-konsole-contract"

import { studioChats, konsoleChats, sessionId } from "./claude-konsole-chats"
import { SicherungsFehler, sichernGezielt, vollSichern, vorDateiaenderung, aenderungen, vergleich, rueckgaengig, verlaufLaden, verlaufListe, verlaufSpeichern, type Sicherung } from "./claude-konsole-dateien"
import { vorschauFuer } from "./claude-konsole-vorschau"
import { startAgentProzess } from "./claude-konsole-agent"

const HAUSREGELN = "Du läufst über Hendriks Claude-Konsole (API über das Agent SDK), eventuell mit bezahltem API-Guthaben – arbeite sparsam. Erkläre alles auf Deutsch, Hendrik ist Linux-Einsteiger; sag bei jeder Änderung, wie man sie rückgängig macht, und sichere vorher unter ~/ki-studio/sicherungen/. Bauen, Brücke oder Oberfläche neu starten und committen macht nur der Hauptchat Ki-studio: schreib am Ende, was gebaut oder neu gestartet werden muss. Vor sudo, Downloads und allem auf dem Labor-PC kiste fragen; auf kiste nichts rechnen ohne Hendriks Ja. Grafikkarte nur über die Warteschlange der Brücke, freie Blender-Tests nur auf der CPU. Keine Schlüssel oder Passwörter eintragen, private Dateien bleiben privat."
const MODUSREGELN: Record<KonsoleModus, string> = {
  chat: " Chat-Modus: Du kannst Dateien lesen, suchen und im Web nachsehen, aber weder Dateien ändern noch Shell-Befehle ausführen; diese Werkzeuge sind technisch gesperrt. Wenn eine Änderung nötig ist, beschreibe sie und bitte Hendrik, in den Bearbeiten-Modus zu wechseln.",
  bearbeiten: " Bearbeiten-Modus: Jede Datei wird automatisch unmittelbar vor deiner Änderung gesichert; Änderungen an großen, privaten oder externen Dateien können abgelehnt werden. Shell-Befehle, die etwas ändern könnten, laufen nur nach einer Vollsicherung des Projektordners; in sehr großen Ordnern nutze stattdessen Edit/Write.",
}
// Chat-Modus: nur lesende Werkzeuge existieren überhaupt; Schreib-/Shell-Werkzeuge sind zusätzlich verboten.
const CHAT_WERKZEUGE = "Read,Glob,Grep,WebSearch,WebFetch,AskUserQuestion"
const CHAT_GESPERRT = "Bash,PowerShell,Edit,Write,MultiEdit,NotebookEdit"
const CHAT_FRAGEN = /^(Read|Glob|Grep|WebSearch|WebFetch|AskUserQuestion)$/
const SCHREIBWERKZEUGE = /^(Edit|Write|MultiEdit|NotebookEdit)$/
const AUTOREGEL = " „Alles erlauben“ ist an: Normale Projektarbeit im Projektordner (lesen, Dateien anlegen und ändern, Entwicklungsbefehle, Tests) läuft ohne Rückfrage. Heikle Befehle, Zugriffe außerhalb des Projektordners, auf Geheimnisse oder ins Internet fragen weiterhin."
// „Alles erlauben“: nur diese Werkzeuge werden ohne Rückfrage freigegeben, und nur innerhalb des Projektordners.
// Kein bypassPermissions: Hausregel-Hook, Sicherungen und alles Heikle bleiben aktiv.
const AUTO_WERKZEUGE = /^(Read|Glob|Grep|LS|Edit|Write|MultiEdit|NotebookEdit|TodoWrite|Task|Agent|Bash)$/
const HEIKEL = /\b(sudo|su|doas|curl|wget|ssh|scp|sftp|rsync|kiste|nc|ncat|telnet|ftp|dd|mkfs\w*|shutdown|reboot|poweroff|systemctl|chown|kill|pkill|killall|crontab|eval|exec)\b|\bgit\s+(push|reset|clean|checkout|restore|rebase|filter-branch|remote|config)\b|\brm\s+-\w*[rf]|\bchmod\s+-\w*R|\b(pip|npm|pnpm|yarn|apt|dnf|cargo|gem)\s+(install|add|publish|remove|uninstall)\b|https?:|\.env|studio-daten|labor|anthropic-api-key|\.ssh|\.config|\.gnupg|secret|passw|token|--device[= ]+cuda|cycles-device/i
const GEHEIM = /(^|\/)(\.env[^/]*|studio-daten[^/]*|labor[^/]*|\.ssh|\.gnupg|\.config|kiste)(\/|$)|anthropic-api-key|secret|passw|token/i
export function autoErlaubt(tool: string, input: Record<string, unknown>, project: string) {
  if (!AUTO_WERKZEUGE.test(tool)) return false
  const drinnen = (value: unknown) => {
    if (value === undefined) return true
    if (typeof value !== "string") return false
    const ziel = path.resolve(project, value)
    return innerhalb(ziel, project) && !GEHEIM.test(path.relative(project, ziel))
  }
  if (tool === "Bash") {
    const command = typeof input.command === "string" ? input.command.trim() : ""
    if (!command || command.length > 4000 || HEIKEL.test(command) || /(^|[\s=])\.\.(\/|\s|$)|~/.test(command)) return false
    // Absolute Pfade nur im Projektordner oder als harmlose Ziele.
    return [...command.matchAll(/(?:^|[\s="'])(\/[^\s"';|&<>)]*)/g)].every(([, p]) => innerhalb(p, project) || p === "/dev/null" || innerhalb(p, "/tmp"))
  }
  return drinnen(input.file_path) && drinnen(input.notebook_path) && drinnen(input.path)
}
// Nur eindeutig lesende Einzelbefehle ohne Shell-Operatoren brauchen keine Vollsicherung.
export function nurLesend(command: string) {
  const text = command.trim()
  if (!text || text.length > 2000 || /[;&|<>`$(){}\\\r\n]/.test(text)) return false
  const name = text.split(/\s+/)[0]
  if (["ls", "cat", "head", "tail", "wc", "grep", "pwd", "stat", "du", "df"].includes(name)) return true
  if (name === "git") return /^git\s+(status|log|diff|show|ls-files)(\s|$)/.test(text) && !/--output|--ext-diff|--textconv/.test(text)
  if (name === "find") return !/\s-(exec|execdir|ok|okdir|delete|fprint\w*|fls)(\s|$)/.test(text)
  return false
}
const CONFIG = path.join(homedir(), ".config/ki-studio")
const KEY = path.join(CONFIG, "anthropic-api-key")
const LEDGER = path.join(CONFIG, "claude-konsole.json")
const PROJECTS = path.join(CONFIG, "claude-konsole-projekte.json")
const CHATS = path.join(CONFIG, "claude-konsole-chats.json")
const CLI = "/home/hendrik/.local/bin/claude"
const AKTIONEN = new Set([
  "stand",
  "projektordner",
  "schluessel",
  "schluessel-weg",
  "einstellungen",
  "api-modus",
  "senden",
  "status",
  "stopp",
  "bild",
  "chats",
  "freigabe",
  "vergleich",
  "rueckgaengig",
  "verlauf",
  "vorschau",
  "website-neu",
  "nachschieben",
])
type Entry = { time: string; model: string; cost: number; job: string }
type Ledger = {
  api_vorzeitig: boolean
  spent_usd: number
  budget_eur: number
  rate: number
  entries: Entry[]
}
type Job = Omit<KonsoleJob, "naechster"> & {
  stoppen?: () => void
  /** Schreibt eine weitere Nutzernachricht in die laufende Claude-Code-Sitzung (stream-json). false = gerade nicht möglich. */
  nachschieben?: (text: string) => boolean
  sichern?: Sicherung
  entscheiden?: Map<string, (allow: boolean, antworten?: Record<string, string>) => void>
}
type State = {
  jobs: Map<string, Job>
  latest?: string
  queue: Promise<unknown>
  ledgerFault: boolean
  aboLimits?: Map<string, number>
  aboNutzung?: Map<string, KonsoleAboNutzung>
}
// Keep the process lock across development reloads and route invocations.
const globalState = globalThis as typeof globalThis & { claudeKonsole?: State }
const state: State = (globalState.claudeKonsole ??= {
  jobs: new Map(),
  queue: Promise.resolve(),
  ledgerFault: false,
})

export class KonsoleFehler extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
  }
}
function fail(message: string): never {
  throw new KonsoleFehler(400, message)
}
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const task = state.queue.then(fn)
  state.queue = task.catch(() => undefined)
  return task
}
function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}
function number(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
}
function missing(error: unknown) {
  return object(error).code === "ENOENT"
}

async function privateDir() {
  await fs.mkdir(CONFIG, { recursive: true, mode: 0o700 })
  if ((await fs.lstat(CONFIG)).isSymbolicLink())
    fail("Der Konfigurationsordner darf kein symbolischer Link sein.")
  await fs.chmod(CONFIG, 0o700)
}
async function readPrivate(file: string) {
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    if (!(await handle.stat()).isFile()) fail("Ungültige Konfigurationsdatei.")
    await handle.chmod(0o600)
    return await handle.readFile("utf8")
  } finally {
    await handle.close()
  }
}
async function writePrivate(file: string, value: string) {
  await privateDir()
  const temp = `${file}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(temp, value, { mode: 0o600, flag: "wx" })
    await fs.rename(temp, file)
  } finally {
    await fs.unlink(temp).catch(() => undefined)
  }
}
async function key() {
  try {
    return (await readPrivate(KEY)).trim()
  } catch (error) {
    if (missing(error)) return ""
    throw error
  }
}
async function ledger(): Promise<Ledger> {
  try {
    const value = object(JSON.parse(await readPrivate(LEDGER)))
    if (
      !number(value.spent_usd) ||
      !number(value.budget_eur) ||
      !number(value.rate) ||
      value.rate <= 0 ||
      !Array.isArray(value.entries) ||
      (value.api_vorzeitig !== undefined && typeof value.api_vorzeitig !== "boolean")
    )
      throw new Error("invalid ledger")
    const entries: Entry[] = value.entries.map((item: unknown) => {
      const entry = object(item)
      if (
        typeof entry.time !== "string" ||
        typeof entry.model !== "string" ||
        !number(entry.cost) ||
        typeof entry.job !== "string"
      )
        throw new Error("invalid entry")
      return {
        time: entry.time,
        model: entry.model,
        cost: entry.cost,
        job: entry.job,
      }
    })
    return {
      api_vorzeitig: value.api_vorzeitig === true,
      spent_usd: value.spent_usd,
      budget_eur: value.budget_eur,
      rate: value.rate,
      entries,
    }
  } catch (error) {
    if (missing(error))
      return { api_vorzeitig: false, spent_usd: 0, budget_eur: 100, rate: 0.86, entries: [] }
    throw new KonsoleFehler(
      503,
      "Die Kostenübersicht lässt sich nicht lesen. Bitte den Koordinator prüfen lassen; sie wird nicht zurückgesetzt."
    )
  }
}
async function projektPfade(): Promise<string[]> {
  try {
    const rows: unknown = JSON.parse(await readPrivate(PROJECTS))
    if (!Array.isArray(rows) || rows.length > 100 || !rows.every(p => typeof p === "string" && path.isAbsolute(p)))
      fail("Die gespeicherten Projektpfade sind ungültig. Bitte prüfen lassen.")
    return rows as string[]
  } catch (error) {
    if (missing(error)) return []
    throw error
  }
}
const innerhalb = (file: string, base: string) => file === base || file.startsWith(`${base}${path.sep}`)
async function aufgeloesterProjektPfad(value: unknown) {
  if (typeof value !== "string" || !value.trim() || /[\0\r\n]/.test(value)) fail("Bitte einen gültigen Projektpfad eingeben.")
  let input = value.trim()
  if (input === "~" || input.startsWith("~/")) input = path.join(homedir(), input.slice(2))
  if (!path.isAbsolute(input)) fail("Bitte einen vollständigen Projektpfad eingeben.")
  const resolved = await fs.realpath(input).catch(() => fail("Der Projektordner existiert nicht."))
  if (!(await fs.stat(resolved)).isDirectory()) fail("Bitte einen Ordner auswählen.")
  if (resolved === path.parse(resolved).root || innerhalb(homedir(), resolved) ||
      resolved.split(path.sep).some(part => part.startsWith(".")) ||
      ["/proc", "/sys", "/dev", "/etc", "/run", "/usr", "/boot", "/var", "/bin", "/sbin", "/lib", "/lib64"].some(base => innerhalb(resolved, base)))
    fail("Bitte einen eigenen Projektordner wählen, keinen System-, Benutzer- oder privaten Konfigurationsordner.")
  return resolved
}
export async function projektOrdner(value: unknown) {
  const resolved = await aufgeloesterProjektPfad(value)
  const root = await fs.realpath(CLAUDE_ORDNER)
  if (!innerhalb(resolved, root) && !(await projektPfade()).some(base => innerhalb(resolved, base)))
    fail("Diesen Projektpfad bitte zuerst mit „Pfad übernehmen“ auswählen.")
  return resolved
}
async function projektPfadUebernehmen(value: unknown) {
  const resolved = await aufgeloesterProjektPfad(value)
  const root = await fs.realpath(CLAUDE_ORDNER)
  const previous = await projektPfade()
  if (!innerhalb(resolved, root) && !previous.includes(resolved)) {
    if (previous.length >= 100) fail("Maximal 100 zusätzliche Projektpfade. Bitte die Projektliste prüfen lassen.")
    await writePrivate(PROJECTS, JSON.stringify([...previous, resolved], null, 2))
  }
  return { ordner: resolved }
}
async function folders() {
  const result = [await projektOrdner(CLAUDE_ORDNER)]
  const visit = async (dir: string, depth: number) => {
    if (!depth || result.length >= 150) return
    const items = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const item of items.sort((a, b) => a.name.localeCompare(b.name))) {
      if (result.length >= 150) break
      if (
        !item.isDirectory() ||
        item.name.startsWith(".") ||
        /^(node_modules|labor.*)$/i.test(item.name)
      )
        continue
      const next = path.join(dir, item.name)
      result.push(next)
      await visit(next, depth - 1)
    }
  }
  await visit(result[0], 2)
  return [...new Set([...result, ...await projektPfade()])]
}
function running() {
  return [...state.jobs.values()].find((job) => job.status === "laeuft")
}
async function stand(): Promise<KonsoleStand> {
  const savedKey = await key()
  const saved = await ledger()
  return {
    api_vorzeitig: saved.api_vorzeitig,
    abo_nutzung: Object.fromEntries(state.aboNutzung ?? []),
    schluessel: !!savedKey,
    ende: savedKey.slice(-4),
    spent_usd: saved.spent_usd,
    letzte_usd: saved.entries.at(-1)?.cost ?? 0,
    heute_usd: saved.entries.filter(entry => new Date(entry.time).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" }) === new Date().toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" })).reduce((sum, entry) => sum + entry.cost, 0),
    budget_eur: saved.budget_eur,
    budget_usd: BUDGET_USD,
    rate: saved.rate,
    ordner: await folders(),
    job: running()?.id ?? state.latest ?? null,
  }
}
async function imageDir(project: string) {
  let dir = project
  for (const name of [".claude-konsole", "bilder"]) {
    dir = path.join(dir, name)
    await fs.mkdir(dir, { mode: 0o700 }).catch((error: unknown) => {
      if (object(error).code !== "EEXIST") throw error
    })
    if (
      (await fs.realpath(dir)) !== dir ||
      !(await fs.lstat(dir)).isDirectory()
    )
      fail("Der Bilderordner darf kein symbolischer Link sein.")
  }
  return dir
}
export function imageExtension(bytes: Buffer) {
  if (
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return "png"
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpg"
  if (
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  )
    return "webp"
  fail("Nur PNG-, JPG- und WebP-Bilder sind erlaubt.")
}
async function bild(data: Record<string, unknown>) {
  const project = await projektOrdner(data.ordner)
  if (
    typeof data.daten !== "string" ||
    data.daten.length > Math.ceil(BILD_MAX_BYTES / 3) * 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(data.daten)
  )
    fail("Ungültiges Bild (höchstens 10 MB).")
  const bytes = Buffer.from(data.daten, "base64")
  if (!bytes.length || bytes.length > BILD_MAX_BYTES)
    fail("Ein Bild darf höchstens 10 MB groß sein.")
  const extension = imageExtension(bytes)
  const name =
    (typeof data.name === "string" ? path.parse(data.name).name : "Bild")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 70) || "Bild"
  const file = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}-${name}.${extension}`
  await fs.writeFile(path.join(await imageDir(project), file), bytes, {
    mode: 0o600,
    flag: "wx",
  })
  return { pfad: `.claude-konsole/bilder/${file}` }
}
// Festes Budget von 100 USD; der frühere Euro-Wert im Kostenbuch wird nicht mehr verwendet.
export function remainingUsd(saved: Pick<Ledger, "spent_usd">) {
  return Math.floor(Math.max(0, BUDGET_USD - saved.spent_usd) * 100) / 100
}
// Subscription requests must inherit the CLI's own official login, never an API key.
export function cliEnvironment(secret?: string) {
  const env = { ...process.env }
  for (const name of [
    "CLAUDE_CODE_OAUTH_TOKEN",
    "ANTHROPIC_AUTH_TOKEN",
    "ANTHROPIC_BASE_URL",
    "HF_API_BASE_URL",
  ])
    delete env[name]
  delete env.ANTHROPIC_API_KEY
  delete env.ANTHROPIC_API_KEY_FILE
  delete env.ANTHROPIC_PROFILE
  if (secret) env.ANTHROPIC_API_KEY = secret
  env.CLAUDE_CODE_SDK_READS_SESSION_STATE = "1"
  // Prevent ambient provider settings from routing these requests to another billing account.
  for (const name of [
    "CLAUDE_CODE_USE_BEDROCK",
    "CLAUDE_CODE_USE_VERTEX",
    "CLAUDE_CODE_USE_FOUNDRY",
    "CLAUDE_CODE_USE_ANTHROPIC_AWS",
  ])
    delete env[name]
  return env
}
async function senden(data: Record<string, unknown>) {
  if (running())
    throw new KonsoleFehler(
      409,
      "Es läuft bereits eine Anfrage. Bitte warten oder Stopp drücken."
    )
  if (
    typeof data.prompt !== "string" ||
    !data.prompt.trim() ||
    data.prompt.length > 100_000
  )
    fail("Bitte eine Anfrage mit höchstens 100.000 Zeichen eingeben.")
  const model = CLAUDE_MODELLE.find((item) => item.id === data.modell)?.id
  const effort = CLAUDE_EFFORT.find((item) => item === data.effort)
  if (data.max_budget_usd !== undefined && (!number(data.max_budget_usd) || data.max_budget_usd <= 0))
    fail("Das Auftragsbudget muss eine positive Zahl in USD sein.")
  const taskBudget = typeof data.max_budget_usd === "number" ? data.max_budget_usd : Infinity
  if (data.timeout_minutes !== undefined && (!number(data.timeout_minutes) || data.timeout_minutes > 240))
    fail("Das Zeitlimit muss zwischen 0 und 240 Minuten liegen (0 = ohne Zeitlimit).")
  const taskMinutes = typeof data.timeout_minutes === "number" ? data.timeout_minutes : 30
  if (!model || !effort)
    fail("Ungültiges Modell oder ungültiger Thinking-Grad.")
  // Ohne ausdrückliche Wahl gilt der sichere Chat-Modus (keine Änderungen möglich).
  if (data.modus !== undefined && !KONSOLE_MODI.some((item) => item === data.modus))
    fail("Ungültiger Modus. Erlaubt sind Chat und Bearbeiten.")
  const modus: KonsoleModus = data.modus === "bearbeiten" ? "bearbeiten" : "chat"
  // „Alles erlauben“ wirkt nur im Bearbeiten-Modus; im Chat-Modus bleibt alles gesperrt.
  const auto = modus === "bearbeiten" && data.auto === true
  const project = await projektOrdner(data.ordner)
  let session: string | undefined
  let fork = false
  let kopie = false
  let chatTitel = "Neuer Chat"
  if (data.session !== undefined) {
    if (!sessionId(data.session)) fail("Ungültige Sitzung.")
    session = data.session
    if (data.quelle === "studio") {
      const original = (await studioChats()).find(chat => chat.id === session)
      if (!original) fail("KI-Studio-Chat nicht gefunden.")
      chatTitel = original.titel || "Neuer Chat"
      if (project !== CLAUDE_ORDNER) fail("KI-Studio-Chats werden im KI-Studio-Ordner fortgesetzt.")
      fork = true
      kopie = true
    } else {
      const own = (await konsoleChats(CHATS)).find(chat => chat.id === session && chat.ordner === project)
      const previous = [...state.jobs.values()].find(job => job.session === session && job.ordner === project)
      if (!own && !previous) fail("Diese Sitzung gehört nicht zum gewählten Projekt.")
      chatTitel = own?.titel ?? previous?.chat_titel ?? "Neuer Chat"
      kopie = own?.kopie ?? previous?.kopie ?? false
    }
  }
  const images = data.bilder ?? []
  if (!Array.isArray(images) || images.length > 12)
    fail("Höchstens zwölf Bilder je Anfrage.")
  for (const file of images) {
    if (
      typeof file !== "string" ||
      !/^\.claude-konsole\/bilder\/[a-zA-Z0-9_-]+\.(png|jpg|webp)$/.test(file)
    )
      fail("Ungültiger Bildpfad.")
    const absolute = path.join(project, file)
    if (
      (await fs.realpath(absolute)) !== absolute ||
      !(await fs.stat(absolute)).isFile()
    )
      fail("Das Bild gehört nicht zu diesem Projekt.")
  }
  const prompt =
    data.prompt.trim() +
    (images.length
      ? `\n\nBitte lies auch diese Bilder im Projektordner:\n${images.map((file) => `- ${file}`).join("\n")}`
      : "")
  let confirmedSession = !!session && !fork
  const job: Job = {
    id: randomUUID(),
    status: "laeuft",
    ordner: project,
    prompt: data.prompt
      .trim()
      .replace(/sk-ant-[A-Za-z0-9_-]+/g, "[Schlüssel entfernt]"),
    modell: model,
    effort,
    modus,
    auto,
    session: fork ? undefined : session ?? randomUUID(),
    kopie,
    chat_titel: chatTitel,
    dateien: [],
    freigaben: [],
    entscheiden: new Map(),
    zugang: "abo",
    kosten_usd: 0,
    ereignisse: [],
    basis: 0,
  }
  state.jobs.set(job.id, job)
  state.latest = job.id
  for (const [id, old] of state.jobs)
    if (state.jobs.size > 10 && old.status !== "laeuft") state.jobs.delete(id)
  let secret = ""
  const redact = (text: string) =>
    (secret ? text.split(secret).join("[Schlüssel entfernt]") : text).replace(
      /sk-ant-[A-Za-z0-9_-]+/g,
      "[Schlüssel entfernt]"
    )
  const emit = (art: KonsoleEreignis["art"], text: string, extra?: { werkzeug: string; detail?: string }) => {
    job.ereignisse.push({
      art,
      text: redact(text).slice(0, 16_000),
      ...(extra ? { werkzeug: extra.werkzeug.slice(0, 80), ...(extra.detail ? { detail: redact(extra.detail).slice(0, 2000) } : {}) } : {}),
    })
    if (job.ereignisse.length > 2000) {
      job.ereignisse.shift()
      job.basis++
    }
  }
  // Hold possible key prefixes across partial text events, so split tokens cannot leak.
  let pendingText = ""
  const streamText = (text: string, flush = false) => {
    pendingText += text
    let keep = 0
    if (!flush) {
      const token = /sk-ant-[A-Za-z0-9_-]*$/.exec(pendingText)
      if (token) keep = pendingText.length - token.index
      else
        for (let i = 1; i < 7; i++) {
          if (pendingText.endsWith("sk-ant-".slice(0, i))) keep = i
        }
    }
    const ready = pendingText.slice(0, pendingText.length - keep)
    pendingText = pendingText.slice(pendingText.length - keep)
    if (ready) emit("text", ready)
  }
  let stopped = false
  let stopAttempt: (() => void) | undefined
  job.stoppen = () => {
    if (stopped) return
    stopped = true
    emit("hinweis", "Anfrage gestoppt. Es erfolgt kein weiterer Wechsel.")
    for (const decide of job.entscheiden?.values() ?? []) decide(false)
    stopAttempt?.()
  }
  const timeout = taskMinutes === 0 ? undefined : setTimeout(() => {
    emit("hinweis", `Zeitlimit von ${taskMinutes} Minuten erreicht.`)
    job.stoppen?.()
  }, taskMinutes * 60_000)
  timeout?.unref()

  type Attempt = {
    success: boolean
    rejected: boolean
    resetsAt?: number
    sessionSeen: boolean
    cost?: number
    error: string
  }
  const attempt = (
    zugang: "abo" | "api",
    text: string,
    resume: boolean,
    remaining?: number,
    synthetic = false
  ): Promise<Attempt> =>
    new Promise((resolve) => {
      const args = [
        "-p",
        "--input-format", "stream-json",
        "--permission-prompt-tool", "stdio",
        "--append-system-prompt", HAUSREGELN + MODUSREGELN[modus] + (auto ? AUTOREGEL : ""),
        "--system-prompt-snapshot", "off",
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
        "--model",
        model,
        "--effort",
        effort,
        "--permission-mode",
        modus === "chat" ? "default" : "acceptEdits",
        "--permission-prompts",
        "host",
      ]
      if (modus === "chat") args.push("--tools", CHAT_WERKZEUGE, "--disallowed-tools", CHAT_GESPERRT, "--strict-mcp-config")
      if (fork) args.push("--resume", session!, "--fork-session")
      else if (resume) args.push("--resume", job.session!)
      else args.push("--session-id", job.session!)
      if (zugang === "api") args.push("--max-budget-usd", remaining!.toFixed(2))
      job.zugang = zugang
      const child = zugang === "api" ? startAgentProzess(args, cliEnvironment(secret), project, CLI) : spawn(CLI, args, {
        cwd: project,
        env: cliEnvironment(),
        stdio: ["pipe", "pipe", "pipe"],
        detached: true,
      })
      const initialize = randomUUID()
      let initialized = false
      let idle = false
      let resultSeen = false
      const resultIds = new Set<string>()
      let failed = false
      let rejected = false
      let resetsAt: number | undefined
      let sessionSeen = false
      let cost: number | undefined
      let error = ""
      let stderr = ""
      let streamed = false
      let textSeen = false
      let killTimer: ReturnType<typeof setTimeout> | undefined
      const signal = (name: NodeJS.Signals) => {
        if (child.pid)
          try {
            process.kill(-child.pid, name)
          } catch {
            child.kill(name)
          }
        else child.kill(name)
      }
      stopAttempt = () => {
        signal("SIGTERM")
        // Keep this timer tied to this attempt's process group, never its successor.
        killTimer = setTimeout(() => signal("SIGKILL"), 3000)
        killTimer.unref()
      }
      child.stderr?.setEncoding("utf8")
      child.stderr?.on("data", (chunk: string) => {
        stderr = redact(stderr + chunk).slice(-4000)
      })
      const sendFrame = (frame: unknown) => {
        if (!child.stdin?.destroyed && child.stdin?.writable) child.stdin.write(JSON.stringify(frame) + "\n")
      }
      child.stdin?.on("error", () => { /* close/error handles the terminal state */ })
      // Nachrichten während der Arbeit: Claude Code nimmt im stream-json-Eingang weitere Nutzernachrichten an
      // und berücksichtigt sie beim nächsten möglichen Schritt. Die Eingabe bleibt offen, bis danach ein Ergebnis kam.
      let nachschubOffen = false
      job.nachschieben = (nachricht) => {
        if (!initialized || stopped || !child.stdin || child.stdin.writableEnded || child.stdin.destroyed) return false
        nachschubOffen = true
        sendFrame({ type: "user", session_id: job.session ?? "", message: { role: "user", content: nachricht }, parent_tool_use_id: null, client_composed: true, origin: { kind: "human" } })
        emit("hinweis", `Nachgeschoben: ${nachricht.length > 400 ? `${nachricht.slice(0, 400)} …` : nachricht}`)
        return true
      }
      const controlReply = (id: string, response: unknown) => sendFrame({ type: "control_response", response: { subtype: "success", request_id: id, response } })
      const ask = (id: string, tool: string, input: Record<string, unknown>, done: (allow: boolean) => void) => {
        if (stopped) { done(false); return }
        const command = typeof input.command === "string" ? input.command : JSON.stringify(input, null, 2)
        if (command.length > 16_000) {
          emit("hinweis", "Werkzeuganfrage zu lang für eine vollständige Freigabeansicht. Die Aktion wurde abgelehnt.")
          done(false)
          return
        }
        job.freigaben.push({ id, werkzeug: tool, befehl: redact(command) })
        job.entscheiden!.set(id, allow => {
          job.entscheiden!.delete(id)
          job.freigaben = job.freigaben.filter(item => item.id !== id)
          done(allow)
        })
      }
      // AskUserQuestion: Claude fragt Hendrik. Die Antworten gehen als `answers` zurück an das Werkzeug.
      const frage = (id: string, input: Record<string, unknown>) => {
        const fragen: KonsoleFrage[] = (Array.isArray(input.questions) ? input.questions : []).slice(0, 4).map(raw => {
          const item = object(raw)
          return {
            frage: redact(String(item.question ?? "")).slice(0, 2000),
            ...(typeof item.header === "string" ? { kopf: redact(item.header).slice(0, 40) } : {}),
            mehrfach: item.multiSelect === true,
            optionen: (Array.isArray(item.options) ? item.options : []).slice(0, 6).map(option => {
              const entry = object(option)
              return {
                label: redact(String(entry.label ?? "")).slice(0, 200),
                ...(typeof entry.description === "string" ? { beschreibung: redact(entry.description).slice(0, 1000) } : {}),
              }
            }),
          }
        }).filter(item => item.frage)
        if (stopped || !fragen.length) {
          controlReply(id, { behavior: "deny", message: stopped ? "Anfrage gestoppt." : "Die Frage war leer." })
          return
        }
        job.freigaben.push({ id, werkzeug: "AskUserQuestion", befehl: fragen.map(item => item.frage).join("\n"), fragen })
        job.entscheiden!.set(id, (allow, antworten) => {
          job.entscheiden!.delete(id)
          job.freigaben = job.freigaben.filter(item => item.id !== id)
          // Nur Antworten auf die tatsächlich gestellten Fragen weitergeben.
          const answers = Object.fromEntries(fragen.flatMap(item => typeof antworten?.[item.frage] === "string" && antworten[item.frage].trim() ? [[item.frage, antworten[item.frage].trim()]] : []))
          if (allow && Object.keys(answers).length) controlReply(id, { behavior: "allow", updatedInput: { ...input, answers } })
          else controlReply(id, { behavior: "deny", message: "Hendrik hat die Frage übersprungen. Frag bei Bedarf im Text nach." })
        })
      }
      const initTimeout = setTimeout(() => {
        error = "Claude Code hat die Steuerverbindung nicht bestätigt. Kein API-Fallback."
        signal("SIGTERM")
      }, 60_000)
      initTimeout.unref()
      sendFrame({ type: "control_request", request_id: initialize, request: {
        subtype: "initialize", systemPromptSnapshot: false,
        hooks: { PreToolUse: [{ matcher: "Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit", hookCallbackIds: ["hausregeln"], timeout: 1800, onFailure: "block" }] },
      } })
      const lines = createInterface({ input: child.stdout! })
      lines.on("line", (line) => {
        try {
          const event = object(JSON.parse(line))
          if (event.type === "control_response") {
            const response = object(event.response)
            if (response.request_id === initialize && !initialized) {
              clearTimeout(initTimeout)
              const capabilities = object(response.response)
              if (response.subtype !== "success" || capabilities.hooks_applied === false || capabilities.hook_on_failure_supported !== true) {
                error = "Claude Code hat die Freigabesteuerung nicht bestätigt. Bitte CLI-Kompatibilität prüfen."
                child.stdin?.end()
                return
              }
              initialized = true
              sendFrame({ type: "user", session_id: job.session ?? "", message: { role: "user", content: text }, parent_tool_use_id: null, client_composed: true, ...(synthetic ? { isSynthetic: true } : { origin: { kind: "human" } }) })
            }
            return
          }
          if (event.type === "control_request" && typeof event.request_id === "string") {
            const request = object(event.request), id = event.request_id
            if (request.subtype === "can_use_tool") {
              const input = object(request.input)
              if (modus === "chat" && !CHAT_FRAGEN.test(String(request.tool_name))) {
                controlReply(id, { behavior: "deny", message: "Chat-Modus: Dateien ändern und Shell-Befehle sind gesperrt. Bitte in den Bearbeiten-Modus wechseln." })
                return
              }
              if (request.tool_name === "AskUserQuestion") { frage(id, input); return }
              // „Alles erlauben“: normale Projektarbeit ohne Rückfrage; alles andere fragt wie bisher.
              if (auto && autoErlaubt(String(request.tool_name), input, project)) {
                controlReply(id, { behavior: "allow", updatedInput: input })
                return
              }
              ask(id, String(request.tool_name), input, allow => controlReply(id, allow ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: "Hendrik hat diese Aktion nicht freigegeben." }))
            } else if (request.subtype === "hook_callback" && request.callback_id === "hausregeln") {
              const hook = object(request.input), input = object(hook.tool_input), name = String(hook.tool_name)
              const antwort = (allow: boolean, grund: string) => controlReply(id, { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: allow ? "allow" : "deny", permissionDecisionReason: grund } })
              const pruefen = async () => {
                // Chat-Modus: Schreib- und Shell-Werkzeuge werden immer abgelehnt, auch bei Umgehungsversuchen.
                if (modus === "chat") return antwort(false, "Chat-Modus: Dateien ändern und Shell-Befehle sind gesperrt. Bitte in den Bearbeiten-Modus wechseln.")
                const snapshot = job.sichern
                if (!snapshot) return antwort(false, "Keine Sicherung vorhanden. Es wurde nichts geändert.")
                if (SCHREIBWERKZEUGE.test(name)) {
                  const ziel = name === "NotebookEdit" ? input.notebook_path : input.file_path
                  const pruefung = await vorDateiaenderung(snapshot, ziel)
                  if (pruefung.art === "ok") return controlReply(id, {})
                  if (pruefung.art === "abgelehnt") return antwort(false, pruefung.grund)
                  ask(id, `${name} (ohne automatische Sicherung)`, { datei: String(ziel), hinweis: pruefung.grund }, allow => antwort(allow, allow ? "Von Hendrik ohne automatische Sicherung erlaubt." : "Nicht freigegeben."))
                  return
                }
                const command = String(input.command ?? "")
                const freigeben = async (ausdruecklich: boolean) => {
                  // Ein Shell-Befehl kann beliebige Dateien ändern: erst Vollsicherung, sonst nicht ausführen.
                  if (!nurLesend(command)) {
                    try {
                      await vollSichern(snapshot)
                    } catch (error) {
                      return antwort(false, error instanceof SicherungsFehler
                        ? `Shell-Befehle brauchen vorher eine Vollsicherung des Projektordners, die hier nicht möglich ist: ${error.message} Der Befehl wurde nicht ausgeführt. Dateien lassen sich weiter mit Edit/Write ändern (Einzelsicherung).`
                        : "Die Vollsicherung vor dem Shell-Befehl ist fehlgeschlagen. Der Befehl wurde nicht ausgeführt.")
                    }
                  }
                  if (ausdruecklich) antwort(true, "Von Hendrik einmalig erlaubt.")
                  else controlReply(id, {})
                }
                if (/\b(sudo|curl|wget|download|kiste|ssh|scp|sftp|nvidia-smi)\b|https?:|\b(pip|npm|pnpm|apt|dnf)\s+(install|add)|--(?:device[= ]+cuda|cycles-device[= ]+(?:CUDA|OPTIX))/i.test(command))
                  ask(id, name, input, allow => {
                    if (!allow) return antwort(false, "Nicht freigegeben.")
                    void freigeben(true).catch(() => antwort(false, "Interne Prüfung fehlgeschlagen. Der Befehl wurde nicht ausgeführt."))
                  })
                else await freigeben(false)
              }
              void pruefen().catch(() => antwort(false, "Interne Prüfung fehlgeschlagen. Es wurde nichts geändert."))
            } else sendFrame({ type: "control_response", response: { subtype: "error", request_id: id, error: "Diese Steueranfrage wird von der Konsole nicht unterstützt." } })
            return
          }
          if (event.type === "control_cancel_request" && typeof event.request_id === "string") {
            job.entscheiden?.get(event.request_id)?.(false)
            return
          }
          if (event.type === "system" && event.subtype === "session_state_changed") {
            idle = event.state === "idle"
            if (idle && resultSeen && !job.freigaben.length && !nachschubOffen) child.stdin?.end()
          }
          // A Desktop source is only ever opened with --fork-session. Capture the copy's ID.
          if (event.type === "system" && event.subtype === "init" && fork && sessionId(event.session_id)) {
            if (event.session_id === session) {
              error = "Claude Code hat keine Kopie erzeugt. Originalchat wird nicht fortgesetzt."
              signal("SIGTERM")
              return
            }
            job.session = event.session_id
            fork = false
          }
          if (job.session && event.session_id === job.session) sessionSeen = true
          if (event.type === "rate_limit_event") {
            const info = object(event.rate_limit_info)
            if (zugang === "abo" && number(info.utilization) && info.utilization <= 1 &&
                ["allowed", "allowed_warning", "rejected"].includes(String(info.status))) {
              (state.aboNutzung ??= new Map()).set(model, {
                auslastung: info.utilization,
                gemeldet: new Date().toISOString(),
                ...(number(info.resetsAt) && info.resetsAt > 0 ? { reset: info.resetsAt } : {}),
              })
            }
            if (zugang === "abo" && info.status === "rejected") {
              rejected = true
              if (number(info.resetsAt) && info.resetsAt > 0)
                resetsAt = Math.max(resetsAt ?? 0, info.resetsAt)
            }
            return
          }
          if (event.type === "stream_event") {
            const partial = object(event.event)
            const delta = object(partial.delta)
            if (
              partial.type === "content_block_delta" &&
              delta.type === "text_delta" &&
              typeof delta.text === "string"
            ) {
              streamed = true
              textSeen = true
              streamText(delta.text)
            }
            return
          }
          if (event.type === "assistant") {
            streamText("", true)
            // Kontextbelegung: Eingabe inkl. Cache der letzten Hauptantwort (Subagenten zählen nicht).
            const usage = object(object(event.message).usage)
            if (event.parent_tool_use_id == null && number(usage.input_tokens)) {
              const benutzt = usage.input_tokens + (number(usage.cache_read_input_tokens) ? usage.cache_read_input_tokens : 0) + (number(usage.cache_creation_input_tokens) ? usage.cache_creation_input_tokens : 0)
              job.kontext = { ...job.kontext, benutzt }
            }
            const content = object(event.message).content
            if (Array.isArray(content))
              for (const raw of content) {
                const block = object(raw)
                if (
                  block.type === "text" &&
                  typeof block.text === "string" &&
                  !streamed
                ) {
                  emit("text", block.text)
                  textSeen = true
                }
                if (block.type === "tool_use") {
                  const file = object(block.input).file_path
                  const verbs: Record<string, string> = {
                    Read: "liest",
                    Edit: "ändert",
                    Write: "schreibt",
                    Glob: "sucht Dateien",
                    Grep: "sucht Text",
                    Bash: "führt einen Befehl aus",
                    WebSearch: "sucht im Web",
                    WebFetch: "liest eine Webseite",
                  }
                  const input = object(block.input), name = String(block.name)
                  // Kurzer Inhalt für die aufklappbare Schrittliste: Befehl, Pfad relativ zum Projekt, Muster oder Adresse.
                  const pfad = (value: unknown) => typeof value === "string" ? (path.isAbsolute(value) && !path.relative(project, value).startsWith("..") ? path.relative(project, value) || "." : value) : undefined
                  const detail = typeof input.command === "string" ? input.command
                    : pfad(input.file_path) ?? pfad(input.notebook_path)
                    ?? (typeof input.pattern === "string" ? `${input.pattern}${typeof input.path === "string" ? ` in ${pfad(input.path)}` : ""}` : undefined)
                    ?? (typeof input.url === "string" ? input.url : typeof input.query === "string" ? input.query : undefined)
                    ?? (typeof input.description === "string" ? input.description : undefined)
                  if (name !== "AskUserQuestion")
                    emit(
                      "werkzeug",
                      `${verbs[name] ?? "verwendet ein Werkzeug"}${typeof file === "string" ? ` ${path.basename(file)}` : ""}`,
                      { werkzeug: name, ...(detail ? { detail } : {}) }
                    )
                }
              }
            streamed = false
            return
          }
          if (event.type !== "result") return
          // SDK streaming may finish several accepted messages after stdin closes.
          // Each distinct result updates cumulative cost; replays never count twice.
          const resultId = typeof event.uuid === "string" ? event.uuid : undefined
          if (resultId ? resultIds.has(resultId) : resultSeen && !nachschubOffen) return
          if (resultId) resultIds.add(resultId)
          streamText("", true)
          resultSeen = true
          nachschubOffen = false
          failed = event.is_error === true || event.subtype !== "success"
          if (!failed && !textSeen && typeof event.result === "string")
            emit("text", event.result)
          // total_cost_usd ist die Summe des ganzen Prozesses; bei mehreren Ergebnissen den höchsten Wert nehmen.
          if (number(event.total_cost_usd)) cost = Math.max(cost ?? 0, event.total_cost_usd)
          for (const raw of Object.values(object(event.modelUsage))) {
            const fenster = object(raw).contextWindow
            if (number(fenster) && fenster > 0 && job.kontext) job.kontext = { ...job.kontext, fenster: Math.max(job.kontext.fenster ?? 0, fenster) }
          }
          if (Array.isArray(event.permission_denials))
            for (const denied of event.permission_denials) {
              const item = object(denied), input = object(item.tool_input)
              emit("hinweis", `Claude wollte ${String(input.command ?? item.tool_name ?? "eine gesperrte Aktion")} ausführen. Die CLI hat sie abgelehnt; feste Sicherheitsregeln werden nicht umgangen.`)
            }
          if (idle) child.stdin?.end()
          if (failed) {
            const details = Array.isArray(event.errors)
              ? event.errors
                  .filter((item): item is string => typeof item === "string")
                  .join("\n")
              : ""
            error =
              details ||
              (typeof event.result === "string"
                ? event.result
                : "Claude Code hat die Anfrage nicht abgeschlossen.")
          }
        } catch {
          emit(
            "hinweis",
            "Eine Ausgabe von Claude Code konnte nicht gelesen werden."
          )
        }
      })
      child.on("error", () => {
        failed = true
        error =
          "Claude Code konnte nicht gestartet werden. Bitte Installation und Zugriffsrechte prüfen."
      })
      child.on("close", (code) => {
        clearTimeout(initTimeout)
        for (const decide of job.entscheiden?.values() ?? []) decide(false)
        streamText("", true)
        if (!stopped && killTimer) clearTimeout(killTimer)
        stopAttempt = undefined
        job.nachschieben = undefined
        resolve({
          success: initialized && resultSeen && !failed && code === 0,
          rejected,
          resetsAt,
          sessionSeen: initialized && sessionSeen,
          cost,
          error:
            error ||
            stderr ||
            "Claude Code wurde ohne Ergebnis beendet. Anmeldung, Modell und Verbindung prüfen.",
        })
      })
    })

  const run = async () => {
    if (modus === "bearbeiten") {
      // Keine Vollsicherung vorab: Dateien werden einzeln unmittelbar vor ihrer Änderung gesichert.
      emit("hinweis", "Bearbeiten-Modus: Jede Datei wird unmittelbar vor ihrer Änderung gesichert.")
      try {
        job.sichern = await sichernGezielt(project, job.id)
      } catch {
        throw new KonsoleFehler(
          400,
          "Der Sicherungsordner unter ~/ki-studio/sicherungen konnte nicht angelegt werden. Claude wurde nicht gestartet; dein API-Schlüssel wurde nicht verwendet."
        )
      }
    } else emit("hinweis", "Chat-Modus: Claude kann lesen und suchen, aber keine Dateien ändern und keine Shell-Befehle ausführen. Es wird keine Projektsicherung benötigt.")
    if (stopped) return
    const limits = (state.aboLimits ??= new Map())
    const reset = limits.get(model)
    const coolingDown = reset !== undefined && reset * 1000 > Date.now()
    if (reset !== undefined && !coolingDown) limits.delete(model)
    const manualApi = (await ledger()).api_vorzeitig
    // Manual opt-in reserves the subscription even for a new chat or Desktop fork.
    // Automatic fallback alone still establishes a subscription session first.
    let zugang: "abo" | "api" = manualApi || (session && coolingDown && !fork) ? "api" : "abo"
    job.abo_reset = coolingDown ? reset : undefined
    emit(
      "hinweis",
      zugang === "abo"
        ? "Claude Code nutzt die offizielle Abo-Anmeldung."
        : manualApi
          ? "API vorzeitig aktiviert. Dein Abo bleibt für andere Claude-Anfragen frei."
          : "Das Abo-Limit ist noch aktiv. Diese Sitzung nutzt vorübergehend die API."
    )
    let resume = !!session
    let text = prompt
    let synthetic = false
    for (let tries = 0; tries < 2 && !stopped; tries++) {
      let remaining: number | undefined
      if (zugang === "api") {
        if (state.ledgerFault)
          throw new KonsoleFehler(
            503,
            "API-Fallback gesperrt: Kostenübersicht zuerst prüfen lassen. Das Abo bleibt nutzbar."
          )
        secret = await key()
        job.prompt = redact(job.prompt)
        if (!secret)
          fail(
            "Für API-Nutzung bitte einen eigenen API-Schlüssel speichern."
          )
        remaining = Math.min(remainingUsd(await ledger()), taskBudget)
        if (remaining < 0.01)
          fail(
            "API-Budget aufgebraucht. Nach dem Abo-Reset kann es mit dem Abo weitergehen."
          )
      }
      if (stopped) return
      const result = await attempt(zugang, text, resume, remaining, synthetic)
      if (result.sessionSeen) confirmedSession = true
      // Do not expose a resumable ID for a new CLI session that never initialized.
      if (!resume && !result.sessionSeen) job.session = undefined
      if (zugang === "api") {
        if (result.cost === undefined) {
          state.ledgerFault = true
          emit(
            "fehler",
            "Die API-Kosten sind unbekannt. Weitere API-Anfragen sind bis zur Prüfung gesperrt."
          )
        } else {
          const cost = result.cost
          job.kosten_usd = cost
          await serial(async () => {
            const current = await ledger()
            if (!current.entries.some((entry) => entry.job === job.id)) {
              current.spent_usd += cost
              current.entries.push({
                time: new Date().toISOString(),
                model,
                cost,
                job: job.id,
              })
              await writePrivate(LEDGER, JSON.stringify(current, null, 2))
            }
          }).catch(() => {
            state.ledgerFault = true
            throw new KonsoleFehler(
              503,
              "API-Kosten konnten nicht gespeichert werden. Weitere API-Anfragen sind bis zur Prüfung gesperrt."
            )
          })
        }
      }
      if (stopped) return
      if (result.success) {
        if (zugang === "abo") limits.delete(model)
        job.status = zugang === "api" && state.ledgerFault ? "fehler" : "fertig"
        return
      }
      if (zugang === "abo" && result.rejected) {
        // Only the structured rejected event authorizes API use, never stderr,
        // HTTP/network errors, authentication errors, or an allowed_warning.
        if (result.resetsAt && result.resetsAt * 1000 > Date.now())
          limits.set(model, result.resetsAt)
        job.abo_reset = limits.get(model)
        if (!result.sessionSeen)
          fail(
            "Abo-Limit erreicht, aber die Sitzung wurde nicht bestätigt. Kein automatischer API-Neustart."
          )
        emit(
          "hinweis",
          "Abo-Limit erreicht. Dieselbe Sitzung wird mit deinem API-Schlüssel fortgesetzt."
        )
        zugang = "api"
        resume = true
        synthetic = true
        // The original user request is already in the transcript. Do not replay
        // it or repeat completed tools (especially Blender operations).
        text =
          "Setze die zuletzt durch das Nutzungslimit unterbrochene Anfrage fort. Prüfe den vorhandenen Gesprächs- und Werkzeugstatus und wiederhole keine bereits abgeschlossenen Aktionen."
        continue
      }
      emit("fehler", result.error)
      job.status = "fehler"
      return
    }
  }
  void run()
    .catch((error: unknown) => {
      if (!confirmedSession) job.session = undefined
      emit(
        "fehler",
        error instanceof KonsoleFehler
          ? error.message
          : "Die Anfrage konnte nicht fortgesetzt werden. Bitte Anmeldung und API-Konfiguration prüfen."
      )
      job.status = "fehler"
    })
    .then(async () => {
      // Keep the single-job lock until comparison and history are safely saved.
      const terminal = stopped ? "gestoppt" : job.status
      job.status = "laeuft"
      try {
        if (job.sichern) {
          job.dateien = await aenderungen(job.sichern)
          await verlaufSpeichern(job.sichern, { zeit: new Date().toISOString(), auftrag: job.prompt })
        }
        if (confirmedSession && job.session) {
          const chats = await konsoleChats(CHATS)
          const prior = chats.find(chat => chat.id === job.session)
          const next = { id: job.session, titel: prior?.titel ?? (chatTitel !== "Neuer Chat" ? chatTitel : job.prompt.replace(/\s+/g, " ").trim().slice(0, 100) || "Neuer Chat"), datum: new Date().toISOString(), ordner: project, kosten_usd: (prior?.kosten_usd ?? 0) + (job.kosten_usd ?? 0), quelle: "konsole" as const, kopie: job.kopie }
          job.chat_titel = next.titel
          await writePrivate(CHATS, JSON.stringify([next, ...chats.filter(chat => chat.id !== job.session)].slice(0, 200), null, 2))
        }
      } catch {
        emit("fehler", "Dateiübersicht oder Chatliste konnte nicht vollständig gespeichert werden. Sicherungen bitte vor einer Rücknahme prüfen.")
      } finally {
        clearTimeout(timeout)
        job.status = terminal === "laeuft" ? "fehler" : terminal
        job.stoppen = undefined
      }
    })
  return { id: job.id }
}

function status(data: Record<string, unknown>): KonsoleJob {
  const job = typeof data.id === "string" ? state.jobs.get(data.id) : undefined
  if (!job)
    throw new KonsoleFehler(
      404,
      "Anfrage nicht mehr vorhanden (Server eventuell neu gestartet). Bitte einen neuen Chat beginnen."
    )
  const since =
    Number.isSafeInteger(data.seit) && Number(data.seit) >= 0
      ? Number(data.seit)
      : 0
  return {
    id: job.id,
    status: job.status,
    ordner: job.ordner,
    prompt: job.prompt,
    modell: job.modell,
    effort: job.effort,
    modus: job.modus,
    auto: job.auto ?? false,
    session: job.session,
    kosten_usd: job.kosten_usd,
    kontext: job.kontext,
    kopie: job.kopie,
    chat_titel: job.chat_titel,
    dateien: job.dateien ?? [],
    freigaben: job.freigaben ?? [],
    zugang: job.zugang ?? "api",
    abo_reset: job.abo_reset,
    abo_nutzung: state.aboNutzung?.get(job.modell),
    ereignisse: job.ereignisse.slice(Math.max(0, since - job.basis)),
    basis: job.basis,
    naechster: job.basis + job.ereignisse.length,
  }
}
export async function konsoleAktion(
  data: Record<string, unknown>
): Promise<unknown> {
  if (typeof data.aktion !== "string" || !AKTIONEN.has(data.aktion))
    fail("Unbekannte Aktion der Claude-Konsole.")
  return serial(async () => {
    switch (data.aktion) {
      case "stand":
        return stand()
      case "projektordner":
        if (running()) fail("Bitte die laufende Anfrage zuerst beenden.")
        return projektPfadUebernehmen(data.ordner)
      case "schluessel": {
        if (running()) fail("Bitte die laufende Anfrage zuerst beenden.")
        if (
          typeof data.schluessel !== "string" ||
          !/^sk-ant-[A-Za-z0-9_-]{16,500}$/.test(data.schluessel.trim())
        )
          fail(
            "Bitte einen gültig aufgebauten Anthropic-API-Schlüssel eingeben."
          )
        await writePrivate(KEY, data.schluessel.trim())
        return stand()
      }
      case "schluessel-weg":
        if (running()) fail("Bitte die laufende Anfrage zuerst beenden.")
        await fs.unlink(KEY).catch((error: unknown) => {
          if (!missing(error)) throw error
        })
        {
          const current = await ledger()
          if (current.api_vorzeitig)
            await writePrivate(LEDGER, JSON.stringify({ ...current, api_vorzeitig: false }, null, 2))
        }
        return stand()
      case "api-modus": {
        if (running()) fail("Bitte die laufende Anfrage zuerst beenden. Der Wechsel erfolgt zwischen Anfragen.")
        if (typeof data.aktiv !== "boolean") fail("Ungültige Auswahl für den API-Modus.")
        const current = await ledger()
        if (data.aktiv) {
          if (!(await key())) fail("Bitte zuerst deinen API-Schlüssel in der Konsole speichern.")
          if (state.ledgerFault) fail("API-Nutzung gesperrt: Kostenübersicht zuerst prüfen lassen.")
          if (remainingUsd(current) < 0.01) fail("API-Budget aufgebraucht. Das Abo bleibt nutzbar.")
        }
        await writePrivate(LEDGER, JSON.stringify({ ...current, api_vorzeitig: data.aktiv }, null, 2))
        return stand()
      }
      case "einstellungen": {
        if (running()) fail("Bitte die laufende Anfrage zuerst beenden.")
        if (
          !number(data.rate) ||
          data.rate < 0.01 ||
          data.rate > 100 ||
          !number(data.budget_eur) ||
          data.budget_eur > 1_000_000
        )
          fail(
            "Bitte einen Kurs zwischen 0,01 und 100 und ein Budget zwischen 0 und 1.000.000 € eingeben."
          )
        const current = await ledger()
        await writePrivate(
          LEDGER,
          JSON.stringify(
            { ...current, rate: data.rate, budget_eur: data.budget_eur },
            null,
            2
          )
        )
        return stand()
      }
      case "chats":
        return { studio: await studioChats(), konsole: await konsoleChats(CHATS) }
      case "freigabe": {
        const job = typeof data.id === "string" ? state.jobs.get(data.id) : undefined
        const decide = typeof data.anfrage === "string" ? job?.entscheiden?.get(data.anfrage) : undefined
        if (!decide || job?.status !== "laeuft" || typeof data.erlauben !== "boolean") fail("Diese Freigabe ist nicht mehr offen.")
        const antworten = data.antworten && typeof data.antworten === "object" && !Array.isArray(data.antworten)
          ? Object.fromEntries(Object.entries(data.antworten).filter((entry): entry is [string, string] => typeof entry[1] === "string").slice(0, 4).map(([frage, text]) => [frage.slice(0, 2000), text.slice(0, 4000)]))
          : undefined
        decide(data.erlauben, antworten)
        return { ok: true }
      }
      case "vergleich":
      case "rueckgaengig": {
        if (running()) fail("Dateivergleiche und Rücknahmen erst nach Abschluss der Anfrage.")
        const job = typeof data.id === "string" ? state.jobs.get(data.id) : undefined
        // Nicht mehr im Puffer (z. B. nach Neustart): aus dem gespeicherten Verlauf des Projektordners laden.
        const snapshot = job?.sichern ?? (typeof data.id === "string" && data.ordner !== undefined ? await verlaufLaden(data.id, await projektOrdner(data.ordner)) : null)
        if (!snapshot || typeof data.datei !== "string") fail("Diese Sicherung ist nicht mehr vorhanden. Gesicherte Dateien liegen unter ~/ki-studio/sicherungen/claude-konsole/.")
        try {
          if (data.aktion === "vergleich") return await vergleich(snapshot, data.datei)
          const datei = await rueckgaengig(snapshot, data.datei)
          await verlaufSpeichern(snapshot).catch(() => undefined)
          return datei
        } catch (error) { fail(error instanceof Error ? error.message : "Dateiaktion fehlgeschlagen.") }
      }
      case "verlauf":
        return { verlauf: await verlaufListe(await projektOrdner(data.ordner)) }
      case "vorschau":
        return vorschauFuer(await projektOrdner(data.ordner))
      case "website-neu": {
        if (running()) fail("Bitte die laufende Anfrage zuerst beenden.")
        const name = typeof data.name === "string" ? data.name.normalize("NFC").replace(/[^\p{L}\p{N} _-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60) : ""
        if (!name) fail("Bitte gib der Website einen Namen.")
        const basis = path.join(CLAUDE_ORDNER, "Ergebnisse", "KI-Websites")
        await fs.mkdir(basis, { recursive: true })
        const ziel = path.join(basis, name)
        try {
          await fs.mkdir(ziel)
        } catch (error) {
          if (object(error).code === "EEXIST") fail(`Den Ordner „${name}“ gibt es schon – bitte einen anderen Namen wählen oder ihn als Projektordner öffnen.`)
          throw error
        }
        return projektPfadUebernehmen(ziel)
      }
      case "nachschieben": {
        if (typeof data.prompt !== "string" || !data.prompt.trim() || data.prompt.length > 100_000)
          fail("Bitte eine Nachricht mit höchstens 100.000 Zeichen eingeben.")
        const job = typeof data.id === "string" ? state.jobs.get(data.id) : undefined
        if (!job || job.status !== "laeuft" || !job.nachschieben?.(data.prompt.trim()))
          throw new KonsoleFehler(409, "Sofort einfügen geht gerade nicht (Claude startet noch, wechselt den Zugang oder ist gerade fertig). Die Nachricht bleibt in der Warteschlange und wird danach gesendet.")
        return { ok: true }
      }
      case "bild":
        return bild(data)
      case "senden":
        return senden(data)
      case "status":
        return status(data)
      case "stopp": {
        const job = status(data)
        state.jobs.get(job.id)?.stoppen?.()
        return { ok: true }
      }
    }
  })
}
