import { create } from "zustand"
import { persist } from "zustand/middleware"

import type { ModelEntry } from "../catalog/types"
import { browserStorage } from "./browser-storage"

/**
 * The language prompts reach the AI models in – chosen with the flag in the dock, the
 * same for every model (the last choice counts):
 * "de" – models that understand German get the text as typed, English-only ones a
 *        translation; "en" – every prompt is translated to English first;
 * "off" – never translated.
 * The translation itself runs in the local bridge on a local language model (Übersetzung).
 */
export type PromptLanguage = "de" | "en" | "off"

interface PromptLanguageState {
  language: PromptLanguage
  setLanguage: (language: PromptLanguage) => void
}

export const usePromptLanguage = create<PromptLanguageState>()(
  persist(
    (set) => ({
      language: "de",
      setLanguage: (language) => set({ language }),
    }),
    { name: "hf.prompt-language.v1", storage: browserStorage() }
  )
)

/** The flag is offered where the local bridge runs the model and the prompt matters. */
export function hasPromptLanguage(model: ModelEntry): boolean {
  return (
    model.info?.runsOn === "local" &&
    (model.surface === "image" || model.surface === "video") &&
    model.info.language !== "none"
  )
}

export function speaksOnlyEnglish(model: ModelEntry): boolean {
  return model.info?.language === "english"
}

/** Whether this model's prompt is translated to English before it runs. */
export function translatesPrompt(
  model: ModelEntry,
  language: PromptLanguage
): boolean {
  if (!hasPromptLanguage(model)) return false
  return language === "en" || (language === "de" && speaksOnlyEnglish(model))
}
