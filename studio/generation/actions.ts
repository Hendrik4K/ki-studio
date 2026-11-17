"use server"

import { cookies } from "next/headers"

import { MODELS, getModel, parseSettings, registerAutoModels } from "./catalog"
import { parseAutoModels } from "./catalog/auto-models"
import type { GenerationPlane } from "./catalog/types"
import {
  MissingCredentialsError,
  PLATFORM_KEY_COOKIE,
  PLATFORM_KEY_COOKIE_OPTIONS,
  decodeCredentials,
  encodeCredentials,
  parseCredentialInput,
} from "./credentials"
import { createPlatformClient } from "./platform"
import { statusFault } from "./status-fault"
import type { StatusResult } from "./platform"
import { toPlatform } from "./to-platform"

export async function savePlatformCredentials(data: unknown) {
  const { apiKey } = parseCredentialInput(data)
  const jar = await cookies()
  jar.set(
    PLATFORM_KEY_COOKIE,
    encodeCredentials(apiKey),
    PLATFORM_KEY_COOKIE_OPTIONS
  )
}

export async function clearPlatformCredentials() {
  const jar = await cookies()
  jar.set(PLATFORM_KEY_COOKIE, "", {
    ...PLATFORM_KEY_COOKIE_OPTIONS,
    maxAge: 0,
  })
}

export async function hasPlatformCredentials() {
  return (await readStoredCredentials()) !== null || localCredentials() !== null
}

/** The bridge on this PC (HF_API_BASE_URL = 127.0.0.1) or on the lab PC ignores the key: none is
    needed there – the studio works without the Higgsfield key dialog. */
function localCredentials() {
  const baseUrl = process.env.HF_API_BASE_URL ?? ""
  return process.env.KI_STANDORT === "kiste" ||
    /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(baseUrl)
    ? { apiKey: "lokal" }
    : null
}

/** Models the bridge set up by itself, with their state (also unlocks them for this server). */
export async function loadAutoModels(): Promise<unknown> {
  const answer = await (await localClient()).autoModels()
  registerAutoModels(parseAutoModels(answer))
  return answer
}

/** A freshly unlocked "auto-…" model may not be in this server's catalog yet. */
async function ensureModel(id: string) {
  if (id.startsWith("auto-") && !MODELS.some((m) => m.id === id))
    await loadAutoModels()
}

export async function submitGeneration(plane: GenerationPlane) {
  await ensureModel(plane.model)
  const model = getModel(plane.model)
  const parsed: GenerationPlane = {
    ...plane,
    settings: parseSettings(model, plane.settings),
  }
  const { path, body } = toPlatform(parsed)
  // only the local bridge translates; the cloud would not know the field
  const local = /^(local|auto)\//.test(path)
  return createPlatformClient(await readCredentials()).submit(
    path,
    local
      ? {
          ...body,
          ...(parsed.translate !== undefined
            ? {
                _uebersetzen: parsed.translate,
                // named in the translation history (Übersetzung)
                _fuer: model.tool?.title ?? model.label,
              }
            : {}),
          // Code, "Weiterbauen": the earlier result the change builds on
          ...(model.surface === "code" && typeof parsed.basis === "string"
            ? { basis_url: parsed.basis }
            : {}),
          // the bridge's seed_of() takes it; anything else stays a new random value
          ...(Number.isSafeInteger(parsed.seed) && parsed.seed! >= 0
            ? { seed: parsed.seed }
            : {}),
        }
      : body
  )
}

/** Every request in flight, answered in one round trip. Next dispatches server
    actions one at a time per client, so a poll per run would queue ahead of the
    next submit — the fan-out belongs on this side of the call, where it is
    genuinely parallel. */
export async function getGenerationStatuses(
  data: unknown
): Promise<StatusResult[]> {
  const requestIds = parseRequestIds(data)
  const client = createPlatformClient(await readStatusCredentials())
  return Promise.all(
    requestIds.map(async (requestId): Promise<StatusResult> => {
      try {
        return { requestId, status: await client.status(requestId) }
      } catch (caught) {
        return {
          requestId,
          error: caught instanceof Error ? caught.message : String(caught),
        }
      }
    })
  )
}

export async function cancelGeneration(data: unknown) {
  const [requestId] = parseRequestIds(data)
  await createPlatformClient(await readStatusCredentials()).cancel(requestId!)
}

export async function deleteGenerationFiles(data: unknown) {
  const urls = asObject(data, "Ungültige Löschanfrage").urls
  if (!Array.isArray(urls) || urls.some((url) => typeof url !== "string"))
    throw new Error("Ungültige Dateiadressen")
  if (urls.length === 0) return
  await createPlatformClient(await readCredentials()).deleteFiles(urls)
}

export async function loadStudioState(): Promise<unknown> {
  return (await localClient()).state()
}

export async function changeStudioState(data: unknown): Promise<unknown> {
  return (await localClient()).state(
    asObject(data, "Ungültige Änderung am Studio-Stand")
  )
}

/** Show this request's workflow in the ComfyUI window (nothing is generated). Unlike
    Generate it doesn't insist on a prompt or images: the bridge puts placeholders in. */
export async function previewWorkflow(
  plane: GenerationPlane
): Promise<unknown> {
  await ensureModel(plane.model)
  const model = getModel(plane.model)
  const parsed = { ...plane, settings: parseSettings(model, plane.settings) }
  const { path, body } = model.toPlatform
    ? model.toPlatform(parsed)
    : toPlatform(parsed)
  return (await localClient()).workflow(path, body)
}

/** Save the workflow last shown as a ComfyUI file; `show` opens its folder too. */
export async function saveCurrentWorkflow(show: unknown): Promise<unknown> {
  return (await localClient()).saveWorkflow(show === true)
}

/** "Modellordner öffnen": the bridge opens the matching KI-Modelle folder. */
export async function openModelsFolder(surface: unknown): Promise<unknown> {
  if (
    surface !== "image" &&
    surface !== "video" &&
    surface !== "code" &&
    surface !== "vocals" &&
    surface !== "3d"
  )
    throw new Error("Ungültiger Bereich")
  return (await localClient()).openModelsFolder(surface)
}

export async function loadResultInfo(url: unknown): Promise<unknown> {
  if (typeof url !== "string" || !url) throw new Error("Ungültige Adresse")
  return (await localClient()).resultInfo(url)
}

export async function showResultInFolder(url: unknown): Promise<unknown> {
  if (typeof url !== "string" || !url) throw new Error("Ungültige Adresse")
  return (await localClient()).showFile(url)
}

export async function startPattern(
  url: unknown,
  freigeben: unknown,
  options: unknown = {}
): Promise<unknown> {
  if (typeof url !== "string" || !url) throw new Error("Ungültige Adresse")
  const raw = (options ?? {}) as {
    masse?: unknown
    naht?: unknown
    ablauf?: unknown
  }
  const masse =
    raw.masse && typeof raw.masse === "object"
      ? Object.fromEntries(
          Object.entries(raw.masse).filter(
            (entry): entry is [string, number] =>
              typeof entry[1] === "number" && Number.isFinite(entry[1])
          )
        )
      : {}
  const naht = typeof raw.naht === "number" ? raw.naht : undefined
  const ablauf = typeof raw.ablauf === "string" ? raw.ablauf : undefined
  return (await localClient()).pattern(url, freigeben === true, {
    masse,
    naht,
    ablauf,
  })
}

export async function deleteUpload(url: unknown): Promise<unknown> {
  if (typeof url !== "string" || !url) throw new Error("Ungültige Adresse")
  return (await localClient()).deleteUpload(url)
}

export async function listProjects(): Promise<unknown> {
  return (await localClient()).projects()
}

export async function projectAction(
  id: unknown,
  aktion: unknown,
  datei: unknown
): Promise<unknown> {
  if (typeof id !== "string" || !/^[0-9_-]{19}$/.test(id)) {
    throw new Error("Ungültiges Projekt")
  }
  if (
    aktion !== "zeigen" &&
    aktion !== "pfad" &&
    aktion !== "loeschen" &&
    aktion !== "auspacken"
  ) {
    throw new Error("Ungültige Aktion")
  }
  return (await localClient()).projectAction({
    id,
    aktion,
    datei:
      datei === "zip" || datei === "bild" || datei === "video" ? datei : "pdf",
  })
}

const record = (value: unknown) => {
  if (!value || typeof value !== "object") throw new Error("Ungültige Anfrage")
  return value as Record<string, unknown>
}
const requestId = (value: unknown) => {
  if (typeof value !== "string" || !/^[0-9a-f-]{36}$/.test(value))
    throw new Error("Ungültige ID")
  return value
}

export async function startVocals(body: unknown): Promise<unknown> {
  return (await localClient()).vocals(record(body))
}

export async function loadVocalsStatus(id: unknown): Promise<unknown> {
  return statusOrFault(async () => (await localClient()).vocalsStatus(requestId(id)))
}

export async function cancelVocals(id: unknown): Promise<unknown> {
  return (await localClient()).cancelVocals(requestId(id))
}

export async function listVocals(): Promise<unknown> {
  return (await localClient()).vocalsList()
}

export async function vocalsAction(id: unknown, aktion: unknown) {
  if (typeof id !== "string" || !/^[0-9_-]{19}$/.test(id))
    throw new Error("Ungültige Aufnahme")
  if (aktion !== "zeigen" && aktion !== "pfad" && aktion !== "loeschen")
    throw new Error("Ungültige Aktion")
  return (await localClient()).vocalsAction({ id, aktion })
}

const songId = (value: unknown) => {
  if (typeof value !== "string" || !/^[0-9_-]{19}$/.test(value))
    throw new Error("Ungültiger Song")
  return value
}

export async function startMusic(body: unknown): Promise<unknown> {
  return (await localClient()).music(record(body))
}

export async function loadMusicStatus(id: unknown): Promise<unknown> {
  return statusOrFault(async () => (await localClient()).musicStatus(requestId(id)))
}

export async function cancelMusic(id: unknown): Promise<unknown> {
  return (await localClient()).cancelMusic(requestId(id))
}

export async function listMusic(): Promise<unknown> {
  return (await localClient()).musicList()
}

const MUSIC_ACTIONS = new Set([
  "zeigen",
  "pfad",
  "loeschen",
  "favorit",
  "titel",
  "ordner",
  "mp3",
  "stimme",
])

export async function musicAction(
  id: unknown,
  aktion: unknown,
  extra: unknown = {}
) {
  if (typeof aktion !== "string" || !MUSIC_ACTIONS.has(aktion))
    throw new Error("Ungültige Aktion")
  return (await localClient()).musicAction({
    ...record(extra),
    id: songId(id),
    aktion,
  })
}

export async function musicFolder(body: unknown): Promise<unknown> {
  return (await localClient()).musicFolder(record(body))
}

export async function deleteMusicVoice(id: unknown): Promise<unknown> {
  return (await localClient()).deleteMusicVoice({ id: songId(id) })
}

export async function startMusicAnalysis(body: unknown): Promise<unknown> {
  return (await localClient()).musicAnalysis(record(body))
}

export async function loadSongwriter(): Promise<unknown> {
  return (await localClient()).songwriterInfo()
}

export async function startSongwriter(body: unknown): Promise<unknown> {
  return (await localClient()).songwriter(record(body))
}

export async function loadMusicStudio(): Promise<unknown> {
  return (await localClient()).musicStudio()
}

const STUDIO_ACTIONS = new Set([
  "neu",
  "laden",
  "speichern",
  "umbenennen",
  "loeschen",
  "medium-song",
  "medium-upload",
  "medium-loeschen",
  "export",
])

export async function musicStudioAction(body: unknown): Promise<unknown> {
  const value = record(body)
  if (typeof value.aktion !== "string" || !STUDIO_ACTIONS.has(value.aktion))
    throw new Error("Ungültige Aktion")
  return (await localClient()).musicStudioAction(value)
}

export async function startMusicStudioJob(body: unknown): Promise<unknown> {
  const value = record(body)
  if (!["trennen", "take", "training", "umwandeln"].includes(String(value.art)))
    throw new Error("Ungültiger Auftrag")
  return (await localClient()).musicStudioJob(value)
}

export async function deleteVoiceModel(id: unknown): Promise<unknown> {
  if (typeof id !== "string" || !/^[0-9a-f]{12}$/.test(id))
    throw new Error("Ungültiges Stimmmodell")
  return (await localClient()).deleteVoiceModel({ id })
}

export async function startTranscript(body: unknown): Promise<unknown> {
  return (await localClient()).transcribe(record(body))
}

export async function listTranscripts(): Promise<unknown> {
  return (await localClient()).transcriptList()
}

export async function transcriptAction(id: unknown, aktion: unknown) {
  if (typeof id !== "string" || !/^[0-9_-]{19}$/.test(id))
    throw new Error("Ungültiger Text")
  if (aktion !== "zeigen" && aktion !== "pfad" && aktion !== "loeschen")
    throw new Error("Ungültige Aktion")
  return (await localClient()).transcriptAction({ id, aktion })
}

export async function startThreeD(body: unknown): Promise<unknown> {
  return (await localClient()).threeD(record(body))
}

export async function loadThreeDStatus(id: unknown): Promise<unknown> {
  return statusOrFault(async () => (await localClient()).threeDStatus(requestId(id)))
}

export async function cancelThreeD(id: unknown): Promise<unknown> {
  return (await localClient()).cancelThreeD(requestId(id))
}

export async function listThreeD(art: unknown): Promise<unknown> {
  if (art !== "objekt" && art !== "bewegung") throw new Error("Ungültige Art")
  return (await localClient()).threeDList(art)
}

/** "uv" (UV aufräumen) answers `{ id }` – then poll `loadThreeDStatus` like a 3D job;
    "blender" with welche "uv" opens the tidied version instead of the original. */
export async function threeDAction(
  id: unknown,
  aktion: unknown,
  welche?: unknown
) {
  if (typeof id !== "string" || !/^[0-9_-]{19}$/.test(id))
    throw new Error("Ungültiges Ergebnis")
  if (
    aktion !== "blender" &&
    aktion !== "zeigen" &&
    aktion !== "loeschen" &&
    aktion !== "uv"
  )
    throw new Error("Ungültige Aktion")
  return (await localClient()).threeDAction({
    id,
    aktion,
    ...(welche === "uv" ? { welche } : {}),
  })
}

/** A Text-zu-3D project is a studio project; its id names its scene folder in the bridge. */
function sceneProject(projekt: unknown): string | undefined {
  if (projekt === undefined || projekt === null || projekt === "")
    return undefined
  if (typeof projekt !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(projekt))
    throw new Error("Ungültiges Projekt")
  return projekt
}

export async function loadBlender(projekt?: unknown): Promise<unknown> {
  return (await localClient()).blender(sceneProject(projekt))
}

export async function listScenes(): Promise<unknown> {
  return (await localClient()).scenes()
}

export async function sendBlenderChat(
  text: unknown,
  modell: unknown,
  projekt: unknown,
  titel?: unknown
) {
  if (typeof text !== "string" || !text.trim())
    throw new Error("Ungültiger Text")
  const id = sceneProject(projekt)
  if (!id) throw new Error("Ungültiges Projekt")
  return (await localClient()).blenderChat({
    text: text.slice(0, 2000),
    modell: typeof modell === "string" ? modell : undefined,
    projekt: id,
    titel: typeof titel === "string" ? titel.slice(0, 80) : undefined,
  })
}

export async function blenderAction(aktion: unknown, projekt?: unknown) {
  if (
    aktion !== "starten" &&
    aktion !== "abbrechen" &&
    aktion !== "addon" &&
    aktion !== "oeffnen" &&
    aktion !== "zeigen"
  )
    throw new Error("Ungültige Aktion")
  const id = sceneProject(projekt)
  if ((aktion === "oeffnen" || aktion === "zeigen") && !id)
    throw new Error("Ungültiges Projekt")
  return (await localClient()).blenderAction({
    aktion,
    ...(id ? { projekt: id } : {}),
  })
}

export async function cropPicture(body: unknown): Promise<unknown> {
  return (await localClient()).cropPicture(record(body))
}

export async function startExtend(body: unknown): Promise<unknown> {
  return (await localClient()).startExtend(record(body))
}

export async function loadExtendStatus(id: unknown): Promise<unknown> {
  return statusOrFault(async () => {
    if (typeof id !== "string" || !id) throw new Error("Ungültige ID")
    return (await localClient()).extendStatus(id)
  })
}

export async function loadStorageSettings(): Promise<unknown> {
  return (await localClient()).storageSettings()
}

export async function changeStorageSettings(body: unknown): Promise<unknown> {
  return (await localClient()).changeStorageSettings(record(body))
}

const STORAGE_AREAS = [
  "image",
  "video",
  "code",
  "3d",
  "fashion",
  "vocals",
  "musik",
] as const

function storageArea(art: unknown): string {
  if (
    typeof art !== "string" ||
    !(STORAGE_AREAS as readonly string[]).includes(art)
  )
    throw new Error("Ungültiger Bereich")
  return art
}

export async function chooseStorageFolder(art: unknown): Promise<unknown> {
  return (await localClient()).chooseStorageFolder(storageArea(art))
}

/** "Auf den Schreibtisch": the link to an area's folder on the desktop, on or off. */
export async function setStorageDesktopLink(
  art: unknown,
  on: unknown
): Promise<unknown> {
  if (typeof on !== "boolean") throw new Error("Ungültiger Wert")
  return (await localClient()).setStorageDesktopLink(storageArea(art), on)
}

export async function listVoices(): Promise<unknown> {
  return (await localClient()).voices()
}

export async function changeVoices(body: unknown): Promise<unknown> {
  return (await localClient()).changeVoices(record(body))
}

export async function makeProject(body: unknown): Promise<unknown> {
  if (!body || typeof body !== "object") throw new Error("Ungültige Anfrage")
  return (await localClient()).project(body as Record<string, unknown>)
}

export async function loadPatternStatus(id: unknown): Promise<unknown> {
  return statusOrFault(async () => {
    if (typeof id !== "string" || !id) throw new Error("Ungültige ID")
    return (await localClient()).patternStatus(id)
  })
}

export async function cancelPattern(id: unknown): Promise<unknown> {
  if (typeof id !== "string" || !id) throw new Error("Ungültige ID")
  return (await localClient()).cancelPattern(id)
}

export async function startGarment3d(body: unknown): Promise<unknown> {
  if (!body || typeof body !== "object") throw new Error("Ungültige Anfrage")
  return (await localClient()).garment3d(body as Record<string, unknown>)
}

export async function loadGarment3dReady(): Promise<unknown> {
  return (await localClient()).garment3dReady()
}

export async function loadGarment3dStatus(id: unknown): Promise<unknown> {
  return statusOrFault(async () => {
    if (typeof id !== "string" || !id) throw new Error("Ungültige ID")
    return (await localClient()).garment3dStatus(id)
  })
}

export async function cancelGarment3d(id: unknown): Promise<unknown> {
  if (typeof id !== "string" || !id) throw new Error("Ungültige ID")
  return (await localClient()).cancelGarment3d(id)
}

export async function garment3dAction(id: unknown, aktion: unknown) {
  if (typeof id !== "string" || !/^[0-9_-]{19}$/.test(id))
    throw new Error("Ungültiges Ergebnis")
  if (aktion !== "blender" && aktion !== "zeigen")
    throw new Error("Ungültige Aktion")
  return (await localClient()).garment3dAction({ id, aktion })
}

export async function loadToolPrompts(): Promise<unknown> {
  return (await localClient()).toolPrompts()
}

/** An empty prompt brings the tool back to its default prompt. */
export async function saveToolPrompt(
  tool: unknown,
  prompt: unknown
): Promise<unknown> {
  if (typeof tool !== "string" || typeof prompt !== "string")
    throw new Error("Ungültige Werkzeug-Anweisung")
  return (await localClient()).toolPrompts({ werkzeug: tool, prompt })
}

export async function loadRenderQueue(): Promise<unknown> {
  return (await localClient()).queue()
}

export async function loadTranslation(): Promise<unknown> {
  return (await localClient()).translation()
}

export async function changeTranslationModel(model: unknown): Promise<unknown> {
  if (typeof model !== "string" || !model.trim())
    throw new Error("Ungültiges Modell")
  return (await localClient()).translation(model)
}

export async function loadLocalSystem(): Promise<unknown> {
  return (await localClient()).system()
}

export async function loadLaborStatus(): Promise<unknown> {
  return (await localClient()).labor()
}

export async function controlLabor(command: unknown): Promise<unknown> {
  if (command !== "start" && command !== "stop")
    throw new Error("Ungültiger Befehl für den Labor-PC")
  return (await localClient()).labor(command)
}

/** The local bridge ignores the key's value, so history loads before one is saved. */
/** A job's status, or why asking failed as a value (see status-fault): the browser then still
    learns that the bridge no longer knows the job. */
async function statusOrFault(load: () => Promise<unknown>): Promise<unknown> {
  try {
    return await load()
  } catch (caught) {
    return statusFault(caught)
  }
}

async function localClient() {
  const baseUrl = process.env.HF_API_BASE_URL
  if (!baseUrl) throw new Error("HF_API_BASE_URL fehlt auf dem Server")
  const stored = await readStoredCredentials()
  return createPlatformClient({ apiKey: stored?.apiKey ?? "lokal", baseUrl })
}

async function readStoredCredentials() {
  const jar = await cookies()
  return decodeCredentials(jar.get(PLATFORM_KEY_COOKIE)?.value)
}

async function readCredentials() {
  const stored = (await readStoredCredentials()) ?? localCredentials()
  if (!stored) throw new MissingCredentialsError()
  const baseUrl = process.env.HF_API_BASE_URL
  if (!baseUrl) throw new Error("HF_API_BASE_URL fehlt auf dem Server")
  return { ...stored, baseUrl }
}

/** Asking after (or cancelling) a run on this PC's own bridge needs no platform key – the
    bridge ignores it. Without this, a poll that arrives without the key cookie fails and the
    tile shows "Generation unavailable" although the picture is still being made. */
async function readStatusCredentials() {
  const baseUrl = process.env.HF_API_BASE_URL
  if (
    baseUrl &&
    /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(baseUrl)
  ) {
    const stored = await readStoredCredentials()
    return { apiKey: stored?.apiKey ?? "lokal", baseUrl }
  }
  return readCredentials()
}

function parseRequestIds(data: unknown): string[] {
  const payload = asObject(data, "Ungültige Statusabfrage")
  const requestIds = payload.requestIds
  if (!Array.isArray(requestIds) || requestIds.length === 0) {
    throw new Error("Ungültige Auftragsnummern")
  }
  return requestIds.map((requestId) => {
    if (typeof requestId !== "string" || !requestId)
      throw new Error("Ungültige Auftragsnummer")
    return requestId
  })
}

function asObject(data: unknown, message: string): Record<string, unknown> {
  if (data === null || typeof data !== "object" || Array.isArray(data))
    throw new Error(message)
  return data as Record<string, unknown>
}
