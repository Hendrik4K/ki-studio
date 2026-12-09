"use client"

import { useCallback, useEffect, useState } from "react"
import { Loader2, Play, Square } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  controlLabor,
  loadLaborStatus,
  loadLocalSystem,
} from "@/generation/actions"
import { nominalGb, shortName } from "@/lib/studio/use-system"
import { cn } from "@/lib/utils"

import type { Machine } from "./sidebar"

/**
 * MachineStats — the compact status line on top of every workspace: graphics
 * card, VRAM, RAM and CPU of the machine the workspace runs on, its result
 * count, and for the lab PC "kiste" the state of its Studio-ComfyUI with
 * start/stop. Values come from the local bridge every few seconds.
 */

type Job = {
  modell: string
  phase?: string
  fortschritt?: number
}

type Stats = {
  gpu?: [number, number, number]
  ram?: [number, number]
  cpu?: [number, number]
  /** graphics card as the system names it, e.g. "Radeon RX 7800 XT" */
  card?: string
  /** lab PC only */
  state?: string
  job?: Job | null
}

const POLL_MS = 3000
// Until the bridge has answered; the bridge then reports the real name.
const CARD: Record<Machine, string> = {
  local: "Grafikkarte",
  labor: "Radeon Pro W7900",
  vivix: "Vivix-Cloud",
}
const STATES: Record<string, { label: string; tone: string }> = {
  getrennt: {
    label: "nicht erreichbar",
    tone: "bg-white/10 text-muted-foreground",
  },
  aus: { label: "aus", tone: "bg-white/10 text-muted-foreground" },
  bereit: { label: "bereit", tone: "bg-emerald-500/20 text-emerald-300" },
  laedt: { label: "lädt Modell", tone: "bg-amber-500/20 text-amber-300" },
  rechnet: { label: "rechnet", tone: "bg-emerald-500/20 text-emerald-300" },
}

function numbers(value: unknown): number[] | undefined {
  return Array.isArray(value) && value.every((v) => typeof v === "number")
    ? (value as number[])
    : undefined
}

function parse(machine: Machine, value: unknown): Stats {
  const data = (value && typeof value === "object" ? value : {}) as Record<
    string,
    unknown
  >
  const stats: Stats = {
    gpu: numbers(data.gpu) as Stats["gpu"],
    ram: numbers(data.ram) as Stats["ram"],
    cpu: numbers(data.cpu) as Stats["cpu"],
  }
  // The measured CPU usage (as in the gauges) instead of the load average.
  const prozessor = data.prozessor as { auslastung?: unknown } | undefined
  if (prozessor && typeof prozessor.auslastung === "number")
    stats.cpu = [prozessor.auslastung, 100]
  const grafik = data.grafik as { name?: unknown } | undefined
  if (grafik && typeof grafik.name === "string")
    stats.card = shortName(grafik.name)
  if (machine === "labor") {
    // Without its watcher, status.json on kiste stays stale: then the Studio-ComfyUI counts as off.
    stats.state =
      data.verbunden !== true
        ? "getrennt"
        : data.aktuell === true && typeof data.zustand === "string"
          ? data.zustand
          : "aus"
    const job = data.auftrag
    stats.job =
      job && typeof job === "object" && typeof (job as Job).modell === "string"
        ? (job as Job)
        : null
  }
  return stats
}

function Stat({
  label,
  value,
  fill,
}: {
  label: string
  value: string
  fill: number
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="h-1 w-12 overflow-hidden rounded-full bg-white/10">
        <span
          className="block h-full rounded-full bg-white/60 transition-[width] duration-500"
          style={{ width: `${Math.min(100, Math.max(0, fill))}%` }}
        />
      </span>
      <span className="text-foreground tabular-nums">{value}</span>
    </div>
  )
}

function gb(bytes: number): string {
  return (bytes / 2 ** 30).toFixed(0)
}

export function MachineStats({
  machine,
  title,
  count,
}: {
  machine: Machine
  title: string
  count: number
}) {
  const [stats, setStats] = useState<Stats | null>(null)
  const [pending, setPending] = useState<"start" | "stop" | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setStats(
        parse(
          machine,
          await (machine === "labor" ? loadLaborStatus() : loadLocalSystem())
        )
      )
    } catch {
      setStats(machine === "labor" ? { state: "getrennt" } : {})
    }
  }, [machine])

  useEffect(() => {
    const first = window.setTimeout(() => void refresh(), 0)
    const timer = window.setInterval(() => void refresh(), POLL_MS)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [refresh])

  const control = async (command: "start" | "stop") => {
    setPending(command)
    setMessage(null)
    try {
      const result = (await controlLabor(command)) as {
        ok?: boolean
        antwort?: string
      }
      if (!result.ok)
        setMessage(
          result.antwort || "Der Labor-PC hat den Befehl nicht ausgeführt."
        )
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setPending(null)
      void refresh()
    }
  }

  const state = stats?.state
  const busy = state === "laedt" || state === "rechnet"
  const badge = pending
    ? {
        label: pending === "start" ? "startet …" : "stoppt …",
        tone: STATES.laedt!.tone,
      }
    : state
      ? STATES[state]
      : undefined
  const job = busy ? stats?.job : null

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-foreground">{title}</span>
          <span className="text-muted-foreground">
            {stats?.card ?? CARD[machine]}
          </span>
          {badge ? (
            <span
              className={cn("rounded-full px-2 py-0.5 font-medium", badge.tone)}
            >
              {badge.label}
              {job && job.phase !== "laden"
                ? ` · ${job.fortschritt ?? 0} %`
                : ""}
            </span>
          ) : null}
        </div>
        {stats?.gpu ? (
          <>
            <Stat label="GPU" value={`${stats.gpu[0]} %`} fill={stats.gpu[0]} />
            <Stat
              label="VRAM"
              value={`${gb(stats.gpu[1])}/${nominalGb(stats.gpu[2])} GB`}
              fill={(100 * stats.gpu[1]) / stats.gpu[2]}
            />
          </>
        ) : null}
        {stats?.ram ? (
          <Stat
            label="RAM"
            value={`${gb(stats.ram[0])}/${nominalGb(stats.ram[1])} GB`}
            fill={(100 * stats.ram[0]) / stats.ram[1]}
          />
        ) : null}
        {stats?.cpu ? (
          <Stat
            label="CPU"
            value={`${Math.round((100 * stats.cpu[0]) / stats.cpu[1])} %`}
            fill={(100 * stats.cpu[0]) / stats.cpu[1]}
          />
        ) : null}
        <span className="text-muted-foreground tabular-nums">
          {count} {count === 1 ? "Ergebnis" : "Ergebnisse"}
        </span>
        {machine === "labor" && state ? (
          <Button
            variant="ghost"
            size="xs"
            className="ml-auto"
            disabled={pending !== null}
            onClick={() => {
              if (state === "aus" || state === "getrennt") {
                void control("start")
                return
              }
              if (
                job &&
                !window.confirm(
                  "Auf kiste läuft gerade ein Auftrag. Trotzdem stoppen? Der Auftrag geht dabei verloren."
                )
              )
                return
              void control("stop")
            }}
          >
            {pending ? (
              <Loader2 className="animate-spin" />
            ) : state === "aus" || state === "getrennt" ? (
              <Play />
            ) : (
              <Square />
            )}
            {state === "aus" || state === "getrennt" ? "Starten" : "Stoppen"}
          </Button>
        ) : null}
      </div>
      {message ? (
        <p className="px-1 text-xs text-q-state-error-fg" role="alert">
          {message}
        </p>
      ) : null}
    </div>
  )
}
