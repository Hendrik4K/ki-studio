/** A project as the sidebar and Home list it (layouts/studio.tsx, sidebar.tsx). */
export interface MyProjectsProject {
  id: string
  name: string
  generationCount: number
  cover?: string
  updatedAt?: number
  pinned?: boolean
  hidden?: boolean
}
