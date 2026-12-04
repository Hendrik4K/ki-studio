// Schreibt die Studio-Reihen (Brennweite, Einstellung, Tiefenschärfe, Position) und die Lichtstufen genau so als JSON,
// wie das Studio sie rechnet – aus studio/lib/studio/*.ts, über jiti (kommt mit den Studio-Abhängigkeiten).
//   node reihen-dump.mjs <studio-ordner> > reihen.json
import { readdirSync } from "node:fs"
import path from "node:path"

const studio = path.resolve(process.argv[2] ?? "studio")
const pnpm = path.join(studio, "node_modules", ".pnpm")
const jitiOrdner = readdirSync(pnpm).find((n) => n.startsWith("jiti@"))
if (!jitiOrdner) throw new Error("jiti fehlt – erst pnpm install im Studio")
const { createJiti } = await import(path.join(pnpm, jitiOrdner, "node_modules", "jiti", "lib", "jiti.mjs"))
const jiti = createJiti(import.meta.url, { alias: { "@": studio } })
const R = await jiti.import(path.join(studio, "lib", "studio", "studio-reihen.ts"))
const F = await jiti.import(path.join(studio, "lib", "studio", "fashion-flow.ts"))
const L = await jiti.import(path.join(studio, "lib", "studio", "licht-setup.ts"))

const out = {
  reihen: {},
  licht: { stufen: F.LICHT_STUFEN, standard: L.LICHT_STANDARD, qualitaeten: F.LICHT_QUALITAETEN },
}
for (const id of R.REIHEN_IDS) {
  const r = R.REIHEN[id]
  const wahlen = r.wahl ?? []
  let combos = [{}]
  for (const w of wahlen) combos = combos.flatMap((c) => w.werte.map((v) => ({ ...c, [w.id]: v.wert })))
  out.reihen[id] = {
    titel: r.titel,
    hinweis: r.hinweis,
    hintergrund: r.hintergrund ?? null,
    pose: r.pose ?? null,
    raum: r.raum ?? null,
    qualitaet: r.qualitaet ?? null,
    format: r.format ?? "4:5",
    prompt: R.reihePromptStandard(r),
    wahl: wahlen.map((w) => ({ id: w.id, werte: w.werte.map((v) => v.wert), standard: w.standard })),
    varianten: combos.map((c) => ({
      wahl: c,
      liste: r.varianten(c).map((v) => ({ kurz: v.kurz, name: v.name, aufnahme: v.aufnahme, kiText: v.kiText })),
    })),
  }
}
console.log(JSON.stringify(out, null, 1))
