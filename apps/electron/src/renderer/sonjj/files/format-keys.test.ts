import { expect, test } from 'bun:test'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState, type TransactionSpec } from '@codemirror/state'
import { toggleLink, toggleMark } from './format-keys'

/** `[` and `]` in the text would be links, so the selection is `‹…›` and a cursor `¦`. */
function press(source: string, change: (state: EditorState) => TransactionSpec): string {
  const anchor = source.search(/[‹¦]/)
  const head = source.includes('›') ? source.indexOf('›') - 1 : anchor
  const state = EditorState.create({ doc: source.replace(/[‹›¦]/g, ''), selection: { anchor, head }, extensions: markdown({ base: markdownLanguage }) })
  const after = state.update(change(state)).state
  const { from, to, empty } = after.selection.main
  const text = after.doc.toString()
  return empty ? `${text.slice(0, from)}¦${text.slice(from)}` : `${text.slice(0, from)}‹${text.slice(from, to)}›${text.slice(to)}`
}
const bold = (source: string) => press(source, state => toggleMark(state, '**'))
const italic = (source: string) => press(source, state => toggleMark(state, '*'))
const link = (source: string) => press(source, toggleLink)

test('bold goes on and off', () => {
  expect(bold('a ‹chữ đậm› b')).toBe('a **‹chữ đậm›** b')
  expect(bold('a **‹chữ đậm›** b')).toBe('a ‹chữ đậm› b')
  expect(bold('a ‹**chữ đậm**› b')).toBe('a ‹chữ đậm› b')
  expect(bold('a **chữ đ¦ậm** b')).toBe('a chữ đ¦ậm b')
  expect(bold('a ‹ chữ › b')).toBe('a ‹ **chữ** › b')
})

test('the word at the cursor, or an empty pair', () => {
  expect(bold('một h¦ai ba')).toBe('một **h¦ai** ba')
  expect(bold('một ¦hai')).toBe('một **¦hai**')
  expect(bold('một hai¦')).toBe('một **hai¦**')
  expect(bold('a ¦ b')).toBe('a **¦** b')
  expect(bold('a **¦** b')).toBe('a ¦ b')
  expect(italic('a **¦** b')).toBe('a ***¦*** b')
  expect(italic('a *¦* b')).toBe('a ¦ b')
})

test('bold and italic do not take each other for their own', () => {
  expect(italic('**‹a›**')).toBe('***‹a›***')
  expect(bold('*‹a›*')).toBe('***‹a›***')
  expect(italic('***‹a›***')).toBe('**‹a›**')
  expect(bold('***‹a›***')).toBe('*‹a›*')
})

test('each line on its own, after what makes it a list or a heading', () => {
  expect(bold('‹- một\n- [ ] hai\n\n# ba›')).toBe('‹- **một**\n- [ ] **hai**\n\n# **ba›**')
  expect(bold('‹- **một**\n- hai›')).toBe('‹- **một**\n- **hai›**')
  expect(bold('‹- **một**\n- **hai**›')).toBe('‹- một\n- hai›')
})

test('a link asks for what is missing', () => {
  expect(link('xem ‹đây›')).toBe('xem [đây](¦)')
  expect(link('xem đ¦ây')).toBe('xem [đây](¦)')
  expect(link('‹https://a.b/c›')).toBe('[¦](https://a.b/c)')
  expect(link('a ¦ b')).toBe('a [¦]() b')
  expect(link('xem [đ¦ây](https://a.b)')).toBe('xem đ¦ây')
  expect(link('xem [đ¦ây] ')).toBe('xem [[đây](¦)] ')
})

test('a link to a note is one already', () => {
  expect(link('see [[no¦te]] x')).toBe('see [[no¦te]] x')
  expect(link('see ‹[[note]]› x')).toBe('see ‹[[note]]› x')
  expect(link('see [[note]] ¦ x')).toBe('see [[note]] [¦]() x')
})
