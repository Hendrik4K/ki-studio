import * as fs from "node:fs/promises"
import { constants } from "node:fs"
import { createInterface } from "node:readline"
import path from "node:path"
import { homedir } from "node:os"
import type { KonsoleChat } from "../studio/claude-konsole-contract"

export const sessionId = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)
const record = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {}
const title = (text: string) =>
  text
    .replace(/sk-ant-[\w-]+/g, "[Schlüssel entfernt]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100)

const metadataCache = new Map<string, { signature: string; chat: KonsoleChat }>()

// Only this directory is indexed. Never return a transcript to the browser.
export async function studioChats(): Promise<KonsoleChat[]> {
  const dir = path.join(homedir(), ".claude/projects/-home-hendrik-ki-studio")
  const items = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
  const chats: KonsoleChat[] = []
  for (const item of items) {
    const id = item.name.replace(/\.jsonl$/, "")
    if (!item.isFile() || !item.name.endsWith(".jsonl") || !sessionId(id))
      continue
    const file = path.join(dir, item.name)
    const stat = await fs.stat(file)
    const signature = `${stat.size}:${stat.mtimeMs}`
    const cached = metadataCache.get(id)
    if (cached?.signature === signature) { chats.push(cached.chat); continue }
    let first = "", custom = ""
    const handle = await fs.open(
      file,
      constants.O_RDONLY | constants.O_NOFOLLOW
    )
    const input = handle.createReadStream({ encoding: "utf8" })
    const lines = createInterface({ input, crlfDelay: Infinity })
    try {
      for await (const line of lines) {
        try {
          const row = record(JSON.parse(line))
          if (
            row.type === "custom-title" &&
            typeof row.customTitle === "string"
          )
            custom = title(row.customTitle)
          if (!first && row.type === "user" && row.isMeta !== true) {
            const content = record(row.message).content
            if (typeof content === "string") first = title(content)
            else if (Array.isArray(content))
              first = title(
                content
                  .map((v) => record(v).text)
                  .filter((v) => typeof v === "string")
                  .join(" ")
              )
          }
        } catch {
          /* Ignore incomplete lines while Desktop is writing. */
        }
      }
    } finally {
      lines.close()
      input.destroy()
      await handle.close()
    }
    const chat: KonsoleChat = {
      id,
      titel: custom || first || "Unbenannter KI-Studio-Chat",
      datum: stat.mtime.toISOString(),
      ordner: "/home/hendrik/ki-studio",
      kosten_usd: 0,
      quelle: "studio",
    }
    metadataCache.set(id, { signature, chat })
    if (metadataCache.size > 100) metadataCache.delete(metadataCache.keys().next().value!)
    chats.push(chat)
  }
  return chats.sort((a, b) => b.datum.localeCompare(a.datum)).slice(0, 100)
}

export async function konsoleChats(file: string): Promise<KonsoleChat[]> {
  try {
    const handle = await fs.open(
      file,
      constants.O_RDONLY | constants.O_NOFOLLOW
    )
    try {
      const rows: unknown = JSON.parse(await handle.readFile("utf8"))
      if (!Array.isArray(rows)) throw new Error("Invalid chat index")
      return rows
        .map((raw) => {
          const row = record(raw)
          if (
            !sessionId(row.id) ||
            typeof row.ordner !== "string" ||
            typeof row.datum !== "string" ||
            typeof row.titel !== "string" ||
            typeof row.kosten_usd !== "number" ||
            !Number.isFinite(row.kosten_usd) ||
            row.kosten_usd < 0
          )
            throw new Error("Invalid chat index")
          return {
            id: row.id,
            ordner: row.ordner,
            datum: row.datum,
            titel: title(row.titel),
            kosten_usd: row.kosten_usd,
            quelle: "konsole" as const,
            kopie: row.kopie === true,
          }
        })
        .sort((a, b) => b.datum.localeCompare(a.datum))
    } finally {
      await handle.close()
    }
  } catch (error) {
    if (record(error).code === "ENOENT") return []
    throw new Error(
      "Die gespeicherten Konsolen-Chats konnten nicht gelesen werden."
    )
  }
}
