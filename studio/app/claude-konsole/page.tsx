import type { Metadata } from "next"

import { ClaudeKonsoleApp } from "@/components/studio/claude-konsole-app"

import "./konsole.css"

export const metadata: Metadata = {
  title: "Claude-Konsole",
  applicationName: "Claude-Konsole",
  description: "Hendriks Claude-Konsole für Abo und eigenes API-Guthaben.",
  icons: { icon: "/claude-konsole.svg" },
}

export default function ClaudeKonsolePage() {
  return <ClaudeKonsoleApp />
}
