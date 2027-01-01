/** Files an agent changes are to be seen while it works, not only once its turn is over. */

/** Tools that only read. Any other may have changed files, also one from a source */
const READING = new Set(['Read', 'Grep', 'Glob', 'LS', 'WebFetch', 'WebSearch', 'TodoWrite', 'ToolSearch', 'Skill', 'BashOutput', 'TaskOutput', 'AskUserQuestion'].map(name => name.toLowerCase()))

export const mayChangeFiles = (toolName: string) => !READING.has(toolName.toLowerCase())

/** A tool is often followed by another at once */
const SETTLE_MS = 300

/** Calls `look` soon after the first request, then at most once every `every` ms while there are more. */
export function paced(look: () => void, every = 3000): { ask: () => void; stop: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined
  let last = -Infinity
  return {
    ask: () => {
      if (timer !== undefined) return
      timer = setTimeout(() => {
        timer = undefined
        last = Date.now()
        look()
      }, Math.max(SETTLE_MS, last + every - Date.now()))
    },
    stop: () => {
      clearTimeout(timer)
      timer = undefined
    },
  }
}
