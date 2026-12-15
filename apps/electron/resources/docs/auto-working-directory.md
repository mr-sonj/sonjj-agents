# Auto Working Directory

A new session's first message can move the session to the folder it is about, before the agent starts, so that
folder's `AGENTS.md`/`CLAUDE.md` and the shell's folder are right from the first turn.

- With the switch on, a new chat starts in the workspace's default working directory (the "root"), never in a folder
  remembered from an earlier session. Its first message then picks from the root: the folder of a project skill it
  mentions, a folder holding an `AGENTS.md`, a task folder inside it, or the folder the latest chat worked in. Unsure
  means the root.
- It never runs once the user picks a folder below the root. Picking the root itself (or Reset) leaves it on.
- It never touches tasks, their subtasks, kanban tiles, automations, branches or sessions opened for a project.

Read this before turning the feature on or off, or before describing a folder for it.

## The switch

The workspace's `config.json` (its path is under **Workspace structure** in your system prompt, as "Workspace
settings"), top-level key `autoWorkingDirectory`: `true` turns the feature on for this workspace. Remove the key (or
set `false`) to turn it off. A string such as `"true"` does **not** count. It needs `defaults.workingDirectory` in the
same file (the "root"); without it the feature does nothing: ask the user to set it in Workspace Settings first.

```json
{
  "defaults": { "workingDirectory": "/Users/me/work" },
  "autoWorkingDirectory": true
}
```

There is no folder list: the folders describe themselves. An older `autoWorkingDirectoryFolders` key is ignored.

## Which folders it picks from

Every folder below the root that holds an `AGENTS.md` (any case) is a folder it may move to: a project, an area, a
task folder, a site. A `.agents/` folder is not needed (that is what makes a folder's skills load, see below). The model
reads each one as its path below the root and the frontmatter of that `AGENTS.md`:

```markdown
---
title: "Acme API"
description: "Acme storefront API: pricing, endpoints, API keys and the partner dashboard."
aliases: [acme, storefront]
---

# Acme API
...
```

- The model reads `title — description (aliases: a, b)`, up to 1,000 characters, then `[contains: …]`: up to 15 names
  of the folder's own folders (`name/`) and notes (without `.md`), then other files. A folder with none of these is
  still offered, by its path alone, so a folder whose name says little needs a `description`: what the folder is, its
  topics and the words the user would use for it, in the user's own language. Say what the folder is not for too
  (for example `Not for: editing published pages`): the model is told never to pick a folder for work its description
  excludes, and to pick a folder nested in another only for its own narrower subject.
- `aliases` (optional): other names the user calls the folder by, as `[a, b]`, one `- name` per line under the key, or
  `a, b`.
- A folder's own name or one of its aliases in the message (4+ characters, whole word, any case, accents as written) is
  a hint, never a pick on its own: the model still decides, and a folder the message names needs a confidence of 0.5
  instead of 0.7 (0.85 for the small model). A common word that happens to name a folder ("social", "sites") does not move the
  session unless the model picks it.
- A folder named `stay`, `unclear` or `last` right below the root cannot be picked (those are reserved words). At most
  200 folders are offered.

How the folders are found, so a big root (the home folder, a vault) stays quick:

- At most 4 levels below the root; the root's own `AGENTS.md` does not count. A folder found is looked into too (it may
  hold others). Links to folders are followed once, never one to the root or a folder above it.
- Only the first 16 KB of an `AGENTS.md` is read, and only when it is a regular file (a pipe or a link to a device is
  offered by its path alone).
- Every folder below the root is offered, cloned repositories included, and its frontmatter goes to the model as
  written: point the root at folders the user trusts (a work folder, a vault), not at a downloads folder.
- Never looked into: folders starting with `.` or `_` (`.obsidian`, `.git`, `.venv`, `__pycache__`, `_archive`),
  package and build folders (`node_modules`, `bower_components`, `jspm_packages`, `vendor`, `Pods`, `Carthage`,
  `DerivedData`, `build`, `dist`, `out`, `target`, `coverage`, `venv`, `site-packages`, any case), macOS packages
  (names ending in `.app`, `.framework`, `.bundle`, `.photoslibrary`, `.musiclibrary`, `.tvlibrary`, `.xcodeproj`,
  `.xcworkspace`) and the home folder's own `Library`.
- At most 2000 entries of a folder are read, and the look stops after 2000 folders or 250 ms, keeping what it found
  (the server log says so). What it found is kept for 30 seconds.

**Workspace Settings → Auto working directory** (right below Advanced) shows how many folders it found while the switch
is on; a click lists them as a tree of folder names, each with how many skills its `.agents/skills` holds, and hovering
a name shows what the model reads about it.

## Describing a folder for it

1. Read `config.json` and note `defaults.workingDirectory`: the folder must be inside it, at most 4 levels down, and not
   inside a folder that is never looked into (above).
2. Create `<folder>/AGENTS.md` if it is missing.
3. Add or update its frontmatter: keep every other field and the rest of the file as they are, and write `title`,
   `description` (and `aliases` if the user gives other names).
4. Tell the user what you added and whether the switch is on.

## Skills, task folders and the last folder

- **A project's skill.** When the first message mentions a skill (picked from the @ menu) whose folder is
  `<folder>/.agents/skills/<name>/` (symlinks followed) inside the root, the session moves to exactly that `<folder>`
  before anything else is checked, `AGENTS.md` or not, and never into one of its task folders. Skills of the root's own
  `.agents`, of `~/.agents` or of any other place do not count, and neither do skills of different folders mentioned
  together. A folder the user picked still stands.
- **Task folders.** Once a folder is picked, the session goes into one of its direct subfolders when the message
  shares at least two words with that subfolder's name (and no other subfolder as many). Words of the folder's own path,
  numbers such as dates and words under 3 characters do not count; subfolders starting with `.` or `_` and subfolders
  holding their own `AGENTS.md` (the model picks those itself) are skipped. Example: in `projects/acme`, "the lan dashboard" picks `241101-acme-build-lan-dashboard`.
- **The last folder.** The folder the workspace's latest chat worked in (inside the root, not the root) is offered to the
  model for a message that continues earlier work ("continue", "keep going"). Tasks, automations and hidden sessions do
  not count as chats.

## Which model picks

A path in the message or an attachment decides first: the deepest folder holding an `AGENTS.md` that contains it (or
the root). Otherwise the decision model (Jev) picks when it is on in Settings → AI, and needs a confidence of 0.7 (0.5
for a folder the message names); else the small model of the session's connection does (one short call, at most 8
seconds): it replies with a folder and how sure it is from 0 to 100, and needs 85 (50 for a folder the message names;
a small model's own number runs high), otherwise the chat stays at the root. A reply without a number is taken as it
is. Only the message, attachment names, the folders' descriptions and paths relative to the root
are sent, never absolute paths.
