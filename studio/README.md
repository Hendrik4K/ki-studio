# KI-Studio – Oberfläche

Die Browser-Oberfläche des KI-Studios (Next.js 16, Port 3000). Sie spricht nur mit der Brücke
`../comfy-bruecke.py` (Port 8189), die die Arbeit auf ComfyUI, Ollama und Blender verteilt.

- Wo was liegt und wie Neues dazukommt: [`../ARCHITEKTUR.md`](../ARCHITEKTUR.md)
- Hausregeln für KI-Helfer: `~/ki-studio/AGENTS.md`; Einstieg für neue Sitzungen: [`../HANDOFF.md`](../HANDOFF.md)

## Prüfen

```bash
pnpm --dir studio exec tsc --noEmit
pnpm --dir studio lint
pnpm --dir studio build
node studio/scripts/claude-konsole.test.mjs
```

Grundbausteine (Knöpfe, Dialoge, Menüs) kommen von shadcn/Base UI und liegen in `components/ui/`;
neue fügt man mit `pnpm dlx shadcn@latest add <name>` hinzu.
