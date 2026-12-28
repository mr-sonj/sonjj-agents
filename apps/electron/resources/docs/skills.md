# Skills Configuration Guide

This guide explains how to create and configure skills in Craft Agent.

> **Edit the files directly**, then run `skill_validate`. The `craft-agent` command is not part of this app: do not run it.

## What Are Skills?

Skills are specialized instructions that extend Claude's capabilities for specific tasks. They use **the exact same SKILL.md format as the Claude Code SDK** - making skills fully compatible between systems.

**Key points:**
- Skills are invoked via slash commands (e.g., `/commit`, `/review-pr`)
- Skills can be automatically triggered by file patterns (globs)
- Skills can pre-approve specific tools to run without prompting
- The SKILL.md format is identical to what Claude Code uses internally

## Same Format as Claude Code SDK

Craft Agent uses **the identical SKILL.md format** as the Claude Code SDK. This means:

1. **Format compatibility**: Any skill written for Claude Code works in Craft Agent
2. **Same frontmatter fields**: `name`, `description`, `globs`, `alwaysAllow`, `requiredSources`
3. **Same content structure**: Markdown body with instructions for Claude

**What Craft Agent adds:**
- **Visual icons**: Display custom icons in the UI for each skill
- **Workspace organization**: Skills are scoped to workspaces
- **UI management**: Browse, edit, and validate skills through the interface

## Skill Precedence

When a skill is invoked (e.g., `[skill:commit]`), it is resolved using the following priority order (highest to lowest):

1. **Project Skill** - `{projectRoot}/.agents/skills/commit/SKILL.md` in the session's working directory, then in the folder of the project the session belongs to (a project that keeps its content in its own folder, `contentInWorkingDirectory` in its `config.json`).
2. **Workspace Skill** - `{skills-directory}/commit/SKILL.md`, the workspace skills directory.
3. **Extra Skill** - `{extra-folder}/commit/SKILL.md` in a folder from the workspace's `extraSkillDirs`; the first folder listed wins.
4. **Global Skill** - `~/.agents/skills/commit/SKILL.md` shared across all projects.
5. **Project found** - `{project}/.agents/skills/commit/SKILL.md` in a project below the working directory, when `scanProjectSkills` is on: only for a name no level above has, the first project by path winning.

This allows you to:
- **Override behaviors** - Create a project or workspace skill with the same slug to replace global/default behavior
- **Extend SDK skills** - Reference SDK behavior in your custom skill and add workspace-specific instructions
- **Create new skills** - Add entirely new skills for your specific workflow.

> **Note on creating skills:** By default, new skills should be created in the **Workspace** directory. Global skills should only be created when specifically requested. A skill that only makes sense for one project goes in that project's `.agents/skills/`; in a chat of a project with its own folder, your system prompt gives the path.

## Skill Storage

Skills are stored as folders under the workspace skills directory:
```
{skills-directory}/{slug}/
├── SKILL.md          # Required: Skill definition (same format as Claude Code SDK)
├── icon.svg          # Recommended: Skill icon for UI display
├── icon.png          # Alternative: PNG icon
└── (other files)     # Optional: Additional resources
```

> **Skill directory path:** The actual skills path is shown in the system prompt
> as `Skills: <path>`. By default it's `~/.craft-agent/workspaces/{id}/skills/`,
> but it can be customized per workspace via `defaults.skillsDirectory` in the workspace's `config.json`
> (Settings > Workspace > Skills Directory).
> When set, skills are read from that custom path instead.

### Extra skill folders

A workspace can load skills from more folders with `extraSkillDirs` in its `config.json`
(Settings > Workspace > Extra Skill Folders):

```json
"defaults": {
  "extraSkillDirs": ["~/Projects/my-app/.agents/skills", "/shared/team-skills"]
}
```

- Each entry is one folder, holding skills as `{folder}/{slug}/SKILL.md`; `~` is the home folder
  and a relative path starts at the workspace folder. Folders that do not exist are skipped, and so
  is an entry that names a folder already listed (also through a symlink), the workspace skills
  directory or `~/.agents/skills`, which load as their own levels.
- These skills are marked **extra** and cannot be deleted or sent to another workspace from the app;
  editing one changes the file in its own folder. New skills still go in the workspace skills directory.
- Changing the setting refreshes the skills list at once, and the extra folders are watched: a
  skill added, edited or removed there shows in the skills list and reaches the agent within about
  a second. A folder that contains the workspace is not watched. A listed folder that does not
  exist yet is picked up the next time the setting changes or the app (or server) restarts.
- The `@` menu in the chat input shows each skill's folder at the end of its row: the folder the skill
  sits in, or the one above it when that is a `skills` or `.agents/skills` folder (`my-app` and
  `team-skills` for the folders above, `~/.agents` for global skills). Skills of the session's working
  directory come first. Typing the start of a folder name and `/` (`@my-app/`, `@team/review`) lists
  only that folder's skills.

### Skills of the projects in the working directory

With `"scanProjectSkills": true` in `defaults` (Settings > Workspace > Project skills), the workspace
also loads the skills of every project below its working directory (`defaults.workingDirectory`), with
no list to keep:

- A project is a folder below the working directory holding a `.agents/` folder; its skills are in
  `.agents/skills/`. The working directory's own `.agents/skills` is not one of them (it loads as the
  project level for sessions there; list it in `extraSkillDirs` to have it everywhere).
- Projects are found at most 4 levels down; links to folders are followed once, never one to the
  working directory or a folder above it. The look never goes
  into folders starting with `.` or `_` (`.obsidian`, `.git`, `_archive`), package and build folders
  (`node_modules`, `vendor`, `Pods`, `build`, `dist`, `out`, `target`, `coverage`, `venv`,
  `site-packages`, any case), macOS packages (names ending in `.app`, `.photoslibrary`, …) or the home
  folder's own `Library`. It reads at most 2000 entries of a folder and stops after 2000 folders or
  250 ms, keeping what it found, so a working directory such as the home folder stays quick.
- Their skills rank below every other level, global included: a project (a cloned repo too) only adds
  names, it never replaces a skill of yours with the same name. A name found in two projects loads from
  the first by path. A `SKILL.md` that is not a regular file (a pipe, a link to a device) is skipped. Settings > Workspace > Project skills shows how many were found
  and lists them on a click: they are found, not added to `extraSkillDirs`.
- A new project's skills are picked up within a few minutes; its folder is watched for changes once
  the setting changes or the app (or server) restarts.

## SKILL.md Format

The format is identical to Claude Code SDK skills:

```yaml
---
name: "Skill Display Name"
description: "Brief description shown in skill list"
globs: ["*.ts", "*.tsx"]     # Optional: file patterns that trigger skill
alwaysAllow: ["Bash"]        # Optional: tools to always allow
requiredSources:             # Optional: sources to auto-enable on invocation
  - linear
---

# Skill Instructions

Your skill content goes here. This is injected into Claude's context
when the skill is active.

## Guidelines

- Specific instructions for Claude
- Best practices to follow
- Things to avoid

## Examples

Show Claude how to perform the task correctly.
```

## Metadata Fields

### name (required)
Display name for the skill. Shown in the UI and skill list.

### description (required)
Brief description (1-2 sentences) explaining what the skill does.

### globs (optional)
Array of glob patterns. When a file matching these patterns is being worked on,
the skill may be automatically suggested or activated.

```yaml
globs:
  - "*.test.ts"           # Test files
  - "*.spec.tsx"          # React test files
  - "**/__tests__/**"     # Test directories
```

### alwaysAllow (optional)
Array of tool names that are automatically allowed when this skill is active.
Useful for skills that require specific tools without prompting.

```yaml
alwaysAllow:
  - "Bash"                # Allow bash commands
  - "Write"               # Allow file writes
```

### requiredSources (optional)
Array of source slugs to auto-enable when this skill is invoked.
When a user mentions the skill, the listed sources are enabled for the session
before the agent starts — so tools from those sources are available from the first turn.

Sources must exist in the workspace and be authenticated. Unauthenticated or
missing sources are silently skipped (the existing runtime auto-enable handles them
as a fallback).

```yaml
requiredSources:
  - linear               # Auto-enable Linear source
  - github               # Auto-enable GitHub source
```

## Creating a Skill

### 1. Create the skill directory

Create a folder inside your workspace's skills directory (see path in system prompt):
```bash
mkdir -p {skills-directory}/my-skill
```

### 2. Write SKILL.md

```markdown
---
name: "Code Review"
description: "Review code changes for quality, security, and best practices"
globs: ["*.ts", "*.tsx", "*.js", "*.jsx"]
---

# Code Review Skill

When reviewing code, focus on:

## Quality Checks
- Consistent code style
- Clear naming conventions
- Appropriate abstractions

## Security Checks
- Input validation
- Authentication/authorization
- Sensitive data handling

## Best Practices
- Error handling
- Performance considerations
- Test coverage
```

### 3. Add an icon (IMPORTANT)

Every skill should have a visually relevant icon. This helps users quickly identify skills in the UI.

**Icon requirements:**
- **Filename**: Must be `icon.svg`, `icon.png`, `icon.jpg`, or `icon.jpeg`
- **Format**: SVG preferred (scalable, crisp at all sizes)
- **Size**: For PNG/JPG, use at least 64x64 pixels

**How to get an icon:**

1. **Search online icon libraries:**
   - [Heroicons](https://heroicons.com/) - MIT licensed
   - [Feather Icons](https://feathericons.com/) - MIT licensed
   - [Simple Icons](https://simpleicons.org/) - Brand icons (git, npm, etc.)

2. **Use WebFetch to download:**
   ```
   # Find an appropriate icon URL and download it
   WebFetch to get SVG content, then save to icon.svg
   ```

3. **Match the skill's purpose:**
   - Git/commit skill → git icon or commit icon
   - Test skill → checkmark or test tube icon
   - Deploy skill → rocket or cloud icon
   - Review skill → magnifying glass or eye icon

### 4. Validate the skill

**IMPORTANT**: Always validate after creating or editing a skill:

```
skill_validate({ skillSlug: "my-skill" })
```

This validates:
- Slug format (lowercase, alphanumeric, hyphens only)
- SKILL.md exists and is readable
- YAML frontmatter is valid
- Required fields present (name, description)
- Content is non-empty
- Icon format (if present)

## Example Skills

### Commit Message Skill

```yaml
---
name: "Commit"
description: "Create well-formatted git commit messages"
alwaysAllow: ["Bash"]
---

# Commit Message Guidelines

When creating commits:

1. **Format**: Use conventional commits
   - `feat:` New feature
   - `fix:` Bug fix
   - `docs:` Documentation
   - `refactor:` Code refactoring
   - `test:` Adding tests

2. **Style**:
   - Keep subject line under 72 characters
   - Use imperative mood ("Add feature" not "Added feature")
   - Explain why, not what (the diff shows what)

3. **Co-authorship**:
   Always include: `Co-Authored-By: Claude <noreply@anthropic.com>`
```

**Recommended icon**: Git commit icon from Heroicons or Simple Icons

### Team Standards Skill

```yaml
---
name: "Team Standards"
description: "Enforce team coding conventions and patterns"
globs: ["src/**/*.ts", "src/**/*.tsx"]
---

# Team Coding Standards

## File Organization
- One component per file
- Co-locate tests with source files
- Use barrel exports (index.ts)

## Naming Conventions
- Components: PascalCase
- Hooks: camelCase with `use` prefix
- Constants: SCREAMING_SNAKE_CASE

## Import Order
1. External packages
2. Internal packages (@company/*)
3. Relative imports
```

**Recommended icon**: Clipboard list or checklist icon

### Skill with Required Sources

```yaml
---
name: "Linear Triage"
description: "Triage and prioritize Linear issues"
requiredSources:
  - linear
---

# Linear Triage

When triaging issues:
1. List unassigned issues from the current sprint
2. Categorize by severity
3. Suggest assignees based on expertise
```

**Recommended icon**: Kanban board or list icon

When this skill is invoked, the `linear` source is automatically enabled for the
session — no manual toggle needed.

## Overriding SDK Skills

To customize a built-in SDK skill like `/commit`:

1. Create `{skills-directory}/commit/SKILL.md`
2. Write your custom instructions
3. Add an icon
4. Run `skill_validate({ skillSlug: "commit" })`

Your skill will be used instead of the SDK's built-in version.

This is useful for:
- Adding team-specific commit message formats
- Enforcing project-specific coding standards
- Customizing review criteria for your codebase

## Best Practices

1. **Be specific**: Give Claude clear, actionable instructions
2. **Include examples**: Show the expected output format
3. **Set boundaries**: Explain what NOT to do
4. **Keep focused**: One skill = one specific task or domain
5. **Add a relevant icon**: Makes skills easily identifiable in the UI
6. **Always validate**: Run `skill_validate` after creating or editing

## Troubleshooting

**Skill not loading:**
- Check slug format (lowercase, alphanumeric, hyphens only)
- Verify SKILL.md exists and is readable
- Run `skill_validate` for detailed errors

**Skill not triggering:**
- Check glob patterns match your files
- Verify skill is in correct workspace
- A skill of the same name at a higher level is used instead (see [Skill Precedence](#skill-precedence))

**Icon not showing:**
- Use supported formats: svg, png, jpg, jpeg
- File must be named `icon.{ext}` (not `my-icon.svg`)
- Check icon file is not corrupted
- For SVG, ensure valid XML structure
