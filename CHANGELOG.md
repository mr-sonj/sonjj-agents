# Changelog

Releases of Sonjj Agents, newest first. The newest `## <x.y.z>` section names the version being built, and
the app shows these sections in What's New. Patch versions hold fixes and smaller additions, minor versions a
large new feature, major versions a change you have to act on. Versions up to 0.16.5-mod.3 were numbered
differently. Each feature is described in [FEATURES.md](FEATURES.md).

## 1.8.4

- **The checklist from your notes is in the sidebar, below Projects**, so what there is to do stays in sight: the first items with their check
  boxes, a tab for each folder you chose, and what is done. Tick a box there, click its text to start a session from it, or click Checklist for the whole list. It is no longer a tab next to Files, except while the sidebar is
  hidden. Still off until you turn on *Workspace Settings → Checklist from Notes*.
- **Each project has a tile with its initial on a color of its own**, in the sidebar, in Projects and next to the title of a chat: the color from its
  settings, or one the app gives it. In the sidebar a project also shows how many chats are open, a dot when something there is unread or
  waits for you, and a spinner while an agent works there.
- **Commit or discard just the folder of a chat.** When something changed in the folder below the chats, a line under it says how many files, and shows what
  changed, discards it (it asks first) or commits it, with the date and time as the message. Changes elsewhere are left alone. Any folder with a color has the same in
  its right-click menu, and a file has *Show changes* and *Discard changes*. All of it works in a Git repository of its own too; for a workspace on a server, update the server too.
- **Easier to see where you are.** The open tab of the sidebar (Home, Automation or Pages) has the accent color, and the tabs of the list next to it are
  underlined, so the two no longer look alike. In Automation the list says Runs instead of Chats. The selected row in the sidebar has a line in the accent color.
- **A click on the open tab of the sidebar goes back to its main list**: Home to All Sessions, Automation to All runs, Pages to All Pages. Home did nothing while
  the checklist was open, and Checklist opened the chats when clicked from Projects, Sources or Settings. While the checklist is open, Chats and Files are not shown above it.
- Back returns to the previous view with one click. It used to take two.
- Long names in the sidebar end in "…" again, and no longer push out when an automation last ran.

## 1.8.3

- **Chats that automations start have a tab of their own in the sidebar: Automation, next to Home.** It lists your automations, each with
  a color of its own and when it last ran; click one to see its chats. Automations themselves (Scheduled, Event-based, Agentic) are in that tab too. All Sessions lists your own chats,
  and a run only while it needs you: it failed, waits for a permission or has a plan to approve. Runs that went well no longer send a
  notification or count as unread; a dot on the Automation tab says there is something new to read. Write in a run and it stays in All
  Sessions as a chat of yours. No status leaves out the same runs.
  For a workspace on a server, update the server too.
- **The files of each chat, below the chats.** When the open chat works in a folder of its own, that folder is at the bottom of the Chats tab, and follows as you go from
  chat to chat. Open, rename or add files there as in Files. Drag its edge to make it larger, or click its name to close it. A folder in a Git repository of
  its own shows what changed there, and has the history of its files.
- **Files an agent makes or changes show up while it works**, in the tree and in open tabs, and not only when it is done.
- Rename or move a folder in Files, and the chats that work in it go along. They used to be left with a folder that was gone. For a workspace on a server, update the server too.
- **A shorter sidebar.** Sources, Skills, Settings and What's New are icons in one line at the bottom, in every tab, with the number of
  sources and skills; rest the mouse on one for its name, right-click Sources or Skills to add one. APIs, MCPs and local folders are now tabs above the list of sources.
  Pages have a tab of their own, next to Automation, with their folders and drag and drop as before. New Page is in it, the icon of a page tells its
  kind (static, interactive or live), and a right-click moves a page to a group or deletes it. Coming back to the tab opens the page you had open.
- Permission prompts that came while the app was closed or had lost its server are shown when it is back. They used to be lost, and the
  chat waited forever.
- The permission prompt of an agent that works in the background stays when the turn that started it ends. It used to disappear, and the
  agent waited forever.

## 1.8.2

- **One file that tells what there is to read.** Type `<!-- file-list: docs -->` in a note such as `AGENTS.md`, or pick the folder and what to show with the
  insert button, and the app lists the notes of that folder below it, each with its `description`. The list follows the files, also when an
  agent adds or changes them. `docs/**` takes the folders below too, and `docs | status, owner` shows more properties. For a workspace on a
  server, update the server too.
- **The graph has one filter, as in Obsidian**: the search field in its settings, with `path:`, `file:` and `tag:`. The list of folders
  at the top left is gone. A right-click on a folder still shows the graph of just its notes, now also when a search was left in
  the settings, which could hide all of them.
- The preview of a linked note, shown when the mouse rests on a link, is now a small box that scrolls. The text of a long note ran
  out of it, over the rest of the window.

## 1.8.1

- **Shared folders keep more to themselves.** Besides `.env` files, passwords and keys such as `.ssh`, `.aws`, `.npmrc`, `*.pem` and
  `credentials.json` are no longer sent, and neither are settings that can start programs, such as `.vscode`, `.cursor` and `.husky`, or
  what each computer makes for itself, such as `.venv`. Nothing is accepted under these names either. **Copies that were already sent
  stay on the other computers**: delete them there, and replace any password or key that was among them. Update the app on every
  computer, and the server too for a folder on a server.
- **Choose what else is not synced**: *Share…* → *Not synced* shows the whole list, and takes files and folders of your own, one per line.
  *Settings → Team* has the same for all folders at once, those you share later too.
- A folder deleted by one person no longer stays behind on another computer because of a `.DS_Store` or `Thumbs.db` in it.

## 1.8.0

- **Share a folder with other people.** Right-click a folder in Files, choose *Share…* and send the link. Whoever opens it
  in Sonjj Agents gets a copy that stays in sync, as a workspace of their own: Files, chats and agents work as with any folder, on
  their computer and with their own AI account. Your chats, sources, skills outside the folder and terminal are not shared.
- **Two people can work in the same file.** What both type is put together as they go, and you see who else is in the file.
  Agents leave a file alone while somebody on another computer is changing it. When two people changed the same line, you
  choose, or ask an agent to merge. Old versions of what others changed or deleted are kept for 30 days.
- **Access ends when you say so**: remove a person, and the copy on their computer goes to its trash the next time it connects.
  Share only with people you trust: they can change any file in the folder, scripts included. `.env` files, `.git` and
  `node_modules` are never sent. For a folder on a server, update the server too, and let port 22100 through its firewall.
  When syncing is in trouble, the *Share…* dialog says why.
- **See everything that is shared in one place**: *Settings → Team* lists the folders, who has them and whether they are up to date,
  on this computer and on the server of the workspace. *Share…* says which of the two a folder is shared from.
- **A shorter settings menu**: *Appearance*, *Input* and *Shortcuts* are now tabs of one item, *Interface*.

## 1.7.2

- **The checklist and its chats stay in step.** Tick the boxes of a chat, in the Checklist tab or in any editor, and the chat
  is done; open a box again and the same chat goes back to Todo. When the agent stops, the chat moves to Needs Review, for
  you to decide. Next to each item you see how far its chat is, also while it is working and under *Done*. When a chat is
  cancelled or deleted, or you unlink an item from it with a right-click, you can start another one for that item. For a workspace on a server, update the server too.
- **A plan is one item in the checklist.** A note with a day and a name, such as `2026-12-21-new-shop.md`, no longer
  fills the list with its boxes: it is one line with its title, how many steps are done, and the next one. Start a chat for a step, or
  open it to see all of them. When the list looks in all folders, it moves to *Older* two weeks after the last change.
- **Simpler choice of notes for the checklist**: all folders, or the folders you choose. In chosen folders every open box counts,
  however old its note. With more than one, there is a tab for each folder with its own items, *Done* and *Hidden*, and *All* shows everything together, newest first, with the folder next to it. Following single notes is gone; if you
  did, choose their folder under *Where to look* in the workspace settings.
- **The agent can help with more of the app**: Files, notes and Git in detail, links to files that open with a click, finding chats, and a
  lost connection to a server. It also knows which older data folder to keep when you ask it to free up space.
- **Signing in to a source returns straight to the app**, no longer through a web site in between. Sources that are signed in
  stay so. Before you sign in to Google again, create a *Desktop app* client in the Google Cloud Console and put its ID and
  secret in the source, or add `http://localhost:6477/callback` to the client you have. For Microsoft, and for services where you
  registered an app yourself, check that it allows `http://localhost/callback` or `http://localhost:6477/callback`. In the web app, the address to register is
  its own, ending in `/api/oauth/callback`. A few services that refuse `localhost` can no longer be signed in to. For a workspace on a server, update the server too.
- **The app uses its own name in more places**: MCP servers you connect see *sonjj-agents*, and the blue color theme is now called
  *Classic Blue*. If you use it, it stays selected.
- **The button for today's note is gone from Files**, because not every folder keeps daily notes. Notes you made with it stay, and
  templates can still be put into any note.

## 1.7.1

- **Web pages and mockups open in the built-in browser**, with their scripts, styles and pictures, also when the workspace is on a
  server. Click an `.html` file in Files or in the chat; right-click for *Open in browser*, which also works for pictures, PDFs
  and videos, or *Edit code*. Agents open files there by themselves when you ask to see one. Nothing to set up and no
  extra port; for a workspace on a server, update the server too.
- **The agent knows this app better.** Its built-in guides now cover projects in your own folders, Files, Git, the checklist,
  chats without a status and what is turned off here. They no longer tell it to run a command the app does not have, or to
  offer public links and sign-ins that do not work.
- **File and folder names in the chat open in Files.** One click opens a file of the workspace's folder in a tab, at its line for
  `app.ts:40`, and a folder in the tree. This also works for names written as code, starting with a dot, or with accents. Files
  elsewhere and those for other apps still show the menu; ⌥-click opens any file in its default app. For a
  workspace on a server, whose files the apps here cannot open, ⌥-click does the same as a click and the menu offers only
  what works.
- Fixed: in the reading view of a note, links to files did not open.
- Fixed: names such as `README.md` in the chat opened a web site, and paths in a block of code still being written showed up
  as link markup.
- Fixed: on macOS, Crafty could not read the text you selected in other apps, because a part of it was missing from the app.

## 1.7.0

- **A checklist from your notes.** Turn on *Checklist from Notes* in the workspace settings, and the new **Checklist** tab
  lists the open check boxes (`- [ ]`, or `- [/]` in progress) in your notes: those of the last two weeks by day, then
  the notes you follow. Check boxes in other notes are often just steps of a guide, so those notes are folded away and not
  counted; right-click one to follow it, or add whole folders in the settings.
  It looks everywhere in the working directory, or only in the folders you choose. Click an item to start a session from
  it, or start one for all items under a heading: choose the steps, edit the message, which says where the item is from,
  and check the project and folder it suggests. Nothing is sent until you send it. When the session is done, by its status
  or on the board, its boxes are ticked in the note. Hide what you do not need, or skip a whole note, without changing the
  note. Ticked one by mistake? Undo it right away, or open it again later under *Done*, which lists what
  is ticked in these notes. On a remote server, update the server too.
- **The Files tab shows how many files changed** since the last commit, when the folder uses Git.
- **Default Sources take one line in the workspace settings**, with the names of those that are on. Click it for the switches.

## 1.6.1

- **New chats have no status.** They used to count as Todo and fill the board. Now a chat is a todo only when you make it
  one, and *No status* in the status menu takes it off again. Select several chats to change them together. *No status*
  in the sidebar and the filter menu shows just these chats. On a remote server, update the server too.
- **Deleting many chats at once**: right-click a day, a status or a project in the chat list to delete all chats under it, or
  pick *Delete chats…* in the filter menu or on a status in the sidebar to choose by status and age. You see which chats go
  before anything is deleted. Running chats are kept, and flagged ones unless you say so.
- Fixed: Files could not open a folder at the top of a Windows drive, such as `D:\Notes`, or a whole drive, and said "Access
  denied: file path is outside allowed directories".

## 1.6.0

- **Graph view** in Files, as you know it from Obsidian: your notes as dots, with lines for the links between them. Filter
  with searches such as `path:` and `tag:`, color groups, change the display and the forces, or watch your notes grow in a
  timelapse. Pick a folder, or right-click it, for just its notes. The local graph shows what is around the open note.
  The settings in `.obsidian/graph.json` are used until you change them. On a remote server, update the server too.
- Fixed: searching for a tag could stop the server for minutes when a file had thousands of unclosed HTML tags in it.

## 1.5.0

- **Finding** in Files: the search box finds notes by what is in them too, with or without accents. ⌘F finds and
  replaces in the open file, and ⌘O opens a file by name from anywhere.
- **Links** are kept: renaming a file or folder, or dragging it to another folder in the tree, offers to update the links
  to it. `[[note#` suggests the headings of that note, and resting the mouse on a link shows where it leads.
- **More in notes**: `![[note]]` shows that note in place, and highlights, formulas and Mermaid diagrams are drawn as you
  type. `#tags` are colored, and clicking one finds the notes with it. An outline lists the headings, and what is below a
  heading can be folded. Pictures can be pasted or dropped into a note. ⌘B, ⌘I and ⌘K make text bold, italic or a link.
- **Daily notes and templates**: open today's note with one click, and put a template into any note. The folders, date
  formats and templates set up in Obsidian are used. On a remote server, update the server too.
- Files left open are back when you open the app again.
- Fixed: on a Linux server, a link written with other capitals than its file did not open it.

## 1.4.0

- **Files**: browse and edit the files of a workspace in the app. The Files tab above the session list shows the
  workspace's working directory as a tree; files open in tabs between the session list and the
  chat and save as you type. One button closes them all. Create, rename and move to the trash from the tree. Find files by name, and add them to the chat from the tree or the tab. File
  links in the chat open in a tab too. Select text in a file to add just that part to the chat. Code is highlighted, and
  long lines wrap or scroll sideways, as you choose. When
  an agent changes a file you are typing in, the app shows the differences and asks before replacing either version. Names
  starting with a dot are hidden until you pick them. On a remote server, update the server too.
- **Notes** in Files look formatted while you type: the Markdown marks show only on the line you are on, boxes can be
  ticked and pictures are shown. Properties are a table you can edit, and any note can
  get its first one. Tables and callouts (`> [!note]`) are drawn too. `[[` suggests files, `[[note#heading]]` goes to the
  heading, and each note lists the notes that link to it.
- **Git** in Files: when the workspace's folder is in a repository, changed files and their folders are colored in the tree. A
  panel below it lists the changes since the last commit: click one to see the differences, or see them all at once,
  discard them, commit, pull and push. Conflicts can be resolved there, or the merge undone. New files that may hold
  secrets are asked about before they are committed, and any new file can be added to `.gitignore`. The commit message is filled in for you, with the list of files, or written by AI from what changed. Discarding asks first, and new files go to the trash.
  The history of the folder, or of one file even after it was moved, shows what each commit changed, and puts a file back as
  it was. A folder without Git can be set up from the same place.
- Clicking a list in the sidebar, such as All Sessions or a status, shows all of its sessions: filters and search left from
  before are cleared. Clicking a project shows all of its sessions too, and opens one of them instead of the
  last session you had open.
- The project of a session is shown next to its title, where you can change or open it; a new session without one says so. The
  session list is titled with the project it shows.
- Fixed: a new session could be missing from the list because of an older filter, and could not be created at all while
  the list was filtered to a deleted project.
- **Settings → About** is shorter: the license rows are gone.

## 1.3.0

- **Projects in your own folders**: a new project now lives in a folder you choose, so you can keep it in Git. Its
  instructions (`AGENTS.md`), memory, assets and skills are all there; the app keeps only its settings. Give it a name
  and a location, or pick an existing folder: the app adds what is missing and changes nothing that is there. The
  dialog says what it will do before you create. Existing projects work as before.
- **Project skills**: skills in a project's folder work in every chat of that project, whichever folder the chat is in.
- **Removing a project** keeps its folder. You can also move the folder to the trash; it is never deleted for good.
- **New session** from a project's page, or from a list filtered to one project, starts the chat in that project.
- **Auto working directory in Telegram, WhatsApp and Lark**: when it is on, a chat started with `/new` begins in the
  workspace's folder and your first message picks the folder. The chat tells you which one, such as `📁 projects/acme`.
- **Remote workspaces**: changes to projects, skills, sources and labels on the server now show up right away.
- **Security**: a `SKILL.md` can no longer run code through its frontmatter. Before, one starting with `---js` ran as
  soon as the app read it.
- Chats on connections that are not direct Claude ones now start even when their folder is gone.

To make projects this way on a remote server, update the server too.

## 1.2.0

- **Its own data folder**: Sonjj Agents now keeps everything in `~/.sonjj-agents` and no longer uses `~/.craft-agent`.
  The first start copies your workspaces, sessions, settings and sign-ins; the old folder is not
  changed. Keep it: some older chats still run in it. A folder set with `CRAFT_CONFIG_DIR` and Docker volumes stay
  where they are.
- **Its own links**: `sonjjagents://` instead of `craftagents://`, so the two apps no longer open each other's links.
- The Hungarian interface uses the app's own name everywhere.

## 1.1.1

- **Headless server**: chats work again on every connection that is not a direct Claude one. They stopped with
  "piServerPath not configured. Cannot spawn Pi subprocess." in 1.0.0 and 1.1.0. Releases now check for this
  before the server is published.

## 1.1.0

- **Headless server**: `./update.sh` in the server's folder updates it to the latest release, and
  `./update.sh --rollback` goes back. A version that does not start is never installed. Servers on 1.0.0 have to
  [download the script once](https://github.com/mr-sonj/sonjj-agents#headless-server).

## 1.0.0

The first version of Sonjj Agents with its own version number. It follows 0.16.5-mod.3.

- **What's New** lists the changes in Sonjj Agents.
- The license and notices now ship with the app and the server.
- The app and the server show the same version number.
- **Headless server**: the download starts again. The one in 0.16.5-mod.3 was missing a package and stopped
  right away; releases now start the server before it is published.

## 0.16.4-mod.1

- **Auto working directory** needs no folder list any more: every folder below the working directory
  that holds an `AGENTS.md` can be picked, and the model reads its path plus the `title`, `description`
  and `aliases` in that file's frontmatter. A folder's name in the message is a hint, never a pick on its
  own. Settings shows how many folders were found and lists them on a click, as a tree with each one's
  skill count.
- **Project skills**: a new switch loads the `.agents/skills` of every project below the working
  directory, with no list to keep. These skills only add names: one of yours with the same name always
  wins.
- Both looks stay quick on a big folder such as the home folder: they skip hidden, package and build
  folders, macOS packages and `~/Library`, never follow a link back above the working directory, read
  only regular files, and stop after 2000 folders or 250 ms.

The macOS build is signed and notarized. Windows and Linux builds are not signed; the
[README](https://github.com/mr-sonj/sonjj-agents#readme) explains how to open them.

## 0.16.0-mod.3

Auto working directory, reworked:

- A new chat starts in the workspace's working directory, not in the folder remembered from an earlier
  session, and its first message picks the folder from there. Picking that folder again, or Reset, leaves
  the feature on.
- The folder list takes aliases, other names for a project: `projects/acme-api (acme, storefront): …`.
  An alias in the message counts like the folder's name.
- The folder of your latest chat is offered for a message that continues earlier work.
- Once a project folder is picked, the session goes into the task folder inside it that the message
  names (two words or more of its name).
- File mentions written before the move still point at the right file.
- Tasks, kanban tiles, automations, subtasks, branches and project sessions are never moved.

The macOS build is signed and notarized. Windows and Linux builds are not signed; the
[README](https://github.com/mr-sonj/sonjj-agents#readme) explains how to open them.

## 0.14.0-mod.1

First release.

- Workspaces can load skills and sources from any folder, including a symlinked one.
- New sessions start in the folder you last picked; reset goes back to the workspace default.
- Sessions working outside the workspace folder read that folder's `AGENTS.md` / `CLAUDE.md`.
- Gemini and Vertex AI accept the tool list.
- The app connects to a self-hosted server over plain `ws://` on the LAN and reconnects after sleep,
  unlock or a network change.
- Builds are named Sonjj Agents, with their own icon and bundle id, and never update from upstream's
  servers. "Check for updates" opens this repository's releases page.
- Downloads: macOS Apple Silicon (`.dmg`, `.zip`), Windows x64 (`.exe`), Linux x64 (`.AppImage`),
  and the headless server for Linux x64 and macOS Apple Silicon. Builds are not signed; see the README
  for opening them.
