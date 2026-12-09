/**
 * HTTP-Kunde zur Brücke comfy-bruecke.py (früher zur Higgsfield-Cloud, daher die Namen): Auftrag abschicken,
 * Stand abfragen, abbrechen, und die Brücken-Wege der einzelnen Bereiche. Nur auf dem Server benutzen.
 */

import { toAuthorizationHeader } from "./credentials"
import { parseUploadTicket, requireUploadContentType } from "./upload-contract"
import type { UploadTicket } from "./upload-contract"

const UPLOAD_PATH = "/files/generate-upload-url"
const MODEL_ID = /^[a-z0-9][a-z0-9._/-]*$/i

export class PlatformError extends Error {
  readonly status: number
  readonly body: unknown

  constructor(status: number, body: unknown) {
    super(messageFromBody(status, body))
    this.name = "PlatformError"
    this.status = status
    this.body = body
  }
}

export type QueuedGeneration = {
  status: string
  requestId: string
  statusUrl: string
  cancelUrl: string
}

export type GenerationStatus = {
  status: string
  requestId: string
  images?: Array<{ url: string }>
  video?: { url: string }
  /** HTML page with the generated website, game or code (local bridge only). */
  code?: { url: string }
  error?: unknown
}

/** One request's answer inside a batched status poll. A request that errors
    carries its reason alone, so it cannot lose the answers standing beside it. */
export type StatusResult =
  | { requestId: string; status: GenerationStatus }
  | { requestId: string; error: string }

export type PlatformClientOptions = {
  apiKey: string
  baseUrl: string
  /** kiste: die vom Proxy geprüfte Rolle – die Brücke erlaubt video01 nur Bilder/Videos und eigene Ergebnisse */
  rolle?: string | null
  fetch?: typeof fetch
}

export function isModelId(model: string): boolean {
  return MODEL_ID.test(model) && !model.includes("..")
}

export function createPlatformClient(options: PlatformClientOptions) {
  const baseUrl = options.baseUrl.replace(/\/$/, "")
  const fetchImpl = options.fetch ?? fetch
  const auth = toAuthorizationHeader(options.apiKey)

  async function send(
    method: "GET" | "POST",
    path: string,
    body?: Record<string, unknown>
  ) {
    const url = `${baseUrl}${path}`
    const response = await fetchImpl(url, {
      method,
      headers: {
        Authorization: auth,
        ...(options.rolle ? { "X-KI-Rolle": options.rolle } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })

    const payload = await readJson(response)
    // Contents only when something went wrong: /local/state answers with the whole studio every
    // 15 s, and the log lies in memory (/run/user). Signed upload URLs are credentials; do not
    // write them to logs.
    if (!response.ok) {
      console.warn("[platform] response", {
        method,
        url,
        status: response.status,
        request: body ?? null,
        ...(path === UPLOAD_PATH ? {} : { body: payload }),
      })
      throw new PlatformError(response.status, payload)
    }
    console.info("[platform] response", {
      method,
      url,
      status: response.status,
    })
    return payload
  }

  return {
    async createUpload(contentType: unknown): Promise<UploadTicket> {
      const type = requireUploadContentType(contentType)
      return parseUploadTicket(
        await send("POST", UPLOAD_PATH, { content_type: type }),
        type
      )
    },
    async submit(
      model: string,
      input: Record<string, unknown>
    ): Promise<QueuedGeneration> {
      if (!isModelId(model))
        throw new PlatformError(400, { detail: "Invalid model" })
      return mapQueued(await send("POST", `/${model}`, input))
    },
    async status(requestId: string): Promise<GenerationStatus> {
      if (!requestId)
        throw new PlatformError(400, { detail: "Missing request id" })
      return mapStatus(
        await send("GET", `/requests/${encodeURIComponent(requestId)}/status`)
      )
    },
    /** Local bridge only: projects and history shared by every browser on this PC.
        Without a change it reads; with one it applies upserts and deletions. */
    async state(change?: Record<string, unknown>): Promise<unknown> {
      return change
        ? send("POST", "/local/state", change)
        : send("GET", "/local/state")
    },
    /** Local bridge only: build the ComfyUI workflow for a request without running it; the
        ComfyUI window opened by "Aktuellen Workflow anzeigen" shows it. Answers its title
        and the AI models it loads. */
    async workflow(
      path: string,
      body: Record<string, unknown>
    ): Promise<unknown> {
      return send("POST", "/local/workflow", { model: path, body })
    },
    /** Local bridge only: put the workflow last really sent to ComfyUI back into the
        ComfyUI window ("ComfyUI-Rohform" in the workshop). Answers its title and node count. */
    async showLastSentWorkflow(): Promise<unknown> {
      return send("POST", "/local/workflow/zuletzt", {})
    },
    /** Local bridge only: store the current workflow under Ergebnisse/KI-Workflows and,
        with `show`, open the file manager on it. Answers the file's path. */
    async saveWorkflow(show: boolean): Promise<unknown> {
      return send("POST", "/local/workflow/save", { zeigen: show })
    },
    /** Local bridge only: open the file manager on the installed models of a surface
        (KI-Modelle/Bild, /Video, /Code & Sprache). */
    async openModelsFolder(surface: string): Promise<unknown> {
      return send("POST", "/local/models/open", { art: surface })
    },
    /** Local bridge only: the language model that translates prompts, the installed ones
        and the latest translations; with `model` it switches to that one. */
    async translation(model?: string): Promise<unknown> {
      return model
        ? send("POST", "/local/translation", { modell: model })
        : send("GET", "/local/translation")
    },
    /** Local bridge only: the wand in the prompt box – Gemma 4 rewrites the prompt into a clearer,
        more vivid one in the same language. Answers `{ text }`. */
    async improvePrompt(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/prompt-verbessern", body)
    },
    /** Local bridge only: forgets the latest translations (they live only in the bridge's memory). */
    async clearTranslations(): Promise<unknown> {
      return send("POST", "/local/translation", { verlauf: "leeren" })
    },
    /** Local bridge only: everything a result file records – AI models, the prompt the model
        got, seed, steps, sampler … and its real size – as rows for the detail view. */
    async resultInfo(url: string): Promise<unknown> {
      return send("GET", `/local/info?url=${encodeURIComponent(url)}`)
    },
    /** Local bridge only: open the file manager where a result lies (under Ergebnisse),
        the file selected. */
    async showFile(url: string): Promise<unknown> {
      return send("POST", "/local/show", { url })
    },
    /** Local bridge only: Fashion-Werkstatt – Gemma 4 describes every garment of a picture for
        a tailor (fabric, weight, pattern pieces and which fabric goes where), estimated.
        With `auftrag`, POST /requests/<auftrag>/cancel stops it (it then answers 400 „Abgebrochen.“);
        the folder and the try-on text take it in their body the same way. */
    async fabric(url: string, auftrag?: string): Promise<unknown> {
      return send("POST", "/local/fabric", { url, ...(auftrag ? { auftrag } : {}) })
    },
    /** Local bridge only: Fashion-Werkstatt – ChatGarment turns a photo into a sewing pattern
        (GarmentCode). Queued like a render job; answers `{ id }`, then poll `patternStatus`.
        `freigeben`: the bridge may pause ComfyUI and Ollama if the graphics memory is short. */
    async pattern(
      url: string,
      freigeben: boolean,
      options: {
        masse?: Record<string, number>
        naht?: number
        ablauf?: string
      }
    ): Promise<unknown> {
      return send("POST", "/local/pattern", { url, freigeben, ...options })
    },
    /** Local bridge only: Fashion-Werkstatt – the tailor's folder as one PDF from whatever is
        connected (Fashion-Sheet, fabric profile, pattern, photo). */
    async folder(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/mappe", body)
    },
    /** Local bridge only: Fashion-Werkstatt – its projects (Mappe as PDF and/or files as ZIP
        under Ergebnisse/KI-Schneider-Mappen), newest first. */
    async projects(): Promise<unknown> {
      return send("GET", "/local/projekte")
    },
    /** Local bridge only: on one project – "zeigen" opens the file manager there, "pfad"
        answers its path, "loeschen" moves PDF and ZIP into the trash. */
    async projectAction(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/projekte", body)
    },
    /** Local bridge only: a project from a flow without a tailor's folder (try-on, own flow):
        cover picture plus a ZIP with all its pictures and the clip. */
    async project(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/projekt", body)
    },
    /** Local bridge only: Fashion-Werkstatt – Gemma 4 looks at the person and the garment and
        writes the try-on instruction with concrete names (what is replaced, what stays). */
    async tryOnText(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/anprobe-text", body)
    },
    /** Local bridge only: Fashion-Werkstatt – several pictures of one Sammelordner (e.g. photos of the
        model) as one reference sheet: FLUX.2 Klein takes four pictures at most. Answers `{ url }`. */
    async referenceSheet(urls: string[]): Promise<unknown> {
      return send("POST", "/local/sammelordner", { urls })
    },
    /** Local bridge only: Charakter-Workflow – the finished fields as one sheet, filed as a workflow
        project (ZIP or folder) under Ergebnisse/Workflows/Charakter-Sheet. Answers
        `{ url, projekt, ablage }`. */
    async characterSheet(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/charakter-blatt", body)
    },
    /** Local bridge only: Character Sheet Pro – Gemma (on the processor only) names the details this
        figure really has on its start picture. Answers `{ details: {titel, motiv}[], erkannt }`. */
    async characterDetails(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/charakter-details", body)
    },
    /** Local bridge only: Licht-Studio – the light of a Blender stage on the AI photo of it: the big
        brightness from the render, the fine detail (skin, hair, fabric) from the photo. Answers
        `{ url }`. */
    async transferLight(body: {
      ki: string
      vorlage: string
      /** only the light's broad course – no edges of the render (glasses' glare, necklace) */
      weich?: boolean
      /** without weich the bridge checks whether photo and render lie on each other (fine, weich or
          none); with this never the fine transfer (Kamerapositionen s2/s3, Runde 6) */
      hoechstens_weich?: boolean
    }): Promise<unknown> {
      return send("POST", "/local/licht-uebertragen", body)
    },
    /** Local bridge only: Shooting – the person stays sharp, the room behind blurs like a lens would
        (`staerke`: blur circle as a share of the picture's width). Answers `{ url }`. */
    async depthOfField(body: { bild: string; maske: string; staerke: number }): Promise<unknown> {
      return send("POST", "/local/tiefenschaerfe", body)
    },
    /** Local bridge only: Fashion-Werkstatt – Gemma 4 says for each 3D view which way the person faces
        and how close it is, once before the photo series. Answers `{ notizen }`; stoppable like the
        Steckbrief via `auftrag`. */
    async describeViews(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/ansichten", body)
    },
    /** Local bridge only: Fashion-Werkstatt – a Sammelordner "Beschreiben": Gemma 4 improves the
        words for the picture model, as freely as `naehe` allows (0 free … 1 only the words). Answers
        `{ deutsch, englisch, verbessert }`; stoppable via `auftrag`. */
    async describePicture(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/beschreiben", body)
    },
    /** Local bridge only: Fashion-Werkstatt – Gemma 4 invents a fresh example description for a
        Sammelordner ("rolle"), different from the earlier ones ("vorher"). Answers `{ text }`. */
    async suggestDescription(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/vorschlag", body)
    },
    /** Local bridge only: Vocals – Qwen3-TTS speaks a text (designed voice or cloned from a
        sample). Queued like a render job; answers `{ id }`, then poll `vocalsStatus`. */
    async vocals(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/vocals", body)
    },
    async vocalsStatus(id: string): Promise<unknown> {
      return send("GET", `/local/vocals/${encodeURIComponent(id)}`)
    },
    async cancelVocals(id: string): Promise<unknown> {
      return send("POST", `/local/vocals/${encodeURIComponent(id)}/cancel`, {})
    },
    /** Local bridge only: every recording under Ergebnisse/KI-Vocals, newest first. */
    async vocalsList(): Promise<unknown> {
      return send("GET", "/local/vocals")
    },
    /** Local bridge only: on one recording – "zeigen", "pfad" or "loeschen" (trash). */
    async vocalsAction(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/vocals-aktion", body)
    },
    /** Local bridge only: Audio zu Text – Qwen3-ASR or Whisper writes down a recording. Queued
        like the speaking; answers `{ id }`, then poll `vocalsStatus` like a Vocals job. */
    async transcribe(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/vocals/texte", body)
    },
    /** Local bridge only: every text under Ergebnisse/KI-Vocals/Texte, newest first. */
    async transcriptList(): Promise<unknown> {
      return send("GET", "/local/vocals/texte")
    },
    /** Local bridge only: on one text – "zeigen", "pfad" or "loeschen" (trash). */
    async transcriptAction(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/vocals/texte-aktion", body)
    },
    /** Local bridge only: Musik – ACE-Step 1.5 makes a song, one queued job per version (A, B,
        C …); answers `{ ids, gruppe }`, then poll `musicStatus` for each. */
    async music(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/musik", body)
    },
    /** Songs, analyses and the songwriter share one status: `status`, `schritt`, `ergebnis` … */
    async musicStatus(id: string): Promise<unknown> {
      return send("GET", `/local/musik/${encodeURIComponent(id)}`)
    },
    async cancelMusic(id: string): Promise<unknown> {
      return send("POST", `/local/musik/${encodeURIComponent(id)}/cancel`, {})
    },
    /** Local bridge only: the library under Ergebnisse/KI-Musik – songs, folders, voices. */
    async musicList(): Promise<unknown> {
      return send("GET", "/local/musik")
    },
    /** On one song: zeigen, pfad, loeschen, favorit, titel, ordner, mp3, stimme. */
    async musicAction(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/musik-aktion", body)
    },
    /** Library folders (subfolders of KI-Musik): neu, umbenennen, loeschen. */
    async musicFolder(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/musik-ordner", body)
    },
    async deleteMusicVoice(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/musik-stimme-loeschen", body)
    },
    /** "Song als Vorlage" / "Melodie summen": the model server describes a recording. */
    async musicAnalysis(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/musik/analyse", body)
    },
    /** The songwriter: genre catalog and the Ollama models that write text. */
    async songwriterInfo(): Promise<unknown> {
      return send("GET", "/local/musik/texter")
    },
    /** The songwriter writes (new song, revise, one section); the text grows in the status. */
    async songwriter(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/musik/texter", body)
    },
    /** Musik › Studio: projects, media and the voice models of "Meine Stimme". */
    async musicStudio(): Promise<unknown> {
      return send("GET", "/local/musik/studio")
    },
    /** Projects (neu, laden, speichern, umbenennen, loeschen), media (medium-song, medium-upload,
        medium-loeschen) and "export" – the browser's mix becomes a song in the library. */
    async musicStudioAction(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/musik/studio", body)
    },
    /** Queued studio work: trennen, take (Neue Stimme), training and umwandeln (Meine Stimme). */
    async musicStudioJob(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/musik/studio-auftrag", body)
    },
    async deleteVoiceModel(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/musik/stimmmodell-loeschen", body)
    },
    /** Local bridge only: 3D – "objekt" (TRELLIS.2, image to textured GLB) or "bewegung"
        (SAM 3D Body, video to BVH and an animated figure). Queued like a render job. */
    async threeD(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/3d", body)
    },
    async threeDStatus(id: string): Promise<unknown> {
      return send("GET", `/local/3d/${encodeURIComponent(id)}`)
    },
    async cancelThreeD(id: string): Promise<unknown> {
      return send("POST", `/local/3d/${encodeURIComponent(id)}/cancel`, {})
    },
    /** Local bridge only: the 3D results under Ergebnisse/KI-3D, newest first. */
    async threeDList(art: string): Promise<unknown> {
      return send("GET", `/local/3d?art=${encodeURIComponent(art)}`)
    },
    /** Local bridge only: on one result – "blender" (load it), "zeigen", "loeschen" or "uv"
        (UV aufräumen, queued; answers `{ id }`). */
    async threeDAction(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/3d-aktion", body)
    },
    /** Local bridge only: Text zu 3D – is Blender connected; with a project also its
        chat and scene (each project has its own Blender scene). */
    async blender(projekt?: string): Promise<unknown> {
      return send(
        "GET",
        `/local/blender${projekt ? `?projekt=${encodeURIComponent(projekt)}` : ""}`
      )
    },
    /** Local bridge only: every Text-zu-3D project with its preview, newest first. */
    async scenes(): Promise<unknown> {
      return send("GET", "/local/szenen")
    },
    /** One step in a project: `{ text, modell, projekt, titel }`. */
    async blenderChat(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/blender/chat", body)
    },
    /** "starten" (Blender with the connection, with `projekt` its scene), "abbrechen",
        "addon" (show the file), "oeffnen" (the project's scene in the open Blender), "zeigen". */
    async blenderAction(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/blender-aktion", body)
    },
    /** Local bridge only: a start/end picture fitted to the chosen aspect ratio. */
    async cropPicture(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/zuschneiden", body)
    },
    async startExtend(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/erweitern", body)
    },
    async extendStatus(id: string): Promise<unknown> {
      return send("GET", `/local/erweitern/${encodeURIComponent(id)}`)
    },
    /** Local bridge only: Speichereinstellungen – may Gemma name new results. */
    async storageSettings(): Promise<unknown> {
      return send("GET", "/local/einstellungen")
    },
    /** Local bridge only: the own symbols of the areas and the models' pictures (Speichereinstellungen). */
    async studioSymbols(): Promise<unknown> {
      return send("GET", "/local/symbole")
    },
    async changeStorageSettings(
      body: Record<string, unknown>
    ): Promise<unknown> {
      return send("POST", "/local/einstellungen", body)
    },
    /** Local bridge only: "Ordner wählen …" – the folder dialog on this PC's screen. */
    async chooseStorageFolder(art: string): Promise<unknown> {
      return send("POST", "/local/einstellungen/ordner-waehlen", { art })
    },
    /** Local bridge only: "Auf den Schreibtisch" – the link to an area's folder on the desktop. */
    async setStorageDesktopLink(art: string, on: boolean): Promise<unknown> {
      return send("POST", "/local/einstellungen", {
        schreibtisch: { art, an: on },
      })
    },
    /** Local bridge only: "Meine Stimmen" – saved designed or cloned voices. */
    async voices(): Promise<unknown> {
      return send("GET", "/local/stimmen")
    },
    async changeVoices(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/stimmen", body)
    },
    async patternStatus(id: string): Promise<unknown> {
      return send("GET", `/local/pattern/${encodeURIComponent(id)}`)
    },
    async cancelPattern(id: string): Promise<unknown> {
      return send("POST", `/local/pattern/${encodeURIComponent(id)}/cancel`, {})
    },
    /** Local bridge only: Fashion-Werkstatt – GarmentCode's cloth simulation sews the pattern's
        pieces and drapes them on a body (CPU), Blender renders it (queued). Answers `{ id }`,
        then poll `garment3dStatus`. */
    async garment3d(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/kleidung3d", body)
    },
    /** what this PC lacks for it – `{ fehlt: [] }` when everything is there */
    async garment3dReady(): Promise<unknown> {
      return send("GET", "/local/kleidung3d")
    },
    async garment3dStatus(id: string): Promise<unknown> {
      return send("GET", `/local/kleidung3d/${encodeURIComponent(id)}`)
    },
    async cancelGarment3d(id: string): Promise<unknown> {
      return send(
        "POST",
        `/local/kleidung3d/${encodeURIComponent(id)}/cancel`,
        {}
      )
    },
    /** Local bridge only: on a simulated garment – "blender" (load it) or "zeigen" (folder). */
    async garment3dAction(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/kleidung3d-aktion", body)
    },
    /** Local bridge only: the example rooms of the Raum block (~/ki-studio/werkstatt-raeume). */
    async rooms(): Promise<unknown> {
      return send("GET", "/local/raeume")
    },
    /** Local bridge only: the folders under Ergebnisse/KI-Vergleiche (comparisons, portfolio runs) for Home. */
    async comparisons(): Promise<unknown> {
      return send("GET", "/local/vergleiche")
    },
    /** Local bridge only: the Fashion-Werkstatt's workflows, kept in the KI-Studio (not the browser). */
    async workshopFlows(): Promise<unknown> {
      return send("GET", "/local/werkstatt-ablaeufe")
    },
    /** `basis`: when the copy the window builds on was written; `entfernt`: workflows it deleted –
        the bridge merges when another window wrote since */
    async saveWorkshopFlows(body: {
      daten: unknown
      fenster: string
      basis: number | null
      entfernt: string[]
    }): Promise<unknown> {
      return send("POST", "/local/werkstatt-ablaeufe", body)
    },
    /** a window running a workflow says so every few seconds (`fertig`: it stopped) – another
        window then does not take up its jobs */
    async workshopRunner(body: { fenster: string; fertig?: boolean }): Promise<unknown> {
      return send("POST", "/local/werkstatt-laeufer", body)
    },
    /** Local bridge only: Fashion-Werkstatt „Blender-Modell“ – what a .blend in a folder holds
        (person, clothing, missing textures) and a small preview, `{ pfad, blend? }`. */
    async modelCheck(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/modell-pruefen", body)
    },
    /** a folder dragged in: the browser gives no path – the bridge looks for the .blend by name and size */
    async modelFind(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/modell-suchen", body)
    },
    /** the collection "Blender-Modelle" on the Desktop: `{ ordner, modelle: [{ name, ordner, blend }] }`;
        `{ oeffnen: true }` shows the folder in the file manager */
    async modelLibrary(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/modell-sammlung", body)
    },
    /** the poses for a DAZ figure from the DAZ library: `{ figur: "Genesis 9" }` → `{ posen: [{ gruppe, name, pfad, bild }] }` */
    async dazPoses(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/daz-posen", body)
    },
    /** "Ordner wählen …" – the folder dialog on this PC's screen */
    async modelChooseFolder(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/modell-ordner-waehlen", body)
    },
    /** Blender renders the chosen shots (queued like every GPU job). Answers `{ id }`, then poll `modelStatus`. */
    async modelRender(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/modell", body)
    },
    async modelStatus(id: string): Promise<unknown> {
      return send("GET", `/local/modell/${encodeURIComponent(id)}`)
    },
    async cancelModel(id: string): Promise<unknown> {
      return send("POST", `/local/modell/${encodeURIComponent(id)}/cancel`, {})
    },
    /** Live-Blender (Licht-Studio): one Blender stays open with the figure – start a session, order a
        picture (only the lamps), read its state and newest picture, end it. */
    /** „Blend“ in the Beleuchtung block: the bridge builds the block's scene as a copy (Ergebnisse/Blender-Szenen)
        and opens it in Blender; `sceneCopyState` tells how far it is and whether the window is still open. */
    async sceneCopyOpen(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/szene-kopie", body)
    },
    async sceneCopyState(): Promise<unknown> {
      return send("GET", "/local/szene-kopie")
    },
    /** Shot-Planer „Speed“: the figure once as GLB for three.js (CPU Blender, cached). Answers
        `{ status: "fertig", glb, info }`, `{ status: "laeuft" }` (ask again) or `{ status: "fehler", text }`. */
    async modelGlb(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/modell-glb", body)
    },
    /** Shot-Planer „Blatt fertigstellen“: ein Auftrag in der Warteschlange – je Platz veredeln (und freistellen),
        dann das 16:9-Blatt. `{ shots, figur, titel }` → `{ request_id }`; der Stand roh aus /requests/<id>/status
        (`schritt` beim Rechnen, fertig `url` und `felder: {id, ki, frei}[]`), Abbrechen über /requests/<id>/cancel. */
    async shotSheet(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/shot-blatt", body)
    },
    async shotSheetStatus(id: string): Promise<unknown> {
      return send("GET", `/requests/${encodeURIComponent(id)}/status`)
    },
    async cancelShotSheet(id: string): Promise<unknown> {
      return send("POST", `/requests/${encodeURIComponent(id)}/cancel`, {})
    },
    async liveStart(body: Record<string, unknown>): Promise<unknown> {
      return send("POST", "/local/live", body)
    },
    async liveBild(id: string, body: Record<string, unknown>): Promise<unknown> {
      return send("POST", `/local/live/${encodeURIComponent(id)}/bild`, body)
    },
    async liveStatus(id: string): Promise<unknown> {
      return send("GET", `/local/live/${encodeURIComponent(id)}`)
    },
    async liveEnde(id: string): Promise<unknown> {
      return send("POST", `/local/live/${encodeURIComponent(id)}/ende`, {})
    },
    /** Local bridge only: the editable tool prompts (default and current); with a change
        `{ werkzeug, prompt }` it stores one – an empty prompt goes back to the default. */
    async toolPrompts(change?: Record<string, unknown>): Promise<unknown> {
      return change
        ? send("POST", "/local/tool-prompts", change)
        : send("GET", "/local/tool-prompts")
    },
    /** Local bridge only: own styles of Charakter-Sheet and Fashion (name, prompt, last pictures)
        and the hidden built-in ones; with a change `{ werkzeug, aktion, … }` it saves, deletes,
        hides or brings back – see change_tool_styles in the bridge. */
    async toolStyles(change?: Record<string, unknown>): Promise<unknown> {
      return change
        ? send("POST", "/local/tool-styles", change)
        : send("GET", "/local/tool-styles")
    },
    /** Local bridge only: its waiting list – the running job with its estimated progress
        and the ones waiting behind it. */
    async queue(): Promise<unknown> {
      return send("GET", "/local/queue")
    },
    /** Local bridge only: model files it found and set up by itself, with their state. */
    async autoModels(): Promise<unknown> {
      return send("GET", "/local/models/auto")
    },
    /** Local bridge only: graphics card, RAM and CPU of this PC. */
    async system(): Promise<unknown> {
      return send("GET", "/local/system")
    },
    /** Local bridge only: the lab PC "kiste" – read its status, or start/stop its Studio-ComfyUI. */
    async labor(command?: "start" | "stop"): Promise<unknown> {
      return command
        ? send("POST", `/labor/${command}`, {})
        : send("GET", "/labor/status")
    },
    /** Local bridge only: removes generated files when their project is deleted. */
    /** Local bridge only: an uploaded reference into the trash (and its copy under
        Ergebnisse/KI-Arbeitsmaterial). */
    async deleteUpload(url: string): Promise<unknown> {
      return send("POST", "/local/upload/delete", { url })
    },
    async deleteFiles(urls: string[]): Promise<void> {
      await send("POST", "/files/delete", { urls })
    },
    /** Queued requests only; the platform answers 202 and the status turns "canceled". */
    async cancel(requestId: string): Promise<void> {
      if (!requestId)
        throw new PlatformError(400, { detail: "Missing request id" })
      await send(
        "POST",
        `/requests/${encodeURIComponent(requestId)}/cancel`,
        {}
      )
    },
  }
}

function mapQueued(payload: unknown): QueuedGeneration {
  const data = asRecord(payload)
  const requestId = stringField(data, "request_id")
  if (!requestId)
    throw new PlatformError(502, {
      detail: "Die Antwort enthielt keine Auftragsnummer (request_id)",
    })
  return {
    status: stringField(data, "status") ?? "queued",
    requestId,
    statusUrl: stringField(data, "status_url") ?? "",
    cancelUrl: stringField(data, "cancel_url") ?? "",
  }
}

function mapStatus(payload: unknown): GenerationStatus {
  const data = asRecord(payload)
  const requestId = stringField(data, "request_id") ?? ""
  const images = Array.isArray(data.images)
    ? data.images.flatMap((item) => {
        const url = asRecord(item).url
        return typeof url === "string" ? [{ url }] : []
      })
    : undefined
  const videoUrl = asRecord(data.video).url
  const codeUrl = asRecord(data.code).url

  return {
    status: stringField(data, "status") ?? "unknown",
    requestId,
    ...(images?.length ? { images } : {}),
    ...(typeof videoUrl === "string" ? { video: { url: videoUrl } } : {}),
    ...(typeof codeUrl === "string" ? { code: { url: codeUrl } } : {}),
    ...(data.error !== undefined ? { error: data.error } : {}),
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function stringField(
  value: Record<string, unknown>,
  key: string
): string | undefined {
  const field = value[key]
  return typeof field === "string" ? field : undefined
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

function messageFromBody(status: number, body: unknown): string {
  const detail = asRecord(body).detail
  if (typeof detail === "string" && detail) return detail
  return `Die Anfrage an die Brücke ist gescheitert (${status})`
}
