import type { Metadata } from "next"

import { Zuschauer } from "@/components/studio/zuschauer"

export const metadata: Metadata = { title: "KI-Studio – live" }

/** Zuschauerfenster auf kiste (Rolle „zuschauer“, siehe proxy.ts und app/api/spiegel). */
export default function ZuschauerSeite() {
  return <Zuschauer />
}
