import { describe, expect, test } from 'bun:test'
import { cleanSkip, ignoreList, isSkipped } from './ignore'

const isKept = (path: string, skip: string[] = [], own: string[] = []) => isSkipped(path, ignoreList(own, skip))

describe('what never leaves the computer', () => {
  test.each([
    '.env', '.env.local', 'app/.env.production', '.envrc', 'prod.env', '.ENV',
    '.ssh/config', 'keys/id_ed25519', 'keys/id_rsa.pub', 'cert/server.pem', 'cert/server.key', 'app.p12', 'release.keystore',
    '.aws/credentials', '.kube/config', '.npmrc', '.netrc', 'credentials.json', 'client_secret_12.json', 'config/secrets.yaml', 'infra/terraform.tfstate', 'prod.tfvars',
    '.git/hooks/pre-commit', '.GIT/config', 'sub/.git', '.claude/settings.json', '.mcp.json', '.vscode/tasks.json', '.cursor/mcp.json', '.codex/config.toml', '.pi/extensions/a.ts',
    'node_modules/a/index.js', '.venv/bin/python', 'a/__pycache__/b.pyc', '.DS_Store', '~$report.docx',
  ])('%s', path => expect(isKept(path)).toBe(true))
})

describe('what is still shared', () => {
  test.each([
    '.env.example', 'app/.env.example', 'environment.md', 'secret garden.md', 'secrets.md', 'credentials.md', 'Talk.key', 'monkey.png', 'id_card.png',
    '.github/workflows/ci.yml', '.gitignore', '.agents/skills/a/SKILL.md', 'AGENTS.md', '.obsidian/app.json', 'package.json', '.sonjj/editing/A.json', 'build/a.md', 'venv notes.md',
  ])('%s', path => expect(isKept(path)).toBe(false))
})

test('names count everywhere, paths only where they are', () => {
  const skip = ['drafts', '*.psd', '/clients/acme', 'a [1].md']
  for (const path of ['drafts/x.md', 'sub/Drafts/x.md', 'art/logo.PSD', 'clients/acme/deal.md', 'a [1].md']) expect(isKept(path, skip)).toBe(true)
  for (const path of ['my drafts/x.md', 'old/clients/acme/deal.md', 'clients/acme2/x.md', 'psd.md']) expect(isKept(path, skip)).toBe(false)
})

test('accents count the same whatever way they are stored', () => {
  expect(isKept('Tài liệu/a.md'.normalize('NFD'), ['Tài liệu'.normalize('NFC')])).toBe(true)
})

test('what people type becomes names and paths, nothing Syncthing would read as a command', () => {
  expect(cleanSkip([' drafts/ ', '', './notes/a.md', 'drafts', 'work\\old\\', '# mine', '#include x', '//x']))
    .toEqual(['drafts', '/notes/a.md', 'work/old'])
})

test('a line that would stop all syncing, or is no name, is refused', () => {
  for (const line of ['*', '**', '/*', '/', '!keep', '(?d)x']) expect(() => cleanSkip([line])).toThrow(line)
  expect(cleanSkip(['*.md', '/a/*', '.*'])).toEqual(['*.md', '/a/*', '.*'])
})

test('who is changing a file still arrives, whatever is left out', () => {
  for (const line of ['.*', '*.json', 'editing']) expect(isKept('.sonjj/editing/A.json', [line])).toBe(false)
})
