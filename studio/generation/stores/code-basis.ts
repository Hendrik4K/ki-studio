import { create } from "zustand"

/** Code, "Weiterbauen": the result the next request builds on – its page and what it was asked
    for. After each run the newest version becomes the basis, so changes stack up. Only while
    the page is open. */
export type CodeBasis = {
  url: string
  title: string
  /** the project it belongs to – new versions join it */
  projectId?: string
  /** a new version being made: it becomes the basis once it is there */
  runId?: string
}

interface CodeBasisState {
  basis: CodeBasis | null
  setBasis: (basis: CodeBasis | null) => void
}

export const useCodeBasis = create<CodeBasisState>()((set) => ({
  basis: null,
  setBasis: (basis) => set({ basis }),
}))
