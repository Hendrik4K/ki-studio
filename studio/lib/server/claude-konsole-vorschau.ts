import { randomBytes } from "node:crypto"
import { createReadStream } from "node:fs"
import * as fs from "node:fs/promises"
import { createServer, type Server } from "node:http"
import path from "node:path"

/**
 * Website-Vorschau der Claude-Konsole (übernommen aus der Code-Werkstatt):
 * ein kleiner Dateiserver nur auf 127.0.0.1 mit zufälligem Port. Er antwortet nur unter einem
 * geheimen Namen je Projektordner (127.0.0.1:<port>/<geheim>/…), liefert nur Web-Dateien aus
 * diesem Ordner und lässt die Seiten abgeschottet laufen (CSP sandbox, eigene undurchsichtige
 * Herkunft): Sie kommen weder an das Studio noch an seine API.
 */

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".cjs": "text/javascript; charset=utf-8",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
  ".xml": "application/xml", ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8",
  ".map": "application/json", ".csv": "text/csv; charset=utf-8", ".vtt": "text/vtt",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".avif": "image/avif", ".ico": "image/x-icon", ".bmp": "image/bmp",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf", ".eot": "application/vnd.ms-fontobject",
  ".mp4": "video/mp4", ".webm": "video/webm", ".ogv": "video/ogg", ".ogg": "audio/ogg", ".mp3": "audio/mpeg",
  ".wav": "audio/wav", ".m4a": "audio/mp4", ".pdf": "application/pdf",
  // Quelltexte, die ein Browser nicht direkt kann: nur als Text zeigen, nie ausführen
  ".scss": "text/plain; charset=utf-8", ".sass": "text/plain; charset=utf-8", ".less": "text/plain; charset=utf-8",
  ".jsx": "text/plain; charset=utf-8", ".ts": "text/plain; charset=utf-8", ".tsx": "text/plain; charset=utf-8",
  ".vue": "text/plain; charset=utf-8", ".svelte": "text/plain; charset=utf-8", ".php": "text/plain; charset=utf-8",
}
const MAX_BYTES = 50 * 1024 * 1024
const SANDBOX = "sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads"
const GEHEIM = /^[0-9a-f]{32}$/
// Private Dateien und Ordner des KI-Studios bleiben auch in der Vorschau unsichtbar.
const PRIVAT = /^(studio-daten.*|labor.*|kiste|sicherungen|node_modules|ComfyUI.*|.*schluessel.*|.*api-key.*|.*passw.*)$/i

type Vorschau = { server: Server; port: number; ziele: Map<string, string>; geheim: Map<string, string> }
// Ein Server je Node-Prozess, auch über Hot-Reload hinweg (Dev-Server).
const speicher = globalThis as typeof globalThis & { __claudeKonsoleVorschau?: Promise<Vorschau> }

function antwort(res: import("node:http").ServerResponse, status: number, text: string) {
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": SANDBOX,
  })
  res.end(text)
}

async function liefern(vorschau: Vorschau, req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) {
  // Nur Anfragen, die wirklich an diesen PC gerichtet sind (kein DNS-Rebinding).
  const host = (req.headers.host ?? "").toLowerCase()
  if (host !== `127.0.0.1:${vorschau.port}` && host !== `localhost:${vorschau.port}`) return antwort(res, 403, "Nur lokal erreichbar")
  if (req.method !== "GET" && req.method !== "HEAD") return antwort(res, 405, "Nur Lesen erlaubt")
  let teile: string[]
  try {
    teile = decodeURIComponent(new URL(req.url ?? "/", "http://127.0.0.1").pathname).split("/").filter(Boolean)
  } catch {
    return antwort(res, 400, "Ungültige Adresse")
  }
  const root = GEHEIM.test(teile[0] ?? "") ? vorschau.ziele.get(teile[0]) : undefined
  if (!root) return antwort(res, 404, "Keine Vorschau unter dieser Adresse")
  const rel = teile.slice(1)
  // Keine versteckten Dateien oder Ordner (.env, .git …), kein „..“.
  if (rel.some(teil => teil.startsWith(".") || teil.includes("\0") || teil.includes("\\") || PRIVAT.test(teil))) return antwort(res, 404, "Nicht gefunden")
  let ziel = path.join(root, ...rel)
  try {
    let stat = await fs.stat(ziel)
    if (stat.isDirectory()) {
      ziel = path.join(ziel, "index.html")
      stat = await fs.stat(ziel)
    }
    const echt = await fs.realpath(ziel)
    // Symbolische Verknüpfungen aus dem Ordner hinaus werden nicht ausgeliefert.
    if (echt !== root && !echt.startsWith(root + path.sep)) return antwort(res, 404, "Nicht gefunden")
    const typ = MIME[path.extname(echt).toLowerCase()]
    if (!stat.isFile() || !typ || stat.size > MAX_BYTES) return antwort(res, 404, "Nicht gefunden")
    res.writeHead(200, {
      "Content-Type": typ,
      "Content-Length": stat.size,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      // Eigene undurchsichtige Herkunft; einbetten nur in lokale Studio-Seiten.
      "Content-Security-Policy": `${SANDBOX}; frame-ancestors http://127.0.0.1:* http://localhost:*`,
      "Cross-Origin-Resource-Policy": "cross-origin",
    })
    if (req.method === "HEAD") return res.end()
    createReadStream(echt).on("error", () => res.destroy()).pipe(res)
  } catch {
    antwort(res, 404, "Nicht gefunden")
  }
}

function starten(): Promise<Vorschau> {
  return new Promise((resolve, reject) => {
    const vorschau = { port: 0, ziele: new Map(), geheim: new Map() } as unknown as Vorschau
    const server = createServer((req, res) => void liefern(vorschau, req, res).catch(() => antwort(res, 500, "Fehler")))
    server.on("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const adresse = server.address()
      if (!adresse || typeof adresse === "string") return reject(new Error("Vorschau ohne Port"))
      vorschau.server = server
      vorschau.port = adresse.port
      server.unref()
      resolve(vorschau)
    })
  })
}

async function htmlSeiten(root: string) {
  const seiten: string[] = []
  const besuchen = async (dir: string, tiefe: number) => {
    if (tiefe < 0 || seiten.length >= 200) return
    const eintraege = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const eintrag of eintraege.sort((a, b) => a.name.localeCompare(b.name))) {
      if (seiten.length >= 200 || eintrag.name.startsWith(".") || /^(node_modules|sicherungen|__pycache__)$/i.test(eintrag.name)) continue
      const voll = path.join(dir, eintrag.name)
      if (eintrag.isDirectory()) await besuchen(voll, tiefe - 1)
      else if (eintrag.isFile() && /\.html?$/i.test(eintrag.name)) seiten.push(path.relative(root, voll).split(path.sep).join("/"))
    }
  }
  await besuchen(root, 4)
  // index.html zuerst, dann flache Pfade vor tiefen.
  return seiten.sort((a, b) => Number(b === "index.html") - Number(a === "index.html") || a.split("/").length - b.split("/").length || a.localeCompare(b))
}

/** Liefert die Vorschau-Adresse für einen (bereits geprüften) Projektordner und seine HTML-Seiten. */
export async function vorschauFuer(ordner: string) {
  const root = await fs.realpath(ordner)
  speicher.__claudeKonsoleVorschau ??= starten().catch((error: unknown) => {
    speicher.__claudeKonsoleVorschau = undefined
    throw error
  })
  const vorschau = await speicher.__claudeKonsoleVorschau
  let geheim = vorschau.geheim.get(root)
  if (!geheim) {
    geheim = randomBytes(16).toString("hex")
    vorschau.geheim.set(root, geheim)
    vorschau.ziele.set(geheim, root)
  }
  return { url: `http://127.0.0.1:${vorschau.port}/${geheim}/`, seiten: await htmlSeiten(root) }
}
