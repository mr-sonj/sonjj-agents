/** Which of the folders the user chose a note belongs to. */

const holds = (folder: string, file: string) => folder === '.' || file.startsWith(`/${folder}/`)

/** `file` as `/folder/note.md`, `folders` as in the settings. The deepest one when they are within each other. */
export function chosenFolderOf(file: string, folders: string[]): string | undefined {
  const depth = (folder: string) => folder === '.' ? 0 : folder.length
  return folders.filter(folder => holds(folder, file)).sort((a, b) => depth(b) - depth(a))[0]
}
