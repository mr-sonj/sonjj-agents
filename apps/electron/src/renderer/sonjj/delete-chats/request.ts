import { atom } from 'jotai'

/** Chats to delete: exactly these, or the ones picked in the dialog, starting from one status. */
export type DeleteChatsRequest = { ids: string[]; /** Picked one by one, so flagged ones are meant too */ picked?: boolean } | { status?: string } | { /** Only the runs of automations */ runs: true }

/** Opens the delete dialog (DeleteChatsDialog, in AppShell). */
export const deleteChatsAtom = atom<DeleteChatsRequest | null>(null)
