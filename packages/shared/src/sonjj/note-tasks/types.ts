/** Check boxes in notes, shown as a list of tasks to start chats from. */

/** How a box is found again after its note has changed. `file`: from the working directory, as `/folder/note.md` */
export interface BoxRef {
  file: string
  /** Without comments */
  text: string
  /** The texts of the boxes it is under, outermost first */
  parents: string[]
  /** A mark the note itself has for it: `mission:some-name` from a comment, or `^id`, which is only good within the note */
  key?: string
}

/** The chat a box had, when that is over: it was cancelled, or deleted (`gone`). Another one may be started */
export interface LastChat {
  sessionId: string
  name?: string
  status?: string
  gone?: true
}

export interface NoteTask {
  ref: BoxRef
  /** For reading: no Markdown marks */
  title: string
  /** From 1 */
  line: number
  done: boolean
  /** What is written under it, besides other boxes */
  details: string
  /** Those it is under, outermost first */
  headings: string[]
  children: NoteTask[]
  sessionId?: string
  lastChat?: LastChat
  /** The user does not want to see it */
  hidden?: true
}

/** Folders and files from the working directory, as `folder/note.md`; `.` is all of it */
export interface NoteTasksSettings {
  enabled: boolean
  /** In all of the working directory, whatever `folders` says */
  everywhere: boolean
  folders: string[]
  skip: string[]
  /** Always empty, and only from the server: apps up to 1.7.1 need it */
  follow?: string[]
}

/** A note that is one task as a whole, with its boxes as the steps */
export interface BigTask {
  title: string
  /** When the note was written to */
  changed: number
}

export interface TaskNote {
  /** From the working directory, as `/folder/note.md` */
  file: string
  path: string
  /** Of its text, to tell whether `line` still holds */
  version: string
  /** From a folder the user chose, where every note counts */
  chosen?: true
  /** When a note without a date was written to. Not from a server that did not tell yet */
  changed?: number
  /** Then `tasks` has the finished steps too. Not from a server that did not tell these apart yet */
  big?: BigTask
  tasks: NoteTask[]
}

/** A box that is ticked in its note */
export interface TickedTask {
  box: BoxRef
  title: string
  line: number
  /** Of the whole note */
  version: string
  path: string
  sessionId?: string
  lastChat?: LastChat
  /** Its note is */
  big?: BigTask
  /** In the list, by the user */
  byHand?: true
  /** From a folder the user chose, where every note counts */
  chosen?: true
  /** As in `TaskNote` */
  changed?: number
}

export interface NoteTaskList {
  /** Those with an open box */
  notes: TaskNote[]
  /** There are more tasks than were given back */
  more: boolean
  /** There are more folders than were looked in */
  partial?: true
  missingFolders: string[]
  /** Sessions that are done while their boxes could not be ticked */
  notTicked: { linkId: string; sessionId: string; texts: string[] }[]
  /** Those ticked by hand first, the latest on top; then others in notes with a date or in chosen folders. Not from a server that did not give them yet */
  ticked?: TickedTask[]
}

/** Null for what nothing says. `folder` is absolute */
export interface PlaceSuggestion {
  projectId: string | null
  folder: string | null
}

export interface NoteTasksOperations {
  noteTasksSettings: { request: object; result: NoteTasksSettings }
  noteTasksSaveSettings: { request: NoteTasksSettings; result: NoteTasksSettings }
  noteTasksList: { request: object; result: NoteTaskList }
  /** `line`: where the user saw it, in that `version` of the note. False when it is not certain which one it is now */
  noteTasksTick: { request: { box: BoxRef; line: number; version: string }; result: boolean }
  /** Open it again. Without a `version`: the one that was just ticked with this `line` */
  noteTasksUntick: { request: { box: BoxRef; line: number; version?: string }; result: boolean }
  /** Where to work on a task of the note `file`, from what is written in it */
  noteTasksSuggest: { request: { file: string; message: string }; result: PlaceSuggestion }
  /** From now on these boxes are ticked when the session is done, and it is done when they are */
  noteTasksLink: { request: { sessionId: string; boxes: BoxRef[] }; result: null }
  /** This box and those below it are free for another chat, or all of the session's without a `box`; the session stays as it is */
  noteTasksUnlink: { request: { sessionId: string; box?: BoxRef }; result: null }
  /** Kept beside the notes, which stay as they are */
  noteTasksHide: { request: { boxes: BoxRef[]; hidden: boolean }; result: null }
  /** Stop waiting for boxes that could not be ticked */
  noteTasksDismiss: { request: { linkId: string }; result: null }
}

export type NoteTasksRequest = { [Op in keyof NoteTasksOperations]: { op: Op } & NoteTasksOperations[Op]['request'] }[keyof NoteTasksOperations]
export type NoteTasksResult = NoteTasksOperations[keyof NoteTasksOperations]['result']
