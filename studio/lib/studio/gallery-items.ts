import type { GalleryItem } from "@/components/studio/gallery/gallery-types"
import { MODELS } from "@/generation/catalog"
import type { AssetLibraryItem } from "@/lib/studio/uploads"

import type { RunRecord } from "./history"
import { lizenzFahne } from "./lizenz-fahne"

/** "local-tool-freistellen" → "freistellen", also for the tool on another AI model
    ("local-tool-hochskalieren~realesrgan" → "hochskalieren"); undefined for generators. */
export function runTool(modelId: string): string | undefined {
  return /-tool-([^~]+)/.exec(modelId)?.[1]
}

/** A result with a see-through background, shown on a checkerboard: cut-outs, Qwen-Image 2.1 with
    "Transparent", and Qwen-Image 2.1 edits (they keep a transparent picture's alpha). Behind opaque
    pixels the checkerboard stays hidden. */
export function isTransparentResult(
  item: Pick<GalleryItem, "tool" | "modelId" | "settings">
): boolean {
  return (
    item.tool === "freistellen" ||
    item.settings?.transparent === true ||
    (item.modelId?.endsWith("~qwen21") ?? false)
  )
}

/** One feed tile per result URL; a running or failed run is a single placeholder tile. */
export function runToGalleryItems(run: RunRecord): GalleryItem[] {
  const tool = runTool(run.modelId)
  // rote Fahne: nach dem Modell und dem, was die Brücke im Verlauf eingetragen hat
  const lizenz = lizenzFahne(run.modelId, run.lizenz)
  const base = {
    runId: run.id,
    ...(run.projectId ? { projectId: run.projectId } : {}),
    createdAt: run.createdAt,
    width: run.aspect,
    height: 1,
    prompt: run.prompt,
    alt: run.prompt || run.modelLabel,
    modelLabel: run.modelLabel,
    modelId: run.modelId,
    settings: run.settings,
    groupId: "all",
    groupLabel: "",
    ...(tool ? { tool } : {}),
    ...(run.werkstatt ? { werkstatt: run.werkstatt } : {}),
    ...(lizenz ? { lizenz } : {}),
  }
  if (run.status !== "completed") {
    return [
      {
        ...base,
        id: run.id,
        kind: run.surface,
        status: run.status === "running" ? "generating" : "failed",
        src: "",
        ...(run.error ? { failureLabel: run.error } : {}),
      },
    ]
  }
  return run.urls.map((url, index) => ({
    ...base,
    id: run.urls.length > 1 ? `${run.id}:${index}` : run.id,
    kind: run.surface,
    status: "ready",
    src: run.surface === "video" ? "" : url,
    ...(run.surface === "video" ? { videoSrc: url } : {}),
    ...(run.savedAs?.[index] ? { location: run.savedAs[index] } : {}),
  }))
}

export function runToLibraryItems(run: RunRecord): AssetLibraryItem[] {
  // generated pages are not media a model could take as a reference
  const kind = run.surface
  if (run.status !== "completed" || kind === "code") return []
  const tool = runTool(run.modelId)
  const group =
    run.werkstatt?.titel ||
    (tool && MODELS.find((m) => m.tool?.id === tool)?.tool?.title) ||
    (kind === "video" ? "Video erzeugen" : "Bild erzeugen")
  return run.urls.map((url) => ({
    id: url,
    src: url,
    kind,
    name: run.prompt.slice(0, 60),
    source: "generation",
    createdAt: run.createdAt,
    group,
  }))
}
