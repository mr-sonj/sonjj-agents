# What This App Has Beyond Sources and Skills

Read this when the user asks what the app can do, or about projects, the Files tab, Git, the Checklist, finding or deleting chats, a
workspace on a server and its connection, where data is kept, sharing or updates. Things with a guide of their own are only linked.

| Topic | Guide |
|---|---|
| A chat's folder picked from its first message | [auto-working-directory.md](./auto-working-directory.md) |
| Skill folders: custom, extra, those of projects | [skills.md](./skills.md) |
| Chats without a status, the board | [statuses.md](./statuses.md) |

## Folders

- **Workspace folder**: the app's own data (`config.json`, sessions, labels, statuses, …). Its path is in your system
  prompt. Not a place for the user's files.
- **Working directory of the workspace** (`defaults.workingDirectory` in the workspace's `config.json`, Settings >
  Workspace): the user's own folder, such as a notes vault or a folder of repositories. The Files tab, the checklist and
  auto working directory all start from it, and do nothing without it.
- **Working directory of a chat**: where your shell runs. Unless auto working directory is on, a new chat starts in the
  folder last picked in a chat; Reset in the folder menu goes back to the workspace's.

Everything the app keeps is in `~/.craft-agent/`, or in the folder `CRAFT_CONFIG_DIR` names (common on servers; Docker
images set it). These guides write the default path: with `CRAFT_CONFIG_DIR` set, use that folder in shell commands.
With a remote workspace, all of these folders are on the server, not on the computer the user sits at.

**Cleaning up a disk:** the home folder may also hold an older hidden folder whose name ends in `-agent`, without an `s`. The first
start copied the data from there. Do not delete it or advise that: chats begun before the copy can still run in it, and could
not be continued without it. The app this data came from uses it too, when it is still installed.

`AGENTS.md` and `CLAUDE.md` files are listed in `<project_context_files>` for three folders: the workspace's working
directory, the parent of the chat's folder, and the chat's folder. The project's own folder is added when the chat
belongs to one.

## Projects

A project groups chats and gives them instructions, memory, files and skills. The user makes one with **Projects → +**,
from a name and a location or from an existing folder. There is no tool for it: do not write `projects/<slug>/config.json`
by hand.

| | Project in the user's own folder | Older project |
|---|---|---|
| In `projects/<slug>/config.json` | `"contentInWorkingDirectory": true`, `workingDirectory` is the folder | no such key |
| Instructions | `<folder>/AGENTS.md` | in the project's settings |
| Description | `description` in that file's frontmatter | in `config.json` |
| Memory | `<folder>/.agents/MEMORY.md` | `projects/<slug>/MEMORY.md` |
| Files | `<folder>/assets/` | `projects/<slug>/assets/` |
| Skills | `<folder>/.agents/skills/<name>/SKILL.md`, in every chat of the project | none |

- Add to the memory only with `project_memory_append`, never with Write or Edit.
- Save results worth keeping in the project's folder, not in the session's folder.
- When the project's folder is missing (moved, drive not mounted), tell the user; do not create it.
- Two projects cannot share a folder. Changing a project's folder in its settings moves no files.
- Removing a project leaves its folder, unless the user ticks the box that moves it to the trash.

## Sources and Skills in the Sidebar

**Sources** (plug) and **Skills** (lightning) are icons with a count at the bottom of the sidebar, next to **Settings** and **What's New**. Their
names show when the mouse rests on them. APIs, MCPs and local folders are tabs above the list of sources, when there is more than one
of these types. **Pages** is a tab at the top of the sidebar, next to **Automation**:
**New Page** makes a blank one, a right-click on a page moves it to a group or deletes it.

## Finding Chats

- A click on a list in the sidebar (**All Sessions**, a status, a label, …) shows all of its chats: filters and search left from
  before are cleared. A click on a project shows all of that project's chats.
- When a chat seems to be missing, have the user click **All Sessions**; archived chats are under **Archived**.
  Chats that an automation started are in the **Automation** tab at the top of the sidebar, under the name of the automation.
- In the sidebar a project shows its initial on its color (`color` in its settings, else one the app picks), the number of chats that are not
  finished, a dot when one is unread or waits for the user, and a spinner while an agent works there.
- The project of a chat is shown next to its title: a click changes or opens it. A new chat without one says *No project*. It is
  not there on a narrow, phone-like window.

## Deleting Many Chats

You have no tool that deletes chats, and must not delete session files yourself. Point the user to one of these; the app
lists the chats that go and asks before it deletes them for good:

- **Delete chats…** in the filter menu of the chat list, or on a right-click on **All Sessions** or a status in the
  sidebar: choose by status and age.
- For the chats that automations started: a right-click on **All runs** or on one automation in the **Automation** tab of the
  sidebar. The ones without a status are only offered there, unless they need the user.
- A right-click on a group heading in the chat list (a day, a status, a project): all chats under it.
- Select several chats, then **Delete**.

Running chats are kept, and flagged ones unless the user says so. To only tidy up, offer to archive instead:
`archive_session` archives one other chat at a time and can be undone.

## Files

The **Files** tab beside **Chats**, above the session list, shows the workspace's working directory as a tree. Text files
(UTF-8, up to 2 MB) open in tabs next to the chat and save as the user types; pictures, PDFs and others open in a
preview.

- **The folder of the open chat** is a tree at the bottom of the **Chats** tab, and follows when the user picks another chat. Its top edge
  can be dragged, a click on its name closes it, `+` adds a file or folder, and the last button shows the folder in the Files tab. A chat that works in the
  workspace's own folder, as most new ones do, has no such tree. For one outside that folder, or whose folder was moved or deleted, it only says where that is.
- **Renaming or moving a folder** there takes the chats that work in it along. Doing that in your shell does not.
- **Links to files and folders in your answers** open with one click: see [below](#links-to-files-in-the-chat).
- **Finding**: the box over the tree looks for file names, then for text in the Markdown notes, with or without accents. ⌘O opens a
  file by name from anywhere, and ⌘F finds and replaces in the open file (Ctrl on Windows and Linux).
- **Web pages and mockups** run in the built-in browser, also when the files are on a server: a click on `.html` in the tree, or
  **Open in browser** on a right-click, also for pictures, PDFs and videos. **Edit code** opens the text instead. Open one
  yourself with `browser_tool`: [browser-tools.md](./browser-tools.md#showing-files).
- **In the tree**: buttons and a right-click make, rename and move files and folders to the trash of the computer they are on;
  dragging moves them. It looks again when the window gets the focus and when you start or stop, not at every change on disk.
- You can edit a file the user has open. If they have unsaved typing in it, the app shows both versions and asks.
- **Add to chat** in the tab bar or on a right-click puts a file in the message; selected text gets the same button and arrives as the
  file with its lines (`L3-L7`).
- Notes work as in Obsidian: `[[note]]`, `[[note#heading]]`, `![[note]]`, properties, callouts, tags, backlinks, an outline and folding.
  Tables, `==highlights==`, `$formulas$` and Mermaid blocks are drawn while typing. ⌘B, ⌘I and ⌘K make bold, italic and a link.
- **Templates**: a button in a note inserts one. The folder and formats in `.obsidian` are used, else a folder `templates`. The app has no
  daily notes of its own: make them the way the user's folder does, by its `AGENTS.md`, skills or templates.
- **Lists of notes** keep one file, such as `AGENTS.md`, telling what else there is to read: see [below](#lists-of-notes).
- **Pictures** pasted or dropped into a note (up to 10 MB) are saved in the folder set in `.obsidian`, else in the nearest `assets`.
- **Graph view** of the notes and their links: a button over the tree for all, a right-click on a folder for that folder, a button in the
  tab bar for the open note. It has filters, color groups, forces and a timelapse.
- Renaming or moving a note **in the app** offers to update the links to it. When you do it with a command, update the
  links yourself.
- Names starting with a dot are hidden until the user picks them with the eye button. Files that hold secrets, such as
  `.env`, are not opened.
- **Limits**: only the first 5000 folders are looked in. When the working directory is the home folder, there is no search in the text of
  notes, no backlinks, no graph and no updating of links: suggest a folder of notes as the working directory.

### Lists of Notes

The insert button at the bottom of an open note makes one: the user picks a folder, whether to take the folders in it, and which properties to show.
Type one line in any note, on a line of its own. Within a minute, or some seconds when it is typed in the app, the app writes the list below it, and keeps it as the files are,
whoever adds, renames, removes or edits them:

```markdown
<!-- file-list: docs -->
- [setup](docs/setup.md): How to install and run it
- [release](docs/release.md): Read before publishing a version
<!-- /file-list -->
```

| Line | Lists |
|---|---|
| `<!-- file-list: docs -->` | the Markdown files in `docs`, a path from the folder of the note; `.` is that folder itself |
| `<!-- file-list: docs/** -->` | those in the folders below it too |
| `<!-- file-list: docs \| status, owner -->` | the same, with these properties of each file after its name |

- The text after a name is the `description` in the properties (YAML) of that file. Write it so that an agent knows **when** to open the
  file. Without one there is only the name: when the user wants a useful list, offer to add the missing descriptions.
- Never edit between the two comments: it is replaced. Change the files, or the first line. To stop a list, remove both comments.
- When you make a file in a listed folder, give it a `description`; do not add it to the list yourself.
- At most 200 files are shown. Folders outside the working directory are not listed, and lists in hidden folders are only kept in `.agents`.
  Nothing is updated while the app or server is not running, or when the working directory is the home folder.
- It does not run Dataview queries, and leaves lists made by plugins of Obsidian alone.

### Links to Files in the Chat

Write the path of every file you made, changed or talk about: as a Markdown link, between backticks, or as plain text.

| What the path leads to | A click |
|---|---|
| Text file in the tree | opens it in a tab, at its line for `src/app.ts:40` or `src/app.ts#L40` |
| Folder in the tree | shows it in the tree, also one that starts with a dot |
| Picture or PDF | opens a preview |
| Web page (`.html`) | opens it in the built-in browser |
| A file outside the tree, or for another app (`.xlsx`, `.docx`, …) | shows a menu of ways to open it |

- A relative path starts from the working directory of the chat. For a file elsewhere, write the whole path.
- A path with spaces is no link in plain text: put it between backticks, or in a link as `[My note](</path/My note.md>)`.
- With a workspace on a server, write the path as it is there. Do not give `file://` addresses.
- ⌥-click (Alt) opens a file in its default app, except when it is on a server.

## Git

When the working directory is in a repository, a panel below the tree in the **Files** tab shows the changes since the last commit.
The tab shows how many files changed, and the tree colors them: `M` changed, `U` new, `D` deleted, `!` in conflict. There is no
panel when Git is not installed there, or when the working directory is the home folder or holds it.

| To | The user |
|---|---|
| See changes | clicks a file in the list, or the button over the list for all of them at once |
| Undo changes | uses the arrow on a file, or the one for all. It asks first; new files go to the trash |
| Commit | types a message and presses **Commit** (⌘Enter). Empty means `vault backup:` and the time; the list of files is added below it |
| Have the message written | presses the sparkles button: AI writes it from the changes, to edit before the commit |
| Keep a new file out | presses the crossed-out eye on it, which adds it to `.gitignore` |
| Get and send commits | presses `↓` (pull, always a merge) and `↑` (push), with the number of commits waiting. A click on the branch name looks for new ones |
| Resolve a conflict | edits the files marked `!`, marks each as resolved, then commits; or undoes the merge |
| See earlier versions | presses the clock for the folder, or **History** on a right-click on a file or folder; a file can be put back as it was in a commit |
| Start with Git | presses **Set up Git** in a folder without it. The first push asks for the address of an empty repository |

- It commits every change in the folder: there is no choice of single files, and there are no branches. In a larger repository
  it shows and commits only what is in this folder. For the rest, use `git` in your shell.
- A repository in a folder below the working directory keeps its own changes: the tree colors them while the open chat works in it, and
  **History** works there. Commit them with `git` in your shell.
- New files that may hold secrets are asked about before a commit. For the AI message the start of the changed files goes to the
  small model of the workspace's connection, but never the text of files such as `.env`.
- It uses the Git and the sign-in of the computer the files are on. When a push is refused there, the user signs in on
  that computer, for example with `gh auth login`.
- An unfinished rebase blocks its commit and pull: do not leave one behind.

## Checklist From Notes

Off until the user turns on **Settings > Workspace > Checklist from Notes**. **Checklist** in the sidebar,
below Projects, then shows how many items are open, the first seven with their check boxes, a tab for each chosen folder, and *Done*; a click on it lists everything. With the sidebar hidden it is a tab next to Files. It has the open
check boxes (`- [ ]`, `- [/]` in progress) in the Markdown notes of the working directory.

- Notes with a day (`2026-12-28`) or week (`2026-W52`) in their name come first. In folders the user chose, every note with an open box
  is listed, however old; with more than one, there is a tab for each folder (its own items, *Done* and *Hidden*) and one for all, newest first. When the app looks everywhere, days and weeks go to *Older* after 14 days, and notes without a date are folded under *Other notes* and not counted.
- A note with a day and a name (`2026-12-21-new-shop.md`; a weekday is no name) is one big task: its boxes are the steps, it counts once. When
  the app looks everywhere, it goes to *Older* 14 days after its last change.
- So to put a task on the user's list, write `- [ ] …` in the note of the day, or in any note of a chosen folder. Boxes indented below
  it are its steps.
- A click on a box makes a session (`todo`, message filled in, not sent). The box only says whether the task is done; how far
  the session is shows next to it. When the agent stops, also to wait for a plan or a sign-in, the session goes to `needs-review`. When it becomes `done`, by status
  or on the board, the app ticks its boxes, and when all its boxes are ticked, it becomes `done`. A box opened again puts it back to `todo`.
- In such a session leave the box alone, text included: ticking it finishes the session, which is up to the user, and the
  app finds it by its text.
- When the session is cancelled or deleted, or the user picks **Unlink from the session** on a right-click, another one can be started.
  **Hide here** and **Skip this note** take items off the list without changing the note.
- The settings are in `note-tasks/settings.json` of the workspace folder: `enabled`, `everywhere`, `folders`, `skip`,
  with paths from the working directory. Do not edit the other files there (`links.json`, `hidden.json`,
  `ticked.json`).

This is not the Tasks board: `create_task` makes a board task and writes nothing to a note.

## Workspaces on a Server

A workspace can live on another computer that runs the server, connected with **Connect to remote server** when adding a
workspace. The address may be `wss://`, or plain `ws://` in a network the user trusts, where the token is sent unencrypted.

- **Connection lost**: the app connects again by itself, also right after the computer wakes, is unlocked or is back on the
  network. To do it at once, click the workspace in the workspace menu.
- **A crossed-out cloud** next to the workspace's name means no connection: resting the mouse on it in the menu shows why, and a click
  on it opens the screen to enter the address and token again.
- Still nothing: check that the server runs, that its address and port are the same, and that it listens on the network. From a
  release package it listens on its own computer only, unless started with `CRAFT_RPC_HOST=0.0.0.0` and either TLS or
  `--allow-insecure-bind`.

## Shared Folders

A folder can be shared with other people: right-click it in Files, *Share…*, and send the link. The link is for one person
and 7 days. The other person opens it in this app, or pastes it under *Add Workspace…* → *Join a shared folder*, and gets a copy that
stays in sync as a workspace of their own. Chats, sources, AI accounts and terminals are not shared. The person button at the top of Files
shows the state, the people, *Old versions* (30 days) and what two people changed on the same line.

**Settings > Team** lists every folder shared from this computer, or joined on it, with whom, and how syncing goes. With a
workspace on a server open, the folders of the server are listed apart. A click opens the same dialog, where a person can be removed.

The computer that has the folder shares it: for a workspace on a server that is the server, which goes on syncing with the app closed. For a
local workspace it is the user's own computer, which has to be on, with the app open. Joining always puts the copy on the computer the app runs on.

What this means for you as an agent:

- Writing a file can be refused because somebody is changing it on another computer, or because a newer version is still arriving.
  Do other work, read the file again, then retry. Do not get around it with a shell command.
- A file named `x.sync-conflict-<date>-<device>.md` is the other version of `x.md`. When asked to merge, read both, write the result
  to the original name, and delete the copy. Where they contradict each other, ask.
- Leave `.sonjj/`, `.stfolder` and `.stignore` in the folder alone: syncing depends on them.
- Neither sent nor accepted: passwords and keys (`.env` files except `.env.example`, `.ssh`, `*.pem`, `credentials.json`, …), settings that can
  start programs (`.git`, `.claude`, `.mcp.json`, `.vscode`, …), `node_modules`, `.venv`. Each person needs their own. *Share…* → *Not synced* has
  the whole list, and there the user adds names and paths, one per line (`drafts`, `*.psd`, `/clients/acme`). **Settings > Team > Not synced** does the same for
  all folders, those shared later too. Both apply to that person's computer;
  on the owner's it keeps files from everybody. Copies others already have stay with them.
- It goes by name: a password inside a note or a script is sent. Do not write one into a shared folder; warn when you see one there.
- Do not put a shared folder in iCloud Drive, Dropbox or another Syncthing: two programs syncing one folder damage files.
- Not connecting: both apps must be open, and port 22100 reachable on the owner's computer or server. Otherwise the owner stops
  sharing and shares again with *They are on another network*.

## Default Sources

The sources that are on in new chats are under **Settings > Workspace > Default Sources**: one line with their names, and a click
on it shows the switches.

## Sharing, Sign-In, Updates

- **Sharing is off** in release builds: chats and pages are not uploaded, and there is no Share button. What was shared
  before can still be opened and revoked. For pages see [pages.md](./pages.md#sharing).
- **Google, Microsoft and Slack** need an app or token of the user's own: [sources.md](./sources.md#common-providers).
- **Updates**: a released desktop app updates itself; **What's New** in the sidebar lists the changes. A server from a
  release package is updated with `./update.sh` in its folder (`--check` only looks, `--rollback` goes back). Update both:
  an app on an older server hides what that server cannot do.
- **Links** that open the app start with `craftagents://`.
