import * as fs from "node:fs/promises"
import { constants } from "node:fs"
import path from "node:path"
import { createHash, randomUUID } from "node:crypto"
import { homedir } from "node:os"
import type {
  KonsoleDatei,
  KonsoleVergleich,
  KonsoleVerlaufEintrag,
} from "../studio/claude-konsole-contract"

export class SicherungsFehler extends Error {}

type FileState = { hash: string; mode: number; backup?: string; text?: string }
export type Sicherung = {
  project: string
  before: Map<string, FileState>
  after: Map<string, FileState>
  changes: Map<string, { file: string; public: KonsoleDatei }>
  dir: string
  hinweise: string[]
  // Gezielte Sicherung: nur Dateien, die Claude tatsächlich ändern darf, werden
  // unmittelbar vor der Änderung gesichert. `voll` wird erst bei Shell-Befehlen gesetzt.
  voll: boolean
  beruehrt: Set<string>
  neu: Set<string>
  gesamt: number
  queue: Promise<unknown>
  // Zeit und Auftrag für den gespeicherten Verlauf (verlauf.json).
  meta?: { zeit: string; auftrag: string }
}
const excluded = (name: string) =>
  /^(\.env.*|studio-daten\.json|labor.*|kiste|\.git|\.claude|\.config|\.codex|\.aws|node_modules|\.next|\.venv|venv|sicherungen|ComfyUI.*|__pycache__|\.claude-konsole)$/i.test(
    name
  )
const maxFile = 8 * 1024 * 1024
const maxTotal = 64 * 1024 * 1024
const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex")
async function privateTree(dir: string) {
  const base = path.parse(dir).root
  let next = base
  for (const part of dir.slice(base.length).split(path.sep).filter(Boolean)) {
    next = path.join(next, part)
    await fs.mkdir(next, { mode: 0o700 }).catch((e: unknown) => {
      if (!(e && typeof e === "object" && "code" in e && e.code === "EEXIST"))
        throw e
    })
    if ((await fs.lstat(next)).isSymbolicLink())
      throw new Error("Sicherungsordner darf kein symbolischer Link sein.")
  }
}
async function read(file: string) {
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    if (!(await handle.stat()).isFile())
      throw new Error("Keine reguläre Datei.")
    return await handle.readFile()
  } finally {
    await handle.close()
  }
}
async function safeTarget(
  snapshot: Sicherung,
  relative: string,
  createParents = false
) {
  if (
    path.isAbsolute(relative) ||
    relative.split(path.sep).some((p) => p === ".." || excluded(p))
  )
    throw new Error("Datei nicht freigegeben.")
  const file = path.join(snapshot.project, relative)
  // Recreate a deleted parent only for an explicit undo; never follow symlinks.
  if (createParents) {
    let parent = snapshot.project
    for (const part of relative.split(path.sep).slice(0, -1)) {
      parent = path.join(parent, part)
      await fs.mkdir(parent, { mode: 0o700 }).catch((error: unknown) => {
        if (!(
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "EEXIST"
        ))
          throw error
      })
      if ((await fs.lstat(parent)).isSymbolicLink())
        throw new Error("Dateipfad hat sich geändert.")
    }
  }
  if ((await fs.realpath(path.dirname(file))) !== path.dirname(file))
    throw new Error("Dateipfad hat sich geändert.")
  return file
}
async function scan(
  snapshot: Sicherung,
  save: boolean,
  only?: string[],
  skip?: (relative: string) => boolean
) {
  const result = new Map<string, FileState>()
  const files: string[] = []
  const walk = async (dir: string) => {
    for (const item of await fs.readdir(dir, { withFileTypes: true })) {
      if (excluded(item.name) || item.isSymbolicLink()) continue
      const file = path.join(dir, item.name)
      if (item.isDirectory()) {
        await walk(file)
        continue
      }
      if (!item.isFile()) continue
      if (files.length >= 10000)
        throw new SicherungsFehler(
          "Der gewählte Projektordner enthält mehr als 10.000 Dateien. Bitte einen kleineren Projektordner wählen, zum Beispiel Studio-Code oder Blender."
        )
      files.push(file)
    }
  }
  // Check the complete file count before reading or copying any project file.
  if (only) for (const name of only) files.push(path.join(snapshot.project, name))
  else await walk(snapshot.project)
  for (const file of files) {
    const relative = path.relative(snapshot.project, file)
    if (skip?.(relative)) continue
    let stat
    try {
      stat = only ? await fs.lstat(file) : await fs.stat(file)
    } catch (error) {
      // Selected files may legitimately be missing (new or deleted).
      if (only && error && typeof error === "object" && "code" in error && error.code === "ENOENT") continue
      throw error
    }
    if (only && !stat.isFile()) continue
    const row: FileState = {
      hash: `${stat.size}:${stat.mtimeMs}`,
      mode: stat.mode & 0o777,
    }
    if (stat.size <= maxFile) {
      const bytes = await read(file)
      row.hash = sha(bytes)
      if (save && snapshot.gesamt + bytes.length <= maxTotal) {
        row.backup = path.join(snapshot.dir, randomUUID())
        await fs.writeFile(row.backup, bytes, { mode: 0o600, flag: "wx" })
        snapshot.gesamt += bytes.length
      }
    }
    result.set(relative, row)
  }
  return result
}
const manifest = (snapshot: Sicherung) =>
  fs.writeFile(
    path.join(snapshot.dir, "manifest.json"),
    JSON.stringify({ project: snapshot.project, voll: snapshot.voll, files: [...snapshot.before] }),
    { mode: 0o600 }
  )
async function neueSicherung(project: string, id: string): Promise<Sicherung> {
  const dir = path.join(homedir(), "ki-studio/sicherungen/claude-konsole", id)
  await privateTree(dir)
  return {
    project,
    dir,
    before: new Map(),
    after: new Map(),
    changes: new Map(),
    hinweise: [],
    voll: false,
    beruehrt: new Set(),
    neu: new Set(),
    gesamt: 0,
    queue: Promise.resolve(),
  }
}
// Vollsicherung des ganzen Projektordners (nur noch für Shell-Befehle im Bearbeiten-Modus).
export async function sichern(project: string, id: string): Promise<Sicherung> {
  const snapshot = await neueSicherung(project, id)
  snapshot.before = await scan(snapshot, true)
  snapshot.voll = true
  await manifest(snapshot)
  return snapshot
}
// Legt nur den Sicherungsordner an. Es werden keine Projektdateien gelesen oder kopiert.
export async function sichernGezielt(project: string, id: string): Promise<Sicherung> {
  const snapshot = await neueSicherung(project, id)
  await manifest(snapshot)
  return snapshot
}
const serialisiert = <T>(snapshot: Sicherung, fn: () => Promise<T>): Promise<T> => {
  const task = snapshot.queue.then(fn)
  snapshot.queue = task.catch(() => undefined)
  return task
}
// Sichert bei Bedarf nachträglich den gesamten Ordner. Schlägt dies fehl (zum Beispiel
// über 10.000 Dateien), wirft die Funktion und der Shell-Befehl darf nicht laufen.
export function vollSichern(snapshot: Sicherung): Promise<void> {
  return serialisiert(snapshot, async () => {
    if (snapshot.voll) return
    const vorher = snapshot.gesamt
    try {
      const result = await scan(
        snapshot,
        true,
        undefined,
        (relative) => snapshot.before.has(relative) || snapshot.neu.has(relative)
      )
      for (const [name, row] of result) snapshot.before.set(name, row)
      snapshot.voll = true
      await manifest(snapshot)
    } catch (error) {
      snapshot.gesamt = vorher
      throw error
    }
  })
}
export type Vorpruefung =
  | { art: "ok" }
  | { art: "extern"; grund: string }
  | { art: "abgelehnt"; grund: string }
// Sichert genau eine Datei unmittelbar vor ihrer Änderung durch Edit/Write/NotebookEdit.
// "abgelehnt" bedeutet: keine zuverlässige Sicherung möglich, die Änderung darf nicht laufen.
export function vorDateiaenderung(snapshot: Sicherung, datei: unknown): Promise<Vorpruefung> {
  return serialisiert(snapshot, async (): Promise<Vorpruefung> => {
    if (typeof datei !== "string" || !datei || datei.includes("\0"))
      return { art: "abgelehnt", grund: "Ungültiger Dateipfad. Es wurde nichts geändert." }
    const absolute = path.resolve(snapshot.project, datei)
    const relative = path.relative(snapshot.project, absolute)
    if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
      return { art: "extern", grund: "Die Datei liegt außerhalb des Projektordners und wird nicht automatisch gesichert." }
    if (relative.split(path.sep).some(excluded))
      return { art: "extern", grund: "Diese Datei gehört zu privaten Dateien, Abhängigkeiten oder Konfiguration und wird nicht automatisch gesichert." }
    // Eine in dieser Anfrage neu angelegte Datei hat keinen Vorher-Stand.
    if (snapshot.neu.has(relative)) return { art: "ok" }
    try {
      // Symbolische Links im Pfad werden nie gefolgt.
      let next = snapshot.project
      for (const part of relative.split(path.sep)) {
        next = path.join(next, part)
        const stat = await fs.lstat(next).catch((error: unknown) => {
          if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return null
          throw error
        })
        if (!stat) {
          // Datei (oder ihr Ordner) existiert noch nicht: Rücknahme löscht sie wieder.
          snapshot.neu.add(relative)
          snapshot.beruehrt.add(relative)
          return { art: "ok" }
        }
        if (stat.isSymbolicLink())
          return { art: "abgelehnt", grund: "Der Pfad enthält einen symbolischen Link. Es wurde nichts geändert." }
        if (next === absolute && !stat.isFile())
          return { art: "abgelehnt", grund: "Das Ziel ist keine normale Datei. Es wurde nichts geändert." }
      }
      const before = snapshot.before.get(relative)
      if (before) {
        return before.backup
          ? { art: "ok" }
          : { art: "abgelehnt", grund: "Diese Datei ist über 8 MB oder der Sicherungsumfang von 64 MB ist erreicht. Ohne zuverlässige Sicherung wurde nichts geändert." }
      }
      // Nach einer Vollsicherung ist jede nicht erfasste Datei erst danach entstanden.
      if (snapshot.voll) {
        snapshot.neu.add(relative)
        snapshot.beruehrt.add(relative)
        return { art: "ok" }
      }
      const stat = await fs.lstat(absolute)
      if (stat.size > maxFile || snapshot.gesamt + stat.size > maxTotal)
        return { art: "abgelehnt", grund: "Diese Datei ist über 8 MB oder der Sicherungsumfang von 64 MB ist erreicht. Ohne zuverlässige Sicherung wurde nichts geändert." }
      const bytes = await read(absolute)
      const backup = path.join(snapshot.dir, randomUUID())
      await fs.writeFile(backup, bytes, { mode: 0o600, flag: "wx" })
      snapshot.gesamt += bytes.length
      snapshot.before.set(relative, { hash: sha(bytes), mode: stat.mode & 0o777, backup })
      snapshot.beruehrt.add(relative)
      await manifest(snapshot)
      return { art: "ok" }
    } catch {
      return { art: "abgelehnt", grund: "Die Sicherung vor der Änderung ist fehlgeschlagen. Es wurde nichts geändert." }
    }
  })
}
export async function aenderungen(
  snapshot: Sicherung
): Promise<KonsoleDatei[]> {
  snapshot.after = await scan(snapshot, false, snapshot.voll ? undefined : [...snapshot.beruehrt])
  const names = new Set([...snapshot.before.keys(), ...snapshot.after.keys()])
  for (const name of names) {
    const before = snapshot.before.get(name),
      after = snapshot.after.get(name)
    if (before?.hash === after?.hash) continue
    const id = randomUUID()
    const backed = !before || !!before.backup
    const info: KonsoleDatei = {
      id,
      pfad: name,
      art: !before ? "neu" : !after ? "geloescht" : "geaendert",
      rueckgaengig: backed,
      ...(!backed
        ? {
            hinweis:
              "Keine automatische Rücknahme: Datei über 8 MB oder Sicherungsumfang über 64 MB.",
          }
        : {}),
    }
    snapshot.changes.set(id, { file: name, public: info })
  }
  return [...snapshot.changes.values()].map((row) => row.public)
}
async function current(snapshot: Sicherung, file: string) {
  try {
    const target = await safeTarget(snapshot, file)
    const stat = await fs.lstat(target)
    if (!stat.isFile() || stat.isSymbolicLink())
      throw new Error("Datei wurde außerhalb der Konsole verändert.")
    return stat.size <= maxFile
      ? sha(await read(target))
      : `${stat.size}:${stat.mtimeMs}`
  } catch (e) {
    if (e && typeof e === "object" && "code" in e && e.code === "ENOENT")
      return undefined
    throw e
  }
}
const readable = (bytes: Buffer) =>
  bytes.length <= 200000 && !bytes.includes(0)
    ? bytes.toString("utf8").replace(/sk-ant-[\w-]+/g, "[Schlüssel entfernt]")
    : null
export async function vergleich(
  snapshot: Sicherung,
  id: string
): Promise<KonsoleVergleich> {
  const row = snapshot.changes.get(id)
  if (!row) throw new Error("Unbekannte Datei.")
  if (
    (await current(snapshot, row.file)) !== snapshot.after.get(row.file)?.hash
  )
    throw new Error(
      "Datei wurde inzwischen verändert. Bitte neu prüfen; kein veralteter Vergleich."
    )
  const before = snapshot.before.get(row.file),
    after = snapshot.after.get(row.file)
  return {
    vorher: before?.backup
      ? readable(await read(before.backup))
      : before
        ? null
        : "",
    nachher: after
      ? after.hash.includes(":")
        ? null
        : readable(await read(await safeTarget(snapshot, row.file)))
      : "",
    hinweis:
      "Vorher / nachher; Binärdateien und Dateien über 200 KB werden nicht als Text angezeigt. Änderungen anderer Chats während der Anfrage können ebenfalls erscheinen.",
  }
}
export async function rueckgaengig(snapshot: Sicherung, id: string) {
  const row = snapshot.changes.get(id)
  if (!row || !row.public.rueckgaengig)
    throw new Error("Kein gesicherter Stand für diese Datei.")
  if (
    (await current(snapshot, row.file)) !== snapshot.after.get(row.file)?.hash
  )
    throw new Error(
      "Die Datei wurde inzwischen verändert. Rücknahme abgebrochen, damit keine neuere Arbeit überschrieben wird."
    )
  const target = await safeTarget(snapshot, row.file, true),
    before = snapshot.before.get(row.file)
  if (before?.backup) {
    const temp = path.join(
      path.dirname(target),
      `.claude-ruecknahme-${randomUUID()}`
    )
    try {
      await fs.writeFile(temp, await read(before.backup), {
        mode: before.mode,
        flag: "wx",
      })
      await fs.rename(temp, target)
    } finally {
      await fs.unlink(temp).catch(() => undefined)
    }
  } else await fs.unlink(target)
  row.public.rueckgaengig = false
  row.public.hinweis = "Auf den gesicherten Stand zurückgesetzt."
  return row.public
}

/* ---------- Verlauf über Neustarts hinweg (wie früher in der Code-Werkstatt) ---------- */

const SICHERUNGEN = () => path.join(homedir(), "ki-studio/sicherungen/claude-konsole")
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
type VerlaufDatei = {
  version: 1
  project: string
  voll: boolean
  zeit: string
  auftrag: string
  before: [string, FileState][]
  after: [string, FileState][]
  changes: [string, { file: string; public: KonsoleDatei }][]
}
export type VerlaufEintrag = KonsoleVerlaufEintrag

// Speichert Vorher/Nachher-Stand und Änderungen einer Anfrage neben ihren Sicherungskopien.
export async function verlaufSpeichern(snapshot: Sicherung, neu?: { zeit: string; auftrag: string }) {
  const meta = neu ?? snapshot.meta
  if (!snapshot.changes.size || !meta) return
  snapshot.meta = meta
  const daten: VerlaufDatei = {
    version: 1,
    project: snapshot.project,
    voll: snapshot.voll,
    zeit: meta.zeit,
    auftrag: meta.auftrag.replace(/sk-ant-[\w-]+/g, "[Schlüssel entfernt]").slice(0, 300),
    before: [...snapshot.before].map(([name, row]) => [name, { hash: row.hash, mode: row.mode, ...(row.backup ? { backup: path.basename(row.backup) } : {}) }]),
    after: [...snapshot.after].map(([name, row]) => [name, { hash: row.hash, mode: row.mode }]),
    changes: [...snapshot.changes],
  }
  const ziel = path.join(snapshot.dir, "verlauf.json"), temp = `${ziel}.${randomUUID()}`
  await fs.writeFile(temp, JSON.stringify(daten), { mode: 0o600, flag: "wx" })
  await fs.rename(temp, ziel)
}

async function verlaufLesen(id: string): Promise<VerlaufDatei | null> {
  if (!JOB_ID.test(id)) return null
  try {
    const daten = JSON.parse(await fs.readFile(path.join(SICHERUNGEN(), id, "verlauf.json"), "utf8")) as VerlaufDatei
    return daten?.version === 1 && typeof daten.project === "string" && Array.isArray(daten.changes) ? daten : null
  } catch {
    return null
  }
}

// Baut eine Sicherung aus dem gespeicherten Verlauf wieder auf, damit Vergleich und Rücknahme
// auch nach einem Neustart des Studios gehen. Sicherungskopien nur aus dem eigenen Ordner.
export async function verlaufLaden(id: string, project: string): Promise<Sicherung | null> {
  const daten = await verlaufLesen(id)
  if (!daten || daten.project !== project) return null
  const dir = path.join(SICHERUNGEN(), id)
  const zeile = (row: FileState): FileState => ({
    hash: String(row.hash),
    mode: Number(row.mode) & 0o777,
    ...(typeof row.backup === "string" && /^[0-9a-f-]{36}$/.test(row.backup) ? { backup: path.join(dir, row.backup) } : {}),
  })
  return {
    project: daten.project,
    dir,
    before: new Map(daten.before.map(([name, row]) => [name, zeile(row)])),
    after: new Map(daten.after.map(([name, row]) => [name, zeile(row)])),
    changes: new Map(daten.changes),
    hinweise: [],
    voll: daten.voll,
    beruehrt: new Set(daten.after.map(([name]) => name)),
    neu: new Set(),
    gesamt: 0,
    queue: Promise.resolve(),
    meta: { zeit: daten.zeit, auftrag: daten.auftrag },
  }
}

// Die letzten Anfragen mit Dateiänderungen in diesem Projektordner, neueste zuerst.
export async function verlaufListe(project: string, anzahl = 30): Promise<VerlaufEintrag[]> {
  const namen = await fs.readdir(SICHERUNGEN()).catch(() => [] as string[])
  const zeilen: { name: string; zeit: number }[] = []
  for (const name of namen) {
    if (!JOB_ID.test(name)) continue
    const stat = await fs.stat(path.join(SICHERUNGEN(), name, "verlauf.json")).catch(() => null)
    if (stat) zeilen.push({ name, zeit: stat.mtimeMs })
  }
  const result: VerlaufEintrag[] = []
  for (const { name } of zeilen.sort((a, b) => b.zeit - a.zeit)) {
    if (result.length >= anzahl) break
    const daten = await verlaufLesen(name)
    if (daten?.project === project)
      result.push({ id: name, zeit: daten.zeit, auftrag: daten.auftrag, dateien: daten.changes.map(([, row]) => row.public) })
  }
  return result.sort((a, b) => b.zeit.localeCompare(a.zeit))
}
