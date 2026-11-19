import type { Metadata, Viewport } from "next"
import { IBM_Plex_Mono, Inter, Space_Grotesk } from "next/font/google"

import { cn } from "@/lib/utils"

import { StudioBegleitdienste } from "@/components/studio/studio-begleitdienste"
import { STUDIO_AUTHOR, STUDIO_SIGNATURE } from "@/lib/studio/signature"

import "./globals.css"

// The three Quanta families; globals.css maps them onto --hf-type-family-*-base.
const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  display: "swap",
})
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
})
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
})

// The KI-Studio's identity, with its author (see URHEBER.md)
export const metadata: Metadata = {
  title: "Studio",
  description:
    "Bilder, Videos, 3D, Code, Sprache und Musik – mit KI auf dem eigenen PC.",
  applicationName: "KI-Studio",
  authors: [{ name: STUDIO_AUTHOR }],
  creator: STUDIO_AUTHOR,
  generator: STUDIO_SIGNATURE,
  // the app symbol chosen in the studio (served by the bridge, see app/api/app-symbol)
  icons: { icon: "/api/app-symbol" },
}

export const viewport: Viewport = { themeColor: "#131416" }

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="de"
      data-theme="default-dark"
      className={cn(
        "dark font-sans antialiased",
        spaceGrotesk.variable,
        inter.variable,
        plexMono.variable
      )}
    >
      <body className="min-h-svh bg-background text-foreground">
        {children}
        <StudioBegleitdienste />
      </body>
    </html>
  )
}
