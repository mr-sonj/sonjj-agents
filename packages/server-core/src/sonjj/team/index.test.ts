import { expect, test } from 'bun:test'
import { agentGuard } from './index'

const sharing = (who: string | null, arrived = true) => {
  const told: [string, boolean][] = []
  return { told, whoEdits: async () => who, arrived: async () => arrived, editing: async (path: string, now: boolean) => { told.push([path, now]) } }
}

test('an agent leaves alone what someone else is changing, or what is not here yet', async () => {
  const busy = sharing('Lan')
  expect(await agentGuard(busy)('/a')).toContain('Lan')
  const late = sharing(null, false)
  expect(await agentGuard(late)('/a')).toContain('newer version')
  expect([...busy.told, ...late.told]).toEqual([])
})

test('its own file is claimed once, until a while after the last change', async () => {
  const free = sharing(null)
  const guard = agentGuard(free, 60)
  expect(await guard('/a')).toBeNull()
  await Bun.sleep(40)
  await guard('/a')
  await Bun.sleep(40)
  expect(free.told.filter(([, now]) => !now)).toEqual([])
  await Bun.sleep(40)
  expect(free.told.at(-1)).toEqual(['/a', false])
})

test('a claim ends also when it could not be told', async () => {
  const told: boolean[] = []
  const guard = agentGuard({ ...sharing(null), editing: async (_path, now) => { told.push(now); throw new Error('busy') } }, 20)
  await expect(guard('/a')).rejects.toThrow('busy')
  await Bun.sleep(50)
  expect(told).toEqual([true, false])
})
