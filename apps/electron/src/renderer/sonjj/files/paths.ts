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
