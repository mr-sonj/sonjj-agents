# Auto Working Directory

A new session's first message can move the session to the folder it is about, before the agent starts, so that
folder's `AGENTS.md`/`CLAUDE.md` and the shell's folder are right from the first turn.

- With the switch on, a new chat starts in the workspace's default working directory (the "root"), never in a folder
  remembered from an earlier session. Its first message then picks from the root: the folder of a project skill it
  mentions, a folder holding an `AGENTS.md`, a task folder inside it, or the folder the latest chat worked in. Unsure
  means the root.
- While the message is written, the chat box shows the folder the chat would go to, with folders to pick instead
  (below).
- It works the same for a chat started with `/new` in Telegram, WhatsApp or Lark: the first message after `/new` picks
  the folder, and the chat gets a line such as `📁 projects/acme` when the session moves. The text after `/new` is only
  the session's name.
- It never runs once the user picks a folder. Picking the root means the root: the chat stays there. Reset in the
  folder menu goes back to automatic.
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

## Folders above the chat box

In a new chat with the switch on, the folder button shows `<folder> · auto`: where Enter would put the chat. Above the
chat box are up to 3 folders likely for the message (sparkles), up to 3 folders of recent chats (clock), and the root
(house) when the chat would leave it. A click picks that folder, a second click goes back to automatic. Pressing Enter
uses the folder shown; when the message changed since, it is picked again.

With the decision model (Jev) on, the message is read about half a second after the user stops typing, from 2 words on.
Without it only a path or a skill in the message is followed while typing (the small model is too slow for that), and
the pick happens on Enter as before; the recent folders are shown either way.

**What is sent before Enter:** the text typed in a new chat, its attachment names, and up to 20 recent chats of the
workspace (title, cut at 80 characters, folder below the root, age) go to the decision model, with what it reads about
the folders (see **Which model picks**). To stop it, turn off
**Workspace Settings → Auto working directory → Suggest folders while typing** (shown while the decision model picks),
or set `"autoWorkingDirectorySuggest": false` at the top level of `config.json`; the key missing means on. Then nothing
is sent before Enter.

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
  a hint, never a pick on its own: the model still decides. For the small model, a folder the message names needs a
  confidence of 50 instead of 85. A common word that happens to name a folder ("social", "sites") does not move the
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
- **Recent chats.** The model also sees the titles and folders of up to 20 recent chats, as a hint for a message that
  goes on with one of them. A message that says what it is about is picked by that, whatever the recent chats were.

## Which model picks

A path in the message or an attachment decides first: the deepest folder holding an `AGENTS.md` that contains it (or
the root). Otherwise the decision model (Jev) picks when it is on in Settings → AI, and needs a confidence of 0.5. When
its first answer is under 0.9, it is asked a second time about the up to 4 likeliest folders only, now with the first
5,000 characters of the text of each one's `AGENTS.md`; the mean of both answers counts. So the text of an `AGENTS.md`
helps too: say near its top what work belongs there. With TypeSafe as the provider and no model set in `decisionLayer`, folders are
picked with `jev-1.16.0`, whatever version the app's other decisions use. Without the decision model the small model of the session's connection does (one short call, at most 8
seconds): it replies with a folder and how sure it is from 0 to 100, and needs 85 (50 for a folder the message names;
a small model's own number runs high), otherwise the chat stays at the root. A reply without a number is taken as it
is.

Two folders that keep being mixed up need descriptions that say which kind of work each is for, and is not for.

When the user moves a chat after the router placed it (or left it at the root), or picks another folder than the one
shown before sending (`stage: "draft"`), the app adds a line to
`logs/auto-working-directory.jsonl` in its config folder (`~/.craft-agent` unless set otherwise): `auto` (where the
router left it), `user` (where the user moved it), the confidence, `userMessages` so far and the `sessionId`, never the
message. To improve the picks, look for pairs that repeat with a low `userMessages`, read those sessions' first
messages, and add the user's words to that folder's `aliases` or `description`.

Only the message, attachment names, the titles of recent chats, the folders' descriptions and paths relative to the root
are sent, and to the decision model also the start of the `AGENTS.md` text of the likeliest folders, as written. The
router adds no absolute paths of its own. Keep secrets out of `AGENTS.md`.
