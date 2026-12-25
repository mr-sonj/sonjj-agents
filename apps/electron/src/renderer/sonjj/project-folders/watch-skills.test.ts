import { expect, it } from 'bun:test'
import type { LoadedSkill } from '@craft-agent/shared/skills/types'
import { watchSkills } from './watch-skills'

const skill = (slug: string) => ({ slug }) as LoadedSkill
const settled = () => new Promise(resolve => setTimeout(resolve, 0))

function fakeApi() {
  let changed: (workspaceId: string, skills: LoadedSkill[]) => void = () => {}
  const asked: unknown[][] = []
  const answers: Array<(skills: LoadedSkill[]) => void> = []
  return {
    asked,
    answers,
    change: (workspaceId: string, skills: LoadedSkill[]) => changed(workspaceId, skills),
    getSkills: (...args: unknown[]) => { asked.push(args); return new Promise<LoadedSkill[]>(resolve => answers.push(resolve)) },
    onSkillsChanged: (callback: typeof changed) => { changed = callback; return () => { changed = () => {} } },
  }
}

it('asks again for the skills of the chat when some change, instead of taking the list of the workspace', async () => {
  const api = fakeApi()
  const seen: string[][] = []
  watchSkills(api, 'ws', '/dir', 'p1', skills => seen.push(skills.map(s => s.slug)))
  api.answers[0]!([skill('workspace'), skill('project')])
  await settled()
  api.change('ws', [skill('workspace')])
  expect(api.asked).toEqual([['ws', '/dir', 'p1'], ['ws', '/dir', 'p1']])
  api.answers[1]!([skill('workspace'), skill('project'), skill('new')])
  await settled()
  expect(seen).toEqual([['workspace', 'project'], ['workspace', 'project', 'new']])
  api.change('other', [])
  expect(api.asked).toHaveLength(2)
})

it('drops an answer that is out of date', async () => {
  const api = fakeApi()
  const seen: string[][] = []
  const stop = watchSkills(api, 'ws', undefined, undefined, skills => seen.push(skills.map(s => s.slug)))
  api.change('ws', [])
  api.answers[1]!([skill('new')])
  api.answers[0]!([skill('old')])
  await settled()
  expect(seen).toEqual([['new']])
  api.change('ws', [])
  stop()
  api.answers[2]!([skill('late')])
  await settled()
  expect(seen).toEqual([['new']])
})

it('passes on a failure, unless it is out of date', async () => {
  const fails: Array<(error: Error) => void> = []
  const api = { getSkills: () => new Promise<LoadedSkill[]>((_, reject) => { fails.push(reject) }), onSkillsChanged: () => () => {} }
  const errors: unknown[] = []
  const watch = () => watchSkills(api, 'ws', undefined, 'p1', () => {}, error => errors.push((error as Error).message))
  watch()
  const stop = watch()
  stop()
  fails[0]!(new Error('offline'))
  fails[1]!(new Error('late'))
  await settled()
  expect(errors).toEqual(['offline'])
})
