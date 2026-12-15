# Auto Working Directory

A new session's first message can move the session to the project folder it is about, before the agent starts, so
that project's `AGENTS.md`/`CLAUDE.md` and the shell's folder are right from the first turn.

- With the switch on, a new chat starts in the workspace's default working directory (the "root"), never in a folder
  remembered from an earlier session. Its first message then picks from the root: the folder of a project skill it
  mentions, a project, a task folder inside it, or the folder the latest chat worked in. Unsure means the root.
- It never runs once the user picks a folder below the root. Picking the root itself (or Reset) leaves it on.
- It never touches tasks, their subtasks, kanban tiles, automations, branches or sessions opened for a project.

Read this before turning the feature on or off, or before making a folder a project it can pick.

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

There is no folder list: the projects describe themselves. An older `autoWorkingDirectoryFolders` key is ignored.

## What makes a folder a project

A folder below the root is a project when it holds a `.agents/` folder (the root's own does not count). It can be
picked only when its `AGENTS.md` (any case) starts with frontmatter that has a `description`:

```markdown
---
title: "Acme API"
description: "Acme storefront API: pricing, endpoints, API keys and the partner dashboard."
aliases: [acme, storefront]
---

# Acme API
...
```

- `description` is what the model reads to decide, so say what the project is, its topics and the words the user
  would use for it, in the user's own language. Up to 400 characters are used. Without a `description` the folder is
  never picked (its skills still work, see below).
- `aliases` (optional): other names the user calls the project by, as `[a, b]`, one `- name` per line under the key,
  or `a, b`. A folder's own name or one of its aliases in a message (4+ characters, whole word, any case) moves the
  session there without asking a model. Aliases match with their accents as written: add an unaccented alias too if
  the user types without accents. Shorter aliases are only read by the model.
- Folders starting with `.` or `_` (such as `_archive`) and `node_modules` are never looked into. Projects are found
  at most 4 levels below the root, and a project may hold other projects.
- A project named `stay`, `unclear` or `last` right below the root cannot be picked (those are reserved words).

**Workspace Settings → Auto working directory** lists the projects found while the switch is on, and marks those
without a description.

## Making a folder a project

1. Read `config.json` and note `defaults.workingDirectory`: the folder must be inside it.
2. Create `<folder>/.agents/` if it is missing (it also holds the project's skills in `.agents/skills/`).
3. Add or update the frontmatter of `<folder>/AGENTS.md`: keep every other field and the rest of the file as they are,
   and write `description` (and `aliases` if the user gives other names).
4. Tell the user what you added and whether the switch is on.

## Skills, task folders and the last folder

- **A project's skill.** When the first message mentions a skill (picked from the @ menu) whose folder is
  `<folder>/.agents/skills/<name>/` (symlinks followed) inside the root, the session moves to exactly that `<folder>`
  before anything else is checked, description or not, and never into one of its task folders. Skills of the root's own
  `.agents`, of `~/.agents` or of any other place do not count, and neither do skills of different folders mentioned
  together. A folder the user picked still stands.
- **Task folders.** Once a project is picked, the session goes into one of its direct subfolders when the message
  shares at least two words with that subfolder's name (and no other subfolder as many). Words of the project's own path,
  numbers such as dates and words under 3 characters do not count; subfolders starting with `.` or `_` and other projects
  are skipped. Example: in `projects/acme`, "the lan dashboard" picks `241101-acme-build-lan-dashboard`.
- **The last folder.** The folder the workspace's latest chat worked in (inside the root, not the root) is offered to the
  model for a message that continues earlier work ("continue", "keep going"). Tasks, automations and hidden sessions do
  not count as chats.

## Which model picks

A path in the message, or a project's name or alias, decides first. Otherwise the decision model (Jev) picks when it is
on in Settings → AI; else the small model of the session's connection does (one short call, at most 8 seconds). Only
the message, attachment names, the descriptions and paths relative to the root are sent, never absolute paths.
