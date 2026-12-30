# What This App Has Beyond Sources and Skills

Read this when the user asks what the app can do, or about projects, the Files tab, Git, the Checklist tab, deleting chats, where data
is kept, sharing or updates. Things with a guide of their own are only linked.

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

## Deleting Many Chats

You have no tool that deletes chats, and must not delete session files yourself. Point the user to one of these; the app
lists the chats that go and asks before it deletes them for good:

- **Delete chats…** in the filter menu of the chat list, or on a right-click on **All Sessions** or a status in the
  sidebar: choose by status and age.
- A right-click on a group heading in the chat list (a day, a status, a project): all chats under it.
- Select several chats, then **Delete**.

Running chats are kept, and flagged ones unless the user says so. To only tidy up, offer to archive instead:
`archive_session` archives one other chat at a time and can be undone.

## Files

The **Files** tab beside **Chats**, above the session list, shows the workspace's working directory as a tree. Text files
(UTF-8, up to 2 MB) open in tabs next to the chat and save as the user types; pictures, PDFs and others open in a
preview.

- Link to files in your answers: a click opens a text file of the tree in a tab, and a web page (`.html`) in the built-in
  browser.
- **Web pages and mockups** run in the built-in browser, also when the files are on a server: a click on `.html` in the tree, or
  **Open in browser** on a right-click, also for pictures, PDFs and videos. **Edit code** opens the text instead. Open one
  yourself with `browser_tool`: [browser-tools.md](./browser-tools.md#showing-files).
- You can edit a file the user has open. If they have unsaved typing in it, the app shows both versions and asks.
- A selection the user adds to the message arrives as the file with its lines (`L3-L7`).
- Notes work as in Obsidian: `[[note]]`, `[[note#heading]]`, `![[note]]`, properties, callouts, tags, backlinks, graph,
  daily notes and templates. The folders set in `.obsidian` are used.
- Renaming or moving a note **in the app** offers to update the links to it. When you do it with a command, update the
  links yourself.
- Names starting with a dot are hidden until the user picks them with the eye button. Files that hold secrets, such as
  `.env`, are not opened.

## Git

When the working directory is in a repository, a panel below the tree shows the changes since the last commit: diffs,
discard, commit, pull (always a merge), push, conflicts, history, and earlier versions of a file. A folder without Git
can be set up there.

- The panel has no branches and no choice of single files for a commit: it commits every change in the folder.
- It uses the Git and the sign-in of the computer the files are on. When a push is refused there, the user signs in on
  that computer, for example with `gh auth login`.
- An unfinished rebase blocks its commit and pull: do not leave one behind.

## Checklist From Notes

Off until the user turns on **Settings > Workspace > Checklist from Notes**. The **Checklist** tab then lists the open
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
- The settings are in `note-tasks/settings.json` of the workspace folder: `enabled`, `everywhere`, `folders`, `skip`,
  with paths from the working directory. Do not edit the other files there (`links.json`, `hidden.json`,
  `ticked.json`).

This is not the Tasks board: `create_task` makes a board task and writes nothing to a note.

## Sharing, Sign-In, Updates

- **Sharing is off** in release builds: chats and pages are not uploaded, and there is no Share button. What was shared
  before can still be opened and revoked. For pages see [pages.md](./pages.md#sharing).
- **Google, Microsoft and Slack** need an app or token of the user's own: [sources.md](./sources.md#common-providers).
- **Updates**: a released desktop app updates itself; **What's New** in the sidebar lists the changes. A server from a
  release package is updated with `./update.sh` in its folder (`--check` only looks, `--rollback` goes back). Update both:
  an app on an older server hides what that server cannot do.
- **Links** that open the app start with `craftagents://`.
