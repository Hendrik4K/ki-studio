"use client"

import { useState } from "react"
import type { FormEvent, ReactElement } from "react"
import {
  Archive,
  ArchiveRestore,
  EllipsisVertical,
  Pencil,
  Pin,
  PinOff,
  Trash2,
  Ungroup,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

/** Name form shared by create and rename. */
function NameDialog({
  trigger,
  title,
  description,
  initial = "",
  submitLabel,
  onSubmit,
  open,
  onOpenChange,
}: {
  trigger?: ReactElement
  title: string
  description: string
  initial?: string
  submitLabel: string
  onSubmit: (name: string) => void | Promise<void>
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  // The dialog stays mounted: each opening starts from the current name (renamed meanwhile,
  // also in another browser), not from what was typed last time.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setName(initial)
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      await onSubmit(name.trim())
      onOpenChange?.(false)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger ? <DialogTrigger render={trigger} /> : null}
      <DialogContent size="xs">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <div className="flex flex-col gap-3">
              <p className="text-q-body-sm-regular text-q-text-secondary">
                {description}
              </p>
              <Input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Name des Projekts"
                aria-label="Name des Projekts"
                maxLength={80}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="submit" disabled={busy || !name.trim()}>
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function ProjectCreateModal({
  trigger,
  onCreate,
}: {
  trigger: ReactElement
  onCreate: (name: string) => void | Promise<void>
}) {
  const [open, setOpen] = useState(false)
  return (
    <NameDialog
      trigger={trigger}
      open={open}
      onOpenChange={setOpen}
      title="Neues Projekt"
      description="Fasse Generationen unter einem Namen zusammen."
      submitLabel="Anlegen"
      onSubmit={onCreate}
    />
  )
}

/** Hover ⋯ menu on a sidebar project row: rename or delete. */
export function ProjectActions({
  projectName,
  onRename,
  onDelete,
  pinned,
  hidden,
  onPin,
  onHide,
  onDissolve,
  className,
}: {
  projectName: string
  onRename: (name: string) => void | Promise<void>
  onDelete: () => void | Promise<void>
  pinned?: boolean
  hidden?: boolean
  /** "Anheften" / "Lösen" – only offered when given */
  onPin?: (pinned: boolean) => void
  /** "Ablegen" / "Wieder einblenden" – nothing is deleted */
  onHide?: (hidden: boolean) => void
  /** "Auflösen": the project leaves the list for good; what was made in it stays */
  onDissolve?: () => void | Promise<void>
  className?: string
}) {
  const [renaming, setRenaming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [dissolving, setDissolving] = useState(false)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Aktionen für ${projectName}`}
          className={cn("q-close q-close-sm", className)}
          onClick={(e) => e.stopPropagation()}
        >
          <EllipsisVertical className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
          {onPin && !hidden ? (
            <DropdownMenuItem onClick={() => onPin(!pinned)}>
              {pinned ? <PinOff /> : <Pin />}
              {pinned ? "Lösen" : "Anheften"}
            </DropdownMenuItem>
          ) : null}
          {onHide ? (
            <DropdownMenuItem onClick={() => onHide(!hidden)}>
              {hidden ? <ArchiveRestore /> : <Archive />}
              {hidden ? "Wieder einblenden" : "Ablegen"}
            </DropdownMenuItem>
          ) : null}
          {onDissolve ? (
            <DropdownMenuItem onClick={() => setDissolving(true)}>
              <Ungroup /> Auflösen
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onClick={() => setRenaming(true)}>
            <Pencil /> Umbenennen
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => setDeleting(true)}
          >
            <Trash2 /> Löschen
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <NameDialog
        open={renaming}
        onOpenChange={setRenaming}
        title="Projekt umbenennen"
        description="Nur der Name ändert sich – die Generationen bleiben im Projekt."
        initial={projectName}
        submitLabel="Umbenennen"
        onSubmit={onRename}
      />
      {onDissolve ? (
        <Dialog open={dissolving} onOpenChange={setDissolving}>
          <DialogContent size="xs">
            <DialogHeader>
              <DialogTitle>„{projectName}“ auflösen?</DialogTitle>
            </DialogHeader>
            <DialogBody>
              <p className="text-q-body-sm-regular text-q-text-secondary">
                Das Projekt verschwindet aus der Liste. Alles, was darin erzeugt
                wurde, bleibt erhalten – unter Bild, Video, Code und „Alle
                Generationen“, auch die Dateien auf der Festplatte.
              </p>
            </DialogBody>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDissolving(false)}>
                Abbrechen
              </Button>
              <Button
                onClick={async () => {
                  await onDissolve()
                  setDissolving(false)
                }}
              >
                Auflösen
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent size="xs">
          <DialogHeader>
            <DialogTitle>„{projectName}“ löschen?</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <p className="text-q-body-sm-regular text-q-text-secondary">
              Das Projekt und alles darin werden gelöscht: Websites, Spiele,
              Code, Bilder und Videos. Die Dateien auf der Festplatte wandern in
              den Papierkorb.
            </p>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(false)}>
              Abbrechen
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                await onDelete()
                setDeleting(false)
              }}
            >
              Löschen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
