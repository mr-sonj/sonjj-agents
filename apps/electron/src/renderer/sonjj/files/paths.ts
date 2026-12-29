/** Paths of the server, which may be another system than this one. */

const lastSeparator = (path: string) => Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))

export const nameOf = (path: string) => path.slice(lastSeparator(path) + 1)
export const folderOf = (path: string) => {
  const folder = path.slice(0, lastSeparator(path))
  // The top of a Windows drive is D:\, as D: is another place; nothing is above it
  if (!/^[a-z]:$/i.test(folder)) return folder
  return path.length > 3 ? path.slice(0, 3) : ''
}

/** `path` is `folder` or in it. */
export const isIn = (path: string, folder: string) =>
  path === folder || (path.startsWith(folder) && /[\\/]/.test(path.charAt(/[\\/]$/.test(folder) ? folder.length - 1 : folder.length)))

/** Where `path` is once `from` is called `to`. */
export const movedPath = (path: string, from: string, to: string) => isIn(path, from) ? to + path.slice(from.length) : path

export const isAbsolutePath = (path: string) => /^([\\/]|[a-z]:[\\/])/i.test(path)

export const isMarkdown = (path: string) => /\.(md|mdx|markdown)$/i.test(path)

/** macOS may keep "é" as two characters, and does not mind case. */
export const isSamePath = (a: string, b: string) => a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase()

/** The names from `folder` down to `path`; null when it is not in there. */
export function namesBelow(path: string, folder: string): string[] | null {
  const split = (whole: string) => whole.split(/[\\/]/).filter(Boolean)
  const [names, above] = [split(path), split(folder)]
  return isAbsolutePath(path) && above.every((name, i) => names[i] !== undefined && isSamePath(names[i], name)) ? names.slice(above.length) : null
}

/** Without a name like `a.ts` at the end. */
export const mayBeFolder = (path: string) => !/[^\\/]\.[^\\/.]+$/.test(path)

/** Without `.`, `..` and separators at the end, for a folder to have one path. */
export function tidyPath(path: string): string {
  let tidy = path.replace(/[\\/]\.(?=[\\/]|$)/g, '')
  for (let before = ''; before !== tidy;) {
    before = tidy
    tidy = tidy.replace(/[\\/](?!\.\.[\\/])[^\\/]+[\\/]\.\.(?=[\\/]|$)/, '')
  }
  const trimmed = tidy.replace(/[\\/]+$/, '')
  return /^(?:[a-z]:)?$/i.test(trimmed) ? `${trimmed}${/[\\/]$/.exec(path)?.[0] ?? '/'}` : trimmed
}
