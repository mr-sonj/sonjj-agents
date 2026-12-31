import * as React from 'react'
import { atom, useAtomValue, useSetAtom } from 'jotai'
import type { SharedFolder } from '@craft-agent/shared/sonjj/team/types'
import type { FilesStore } from '../files/store'
import { askHere, canJoin, hasShares, overNow, shareWith } from './api'

const LOOK_MS = 4000
const OVER_MS = 10_000
/** Others stop believing it after a minute */
const STILL_MS = 20_000

/** Of the workspace on screen; null while unknown, or when its computer cannot share */
export const sharesAtom = atom<SharedFolder[] | null>(null)
/** Of this computer, also while a workspace on a server is on screen; null while unknown, or when it cannot share */
export const hereSharesAtom = atom<SharedFolder[] | null>(null)
/** A link that was clicked, to join with; empty for one still to be pasted */
export const joinLinkAtom = atom<string | null>(null)
/** The folder the Share dialog is about. `isHere`: on this computer, though the workspace on screen is on a server */
export const sharingAtom = atom<{ path: string; name: string; isHere?: boolean } | null>(null)

/** Mounted once, by TeamHost */
export function useLookAtShares(store: FilesStore | null): void {
  const set = useSetAtom(sharesAtom)
  React.useEffect(() => {
    set(null)
    if (!store) return
    let stale = false
    let timer: ReturnType<typeof setTimeout>
    let root: string | undefined
    const look = async () => {
      const shares = await store.api('teamList', {}).catch(() => undefined)
      if (stale) return
      if (shares !== undefined) {
        // The same again would draw the whole tree again
        set(known => JSON.stringify(known) === JSON.stringify(shares) ? known : shares)
        store.isShared = path => shareWith(shares, path) !== null
      }
      // Files of others arrive at any time, not only when this window gets the focus
      if (shares?.length && document.hasFocus()) {
        root ??= (await store.api('root', {}).catch(() => null))?.path
        if (stale) return
        if (root && hasShares(shares, root)) void store.refresh()
      }
      // A computer that cannot share will not learn it while the app is open
      if (shares !== null) timer = setTimeout(look, LOOK_MS)
    }
    void look()
    return () => { stale = true; clearTimeout(timer) }
  }, [store, set])
}

/** Asks this computer, whatever workspace is open: the copy of a share that is over went to the trash here */
export function useOver(tell: (share: SharedFolder) => void): void {
  const latest = React.useRef(tell)
  latest.current = tell
  const set = useSetAtom(hereSharesAtom)
  React.useEffect(() => {
    if (!canJoin()) return
    const look = async () => {
      const shares = await askHere('teamList', {}).catch(() => undefined)
      if (shares === undefined) return
      set(known => JSON.stringify(known) === JSON.stringify(shares) ? known : shares)
      overNow(shares ?? []).forEach(share => latest.current(share))
    }
    void look()
    const timer = setInterval(look, OVER_MS)
    return () => clearInterval(timer)
  }, [set])
}

/** Who is changing this file elsewhere; and tells the others while something is typed here */
export function useOthersIn(store: FilesStore, path: string, isActive: boolean, dirty: boolean): string | null {
  const isShared = shareWith(useAtomValue(sharesAtom), path) !== null
  const [who, setWho] = React.useState<string | null>(null)
  const [typing, setTyping] = React.useState(false)

  React.useEffect(() => {
    if (dirty) setTyping(true)
    // Somebody who stops for a moment has not finished
    else if (typing) {
      const timer = setTimeout(() => setTyping(false), 15_000)
      return () => clearTimeout(timer)
    }
  }, [dirty, typing])

  React.useEffect(() => {
    if (!isShared || !typing) return
    const say = () => void store.api('teamEditing', { path, now: true }).catch(() => {})
    say()
    const timer = setInterval(say, STILL_MS)
    return () => { clearInterval(timer); void store.api('teamEditing', { path, now: false }).catch(() => {}) }
  }, [store, path, isShared, typing])

  React.useEffect(() => {
    setWho(null)
    if (!isShared || !isActive) return
    let stale = false
    const ask = async () => {
      const name = await store.api('teamWho', { path }).catch(() => undefined)
      if (stale || name === undefined) return
      setWho(name)
      if (name) void store.lookAtTabs()
    }
    void ask()
    const timer = setInterval(ask, 2000)
    return () => { stale = true; clearInterval(timer) }
  }, [store, path, isShared, isActive])

  return who
}
