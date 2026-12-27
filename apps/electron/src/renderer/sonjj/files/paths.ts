/** Paths of the server, which may be another system than this one. */

const lastSeparator = (path: string) => Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))

export const nameOf = (path: string) => path.slice(lastSeparator(path) + 1)
export const folderOf = (path: string) => path.slice(0, lastSeparator(path))

/** `path` is `folder` or in it. */
export const isIn = (path: string, folder: string) =>
  path === folder || (path.startsWith(folder) && /[\\/]/.test(path.charAt(folder.length)))

/** Where `path` is once `from` is called `to`. */
export const movedPath = (path: string, from: string, to: string) => isIn(path, from) ? to + path.slice(from.length) : path

export const isAbsolutePath = (path: string) => /^([\\/]|[a-z]:[\\/])/i.test(path)

export const isMarkdown = (path: string) => /\.(md|mdx|markdown)$/i.test(path)
