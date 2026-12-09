import { EventEmitter } from "node:events"
import { PassThrough } from "node:stream"
import { createInterface } from "node:readline"
import { randomUUID } from "node:crypto"
import { query, type Options, type Query, type SDKUserMessage, type SyncHookJSONOutput, type PermissionResult } from "@anthropic-ai/claude-agent-sdk"

const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}

/** Official SDK transport behind the console's existing internal control protocol.
 * Both transports therefore use the same host decisions, backups and event reducer.
 * No provider headers or SDK identity are synthesized here.
 */
export function startAgentProzess(args: string[], env: NodeJS.ProcessEnv, cwd: string, executable: string) {
  class AgentProzess extends EventEmitter {
    readonly stdin = new PassThrough()
    readonly stdout = new PassThrough()
    readonly stderr = new PassThrough()
    readonly pid = undefined
    private controller = new AbortController()
    private sdk?: Query
    private closed = false
    private stopped = false
    private ended = false
    private started = false
    private messages: SDKUserMessage[] = []
    private wake?: () => void
    private decisions = new Map<string, { resolve: (value: Record<string, unknown>) => void; reject: (error: Error) => void }>()

    constructor() {
      super()
      const input = createInterface({ input: this.stdin })
      input.on("line", line => {
        try { this.receive(object(JSON.parse(line))) }
        catch { this.kill() }
      })
      input.on("close", () => { this.ended = true; this.wake?.() })
    }
    private frame(frame: unknown) {
      if (!this.closed) this.stdout.write(JSON.stringify(frame) + "\n")
    }
    private receive(frame: Record<string, unknown>) {
      if (this.closed || this.stopped) return
      if (frame.type === "control_request" && object(frame.request).subtype === "initialize") {
        if (this.started) return
        this.started = true
        void this.run(String(frame.request_id))
      } else if (frame.type === "control_response") {
        const response = object(frame.response)
        const id = String(response.request_id)
        const pending = this.decisions.get(id)
        if (!pending) return
        this.decisions.delete(id)
        if (response.subtype === "success") pending.resolve(object(response.response))
        else pending.reject(new Error("Freigabe abgelehnt."))
      } else if (frame.type === "user" && !this.ended) {
        const message = object(frame.message)
        if (message.role !== "user" || typeof message.content !== "string") throw new Error("Ungültige Nachricht.")
        this.messages.push({
          type: "user", uuid: randomUUID(), session_id: String(frame.session_id ?? ""),
          message: { role: "user", content: message.content }, parent_tool_use_id: null,
          ...(frame.isSynthetic === true ? { isSynthetic: true } : { origin: { kind: "human" } }),
          ...(frame.client_composed === true ? { client_composed: true } : {}),
        })
        this.wake?.()
      }
    }
    private async *input(): AsyncGenerator<SDKUserMessage> {
      while (!this.stopped) {
        const message = this.messages.shift()
        if (message) { yield message; continue }
        if (this.ended) return
        await new Promise<void>(resolve => { this.wake = resolve })
        this.wake = undefined
      }
    }
    private request(request: Record<string, unknown>, signal: AbortSignal) {
      return new Promise<Record<string, unknown>>((resolve, reject) => {
        if (this.stopped || signal.aborted) { reject(new Error("Anfrage gestoppt.")); return }
        const id = randomUUID()
        const abort = () => {
          this.decisions.delete(id)
          this.frame({ type: "control_cancel_request", request_id: id })
          reject(new Error("Anfrage gestoppt."))
        }
        const clean = () => signal.removeEventListener("abort", abort)
        this.decisions.set(id, {
          resolve: value => { clean(); resolve(value) },
          reject: error => { clean(); reject(error) },
        })
        signal.addEventListener("abort", abort, { once: true })
        this.frame({ type: "control_request", request_id: id, request })
      })
    }
    private async run(requestId: string) {
      const pick = (flag: string) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined }
      let code = 1
      try {
        const options: Options = {
          cwd, env: { ...env, CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: "1" }, pathToClaudeCodeExecutable: executable,
          model: pick("--model"), effort: pick("--effort") as Options["effort"],
          permissionMode: pick("--permission-mode") === "acceptEdits" ? "acceptEdits" : "default",
          systemPrompt: { type: "preset", preset: "claude_code", append: pick("--append-system-prompt") ?? "" },
          settingSources: ["user", "project", "local"],
          includePartialMessages: true, abortController: this.controller,
          extraArgs: { "system-prompt-snapshot": "off" },
          ...(pick("--resume") ? { resume: pick("--resume") } : { sessionId: pick("--session-id") }),
          forkSession: args.includes("--fork-session"),
          ...(pick("--max-budget-usd") ? { maxBudgetUsd: Number(pick("--max-budget-usd")) } : {}),
          ...(pick("--tools") ? { tools: pick("--tools")!.split(",") } : {}),
          ...(pick("--disallowed-tools") ? { disallowedTools: pick("--disallowed-tools")!.split(",") } : {}),
          ...(args.includes("--strict-mcp-config") ? { strictMcpConfig: true, mcpServers: {} } : {}),
          canUseTool: async (tool_name, input, context) => {
            const response = await this.request({ subtype: "can_use_tool", tool_name, input }, context.signal)
            if (response.behavior !== "allow") return { behavior: "deny", message: "Nicht freigegeben." }
            return { behavior: "allow", updatedInput: object(response.updatedInput ?? input) } satisfies PermissionResult
          },
          hooks: { PreToolUse: [{
            matcher: "Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit", timeout: 1800, onFailure: "block",
            hooks: [async (input, _toolUseID, context) => {
              const response = await this.request({ subtype: "hook_callback", callback_id: "hausregeln", input }, context.signal)
              return response as SyncHookJSONOutput
            }],
          }] },
        }
        this.sdk = query({ prompt: this.input(), options })
        const initialized = await this.sdk.initializationResult()
        if (this.stopped) return
        if (initialized.hook_on_failure_supported !== true || initialized.hooks_applied === false)
          throw new Error("Freigabesteuerung nicht bestätigt.")
        this.frame({ type: "control_response", response: { subtype: "success", request_id: requestId, response: initialized } })
        let confirmedSession: string | undefined
        for await (const event of this.sdk) {
          if (this.stopped) break
          if (event.type === "system" && event.subtype === "init") {
            const expected = options.resume ?? options.sessionId
            const id = event.session_id
            if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) ||
              (options.forkSession ? id === expected : id !== expected) ||
              (confirmedSession !== undefined && id !== confirmedSession))
              throw new Error("Sitzung nicht bestätigt.")
            confirmedSession = id
          }
          this.frame(event)
        }
        code = this.stopped ? 1 : 0
      } catch {
        // Never forward SDK exceptions: they may contain environment or credentials.
        if (!this.stopped) this.stderr.write("Der Agent-SDK-Lauf konnte nicht abgeschlossen werden. Bitte Zugang und Verbindung prüfen.\n")
      } finally {
        this.sdk?.close()
        this.closed = true
        this.ended = true
        this.messages = []
        this.wake?.()
        for (const decision of this.decisions.values()) decision.reject(new Error("Anfrage beendet."))
        this.decisions.clear()
        this.stdout.end(); this.stderr.end()
        this.emit("close", code)
      }
    }
    kill(_signal?: NodeJS.Signals | number) {
      void _signal // The SDK owns termination of its subprocess and outstanding callbacks.
      if (this.closed || this.stopped) return false
      this.stopped = true
      this.controller.abort()
      this.sdk?.close()
      this.wake?.()
      for (const decision of this.decisions.values()) decision.reject(new Error("Anfrage gestoppt."))
      this.decisions.clear()
      return true
    }
  }
  return new AgentProzess()
}
