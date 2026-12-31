const EXAMPLE = 'example'

/**
 * What `.env.*` stands for in the list: all but `.env.example`. Not as `!.env.example`: with such a line Syncthing looks into every ignored
 * folder too, sends the examples in `node_modules`, and reads all of it with each scan.
 */
const ENV = ['.env.', `.env.${EXAMPLE}?*`, ...[...EXAMPLE].flatMap((next, at) => {
  const start = EXAMPLE.slice(0, at)
  return [...(start ? [`.env.${start}`] : []), `.env.${start}[!${next}]*`]
})]

/** Never sent, never accepted. Each machine keeps its own list, so nobody can change it for the others. */
export const NEVER = {
  /** Whoever has them can get in somewhere. Not `*.key`: Keynote's presentations are called that too */
  secrets: [
    '.env', '.env.*', '*.env', '.envrc', '.ssh', '.gnupg', '.aws', '.azure', '.gcloud', '.kube', '.docker',
    'id_rsa*', 'id_dsa*', 'id_ecdsa*', 'id_ed25519*', '*.pem', '*.ppk', '*.p12', '*.pfx', '*.jks', '*.keystore', '*.ovpn',
    ...['server', 'client', 'private', 'privkey', 'tls', 'ssl', 'ca', 'localhost'].map(name => `${name}.key`),
    '.npmrc', '.pypirc', '.netrc', '_netrc', '.pgpass', '.htpasswd', '.git-credentials', '.vault-token',
    'credentials.json', '.credentials.json', 'client_secret*.json', 'service-account*.json', 'service_account*.json',
    ...['json', 'yaml', 'yml', 'toml'].flatMap(type => [`secret.${type}`, `secrets.${type}`]),
    '*.tfstate', '*.tfstate.*', '*.tfvars', '.craft-agent', '.sonjj-agents',
  ],
  /** Programs start what these name by themselves: somebody else's would run on this machine */
  settings: ['.git', '.hg', '.svn', '.jj', '.husky', '.claude', '.mcp.json', '.codex', '.gemini', '.cursor', '.pi', '.vscode', '.idea'],
  /** Made on each machine, for that machine */
  machine: ['node_modules', '.venv', 'venv', '.terraform', '.gradle', '.next', '~$*', '.~lock.*'],
}

/** Of no use to anybody. `(?d)`: a folder with only these left in it can be deleted when it was deleted elsewhere */
const LITTER = ['__pycache__', '.DS_Store', 'Thumbs.db', 'desktop.ini', '.sonjj-save-*']

/** `?` for what would be a pattern; escaping differs between systems */
const literal = (path: string) => samePath(path).replace(/[[\]{}\\]/g, '?')

/**
 * The text of `.stignore`; the first line that fits a file counts. `own`: paths in the folder that are the app's, with `/`.
 * `skip`: what the person here chose, from `cleanSkip`. Without `(?i)` a server on Linux would send `.ENV`.
 */
export const ignoreList = (own: string[] = [], skip: string[] = []): string => [
  ...own.map(path => `(?i)/${literal(path).replace(/[*?]/g, '?')}`),
  // Who is changing what has to arrive whatever they chose. It starts with `/`, so ignored folders are still not looked into
  '!/.sonjj',
  ...LITTER.map(name => `(?d)(?i)${name}`),
  ...[...Object.values(NEVER).flat().flatMap(name => name === '.env.*' ? ENV : [name]), ...skip.map(literal)].map(name => `(?i)${name}`),
].join('\n') + '\n'

/** Lines as people type them, as the names and paths they mean. Throws for one that cannot be meant */
export function cleanSkip(lines: string[]): string[] {
  const clean = lines.map(line => samePath(line).trim()).filter(line => line && !line.startsWith('#') && !line.startsWith('//')).map(line => {
    const path = line.replaceAll('\\', '/').replace(/^\.\//, '/').replace(/\/+$/, '')
    if (/^[*?/]*$/.test(path) || /^(!|\(\?)/.test(path) || /[\r\n]/.test(path)) throw new Error(`Not a file or folder name: ${line}`)
    return path
  })
  return [...new Set(clean)]
}

type Rule = [fits: RegExp, isSkipped: boolean]
const known = new Map<string, Rule[]>()

function rulesOf(list: string): Rule[] {
  let rules = known.get(list)
  if (!rules) {
    rules = list.split('\n').filter(Boolean).map((line): Rule => {
      const [, not, pattern] = /^(!?)(?:\(\?[di]\))*(.*)$/.exec(line)!
      const text = pattern!.replace(/^\//, '').replace(/\[!(.)\]|\*\*|[*?]|[.+^${}()|[\]\\]/g, (part, other?: string) =>
        other ? `[^/${other}]` : part === '**' ? '.*' : part === '*' ? '[^/]*' : part === '?' ? '[^/]' : `\\${part}`)
      return [new RegExp(`^${pattern!.startsWith('/') ? '' : '(?:.*/)?'}${text}(?:/.*)?$`, 'isu'), !not]
    })
    // One for each shared folder; old ones are of lists that were changed
    if (known.size > 100) known.clear()
    known.set(list, rules)
  }
  return rules
}

/** Whether Syncthing leaves this file alone. `path`: in the folder, with `/`; `list`: what `ignoreList` made */
export const isSkipped = (path: string, list: string): boolean => rulesOf(list).find(([fits]) => fits.test(samePath(path)))?.[1] ?? false

/** Where each machine says which files are being changed on it */
export const EDITING = '.sonjj/editing'

/** macOS stores `é` as two characters, others as one */
export const samePath = (path: string) => path.normalize('NFC')
