/** The line that asks for a list of notes; the server writes the list below it. */
export const listLine = (folder: string, deep: boolean, show: string[]) =>
  `<!-- file-list: ${deep ? (folder === '.' ? '**' : `${folder}/**`) : folder}${show.length > 0 ? ` | ${show.join(', ')}` : ''} -->`

/** A name with these in it would mean something else in that line */
export const canBeListed = (folder: string) => !/\||-->/.test(folder)
