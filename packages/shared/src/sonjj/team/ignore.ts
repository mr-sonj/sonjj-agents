const EXAMPLE = 'example'

/**
 * Every `.env.*` but `.env.example`. Not as `!.env.example`: with such a line Syncthing looks into every ignored
 * folder too, sends the examples in `node_modules`, and reads all of it with each scan.
 */
const ENV = ['.env', '.env.', `.env.${EXAMPLE}?*`, ...[...EXAMPLE].flatMap((next, at) => {
  const start = EXAMPLE.slice(0, at)
  return [...(start ? [`.env.${start}`] : []), `.env.${start}[!${next}]*`]
})]

/** Never sent, never accepted. Each machine keeps its own list, so nobody can change it for the others. */
const IGNORED = ['.git', '.claude', '.mcp.json', 'node_modules', ...ENV, '.DS_Store', 'Thumbs.db', '.sonjj-save-*']

/** The text of `.stignore`. `own`: paths in the folder that are the app's, with `/` */
export const ignoreList = (own: string[] = []): string =>
  // `?` for what would be a pattern; escaping differs between systems
  [...own.map(path => `/${path.replace(/[*?[\]{}\\]/g, '?')}`), ...IGNORED].join('\n') + '\n'

/** Where each machine says which files are being changed on it */
export const EDITING = '.sonjj/editing'

/** macOS stores `é` as two characters, others as one */
export const samePath = (path: string) => path.normalize('NFC')
