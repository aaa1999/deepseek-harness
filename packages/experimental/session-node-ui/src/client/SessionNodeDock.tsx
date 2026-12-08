/**
 * SessionNodeDock: the checkpoint strip above the composer card. The left
 * half names and saves the current session's node; the right half addresses
 * one saved node through a chip menu and forks or deletes it. State is the
 * global node registry (not a session projection), so every verb arrives
 * through the injected face bound to the current session. The chip menu
 * scopes to this session's workspace: nodes of other workspaces never
 * appear, and nodes saved without a resolved workspace appear only while
 * this session has no workspace either.
 */

import { useCallback, useEffect, useState } from 'react'
import type { GlobalStandardProps, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  Button, IconBranchOutlineRegular, IconChevronDownOutlineRegular, IconPinOutlineRegular,
  IconTrashOutlineRegular, Menu, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SessionNode, SessionNodeId } from '@deepseek-ai/dsh-session-node/client'
import type { SessionNodeDockActions } from './slots.ts'
import { nodesInWorkspaceScope } from './node-scope.ts'
import css from './SessionNodes.module.css'

/** Full props of the dock entry: the session identity, copy, and injected verbs. */
export type SessionNodeDockProps = Pick<PropsRuntime<'conversation.input.dock'>, 'sessionId'>
  & PropsLocale<'sessionNodes'>
  & InjectFace<SessionNodeDockActions>
  & Pick<GlobalStandardProps, 'useWorkspaces'>

export function SessionNodeDock({
  save, list, fork, remove, useNodeRevision, t, sessionId, useWorkspaces,
}: SessionNodeDockProps) {
  const [nodes, setNodes] = useState<SessionNode[]>([])
  const [selected, setSelected] = useState<SessionNodeId | null>(null)
  const [title, setTitle] = useState('')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Registry revision: a per-turn pin save elsewhere in the tree bumps it.
  const revision = useNodeRevision(value => value)
  const workspaceId = useWorkspaces(state =>
    state.items.find(workspace => workspace.sessionIds.includes(sessionId))?.workspaceId)

  const refresh = useCallback(async () => {
    const result = await list()
    if (!result.ok) { setError(result.error.message); return }
    setNodes(result.value)
  }, [list])

  useEffect(() => { void refresh() }, [refresh, revision])

  const run = useCallback(async (action: () => Promise<{ ok: boolean; error?: { message: string } }>) => {
    setBusy(true)
    setError(null)
    const result = await action()
    setBusy(false)
    if (!result.ok && result.error !== undefined) setError(result.error.message)
    return result.ok
  }, [])

  const handleSave = useCallback(async () => {
    const trimmed = title.trim()
    const ok = await run(() => save(trimmed === '' ? undefined : trimmed))
    if (ok) setTitle('')
  }, [run, save, title])

  const visible = nodesInWorkspaceScope(nodes, workspaceId)
  // Effective selection: the user's pick while it stays in scope, else the first scoped node.
  const selectedInScope = visible.some(node => node.id === selected) ? selected : visible[0]?.id ?? null

  const handleFork = useCallback(async () => {
    if (selectedInScope === null) return
    await run(() => fork(selectedInScope))
  }, [run, fork, selectedInScope])

  const handleRemove = useCallback(async () => {
    if (selectedInScope === null) return
    const ok = await run(() => remove(selectedInScope))
    if (ok) setSelected(null)
  }, [run, remove, selectedInScope])

  const current = visible.find(node => node.id === selectedInScope)

  const saveNow = useCallback(() => { void handleSave() }, [handleSave])
  const closeMenu = useCallback((): void => { setOpen(false) }, [])
  const chooseFromMenu = useCallback((id: string): void => {
    setSelected(id as SessionNodeId)
    setOpen(false)
  }, [])

  return (
    <div className={css.dock} data-session-node-dock>
      <span className={css.dockMark} aria-hidden="true"><IconPinOutlineRegular size={16} /></span>
      <input
        className={css.dockTitle}
        value={title}
        onChange={(event) => { setTitle(event.target.value) }}
        placeholder={t('dock.titlePlaceholder')}
        aria-label={t('dock.titlePlaceholder')}
        disabled={busy}
      />
      <Button variant="ghost" size="sm" disabled={busy} onClick={saveNow}>
        {t('dock.save')}
      </Button>
      <Menu
        open={open && !busy}
        onClose={closeMenu}
        items={visible.map(node => ({
          id: node.id,
          label: (
            <span className={css.item}>
              <span className={css.itemName}>{node.title}</span>
              <span className={css.itemDesc}>{new Date(node.createdAt).toLocaleString()}</span>
            </span>
          ),
        }))}
        selectedId={selectedInScope ?? undefined}
        onSelect={chooseFromMenu}
        align="end"
        portal
        className={`${css.menuAnchor} ${css.dockAnchor}`}
        anchor={(
          <button
            type="button"
            className={`${css.seat} ${css.dockChip}`}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label={t('dock.nodesLabel')}
            disabled={busy || visible.length === 0}
            onClick={() => { setOpen(current => !current) }}
          >
            <span className={css.seatLabel}>
              {current === undefined ? t('dock.none') : current.title}
            </span>
            <IconChevronDownOutlineRegular size={14} />
          </button>
        )}
      />
      <Tooltip label={t('dock.fork')} side="bottom">
        <button
          type="button"
          className={css.action}
          aria-label={t('dock.fork')}
          disabled={busy || selectedInScope === null}
          onClick={() => { void handleFork() }}
        >
          <IconBranchOutlineRegular />
        </button>
      </Tooltip>
      <Tooltip label={t('dock.delete')} side="bottom">
        <button
          type="button"
          className={`${css.action} ${css.actionDanger}`}
          aria-label={t('dock.delete')}
          disabled={busy || selectedInScope === null}
          onClick={() => { void handleRemove() }}
        >
          <IconTrashOutlineRegular />
        </button>
      </Tooltip>
      {error !== null && <span role="alert" className={css.dockError}>{error}</span>}
    </div>
  )
}
