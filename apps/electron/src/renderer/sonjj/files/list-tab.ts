/** What the list column shows. */

import { atom } from 'jotai'

export const listTabAtom = atom<'chats' | 'files' | 'tasks'>('chats')

/** `false` goes to the chats, from the tasks too */
export const filesShownAtom = atom(
  get => get(listTabAtom) === 'files',
  (_get, set, shown: boolean) => set(listTabAtom, shown ? 'files' : 'chats'),
)
