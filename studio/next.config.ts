import type { NextConfig } from "next"

import { syncModels, watchModels } from "./scripts/sync-models.mjs"

// Keep the model barrel + registry items in sync with generation/catalog/models/*.
syncModels()
if (process.env.NODE_ENV === "development") watchModels()

const nextConfig: NextConfig = {
  agentRules: false,
  // Keep the SDK's runtime files and subprocess resolution in the Node package.
  serverExternalPackages: ["@anthropic-ai/claude-agent-sdk"],
  // KI-Kiste: kiste-abgleich.sh baut auf diesem PC eine eigenständige Fassung für den Labor-PC
  ...(process.env.KI_STANDALONE === "1" ? { output: "standalone" as const } : {}),
  // The studio may not be framed by other pages (clickjacking: invisible frame, user clicks "delete").
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ]
  },
}

export default nextConfig
