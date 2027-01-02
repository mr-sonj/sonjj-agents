# Features

What Sonjj Agents adds to the upstream project. The branch `main` is upstream with all of it merged in.

## Custom skills and sources folders

A workspace can load its skills and sources from any folder instead of `<workspace>/skills` and
`<workspace>/sources`, for example a folder shared between workspaces or kept in a git repo. Symlinked
folders work. Set it in **Workspace Settings**; leave it empty to use the default folder.

It can also load skills from more folders (**Extra Skill Folders**), and, with the switch under **Project
skills**, from every project below the workspace's working directory: the `.agents/skills` folder of each
folder holding `.agents/` (at most 4 levels down), with no list to keep. Settings shows the folders found
apart from the ones you add. The look skips hidden, package and build folders (`.obsidian`, `node_modules`,
`dist`, …), macOS packages and the home folder's `Library`, never follows a link to the working directory or
above it, and stops after 2000 folders or 250 ms, so a working directory such as the home folder stays quick.
A skill found this way only adds a name: it never replaces one of your own skills (workspace, global, extra
folders) with the same name. Every project below the working directory counts, cloned ones too, so turn it
on for a folder whose projects you trust.

Main files: `packages/shared/src/workspaces/`, `packages/shared/src/config/watcher.ts`,
`packages/session-tools-core/src/source-helpers.ts`,
`apps/electron/src/renderer/pages/settings/WorkspaceSettingsPage.tsx`.

## New sessions remember the last working directory

When you pick a folder in a session, the next new session in that workspace starts in the same folder.
The reset button sends new sessions back to the workspace's default working directory, and changing that
default in Workspace Settings clears the remembered folder. With auto working directory on in that
workspace, new chats start in the default working directory instead; tasks, automations and other
sessions still start in the remembered folder.

Main files: `packages/server-core/src/sessions/working-directory.ts`,
`packages/server-core/src/sessions/SessionManager.ts`.

## AGENTS.md from external working directories

When a session works in a folder outside the workspace's default working directory, the system prompt
also lists that folder's `AGENTS.md` / `CLAUDE.md`, so the agent follows the project's own instructions.
Discovery depth is limited so large trees stay fast.

Main files: `packages/shared/src/prompts/system.ts`.

## Auto working directory

A new session's first message can move the session to the folder it is about before the agent starts, so
that folder's `AGENTS.md` and the shell's folder are right from the first turn. Turn it on per workspace in
**Workspace Settings → Auto working directory** (off by default). There is no list to keep: every folder
below the workspace's working directory that holds an `AGENTS.md` can be picked, and the model reads each
one as its path plus the `title`, `description` and `aliases` in that file's frontmatter. Settings shows
how many it found and lists them on a click, as a tree with how many skills each holds (hover a name for what
the model reads); an agent in any chat can describe a folder for it (it reads the bundled guide `docs/auto-working-directory.md`). The look for folders
skips hidden, package and build folders, macOS packages and the home folder's `Library`, never follows a link
to the working directory or above it, reads only the start of a regular `AGENTS.md`, and stops after
2000 folders or 250 ms. Each folder's frontmatter goes to the model as written, so point the working
directory at folders you trust, not at a downloads folder. With it on, a new chat starts in the workspace's working directory, not in the
folder remembered from an earlier session, and its first message picks from there: a skill it mentions from
a folder's `.agents/skills` moves it to that folder first, then a path in the message; otherwise the decision
model picks when it is on, else the small model of the session's connection (one short call, at most 8
seconds). A folder's name or alias in the message is a hint for the model, never a pick on its own. The model
also sees the titles and folders of up to 20 recent chats, for a message that goes on with one of them. The
folder of your latest chat is offered for a message that continues earlier work, and once a folder is picked
the session goes into a subfolder whose name the message gives (two words or more). When unsure the session
works in the workspace's folder. It never acts after you pick a folder, the workspace's own included (Reset in
the folder menu turns it back on), and never for tasks, kanban tiles, automations, subtasks, branches,
project or hidden sessions. A move is never remembered as the folder for later sessions. Chats started with `/new`
in Telegram, WhatsApp or Lark work the same way and get a line naming the folder.

While you write the first message, the folder button already shows where the chat would go (`name · auto`),
and tags above the chat box offer other likely folders, recent ones and the workspace's folder: click one to
pick it, again to go back to automatic. Following your typing needs the decision model; without it the tags
show recent folders and the pick happens when you send. What you type in a new chat, its attachment names and
those recent chats are then sent to the decision model before you press Enter: turn off **Suggest folders
while typing** in the same settings to stop that.

Main files: `packages/server-core/src/decisions/cwd-router.ts`,
`packages/server-core/src/sonjj/auto-folder/`, `apps/electron/src/renderer/sonjj/auto-folder/`,
`packages/server-core/src/sessions/SessionManager.ts`,
`apps/electron/src/renderer/pages/settings/AutoWorkingDirectoryFolders.tsx`,
`apps/electron/resources/docs/auto-working-directory.md`.

## Projects in your own folders

A new project keeps its content in a folder you choose, for example in a notes vault or a git repo, instead of the
app's data folder. **Projects → +** asks for a name and a location, or takes an existing folder. A folder with an
`AGENTS.md` is used as it is; otherwise the app adds the parts it lacks and changes nothing that is there. On a
remote server, the folders are the server's.

- `AGENTS.md` holds the instructions, and the `description` in its frontmatter is the project's description.
- `.agents/MEMORY.md` is the project's memory, and `assets/` its files.
- `.agents/skills/` holds skills for every chat of the project, whichever folder the chat works in.

Removing a project leaves its folder, unless you tick the box that moves it to the trash. Projects made before
this keep working from the data folder.

Main files: `packages/shared/src/sonjj/project-folders/`, `packages/server-core/src/sonjj/project-folders/`,
`packages/session-tools-core/src/sonjj/`, `apps/electron/src/renderer/sonjj/project-folders/`.

## Projects at a glance

Each project has a tile with its initial, on the color from its settings or one of its own, in the sidebar, the list of projects, its page
and next to the title of its chats. In the sidebar it also shows how many of its chats are not finished, a dot when one is unread or waits for
you (a permission, a plan, *Needs Review*), and a spinner while an agent works in one.

Code: `apps/electron/src/renderer/sonjj/project-tiles/`.

## Files

Browse and edit the files of a workspace in the app. The **Files** tab above the session list shows the workspace's
working directory as a tree; files open in tabs between the list and the chat, save as you type, and are back when you
open the app again. Pictures, PDFs and other files open as they do elsewhere in the app. On a remote server, the files
are the server's.

- **Next to the chats**: when the open chat works in a folder below the workspace's, that folder is a tree at the bottom of the Chats tab. It follows as you go from chat
  to chat, can be resized and closed, and does what the Files tab does. A Git repository in there shows its changes and history, also when the
  workspace's folder is in none.
- **Finding**: the box over the tree looks for names, then for text in the Markdown notes, with or without accents.
  ⌘O opens a file by name from anywhere, and ⌘F finds and replaces in the open file.
- **With the chat**: add a file, or just the text you selected, to the message. Links to text files in the chat open in
  a tab, and links to folders in the tree, also when the path is written as code. When an agent changes a file you are typing in, the app shows the differences and asks before replacing
  either version.
- **Notes** look formatted while you type; the Markdown marks show only on the line you are on. Properties are a table
  you can edit. Tables, callouts, highlights, formulas, Mermaid diagrams and notes shown in other notes
  (`![[note]]`) are drawn in place. Pictures can be pasted or dropped in.
- **Links**: `[[` suggests files and `[[note#` their headings. Each note lists the notes that link to it. Renaming or
  moving a file or folder offers to update the links to it, and names the notes it could not change. That update cannot
  be undone with ⌘Z.
- **Lists of notes**: type `<!-- file-list: docs -->` in a note, and the app keeps a list of the Markdown files in that folder below
  it, each with the `description` from its properties. In an `AGENTS.md` it tells an agent what there is to read and when, without opening every
  file. `docs/**` takes the folders below too, and `docs | status, owner` shows more properties.
- **Graph view**, with the settings of Obsidian's: filters, color groups, display and forces, tags, attachments and notes
  that do not exist yet, and a timelapse. It shows every folder, or the one you right-click with those below it. The local graph
  follows the open note, up to five links away. Searches know `path:`, `file:`, `tag:`, `-`, `OR` and quotes; other words are
  looked for in names, not in the text.
- **Web pages and mockups**: an `.html` file opens in the built-in browser and runs as on a web server, also when it is on a
  remote server. *Open in browser* does the same for SVG, pictures, PDFs, video and audio. Agents use it with
  `browser_tool navigate <path>`. Pages can read the files of their own folder tree, other web sites cannot; files that hold secrets are refused.
- **Obsidian**: templates, the graph and the folder for pictures follow the settings in `.obsidian`, when there are any.
- **Git**: when the folder is in a repository, the tab shows how many files changed, they are colored in the tree, and a panel below it shows the
  differences, commits, pulls, pushes, resolves conflicts and brings back earlier versions of a file. The menu of a
  colored folder, and a line below the folder of the open chat, show its differences, commit only that folder with the date as the message, or discard them. It uses the Git and
  the sign-in of the computer the files are on.

Deleted files go to the trash. Names starting with a dot stay hidden until you pick them, and files that hold
secrets, such as `.env`, are not opened. Text files up to 2 MB can be edited, and pictures up to 10 MB put into a note.
Searches look in the first 5000 folders. When the working directory is the home folder, there is no search in notes, no
list of linking notes, no graph and no updating of links.

Main files: `packages/server-core/src/sonjj/files/`, `packages/server-core/src/sonjj/file-lists/`, `packages/server-core/src/sonjj/git/`,
`apps/electron/src/renderer/sonjj/files/`, `apps/electron/src/renderer/sonjj/git/`, `packages/shared/src/sonjj/files/`.

## Checklist from notes

Turned on under **Workspace Settings → Checklist from Notes** (off by default), **Checklist** in the sidebar, below Projects, always shows the first
things to do with their check boxes, a tab for each chosen folder, and what is done; a click on it lists the open check
boxes (`- [ ]`, or `- [/]` in progress) in the notes of the workspace's working directory: all of them, or those in chosen folders. A
working directory that holds the home folder needs chosen folders.

Notes with a day (`2026-12-28`) or week (`2026-W52`) in their name come first, those of the last 14 days open, then those
without a date. In chosen folders all of these count, however old, and with
more than one there is a tab for each folder, with its own open, done and hidden items, and one with all of them together, newest first and labelled with their folder. Everywhere else check boxes in notes without a date are often steps of a guide:
those notes are folded up, not counted, and grouped by heading, and each heading can start one session for all its boxes. Boxes below a
task show as its progress (`1/4`). *Done* lists the ticked boxes of these notes, to open them again. Tasks can be hidden and notes skipped, which is kept beside the notes.

A note with a day and a name, such as `2026-12-21-new-shop.md`, is one big task: one line with its title, its progress and the
next step, for as long as the note is worked on. A weekday after the day, as in `2026-12-28 Monday.md`, is no name. Each step can have a session of its own.

Looking at tasks creates nothing. A click on one opens a card: which boxes below it and which text go into the chat,
the message itself, which says what note and headings the task is from, and the project and folder to work in, suggested
from where the note is and what the task links to. The session starts as Todo with the message filled in and not sent.

When the session's status becomes Done, or its card is dragged to Done, the boxes that went into the chat are ticked
in the note. It works the other way round too: once all its boxes are ticked, in the tab or in any editor, the session is
Done, and opening a box again puts it back to Todo. When the agent stops, the session goes to Needs Review. The tab shows
next to each task how far its session is. After a session is cancelled or deleted, or an item is unlinked from it (right-click), another one can be started.
A box is found by its text, so the note can change meanwhile; one that is gone or not unique is left
alone and shown in the tab. Nothing but the tick is written to a note. The settings and which session belongs to
which box are kept in the workspace's `note-tasks` folder.

Main files: `sonjj/note-tasks/` in `packages/shared/src`, `packages/server-core/src` and
`apps/electron/src/renderer`.

## Runs of automations in a list of their own

Each time an automation runs a prompt, it starts a chat. The sidebar has a tab for them, Automation, next to Home. It holds the settings of the automations and lists them; click one
to see its chats. They are not listed between your own. One that needs you also shows in All Sessions: a failed one, or one that stopped for a sign-in, until you open it, and
one that waits for a permission or a plan until you answer. Write in a run and it stays there as a chat of yours. Only runs that need you send a notification.

Permission prompts that came while the app was closed are shown when you open it, in every chat.

## A shorter sidebar

Sources, Skills, Settings and What's New take one line at the bottom of the sidebar, which leaves the rest to chats and
projects. Pages have a tab next to Automation, with New Page, an icon per kind of page and a
right-click menu. The types of sources are tabs above their list.

Main files: `apps/electron/src/renderer/sonjj/sidebar-icons/`, `apps/electron/src/renderer/sonjj/pages-tab/`.

## Gemini and Vertex AI tool schemas

Session tools and proxied tools produce JSON schemas that Google's APIs accept: every schema has an
object root, and a patch to `pi-ai` makes Vertex use OpenAPI `parameters` and turns `const` into a
single-value `enum`. Without this, Gemini models reject the tool list.

Main files: `packages/session-tools-core/src/tool-defs.ts`,
`packages/pi-agent-server/src/craft-metadata-schema.ts`, `patches/@earendil-works%2Fpi-ai@*.patch`.

## Tool calls through OpenAI-compatible proxies

Some OpenAI-compatible proxies (Gemini behind a CLI proxy, for example) send the last piece of a tool
call's arguments and `finish_reason` in the same stream chunk. Upstream's stream filter held back every
chunk with tool calls, so that chunk was dropped, the SDK never saw `finish_reason`, and the turn
failed with "Connection Error" (`Stream ended without finish_reason`). The filter now sends the tool
calls, then the chunk with its `finish_reason`.

Main files: `packages/shared/src/unified-network-interceptor.ts`, test in
`packages/shared/src/__tests__/unified-network-interceptor.finish-reason.test.ts`.

## Self-hosted server on the LAN

For running the headless server on one machine and the desktop app on another:

- The app may connect over plain `ws://` (the CSP only allowed `wss://` and localhost before).
- The app reconnects on its own after the computer wakes from sleep, the screen is unlocked or the
  network comes back. Clicking a disconnected remote workspace reconnects it immediately; the
  cloud-off icon opens the reconnect screen.
- `./scripts/sonjj/server-start.sh` runs the server from source with `.env.server.local` (copy `.env.server.example`).
- `./update.sh` in an unpacked server release updates it, and `--rollback` goes back
  (`scripts/sonjj/server-update/`).

Main files: `packages/server-core/src/transport/client.ts`, `apps/electron/src/preload/bootstrap.ts`,
`apps/electron/src/main/index.ts`, `apps/electron/src/renderer/components/app-shell/WorkspaceSwitcher.tsx`.

## Building it yourself

Fixes for building and packaging the app and the server on your own machine instead of the upstream
release pipeline:

- Sub-builds run the same `bun` binary as the parent build, so they work when `bun` is not on `PATH`.
- `pi-agent-server` (with `koffi` for the target architecture) is bundled into the app and the server
  build.
- `build-dmg.sh` makes read-only files from the Bun cache writable before cleaning up. Set
  `CRAFT_DMG_STAGING=1` to package from a staging copy outside the workspace if electron-builder runs out
  of memory scanning the workspace `node_modules`; it is off by default.
- `build-win.ps1` is ASCII-only, so Windows PowerShell 5.1 can parse it, and builds the app with
  `electron:build` like the macOS and Linux scripts, so the installer includes the Pi agent server and
  the WhatsApp worker.
- Packaged apps include `uv`, which the document tools (PDF, Office, markitdown) run on; it used to be
  downloaded only by the dev build.
- The Pi agent server and `uv` are packaged once, not a second time under `dist/resources`.
- The renderer build dedupes the Radix menu packages, so dropdown menus from the shared UI package work
  in a Bun workspace build.
- macOS shows a proper prompt for Documents, Desktop and Downloads access.

Main files: `scripts/`, `apps/electron/scripts/build-dmg.sh`, `apps/electron/scripts/build-win.ps1`,
`apps/electron/vite.config.ts`, `apps/electron/electron-builder.yml`.

## Sonjj Agents branding, updates from this fork

Craft's trademark policy asks forks to ship under their own name, so release builds are named
**Sonjj Agents**, with their own icon and bundle id (`com.sonjj.agents`). The source keeps upstream's
names so it stays easy to sync; `scripts/apply-branding.ts` applies `branding/` to a checkout right
before building. See `branding/README.md`.

Release builds update themselves from this fork's GitHub releases: they check on launch and on "Check for
updates", download in the background, and install on restart or quit. The app never contacts the Craft
update server, so a modded build cannot be replaced by the official release. A build you make yourself
does not check, and "Check for updates" opens the releases page.

Release builds do not upload chats or pages to thecraftagents.com: Share is hidden and the server refuses
it. A chat or page shared before can still be opened, revoked and unpublished. To publish pages to a
server of your own, set `CRAFT_PAGES_SHARE_API_URL` and `CRAFT_FEATURE_PAGES_SHARING=1`. Signing in
to a source returns straight to the app, not through Craft's relay; Help still links to Craft's documentation.

The app has its own version number, set in `CHANGELOG.md`.

Data lives in `~/.sonjj-agents`, and links to the app start with `sonjjagents://`, so it runs next to the
official app. The first start copies an existing `~/.craft-agent` and leaves the original as it is; from then on the
two are separate. With `CRAFT_CONFIG_DIR` set, that folder is used and nothing is copied. Docker images keep
`/root/.craft-agent`, where existing volumes are mounted.

Main files: `branding/`, `scripts/apply-branding.ts`, `apps/electron/src/main/auto-update.ts`,
`apps/electron/src/main/update-feed.ts`.

## Shared folders

*Share…* on a folder in Files makes a link for one person, valid for 7 days. Opening it copies the folder to that person's
computer and makes a workspace of it; both copies stay in sync through a bundled [Syncthing](https://syncthing.net), which runs
apart from one you may have installed (its own settings and key, port 22100). Computers connect directly over the local
network or VPN; with *They are on another network*, through Syncthing's public discovery and relay servers, which see addresses
and encrypted traffic. The link lets in one device and nobody after it.

To keep conflicts rare: saves are sent at once, everyone sees who is changing a file, agents wait for a file that somebody
else is changing or that is still arriving, and while two people type in one file only the owner's computer writes it. What still
collides is merged on the owner's computer when the changed lines differ, and otherwise left to a person. Files replaced or
deleted from another computer are kept for 30 days outside the folder. Passwords and keys (`.env` but not
`.env.example`, `.ssh`, `*.pem`, `credentials.json`, …), settings that can start programs (`.git`, `.claude`, `.mcp.json`, `.vscode`, …) and
what each computer makes for itself (`node_modules`, `.venv`, …) are neither sent nor accepted. *Not synced* in the *Share…* dialog
lists them all and takes more names and paths, for this computer; *Settings → Team* does so for all folders, later ones too. Files are judged by name, not by what is in them. Not in the Web UI: it has no computer to copy to, but can share a
server's folder. *Settings → Team* lists every shared folder and who has it.

Main files: `packages/server-core/src/sonjj/team/`, `packages/shared/src/sonjj/team/`,
`apps/electron/src/renderer/sonjj/team/`, `scripts/build/syncthing.ts`.

## Fork files and releases

Files that exist only in this fork and touch nothing from upstream:

- `.github/README.md`, the repository's front page (GitHub shows it instead of upstream's `README.md`).
- `CHANGELOG.md`, one section per release. The newest one sets the version, and the app shows them in
  What's New.
- `.github/workflows/release.yml`: a tag `v<version>` on `main`, matching the newest section of
  `CHANGELOG.md`, builds the macOS, Windows, Linux and server packages with the branding applied and publishes them with
  `SHA256SUMS.txt` and the `latest*.yml` files the apps read to update themselves, only if that commit passes `fork-validate.yml`. Run it by hand for a dry run that
  keeps the files as workflow artifacts.
- `.github/workflows/fork-validate.yml` runs upstream's validation suite and every test file the fork's
  commits add or change, on pushes to `main`, pull requests, and before a release is published.
- `.github/workflows/gitleaks.yml` scans this fork's commits for secrets on every push and pull request.
