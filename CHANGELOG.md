# Changelog

Releases of Sonjj Agents, newest first. The newest `## <x.y.z>` section names the version being built, and
the app shows these sections in What's New. Patch versions hold fixes and smaller additions, minor versions a
large new feature, major versions a change you have to act on. Updates of Craft Agents, which the app is built
on, follow the same rule and are named in the section; their details are in the
[Craft Agents releases](https://github.com/craft-ai-agents/craft-agents-oss/releases). Versions up to
0.16.5-mod.3 were numbered `<Craft Agents version>-mod.<n>`. Each feature is described in
[FEATURES.md](FEATURES.md).

## 1.3.0

Built on Craft Agents 0.16.5.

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

Built on Craft Agents 0.16.5.

- **Its own data folder**: Sonjj Agents now keeps everything in `~/.sonjj-agents` and no longer shares `~/.craft-agent`
  with Craft Agents. The first start copies your workspaces, sessions, settings and sign-ins; the old folder is not
  changed. Keep it: some older chats still run in it. A folder set with `CRAFT_CONFIG_DIR` and Docker volumes stay
  where they are.
- **Its own links**: `sonjjagents://` instead of `craftagents://`, so the two apps no longer open each other's links.
- The Hungarian interface no longer calls the app Craft Agents in a few places.

## 1.1.1

Built on Craft Agents 0.16.5.

- **Headless server**: chats work again on every connection that is not a direct Claude one. They stopped with
  "piServerPath not configured. Cannot spawn Pi subprocess." in 1.0.0 and 1.1.0. Releases now check for this
  before the server is published.

## 1.1.0

Built on Craft Agents 0.16.5.

- **Headless server**: `./update.sh` in the server's folder updates it to the latest release, and
  `./update.sh --rollback` goes back. A version that does not start is never installed. Servers on 1.0.0 have to
  [download the script once](https://github.com/mr-sonj/sonjj-agents#headless-server).

## 1.0.0

The first version of Sonjj Agents with its own version number. It follows 0.16.5-mod.3 and is built on
Craft Agents 0.16.5.

- **What's New** lists the changes in Sonjj Agents instead of those in Craft Agents.
- **Settings → About** names the Craft Agents version the app is built on and links to the license and
  notices, which now also ship with the app and the server.
- The app and the server show the same version number.
- **Headless server**: the download starts again. The one in 0.16.5-mod.3 was missing a package and stopped
  right away; releases now start the server before it is published.

## 0.16.4-mod.1

Built on [Craft Agents 0.16.4](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.16.4).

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

Built on [Craft Agents 0.16.0](https://github.com/craft-ai-agents/craft-agents-oss/releases/tag/v0.16.0).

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

First release, built on Craft Agents 0.14.0.

- Workspaces can load skills and sources from any folder, including a symlinked one.
- New sessions start in the folder you last picked; reset goes back to the workspace default.
- Sessions working outside the workspace folder read that folder's `AGENTS.md` / `CLAUDE.md`.
- Gemini and Vertex AI accept the tool list.
- The app connects to a self-hosted server over plain `ws://` on the LAN and reconnects after sleep,
  unlock or a network change.
- Builds are named Sonjj Agents, with their own icon and bundle id, and never update from Craft's
  servers. "Check for updates" opens this repository's releases page.
- Downloads: macOS Apple Silicon (`.dmg`, `.zip`), Windows x64 (`.exe`), Linux x64 (`.AppImage`),
  and the headless server for Linux x64 and macOS Apple Silicon. Builds are not signed; see the README
  for opening them.
