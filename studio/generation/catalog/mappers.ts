import type {
  GenerationPlane,
  MediaRole,
  PlatformPaths,
  PlatformRequest,
} from "./types"

function urls(plane: GenerationPlane, role: MediaRole): string[] {
  return (plane.media[role] ?? []).map((item) => item.url)
}

/** Generic mapper: picks a path from `spec` by which media roles are filled. */
export function mapByPaths(
  plane: GenerationPlane,
  spec: PlatformPaths
): PlatformRequest {
  const start = urls(plane, "start")[0]
  const end = urls(plane, "end")[0]
  const refs = urls(plane, "reference")
  const videos = urls(plane, "video")
  const body: Record<string, unknown> = {
    prompt: plane.prompt.text,
    ...(plane.settings.aspectRatio
      ? { aspect_ratio: plane.settings.aspectRatio }
      : {}),
    ...(plane.settings.resolution
      ? { resolution: plane.settings.resolution }
      : {}),
    ...(typeof plane.settings.duration === "number"
      ? { duration: plane.settings.duration }
      : {}),
  }
  if (spec.firstLast && (start || end)) {
    return {
      path: spec.firstLast,
      body: {
        ...body,
        ...(start ? { first_frame_url: start } : {}),
        ...(end ? { last_frame_url: end } : {}),
      },
    }
  }
  if (spec.image && start) {
    return {
      path: spec.image,
      body: {
        ...body,
        image_url: start,
        ...(end ? { last_image_url: end } : {}),
      },
    }
  }
  if (spec.reference && (refs.length || videos.length)) {
    return {
      path: spec.reference,
      body: {
        ...body,
        ...(refs.length ? { image_urls: refs } : {}),
        ...(videos.length ? { video_urls: videos } : {}),
      },
    }
  }
  if (spec.text) {
    return {
      path: spec.text,
      body: refs.length ? { ...body, image_urls: refs } : body,
    }
  }
  if (spec.image) return { path: spec.image, body }
  if (spec.reference) return { path: spec.reference, body }
  if (spec.firstLast) return { path: spec.firstLast, body }
  throw new Error("Model has no platform path")
}
