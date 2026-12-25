/** A folder's path as the folder it is in and its own name, for paths of either system. */
export function splitFolderPath(path: string): { parent: string; name: string } {
  const trimmed = path.trim().replace(/(?<=.)[\\/]+$/, '')
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  if (cut === -1) return { parent: '', name: '' }
  // The root keeps its slash: `/`, `C:\\`
  const parent = trimmed.slice(0, cut)
  return { parent: parent === '' || /^[A-Za-z]:$/.test(parent) ? trimmed.slice(0, cut + 1) : parent, name: trimmed.slice(cut + 1) }
}
