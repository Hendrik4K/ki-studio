"use client"

import { useSyncExternalStore } from "react"

/** Why a component runs slower than it could: too hot, or at its power limit. */
export interface Throttle {
  /** Too hot: which sensor, its temperature and limit, and by how many °C past it (≤ 0 = right at it). */
  thermal: {
    sensor: string
    over: number | null
    temp: number | null
    max: number | null
  } | null
  power: boolean
}

export interface GpuValues extends Throttle {
  /** e.g. "AMD Radeon RX 7800 XT" */
  name: string
  load: number
  vram: [used: number, total: number]
  temp: number | null
  temps: Record<string, number>
  /** 0 = cool … 1 = at the temperature limit */
  heat: number
  /** 0 = over 10 °C below the throttling temperature … 1 = there */
  near: number
  watt: number | null
  wattMax: number | null
  /** e.g. "GDDR6", from the driver's boot message */
  vramType: string | null
  vramTemp: number | null
}

export interface CpuValues extends Throttle {
  name: string
  load: number
  ram: [used: number, total: number]
  temp: number | null
  limit: number | null
  heat: number
  near: number
  watt: number | null
  /** "DDR5" / "DDR4", from the sensors on the memory modules */
  ramType: string | null
  /** warmest memory module */
  ramTemp: number | null
  /** average and highest clock in MHz */
  clock: [avg: number, max: number] | null
}

export interface SystemValues {
  gpu: GpuValues | null
  cpu: CpuValues | null
  /** ComfyUI answers (images, videos, 3D); null = the bridge didn't say */
  comfy: boolean | null
}

const POLL_MS = 1000
const IDLE_POLL_MS = 5000

let current: SystemValues | null = null
let timer: number | undefined
let timerMs = 0
let inFlight = false
const listeners = new Set<() => void>()
let liveListeners = 0

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

function pair(value: unknown): [number, number] {
  return Array.isArray(value) && value.length === 2
    ? [num(value[0]) ?? 0, num(value[1]) ?? 0]
    : [0, 0]
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function throttle(data: Record<string, unknown>): Throttle {
  const thermal = record(data.thermisch)
  return {
    thermal: thermal
      ? {
          sensor: typeof thermal.sensor === "string" ? thermal.sensor : "",
          over: num(thermal.zuviel),
          temp: num(thermal.temp),
          max: num(thermal.max),
        }
      : null,
    power: data.leistung === true,
  }
}

/** The bridge answers in German (see ~/ki-studio/comfy-bruecke.py, SystemSampler). */
export function parseSystem(value: unknown): SystemValues {
  const data = record(value) ?? {}
  const g = record(data.grafik)
  const c = record(data.prozessor)
  const temps: Record<string, number> = {}
  for (const [key, temp] of Object.entries(record(g?.temps) ?? {})) {
    const value = num(temp)
    if (value != null) temps[key] = value
  }
  return {
    gpu: g
      ? {
          name: typeof g.name === "string" ? g.name : "Grafikkarte",
          load: num(g.auslastung) ?? 0,
          vram: pair(g.vram),
          temp: num(g.temp),
          temps,
          heat: num(g.hitze) ?? 0,
          near: num(g.naehe) ?? 0,
          watt: num(g.watt),
          wattMax: num(g.watt_max),
          vramType: typeof g.vram_typ === "string" ? g.vram_typ : null,
          vramTemp: num(g.vram_temp),
          ...throttle(g),
        }
      : null,
    cpu: c
      ? {
          name: typeof c.name === "string" ? c.name : "Prozessor",
          load: num(c.auslastung) ?? 0,
          ram: pair(c.ram),
          temp: num(c.temp),
          limit: num(c.grenze),
          heat: num(c.hitze) ?? 0,
          near: num(c.naehe) ?? 0,
          watt: num(c.watt),
          ramType: typeof c.ram_typ === "string" ? c.ram_typ : null,
          ramTemp: num(c.ram_temp),
          clock: Array.isArray(c.takt) ? pair(c.takt) : null,
          ...throttle(c),
        }
      : null,
    comfy: typeof data.comfy === "boolean" ? data.comfy : null,
  }
}

async function poll() {
  if (inFlight || document.visibilityState === "hidden") return
  inFlight = true
  try {
    const response = await fetch("/api/system", { cache: "no-store" })
    current = response.ok ? parseSystem(await response.json()) : null
  } catch {
    current = null
  } finally {
    inFlight = false
  }
  for (const listener of listeners) listener()
}

/** One shared timer: every second while gauges are shown; otherwise every few seconds, for the
    connection shown at the foot of the sidebar (bridge and ComfyUI up?). */
function retime() {
  const ms = liveListeners > 0 ? POLL_MS : listeners.size > 0 ? IDLE_POLL_MS : 0
  if (ms !== timerMs) {
    window.clearInterval(timer)
    timer = ms ? window.setInterval(() => void poll(), ms) : undefined
    if (ms) void poll() // gauges unfolded: fresh values right away
    timerMs = ms
  }
  if (listeners.size > 0 && current === null && !inFlight) void poll()
}

function subscriber(live: boolean) {
  return (listener: () => void) => {
    listeners.add(listener)
    if (live) liveListeners += 1
    retime()
    return () => {
      listeners.delete(listener)
      if (live) liveListeners -= 1
      retime()
    }
  }
}

const subscribeLive = subscriber(true)
const subscribeIdle = subscriber(false)

/** Values of this PC (one shared request, paused while the tab is hidden). `live`: once
    per second, for the gauges; otherwise read once – enough for the card's name and
    memory. null until the first answer or while the bridge is unreachable. */
export function useSystem(live = false): SystemValues | null {
  return useSyncExternalStore(
    live ? subscribeLive : subscribeIdle,
    () => current,
    () => null
  )
}

/** "AMD Radeon RX 7800 XT" → "RX 7800 XT", "NVIDIA GeForce RTX 4090" → "RTX 4090" */
export function shortName(name: string): string {
  return name.replace(/^(AMD Radeon|NVIDIA GeForce|AMD|NVIDIA|Intel)\s+/i, "")
}

/** Memory size as sold, in GB: Linux reports 61.9 GiB of 64 GB RAM and 15.98 GiB
    of a 16 GB card (the rest is reserved), so round up to the next 4 GB. */
export function nominalGb(bytes: number): number {
  return Math.ceil(bytes / 2 ** 30 / 4) * 4
}

/** Graphics memory as sold: 17.16e9 bytes → "16 GB". */
export function vramLabel(bytes: number): string {
  return `${nominalGb(bytes)} GB`
}
