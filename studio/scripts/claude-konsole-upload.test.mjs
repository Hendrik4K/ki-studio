// Regression for browser recordings with codec MIME parameters; no network/Whisper jobs.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import vm from "node:vm"
import ts from "typescript"
import { fileURLToPath } from "node:url"

const source = readFileSync(new URL("../generation/upload-contract.ts", import.meta.url), "utf8")
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
})
const context = { exports: {}, Headers, URL }
vm.runInNewContext(outputText, context, { filename: fileURLToPath(new URL("../generation/upload-contract.ts", import.meta.url)) })
const { requireUploadContentType, mediaKindFromMime, parseUploadTicket } = context.exports
for (const [recording, mime, kind] of [
  ["audio/webm;codecs=opus", "audio/webm", "audio"],
  ['audio/ogg; codecs="opus"', "audio/ogg", "audio"],
  [" Audio/MP4; codecs=mp4a.40.2 ", "audio/mp4", "audio"],
  ["video/webm;codecs=vp9,opus", "video/webm", "video"],
  ["image/png", "image/png", "image"],
]) {
  assert.equal(requireUploadContentType(recording), mime)
  assert.equal(mediaKindFromMime(recording), kind)
  const file = new File([new Uint8Array([1, 2, 3])], "aufnahme.webm", { type: recording })
  const canonical = requireUploadContentType(file.type)
  const ticket = { upload_url: "http://127.0.0.1:8189/upload/test", public_url: "http://127.0.0.1:8189/media/test", content_type: canonical, upload_headers: { "Content-Type": canonical } }
  assert.equal(parseUploadTicket(ticket, canonical).content_type, canonical)
}
for (const invalid of ["text/html; charset=utf-8", "application/javascript", "audio/webm\r\nAuthorization: secret", "audio/webm\0", null]) {
  assert.throws(() => requireUploadContentType(invalid))
}
assert.throws(() => parseUploadTicket({ upload_url: "https://storage.example/upload", public_url: "https://storage.example/media", content_type: "audio/webm", upload_headers: { "Content-Type": "audio/webm", Authorization: "secret" } }, "audio/webm"))
const uploadSource = readFileSync(new URL("../generation/upload.ts", import.meta.url), "utf8")
const uploadOutput = ts.transpileModule(uploadSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const calls = []
const uploadContext = { exports: {}, require: () => context.exports, fetch: async (url, init) => {
  calls.push({ url, init })
  if (calls.length === 1) return Response.json({ upload_url: "http://127.0.0.1:8189/upload/audio", public_url: "http://127.0.0.1:8189/media/audio", content_type: "audio/webm", upload_headers: { "Content-Type": "audio/webm" } })
  return new Response(null, { status: 200 })
} }
vm.runInNewContext(uploadOutput, uploadContext)
const recording = new File([new Uint8Array([1, 2, 3])], "Diktat.webm", { type: "audio/webm;codecs=opus" })
const uploaded = await uploadContext.exports.uploadMedia(recording)
assert.equal(calls.length, 2)
assert.equal(JSON.parse(calls[0].init.body).contentType, "audio/webm")
assert.equal(calls[1].init.headers["Content-Type"], "audio/webm")
assert.equal(calls[1].init.body, recording)
assert.equal(calls[1].init.credentials, "omit")
assert.equal(uploaded.url, "http://127.0.0.1:8189/media/audio")
console.log("Bestanden: MediaRecorder-Codecs akzeptiert, Audio korrekt erkannt, Upload-Header unverändert streng geprüft; keine echten Uploads oder Audio-Aufträge.")
