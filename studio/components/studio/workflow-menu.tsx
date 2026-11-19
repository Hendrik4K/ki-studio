"use client"

import { useEffect, useRef, useState } from "react"
import {
  Cpu,
  Download,
  FolderOpen,
  Loader2,
  Settings,
  Workflow as WorkflowIcon,
  X,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import type { ModelEntry } from "@/generation/catalog"
import { cn } from "@/lib/utils"

import { PromptBox } from "./prompt-box"
import { SettingsList } from "./settings-dialog"

/** What the bridge answers for a workflow preview. */
export interface WorkflowPreview {
  titel: string
  /** AI models the workflow loads, main model first. */
  modelle: string[]
  /** The workflow itself (ComfyUI API format), for downloading. */
  workflow: Record<string, unknown> | null
}

export interface WorkflowControls {
  /** Build the current workflow (no generation) and tell what it loads. */
  load: () => Promise<WorkflowPreview>
  /** Open the ComfyUI window that shows the workflow, live while it runs. */
  show: () => void
  /** Store the workflow under Ergebnisse/KI-Workflows; `reveal` opens its folder.
      Resolves to the file's path. */
  save: (reveal: boolean) => Promise<string>
}

/** Left alone (pointer and focus elsewhere), the panel folds itself away after this. */
const AUTO_CLOSE_MS = 10_000
const RING = 2 * Math.PI * 14.5

/** The panel's X with a dark red ring that fills from 12 o'clock once round while the
    panel counts down to folding itself; back in the panel, the ring runs back smoothly. */
function CloseButton({
  counting,
  onClose,
}: {
  counting: boolean
  onClose: () => void
}) {
  // start empty for one frame, so the fill animates from 12 o'clock instead of appearing full
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setArmed(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  const filling = counting && armed
  return (
    <button
      type="button"
      aria-label="Einklappen"
      onClick={onClose}
      className="relative flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-white/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <svg
        viewBox="0 0 32 32"
        className="pointer-events-none absolute inset-0 -rotate-90"
        aria-hidden
      >
        <circle
          cx="16"
          cy="16"
          r="14.5"
          fill="none"
          stroke="rgb(255 255 255 / 0.08)"
          strokeWidth="1.5"
        />
        <circle
          cx="16"
          cy="16"
          r="14.5"
          fill="none"
          stroke="rgb(185 28 28)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={RING}
          strokeDashoffset={filling ? 0 : RING}
          className="motion-reduce:transition-none"
          style={{
            transition: filling
              ? `stroke-dashoffset ${AUTO_CLOSE_MS}ms linear`
              : "stroke-dashoffset 450ms ease-out",
          }}
        />
      </svg>
      <X className="size-4" />
    </button>
  )
}

/** The dock's workflow button: opens and closes the panel above the prompt. */
export function WorkflowButton({
  open,
  onToggle,
}: {
  open: boolean
  onToggle: () => void
}) {
  return (
    <PromptBox.Pill
      iconOnly
      aria-label="Workflow und Einstellungen"
      aria-expanded={open}
      className={cn(open && "bg-white/15 text-foreground")}
      // a classic gear: it opens the settings (the workflow is shown inside)
      start={<Settings />}
      onClick={onToggle}
    />
  )
}

/**
 * WorkflowPanel — opens on top of the prompt (no extra window): on the left
 * the AI models the current choice loads, "Aktuellen Workflow anzeigen" (ComfyUI
 * with this very workflow, live while generating), download and "Im Ordner
 * zeigen"; on the right every setting of the model as tiles, two per row, each
 * with a tick for "sits in the dock".
 */
export function WorkflowPanel({
  model,
  values,
  onChange,
  workflow,
  onClose,
}: {
  model: ModelEntry
  values: Record<string, unknown>
  onChange: (key: string, value: unknown) => void
  workflow: WorkflowControls
  onClose: () => void
}) {
  const [preview, setPreview] = useState<WorkflowPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<"load" | "download" | "folder" | null>(
    "load"
  )
  const [saved, setSaved] = useState<string | null>(null)
  const viaOllama = model.surface === "code"
  const { load } = workflow

  // Folds itself after 10 s without the pointer or the keyboard in it.
  const [pointerInside, setPointerInside] = useState(false)
  const [focusInside, setFocusInside] = useState(false)
  const idle = !pointerInside && !focusInside
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])
  useEffect(() => {
    if (!idle) return
    const timer = window.setTimeout(() => closeRef.current(), AUTO_CLOSE_MS)
    return () => window.clearTimeout(timer)
  }, [idle])

  // what the current model loads – again whenever another model is picked
  useEffect(() => {
    if (viaOllama) return
    let live = true
    load()
      .then((next) => {
        if (!live) return
        setPreview(next)
        setError(null)
      })
      .catch((caught: unknown) => {
        if (!live) return
        setPreview(null)
        setError(caught instanceof Error ? caught.message : String(caught))
      })
      .finally(() => live && setBusy(null))
    return () => {
      live = false
    }
    // only the model decides which AI models load; settings don't
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.id, viaOllama])

  const download = async () => {
    setBusy("download")
    try {
      // fresh, so the file has exactly the settings shown right now
      const current = await load()
      const blob = new Blob([JSON.stringify(current.workflow, null, 1)], {
        type: "application/json",
      })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement("a")
      anchor.href = url
      anchor.download = `${current.titel || "Workflow"}.json`
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  const showInFolder = async () => {
    setBusy("folder")
    try {
      await load()
      setSaved(await workflow.save(true))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div
      className="flex flex-col gap-3"
      onPointerEnter={() => setPointerInside(true)}
      onPointerLeave={() => setPointerInside(false)}
      onFocus={() => setFocusInside(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setFocusInside(false)
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-q-body-sm-medium text-foreground">
          Workflow & Einstellungen
          <span className="font-normal text-muted-foreground">
            {" "}
            · {model.label}
          </span>
        </span>
        <CloseButton counting={idle} onClose={onClose} />
      </div>
      <div className="grid grid-cols-[minmax(200px,240px)_1fr] gap-4">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1 text-xs">
            <span className="text-q-caption-sm-medium text-q-text-secondary">
              KI-Modell
            </span>
            {viaOllama ? (
              <span className="text-muted-foreground">
                {model.label} – läuft über Ollama, ohne ComfyUI-Workflow
              </span>
            ) : busy === "load" && !preview ? (
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" /> wird ermittelt …
              </span>
            ) : preview ? (
              preview.modelle.map((name, index) => (
                <span
                  key={name}
                  className={
                    index === 0
                      ? "flex items-center gap-1.5 font-medium text-foreground"
                      : "pl-5 text-muted-foreground"
                  }
                >
                  {index === 0 ? <Cpu className="size-3.5" /> : null}
                  {name}
                </span>
              ))
            ) : null}
            {error ? (
              <span className="text-q-state-error-fg">{error}</span>
            ) : null}
          </div>
          <div className="flex flex-col gap-1.5">
            <Button data-nur-vor-ort
              variant="outline"
              size="sm"
              className="justify-start"
              disabled={viaOllama}
              onClick={() => workflow.show()}
            >
              <WorkflowIcon /> Aktuellen Workflow anzeigen
            </Button>
            <div className="flex gap-1.5">
              <Button
                variant="outline"
                size="sm"
                className="flex-1"
                disabled={viaOllama || busy !== null}
                onClick={() => void download()}
              >
                {busy === "download" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Download />
                )}
                Herunterladen
              </Button>
              <Button data-nur-vor-ort
                variant="outline"
                size="sm"
                className="flex-1"
                disabled={viaOllama || busy !== null}
                onClick={() => void showInFolder()}
              >
                {busy === "folder" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <FolderOpen />
                )}
                Im Ordner
              </Button>
            </div>
            {saved ? (
              <span className="text-[11px] break-all text-muted-foreground">
                Gespeichert: {saved}
              </span>
            ) : null}
          </div>
        </div>
        <SettingsList
          model={model}
          values={values}
          onChange={onChange}
          pickShown
          tiles
        />
      </div>
    </div>
  )
}
