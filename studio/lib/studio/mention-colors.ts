/**
 * @Bild1 … @Bild4 of the image tools: one colour each – on the image (ring, badge) and on its
 * mention in the prompt text, so it is clear at a glance which picture a sentence means.
 * @Bild1, the image being edited, is the studio green.
 */
export const MENTION_COLORS = [
  "var(--primary)",
  "#38bdf8",
  "#fbbf24",
  "#f472b6",
] as const

export function mentionColor(index: number): string {
  return MENTION_COLORS[index % MENTION_COLORS.length]!
}

/** "@Bild2", "@ Bild 2" … – the same spellings the bridge understands. */
export const MENTION_PATTERN = /@\s?Bild\s?(\d)/gi
