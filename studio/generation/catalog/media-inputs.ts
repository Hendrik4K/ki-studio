import type {
  GenerationPlane,
  MediaItem,
  MediaKind,
  MediaRole,
  ModelEntry,
} from "./types"

export const MEDIA_ROLES: MediaRole[] = [
  "source",
  "start",
  "end",
  "reference",
  "video",
  "audio",
]
export const ROLE_LABEL: Record<MediaRole, string> = {
  source: "Source video",
  start: "Start frame",
  end: "End frame",
  reference: "Image references",
  video: "Video references",
  audio: "Audio references",
}
export const ROLE_KIND: Record<MediaRole, MediaKind> = {
  source: "video",
  start: "image",
  end: "image",
  reference: "image",
  video: "video",
  audio: "audio",
}

/** "source" is a video for video edits, but the input image for the image tools. */
export function roleKind(
  role: MediaRole,
  model?: Pick<ModelEntry, "surface">
): MediaKind {
  return role === "source" && model?.surface === "image"
    ? "image"
    : ROLE_KIND[role]
}

export function roleLabel(
  role: MediaRole,
  model?: Pick<ModelEntry, "surface" | "tool">
): string {
  if (role !== "source" || model?.surface !== "image") return ROLE_LABEL[role]
  // an image model that starts from a picture (Krea 2, Z-Image: "Bild als Vorlage", with
  // "Stärke") – a tool like "Bild bearbeiten" edits the very picture: its source image
  return model.tool ? "Source image" : "Vorlage"
}

export function inputRoles(
  model: ModelEntry,
  mode?: string
): ModelEntry["roles"] {
  if (!mode) return model.roles
  const selected = model.mediaModes?.find((item) => item.id === mode)
  if (!selected) throw new Error(`Unknown input mode for ${model.label}.`)
  return selected.roles
}

export function groupMedia(items: MediaItem[]): GenerationPlane["media"] {
  const grouped: GenerationPlane["media"] = {}
  for (const item of items) (grouped[item.role] ??= []).push(item)
  return grouped
}

export function mergeMedia(
  current: MediaItem[],
  role: MediaRole,
  selected: MediaItem[],
  max: number,
  model?: Pick<ModelEntry, "surface">
): MediaItem[] {
  if (
    selected.some(
      (item) =>
        item.role !== role || (item.kind && item.kind !== roleKind(role, model))
    )
  )
    throw new Error(
      `Choose ${roleKind(role, model)} files for ${roleLabel(role, model).toLowerCase()}.`
    )
  const existing =
    max === 1 ? current.filter((item) => item.role !== role) : current
  const next = [...existing]
  for (const item of selected) {
    if (!next.some((other) => other.role === role && other.url === item.url))
      next.push(item)
  }
  if (!max || next.filter((item) => item.role === role).length > max)
    throw new Error(`${roleLabel(role, model)}: maximum ${max} attachments.`)
  return next
}

export const REFERENCE_ROLE = {
  image: "reference",
  video: "video",
  audio: "audio",
} as const

export function mergeReferences(
  current: MediaItem[],
  selected: (Omit<MediaItem, "role" | "kind"> & { kind: MediaKind })[],
  roles: ModelEntry["roles"]
): MediaItem[] {
  const next = [...current]
  for (const item of selected) {
    if (next.some((other) => other.url === item.url)) continue
    const role = REFERENCE_ROLE[item.kind]
    const max = roles[role] ?? 0
    if (!max)
      throw new Error(
        `${item.kind} references are not supported by this model.`
      )
    if (next.filter((other) => other.role === role).length >= max)
      throw new Error(`${ROLE_LABEL[role]}: maximum ${max} attachments.`)
    next.push({ ...item, role })
  }
  return next
}

/** Which other role a picture may take on a model without its own role: a reference becomes the
    "Vorlage" (Krea 2, Z-Image) and back; a start or end frame becomes a reference or Vorlage. */
const IMAGE_ROLE_SWAP: Partial<Record<MediaRole, MediaRole[]>> = {
  reference: ["source"],
  source: ["reference"],
  start: ["reference", "source"],
  end: ["reference", "source"],
}

/** Another model was chosen: each attachment keeps its role if the model takes it, else a picture
    moves to a role it does take (see IMAGE_ROLE_SWAP). Of each role only the first N stay
    (N = the model's maximum), the rest are removed – so no stale picture blocks generating
    (Professor-Feedback 20.11.2026). Returns `current` itself when nothing changes. */
export function fitMediaToModel(
  model: ModelEntry,
  current: MediaItem[]
): MediaItem[] {
  if (!current.length) return current
  const used: Partial<Record<MediaRole, number>> = {}
  const next: MediaItem[] = []
  for (const item of current) {
    const kind =
      item.kind ?? (item.role === "source" ? "image" : ROLE_KIND[item.role])
    const candidates = [
      item.role,
      ...(kind === "image" ? (IMAGE_ROLE_SWAP[item.role] ?? []) : []),
    ]
    const role = candidates.find(
      (candidate) =>
        (model.roles[candidate] ?? 0) > (used[candidate] ?? 0) &&
        roleKind(candidate, model) === kind
    )
    if (!role) continue
    used[role] = (used[role] ?? 0) + 1
    next.push(role === item.role ? item : { ...item, role, kind })
  }
  return next.length === current.length &&
    next.every((item, index) => item === current[index])
    ? current
    : next
}

/** Die Eingabe-Art (mediaModes) aus den Anhängen; ohne Anhänge die gewählte (`preferred`,
    z. B. Vivix „Start-/Endbild“ oder „Referenzen“), sonst die erste des Modells. */
export function inferInputMode(
  model: ModelEntry,
  media: MediaItem[],
  preferred?: string
): string | undefined {
  if (!model.mediaModes) return undefined
  if (!media.length)
    return (
      model.mediaModes.find((mode) => mode.id === preferred)?.id ??
      model.mediaModes[0]?.id
    )
  const firstRole =
    media.find((item) => item.role === "start" || item.role === "end")?.role ??
    media[0]!.role
  return model.mediaModes.find((mode) => (mode.roles[firstRole] ?? 0) > 0)?.id
}

export function changeImageRole(
  model: ModelEntry,
  media: MediaItem[],
  id: string,
  role: "reference" | "start" | "end"
): MediaItem[] {
  if (!model.roles[role])
    throw new Error(`${ROLE_LABEL[role]} is not supported by this model.`)
  const target = media.find((item) => item.id === id)
  if (!target || roleKind(target.role, model) !== "image")
    throw new Error("Only images can be assigned a frame role.")
  const next = media.map((item): MediaItem => {
    if (item.id === id) return { ...item, role }
    if (role !== "reference" && item.role === role)
      return { ...item, role: "reference" }
    return item
  })
  for (const key of ["reference", "start", "end"] as const) {
    if (
      next.filter((item) => item.role === key).length > (model.roles[key] ?? 0)
    )
      throw new Error(
        `${ROLE_LABEL[key]}: maximum ${model.roles[key] ?? 0} attachments.`
      )
  }
  return next
}

export function validateMedia(
  model: ModelEntry,
  media: GenerationPlane["media"],
  mode?: string
): void {
  const roles = inputRoles(model, mode)
  for (const [key, items] of Object.entries(media)) {
    const role = key as MediaRole
    const max = roles[role] ?? 0
    if (!Array.isArray(items)) throw new Error("Invalid media inputs.")
    if (!items.length) continue
    if (!MEDIA_ROLES.includes(role) || !max) {
      if (
        mode === "frames" &&
        (role === "reference" || role === "video" || role === "audio")
      )
        throw new Error(
          "References are not supported with start/end frames. Change the frame to Reference image, or remove the other references."
        )
      throw new Error(
        `${roleLabel(role, model)} are not supported by this model or input mode.`
      )
    }
    if (items.length > max)
      throw new Error(
        `${roleLabel(role, model)}: maximum ${max} for ${model.label}. Remove extra attachments.`
      )
    for (const item of items) {
      if (
        !item ||
        item.role !== role ||
        typeof item.url !== "string" ||
        !/^https?:\/\//.test(item.url)
      )
        throw new Error(`Invalid ${roleLabel(role, model).toLowerCase()} URL.`)
      if (item.kind && item.kind !== roleKind(role, model))
        throw new Error(
          `${roleLabel(role, model)} only accepts ${roleKind(role, model)} files.`
        )
    }
  }
  for (const role of model.requiredRoles ?? []) {
    if (!media[role]?.length)
      throw new Error(
        `Add a ${roleLabel(role, model).toLowerCase()} to use ${model.label}.`
      )
  }
  if (
    model.mediaModes?.find((item) => item.id === mode)?.requireAny &&
    !Object.values(media).some((items) => items?.length)
  ) {
    throw new Error("Add at least one image, video, or audio reference.")
  }
}
