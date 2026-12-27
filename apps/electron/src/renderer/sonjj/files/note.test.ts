import { describe, expect, test } from 'bun:test'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { yamlFrontmatter } from '@codemirror/lang-yaml'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { calloutsToHtml } from './callouts'
import { selectedPart } from './chat-selection'
import { findHeading } from './headings'
import { previewDecorations } from './live-preview'
import { propertyLines, readProperties, valueOf } from './properties'
import { addProperty, propertiesEnd } from './properties-panel'
import { cellStart, shownTables } from './table-places'
import { mentionOf } from './use-add-to-chat'
import { pictureLines } from './wiki-links'

const pictures = { find: async () => null, load: async () => null }

/** The text as shown: hidden parts gone, widgets as `<Name>`, links in `{}`. The cursor is at `¦`, if any. */
function shown(source: string): string {
  const cursor = source.indexOf('¦')
  const text = source.replace('¦', '')
  const state = EditorState.create({
    doc: text,
    selection: { anchor: Math.max(cursor, 0) },
    extensions: yamlFrontmatter({ content: markdown({ base: markdownLanguage }) }),
  })
  ensureSyntaxTree(state, text.length, 5000)
  const marks: Array<[at: number, order: number, text: string]> = []
  const gone: Array<[number, number]> = []
  previewDecorations(state, [{ from: 0, to: text.length }], cursor >= 0, pictures).between(0, text.length, (from, to, { spec }) => {
    if (spec.widget) marks.push([from, 1, `<${spec.widget.constructor.name}>`])
    if (spec.class === 'cm-live-link') marks.push([from, 2, '{'], [to, 0, '}'])
    if (!spec.class && from < to) gone.push([from, to])
  })
  let result = ''
  for (let at = 0; at <= text.length; at++) {
    result += marks.filter(mark => mark[0] === at).sort((a, b) => a[1] - b[1]).map(mark => mark[2]).join('')
    if (at < text.length && !gone.some(([from, to]) => at >= from && at < to)) result += text[at]
  }
  return result
}

describe('a note in the editor', () => {
  test('reads without its marks', () => {
    expect(shown('# Title #\n**bold** *it* ~~no~~ `code`')).toBe('Title\nbold it no code')
    expect(shown('> quote\n\n---\n')).toBe('quote\n\n<Rule>\n')
    expect(shown('- a\n- [ ] b\n1. c')).toBe('<Bullet> a\n<Checkbox> b\n1. c')
  })

  test('shows links by their text', () => {
    expect(shown('[text](a.md) and https://a.b')).toBe('{text} and {https://a.b}')
    expect(shown('[[a]] [[b/c|shown]] ![[note]] [[x#y]]')).toBe('{a} {shown} {note} {x#y}')
    expect(shown('| [[a\\|b]] | x |\n|--|--|\n')).toContain('{b}')
  })

  test('shows pictures in their place', () => {
    expect(shown('![[p.png|300]]\n![alt](b/p.jpg)')).toBe('<Picture>\n<Picture>')
  })

  test('has its marks on the line being edited, and only there', () => {
    expect(shown('# On¦e\n# Two')).toBe("# One\nTwo")
    expect(shown('**a** [[b]]¦\n**c**')).toBe('**a** [[b]]\nc')
    // A box stays a box while its text is typed
    expect(shown('- [ ] bu¦y')).toBe('<Checkbox> buy')
  })

  test('shows a callout by its title, or its kind', () => {
    expect(shown('> [!note] Mind **this**\n> text')).toBe('Mind this\ntext')
    expect(shown('> [!tip]-\n> text')).toBe('<CalloutName>\ntext')
    expect(shown('> [!note] Mi¦nd\n> text')).toBe('> [!note] Mind\ntext')
  })

  test('draws a table unless the cursor is in it', () => {
    const at = (text: string, anchor: number, head = anchor) => {
      const state = EditorState.create({ doc: text, selection: { anchor, head }, extensions: yamlFrontmatter({ content: markdown({ base: markdownLanguage }) }) })
      ensureSyntaxTree(state, text.length, 5000)
      return shownTables(state).map(({ from, to }) => text.slice(from, to))
    }
    const table = '| a | b |\n|---|---|\n| 1 | 2 |'
    for (const before of ['', '---\nx: 1\n---\n']) {
      const text = `${before}text\n\n${table}\n\nend`
      expect(at(text, before.length)).toEqual([table])
      expect(at(text, text.indexOf('1 |'))).toEqual([])
      expect(at(text, 0, text.length)).toEqual([table])
    }
    expect(at(`x\n\n\`\`\`\n${table}\n\`\`\``, 0)).toEqual([])
  })

  test('a click in a table goes to its cell', () => {
    expect([0, 1, 9].map(cell => cellStart('| a | b\\|c |', cell))).toEqual([2, 6, 12])
    expect([0, 1].map(cell => cellStart('a | b', cell))).toEqual([0, 4])
  })

  test('leaves code and properties alone', () => {
    for (const text of ['```\n**a** [[b]]\n```', '---\na: "[[b]]"\n---\n']) expect(shown(text)).toBe(text)
    expect(shown('`[[a]]`')).toBe('[[a]]')
  })
})

describe('properties', () => {
  /** The YAML after a change, made as the table makes it. */
  const set = (yaml: string, name: string, value: Parameters<typeof propertyLines>[1]) => {
    const { from, to } = readProperties(yaml)!.find(property => property.name === name)!.lines!
    return yaml.slice(0, from) + propertyLines(name, value, yaml.slice(from, to)) + yaml.slice(to)
  }

  test('changing one leaves every other line as it was', () => {
    const yaml = '# mine\ntitle:   "Old"   \n\ntags: [a,  b]\ndate: 2026-01-02 # when\nlist:\n- x\n- y\nn: 1.10\n'
    expect(set(yaml, 'title', 'New')).toBe(yaml.replace('title:   "Old"   ', 'title: New'))
    expect(set(yaml, 'tags', ['a', 'c'])).toBe(yaml.replace('[a,  b]', '[a, c]'))
    expect(set(yaml, 'list', ['x'])).toBe(yaml.replace('- y\n', ''))
    expect(readProperties(yaml)!.find(({ name }) => name === 'n')!.written).toBe('1.10')
  })

  test('what would lose something is only shown', () => {
    const yaml = 'a: 1 # why\nb: {c: 1}\nd: |\n  x\n  y\ne: &x 1\nf: "a #b"\ng: http://a.b/#c\n'
    expect(readProperties(yaml)!.filter(property => property.lines).map(property => property.name)).toEqual(['f', 'g'])
    expect(readProperties('a: [')).toBe(null)
    expect(readProperties('- a')).toBe(null)
    expect(readProperties('')).toEqual([])
  })

  test('are written so that they read back the same', () => {
    for (const value of ['5', 'true', '[[link]]', 'a: b', '# x', '2026-01-02', 'Ghi chú', '', 1.5, false, null, [], ['a', '1', '[[b]]']] as const) {
      const [property] = readProperties(propertyLines('Tên: 1', value as never))!
      expect(property).toMatchObject({ name: 'Tên: 1', value })
      expect(property!.lines).not.toBe(null)
    }
    expect(propertyLines('a', null)).toBe('a:\n')
    expect(propertyLines('tags', ['x'], 'tags: []\n')).toBe('tags:\n  - x\n')
    expect(propertyLines('date', '2026-01-02')).toBe('date: 2026-01-02\n')
  })

  test('typed values', () => {
    expect(['5', 'true', 'text', '[a, b]', '', 'a: b', '['].map(valueOf)).toEqual([5, true, 'text', ['a', 'b'], null, 'a: b', '['])
  })

  test('the text starts after them', () => {
    const end = (text: string) => propertiesEnd(EditorState.create({ doc: text }).doc)
    expect([end('---\na: 1\n---\nx'), end('---\na: 1\n---'), end('---\na: 1\n'), end('x')]).toEqual([13, 12, 0, 0])
  })
})

test('the first property of a note', () => {
  const add = (doc: string, name: string, cursor = 0) => {
    const state = EditorState.create({ doc, selection: { anchor: cursor } })
    const after = state.update(addProperty(state, name)).state
    return [after.doc.toString(), after.doc.sliceString(after.selection.main.head)]
  }
  expect(add('text', 'a')).toEqual(['---\na:\n---\ntext', 'text'])
  expect(add('\uFEFFtext', 'tags')).toEqual(['\uFEFF---\ntags: []\n---\ntext', '\uFEFF---\ntags: []\n---\ntext'])
  expect(add('---\na: 1\n---\ntext', 'b', 13)).toEqual(['---\na: 1\nb:\n---\ntext', 'text'])
})

test('callouts to read, with Markdown in them and none made of code', () => {
  const html = calloutsToHtml('a\n> [!warning]- Mind\n> - b\n> > [!tip]\n> > c\n\n> quote\n```\n> [!note] x\n```')
  expect(html).toContain('<details class="sonjj-callout" style="--callout: var(--info)">\n<summary class="sonjj-callout-title">\n\nMind\n\n</summary>\n\n- b\n')
  expect(html).toContain('<div class="sonjj-callout-title">\n\nTip\n\n</div>\n\nc\n')
  expect(html).toEndWith('\n> quote\n```\n> [!note] x\n```')
  expect(calloutsToHtml('x\n> y\n')).toBe('x\n> y\n')
})

test('the selected part of a file, for the chat', () => {
  const part = (from: number, to: number) => selectedPart(EditorState.create({ doc: 'one two\nthree\nfour', selection: { anchor: to, head: from } }))
  expect([part(0, 0), part(0, 7), part(4, 7), part(0, 8), part(4, 10), part(0, 14)]).toEqual([null, 'L1', 'L1 "two"', 'L1', 'L1-L2', 'L1-L2'])
})

test('findHeading', () => {
  const text = '# One\n```\n# Two\n```\n## Two: [[a|the]] *end*\nblock ^id1'
  expect(['One', 'two-the-end', 'Two: the end', '^id1', 'gone', ''].map(heading => findHeading(text, heading))).toEqual([0, 4, 4, 5, -1, -1])
})

test('pictures on lines of their own', () => {
  const text = '![[a b.png]]\ntext ![[c.png]]\n![x](<d e.jpg>)\n```\n![[f.png]]\n```\n![[note]]\n![w](https://a.b/c.png)'
  expect([...pictureLines(text)]).toEqual([[0, 'wikilink:a%20b.png'], [2, 'd e.jpg']])
})

test('a file in the chat is written as the @ menu writes it', () => {
  expect(mentionOf({ path: '/a b/c.md', kind: 'file' })).toBe('[file:/a b/c.md]')
  expect(mentionOf({ path: '/a', kind: 'folder' })).toBe('[folder:/a]')
  expect(mentionOf({ path: '/a]b.md', kind: 'file' })).toBe('/a]b.md')
})
