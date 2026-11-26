"use server"

import { cookies } from "next/headers"

import {
  PLATFORM_KEY_COOKIE,
  decodeCredentials,
  toAuthorizationHeader,
} from "./credentials"

/**
 * Modelltraining (eigene Charaktere als LoRA für FLUX.2 Klein): die Seite spricht über diese Server-Aktionen mit der
 * Brücke (/local/modelltraining…, siehe ~/ki-studio/modelltraining/bruecke_training.py). Eigene Datei statt
 * actions.ts/platform.ts, an denen gerade viele gleichzeitig arbeiten.
 */

const ID = /^[a-z0-9-]{4,60}$/

async function bridge(
  method: "GET" | "POST",
  path: string,
  body?: Record<string, unknown>
): Promise<unknown> {
  const baseUrl = process.env.HF_API_BASE_URL
  if (!baseUrl) throw new Error("HF_API_BASE_URL fehlt auf dem Server")
  const jar = await cookies()
  const stored = decodeCredentials(jar.get(PLATFORM_KEY_COOKIE)?.value)
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}${path}`, {
    method,
    cache: "no-store",
    headers: {
      Authorization: toAuthorizationHeader(stored?.apiKey ?? "lokal"),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  let payload: unknown = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  if (!response.ok) {
    const detail =
      payload && typeof payload === "object"
        ? ((payload as { detail?: unknown; error?: unknown }).detail ??
          (payload as { error?: unknown }).error)
        : null
    throw new Error(
      typeof detail === "string" && detail
        ? detail
        : response.status === 404
          ? "Die Brücke kennt das Modelltraining noch nicht – sie muss einmal neu gestartet werden."
          : `Die Brücke antwortet nicht (${response.status}).`
    )
  }
  return payload
}

export async function loadTrainings(): Promise<unknown> {
  return bridge("GET", "/local/modelltraining")
}

export async function loadTraining(id: unknown): Promise<unknown> {
  if (typeof id !== "string" || !ID.test(id))
    throw new Error("Unbekanntes Training")
  return bridge("GET", `/local/modelltraining/${id}`)
}

/** Fertige Charaktere für „Bild erzeugen“ und die Fashion-Werkstatt. */
export async function loadCharacters(): Promise<unknown> {
  return bridge("GET", "/local/modelltraining/charaktere")
}

const ACTIONS = new Set([
  "neu",
  "fotos",
  "foto-weg",
  "text",
  "beschriften",
  "start",
  "stopp",
  "waehlen",
  "umbenennen",
  "loeschen",
  "vorlage",
  "bewerten",
  "einstellungen",
])

export async function trainingAction(data: unknown): Promise<unknown> {
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Error("Ungültige Anfrage")
  const body = data as Record<string, unknown>
  if (typeof body.aktion !== "string" || !ACTIONS.has(body.aktion))
    throw new Error("Unbekannte Aktion")
  if (
    body.aktion !== "neu" &&
    (typeof body.id !== "string" || !ID.test(body.id))
  )
    throw new Error("Unbekanntes Training")
  return bridge("POST", "/local/modelltraining", body)
}
