/** `> [!note] Title`: a quote shown as a box, as other note apps do. */

export interface Callout {
  title: string
  /** Whether it can be folded, and is at first */
  fold: '' | '+' | '-'
  color: string
  /** Where the title starts in the line, and where the `[!note]` before it does */
  titleFrom: number
  markFrom: number
}

const START = /^( {0,3}>[ \t]?[ \t]*)(\[!([\p{L}\p{N}_-]+)(?:\|[^\]]*)?\]([+-]?)[ \t]*)(.*)$/u
const QUOTE = /^ {0,3}>[ \t]?/
const FENCE = /^ {0,3}(`{3,}|~{3,})/

const COLORS: Array<[color: string, types: string[]]> = [
  ['--info', ['warning', 'caution', 'attention', 'question', 'help', 'faq']],
  ['--success', ['tip', 'hint', 'important', 'success', 'check', 'done']],
  ['--destructive', ['failure', 'fail', 'missing', 'danger', 'error', 'bug']],
  ['--text-tertiary', ['quote', 'cite']],
]

/** What the first line of a quote says; null for an ordinary quote. */
export function calloutOf(line: string): Callout | null {
  const match = START.exec(line)
  if (!match) return null
  const [, quote = '', mark = '', type = '', fold = '', title = ''] = match
  const color = COLORS.find(([, types]) => types.includes(type.toLowerCase()))?.[0] ?? '--accent'
  return {
    title: title.trim() || type.charAt(0).toUpperCase() + type.slice(1),
    fold: fold as Callout['fold'],
    color: `var(${color})`,
    markFrom: quote.length,
    titleFrom: quote.length + mark.length,
  }
}

/** Markdown with its callouts as HTML around the Markdown in them. */
export function calloutsToHtml(markdown: string): string {
  const lines = markdown.split('\n')
  const result: string[] = []
  let fence = ''
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const mark = FENCE.exec(line)?.[1]
    if (mark && (!fence || mark.startsWith(fence))) fence = fence ? '' : mark
    if (fence || !QUOTE.test(line)) {
      result.push(line)
      continue
    }
    let end = i + 1
    while (end < lines.length && QUOTE.test(lines[end]!)) end++
    const callout = calloutOf(line)
    if (callout) {
      const [box, title] = callout.fold ? ['details', 'summary'] : ['div', 'div']
      const inside = lines.slice(i + 1, end).map(text => text.replace(QUOTE, '')).join('\n')
      // Empty lines, for what is between the tags to be read as Markdown
      result.push(
        '', `<${box} class="sonjj-callout" style="--callout: ${callout.color}"${callout.fold === '+' ? ' open' : ''}>`,
        `<${title} class="sonjj-callout-title">`, '', callout.title, '', `</${title}>`, '',
        calloutsToHtml(inside), '', `</${box}>`, '',
      )
    } else result.push(...lines.slice(i, end))
    i = end - 1
  }
  return result.join('\n')
}
