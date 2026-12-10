// Rote Fahne (lib/studio/lizenz-fahne.ts): Liste, Erkennen nach Modell und Brücken-Kennung, Fahnen-Text.
// Nur Testdaten: node scripts/lizenz-fahne.test.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const ts = require('typescript')
const hier = (p) => fileURLToPath(new URL(p, import.meta.url))
const liste = JSON.parse(fs.readFileSync(hier('../lib/studio/eingeschraenkte-modelle.json'), 'utf8'))
const quelle = fs.readFileSync(hier('../lib/studio/lizenz-fahne.ts'), 'utf8')
const js = ts.transpileModule(quelle, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText
const context = { exports: {}, require: (name) => (name === './eingeschraenkte-modelle.json' ? liste : require(name)) }
vm.runInNewContext(js, context)
const { EINGESCHRAENKTE_MODELLE, einschraenkungenFuer, lizenzFahne } = context.exports

// die vier Modelle aus dem Auftrag, jedes mit Grund, Regionen/Bedingung und Quelle
assert.deepEqual(
  EINGESCHRAENKTE_MODELLE.map((e) => e.kennung).sort(),
  ['4x-ultrasharp-v2', 'minimax-h3-image', 'minimax-h3-video', 'qwen-image-2.1']
)
for (const e of EINGESCHRAENKTE_MODELLE)
  for (const feld of ['name', 'grund', 'regionen', 'bedingung', 'quelle', 'studio_modelle'])
    assert.ok(feld in e, `${e.kennung}: ${feld} fehlt`)

// die Katalog-Kennungen gibt es wirklich (Werkzeuge: Standard-Engine ohne „~“, andere mit „~<key>“)
const bilder = fs.readFileSync(hier('../generation/catalog/models/local-images.ts'), 'utf8')
const videos = fs.readFileSync(hier('../generation/catalog/models/local-wan.ts'), 'utf8')
assert.match(videos, /id: "labor-minimax-h3"/)
assert.match(bilder, /"local-qwen-image-2\.1"/)
assert.match(bilder, /key: "qwen21"/)
assert.match(bilder, /id: "hochskalieren"[\s\S]*?engines: \[ULTRASHARP,/, 'UltraSharp ist nicht mehr die Standard-Engine')

// Erkennen
assert.equal(lizenzFahne('local-flux2-klein-4b'), undefined)
assert.equal(lizenzFahne('local-tool-hochskalieren~realesrgan'), undefined)
assert.equal(einschraenkungenFuer('local-tool-hochskalieren')[0].kennung, '4x-ultrasharp-v2')
assert.equal(einschraenkungenFuer('local-tool-bearbeiten~qwen21')[0].kennung, 'qwen-image-2.1')
assert.equal(
  lizenzFahne('labor-minimax-h3'),
  'Nicht weitergeben/veröffentlichen – Lizenz: MiniMax-Lizenz schließt EU, UK, Südkorea und USA aus'
)
// was die Brücke im Verlauf einträgt („lizenz“), zählt auch ohne bekanntes Modell
assert.match(lizenzFahne('irgendwas', ['qwen-image-2.1']), /nur Forschung\/Evaluation/)
// mehrere Modelle: je Modell sein Grund
assert.match(lizenzFahne(undefined, ['qwen-image-2.1', '4x-ultrasharp-v2']), /Qwen-Image 2\.1 Turbo: .*; 4x-UltraSharp V2: /)

console.log('lizenz-fahne: ok')
