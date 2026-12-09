"use client"

import { ClaudeKonsole } from "@/components/studio/claude-konsole"
import { uploadAsset } from "@/lib/studio/uploads"

/** Independent app view; the existing console owns conversations and billing. */
export function ClaudeKonsoleApp() {
  return (
    <main className="ck-app flex h-dvh min-h-0 flex-col overflow-hidden bg-background text-foreground">
      <ClaudeKonsole upload={uploadAsset} />
    </main>
  )
}
