/** "21:9", "2.39:1" … – width and height, between 1:4 and 4:1. */
export function parseAspect(text: string): string | null {
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*[:x/×]\s*(\d+(?:[.,]\d+)?)\s*$/.exec(
    text
  )
  if (!match) return null
  const width = Number(match[1]!.replace(",", "."))
  const height = Number(match[2]!.replace(",", "."))
  if (!width || !height) return null
  const ratio = width / height
  if (ratio < 0.25 || ratio > 4) return null
  return `${match[1]!.replace(",", ".")}:${match[2]!.replace(",", ".")}`
}
