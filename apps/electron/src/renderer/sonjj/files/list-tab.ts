/** What the list column shows. */

import { atom } from 'jotai'

export type ListTab = 'chats' | 'files' | 'tasks'

/** What was picked. What is on screen is `shownTab`: not every workspace has tasks, and they are part of Home, not of the runs of automations */
export const listTabAtom = atom<ListTab>('chats')

export const shownTab = (picked: ListTab, hasTasks: boolean, inRuns: boolean): ListTab => picked === 'tasks' && (!hasTasks || inRuns) ? 'chats' : picked

/** `false` goes to the chats, from the tasks too */
export const filesShownAtom = atom(
  get => get(listTabAtom) === 'files',
  (_get, set, shown: boolean) => set(listTabAtom, shown ? 'files' : 'chats'),
)
