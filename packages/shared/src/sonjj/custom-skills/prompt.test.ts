import { describe, expect, it, mock } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { invalidateProjectSkillDirs } from '@craft-agent/session-tools-core/workspace-dirs'

// As in prompts/__tests__/system.test.ts: preferences are unrelated to what is checked here
mock.module('../../config/preferences.ts', () => ({
  getCoAuthorPreference: () => true,
  formatPreferencesForPrompt: () => '',
}))

import { getSystemPrompt } from '../../prompts/system.ts'

describe('workspace skills/sources folders', () => {
  it('points the agent at custom skills and sources folders', () => {
    const base = mkdtempSync(join(tmpdir(), 'prompt-custom-dirs-'))
    try {
      const workspace = join(base, 'workspace')
      const skills = join(base, 'my-skills')
      const sources = join(base, 'my-sources')
      mkdirSync(workspace)
      writeFileSync(
        join(workspace, 'config.json'),
        JSON.stringify({ defaults: { skillsDirectory: skills, sourcesDirectory: sources } })
      )

      const prompt = getSystemPrompt(undefined, undefined, workspace, workspace)

      expect(prompt).toContain(`- Sources: \`${sources}/{slug}/\``)
      expect(prompt).toContain(`- Skills: \`${skills}/{slug}/\``)
      expect(prompt).toContain(`Create new skills in \`${skills}/{slug}/\` unless the user asks for a project or global skill.`)
      expect(prompt).not.toContain(`${workspace}/skills`)
      expect(prompt).not.toContain(`${workspace}/sources`)

      // Resolution order: project, then workspace, then global
      const project = prompt.indexOf('- Project: `{projectRoot}/.agents/skills/{slug}/SKILL.md`')
      const ws = prompt.indexOf(`- Workspace: \`${skills}/{slug}/SKILL.md\``)
      const global = prompt.indexOf('- Global: `~/.agents/skills/{slug}/SKILL.md`')
      expect(project).toBeGreaterThan(-1)
      expect(ws).toBeGreaterThan(project)
      expect(global).toBeGreaterThan(ws)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('lists each extra skill folder between workspace and global', () => {
    const base = mkdtempSync(join(tmpdir(), 'prompt-extra-dirs-'))
    try {
      const workspace = join(base, 'workspace')
      const team = join(base, 'team', 'skills')
      mkdirSync(join(workspace, 'local-skills'), { recursive: true })
      mkdirSync(team, { recursive: true })
      writeFileSync(
        join(workspace, 'config.json'),
        JSON.stringify({ defaults: { extraSkillDirs: [team, join(base, 'missing'), 'local-skills'] } })
      )

      const prompt = getSystemPrompt(undefined, undefined, workspace, workspace)

      // In the order listed, relative ones resolved; a folder that does not exist is left out
      const ws = prompt.indexOf(`- Workspace: \`${join(workspace, 'skills')}/{slug}/SKILL.md\``)
      const first = prompt.indexOf(`- Extra: \`${team}/{slug}/SKILL.md\``)
      const second = prompt.indexOf(`- Extra: \`${join(workspace, 'local-skills')}/{slug}/SKILL.md\``)
      const global = prompt.indexOf('- Global: `~/.agents/skills/{slug}/SKILL.md`')
      expect(first).toBeGreaterThan(ws)
      expect(second).toBeGreaterThan(first)
      expect(global).toBeGreaterThan(second)
      expect(prompt).not.toContain(join(base, 'missing'))
      expect(prompt).not.toContain('Skills are stored at three levels')
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('names the projects found below the working directory in one line after global, not one per project', () => {
    const base = mkdtempSync(join(tmpdir(), 'prompt-found-dirs-'))
    try {
      const workspace = join(base, 'workspace')
      const mind = join(base, 'mind')
      for (const project of ['acme', 'garden']) mkdirSync(join(mind, project, '.agents', 'skills'), { recursive: true })
      mkdirSync(workspace, { recursive: true })
      writeFileSync(join(workspace, 'config.json'), JSON.stringify({ defaults: { workingDirectory: mind, scanProjectSkills: true } }))
      invalidateProjectSkillDirs()

      const prompt = getSystemPrompt(undefined, undefined, workspace, workspace)

      const global = prompt.indexOf('- Global: `~/.agents/skills/{slug}/SKILL.md`')
      const found = prompt.indexOf(`- Projects below \`${mind}\` (2 with skills): \`{project}/.agents/skills/{slug}/SKILL.md\`, only names no level above has`)
      expect(found).toBeGreaterThan(global)
      expect(prompt).not.toContain('- Extra:')
      expect(prompt).not.toContain(join(mind, 'acme'))
    } finally {
      rmSync(base, { recursive: true, force: true })
      invalidateProjectSkillDirs()
    }
  })

  it('has no extra skill folder line when none are configured', () => {
    const prompt = getSystemPrompt(undefined, undefined, '/tmp/workspace', '/tmp/workspace')
    expect(prompt).not.toContain('- Extra:')
  })
})
