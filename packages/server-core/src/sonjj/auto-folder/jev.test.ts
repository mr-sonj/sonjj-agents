import { describe, expect, it } from 'bun:test'
import { normalizeDecisionLayerSettings, resolveDecisionEndpoint, type ChoiceAnswer, type DecisionClientResolution } from '@craft-agent/shared/decisions'
import { buildSecondLook, mergeLooks, secondLookKeys, withFolderModel } from './index'
import { FOLDER_DECISION_MODEL } from './jev'

const answer = (probabilities: Record<string, number>): ChoiceAnswer => ({ type: 'choice', choice: '', confidence: 0, probabilities })

describe('withFolderModel', () => {
  const modelFor = async (settings: Record<string, unknown>) => {
    const normalized = normalizeDecisionLayerSettings({ enabled: true, ...settings })
    const endpoint = resolveDecisionEndpoint(normalized)
    const resolved = { ok: true, value: { client: {}, settings: normalized, provider: endpoint.provider, endpoint, keySource: 'provider' } } as unknown as DecisionClientResolution
    const resolution = await withFolderModel(async () => resolved)({})
    return resolution.ok ? { model: resolution.value.endpoint.model, preset: endpoint.model } : null
  }

  it('changes only the default of TypeSafe itself', async () => {
    expect((await modelFor({ provider: 'typesafe' }))!.model).toBe(FOLDER_DECISION_MODEL)
    expect((await modelFor({ provider: 'typesafe', model: 'jev-1.14.0' }))!.model).toBe('jev-1.14.0')
    for (const provider of ['openrouter', 'vercel-ai-gateway', 'laya']) {
      const { model, preset } = (await modelFor({ provider }))!
      expect(model).toBe(preset)
    }
  })

  it('passes a failure on', async () => {
    const failure = { ok: false, failure: { kind: 'disabled', message: 'off' } } as const
    expect(await withFolderModel(async () => failure)({})).toBe(failure)
  })
})

describe('secondLookKeys', () => {
  it('gives the four likeliest folders of an unsure answer, never stay or unclear', () => {
    expect(secondLookKeys(answer({ stay: 0.3, a: 0.05, b: 0.3, c: 0.1, unclear: 0.05, d: 0.1, e: 0.03, f: 0.01 }))).toEqual(['b', 'c', 'd', 'a'])
  })

  it('gives none for a sure answer, a single folder or no probabilities', () => {
    const settled: Record<string, number>[] = [{ a: 0.9, b: 0.1 }, { stay: 0.95, a: 0.03, b: 0.02 }, { stay: 0.6, a: 0.39, b: 0.01 }, {}]
    for (const probabilities of settled) {
      expect(secondLookKeys(answer(probabilities))).toEqual([])
    }
  })
})

describe('mergeLooks', () => {
  it('is the mean of both answers', () => {
    const merged = mergeLooks(answer({ a: 0.6, b: 0.3, unclear: 0.1 }), answer({ a: 0.1, b: 0.7, stay: 0.2 }))
    expect(merged.choice).toBe('b')
    expect(merged.confidence).toBeCloseTo(0.5)
    expect(merged.probabilities.a).toBeCloseTo(0.35)
    expect(merged.probabilities.stay).toBeCloseTo(0.1)
  })
})

describe('buildSecondLook', () => {
  it('leaves out attachments and recent chats when there are none', () => {
    const folders = [{ key: 'a', description: 'about a', guide: 'guide a' }]
    const plain = buildSecondLook({ message: 'hi', attachments: [], recentChats: [], folders })
    expect(plain.state).toEqual({ message: 'hi' })
    expect(JSON.stringify(plain)).not.toContain('recent_chats')
    const full = buildSecondLook({ message: 'hi', attachments: ['x.png'], recentChats: [{ title: 't', folder: 'a', ago: '1h' }], folders })
    expect(full.state).toMatchObject({ attachments: ['x.png'], recent_chats: [{ title: 't' }] })
    expect(JSON.stringify(full.questions)).toContain('recent_chats')
  })
})
