/** Sharing a folder with other people. Files travel through Syncthing, chats and agents stay with each person. */

export interface Invite {
  /** The certificate fingerprint of the machine that has the folder */
  device: string
  addresses: string[]
  folder: string
  name: string
  /** Works once, for one person */
  secret: string
  /** The two machines may find each other through Syncthing's public servers */
  outside: boolean
}

export interface Person {
  device: string
  name: string
  connected: boolean
  /** Files this person does not have yet */
  missing: number
}

export type JoinedState = 'joining' | 'synced' | 'syncing' | 'offline' | 'revoked'

export interface SharedFolder {
  id: string
  /** As it was given when it was shared; `real` is without links on the way */
  path: string
  real?: string
  name: string
  role: 'owner' | 'guest'
  outside: boolean
  people: Person[]
  /** Only for a guest */
  state?: JoinedState
  /** Access is over: whether the copy could be moved to the trash. Not there while that is being tried */
  copy?: 'trash' | 'kept'
  /** Why files do not arrive or leave, in Syncthing's or the system's words */
  problem?: string
  /** Names and paths this computer neither sends nor accepts, besides those nobody does. Not there from an older server */
  skip?: string[]
  /** Two versions of one file that could not be merged */
  conflicts: Conflict[]
}

/** Paths are relative to the folder, with `/` */
export interface Conflict {
  original: string
  copy: string
}

/** `time` is Syncthing's own text for it, which it wants back */
export interface OldVersion { path: string; time: string; size: number }

/** What the app asks the machine that has the folder. Listed with the other file operations. */
export interface TeamOperations {
  /** Null when this machine cannot share: Syncthing is not in the package */
  teamList: { request: object; result: SharedFolder[] | null }
  /** Answers the link. `host`: the address the app reaches this machine at */
  teamShare: { request: { path: string; me: string; outside?: boolean; host?: string }; result: string }
  teamRevoke: { request: { id: string; device: string }; result: null }
  teamUnshare: { request: { id: string }; result: null }
  /** The whole list, one name or path each */
  teamSkip: { request: { id: string; skip: string[] }; result: null }
  /** The same for every folder of that machine. Null when it cannot share */
  teamSkipped: { request: object; result: string[] | null }
  teamSkipEverywhere: { request: { skip: string[] }; result: null }
  /** `keep`: which of the two stays under the name of the file; `both` gives the other one a name of its own */
  teamResolve: { request: { id: string; copy: string; keep: 'original' | 'copy' | 'both' }; result: null }
  /** Newest first */
  teamVersions: { request: { id: string }; result: OldVersion[] }
  /** Answers the files that could not be put back */
  teamPutBack: { request: { id: string; versions: Pick<OldVersion, 'path' | 'time'>[] }; result: string[] }
  /** What to fill in for joining `name` on this machine. Null when it cannot */
  teamHere: { request: { name: string }; result: { me: string; into: string } | null }
  /** `into`: an empty or new folder. Answers where the files will be */
  teamJoin: { request: { link: string; me: string; into: string }; result: string }
  teamLeave: { request: { id: string }; result: null }
  /** Who is changing this file on another machine */
  teamWho: { request: { path: string }; result: string | null }
  /** Told when someone starts and stops typing in a file, and again every 20 seconds: an app that is gone says nothing */
  teamEditing: { request: { path: string; now: boolean }; result: null }
  /**
   * Typed into `base`, the text of the file. True: somebody else is in it too, and the owner's machine puts both
   * together. False: write the file.
   */
  teamDraft: { request: { path: string; base: string; text: string }; result: boolean }
}
export type TeamOperation = keyof TeamOperations
export type TeamRequest = { [Op in TeamOperation]: { op: Op } & TeamOperations[Op]['request'] }[TeamOperation]
export type TeamResult = TeamOperations[TeamOperation]['result']
