/**
 * Measure the auto working directory router (`packages/server-core/src/decisions/cwd-router.ts`)
 * on a real folder tree, with the model the app would ask.
 *
 *   bun run scripts/auto-working-directory-eval.ts generate --root <dir> --out <cases.jsonl>
 *       [--per-folder 4] [--root-cases 12] [--model <id>] [--connection <slug>] [--only <key>]...
 *       [--style <how the user writes>]
 *   bun run scripts/auto-working-directory-eval.ts run --root <dir> --cases <cases.jsonl>
 *       [--via mini|jev|none] [--model <id>] [--connection <slug>] [--concurrency 6]
 *       [--no-recent] [--deadline <ms>] [--report <out.json>] [--label <text>]
 *
 * `generate` writes first messages for every folder the router may pick (a folder below the root
 * holding an AGENTS.md), from that file's body and the folder's subfolders, plus messages that
 * belong to no folder (expected: the root). An AI writes them, so review the labels: a case whose
 * label is wrong shows up as a miss in `run`. Each line: `{ id, message, expect, accept?, kind,
 * source }`, `expect` a folder key below the root or `(root)`.
 *
 * `run` sends each message through `routeWorkingDirectory` from the root, as a new chat would:
 * `--via mini` asks the connection's small model (the app's path when the decision layer is
 * off), `--via jev` the decision layer configured in Settings (its records go to a file next to
 * the report, never to `~/.craft-agent/logs/decisions.jsonl`), `--via none` only the hard signals.
 * A case may hold the chats the user had just had (`recent`: title, folder, ago); `--no-recent` leaves them out.
 * A pick inside a project (its task folder) counts as that project.
 *
 * Only OpenAI-compatible connections (an endpoint with an API key) and Anthropic API keys can be
 * asked from here.
 */

import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { getCredentialManager } from '../packages/shared/src/credentials/manager.ts'
import { getMiniModel } from '../packages/shared/src/config/llm-connections.ts'
import { getDefaultLlmConnection, getLlmConnection, loadStoredConfig } from '../packages/shared/src/config/storage.ts'
import { resolveDecisionClient } from '../packages/shared/src/decisions/resolve.ts'
import { DecisionRecorder } from '../packages/shared/src/decisions/records.ts'
import type { DecisionResult } from '../packages/shared/src/decisions/types.ts'
import {
  deepestContaining,
  findAgentsFolders,
  folderCandidates,
  resolveHomePath,
  routeWorkingDirectory,
  splitFrontmatter,
  type CwdCandidate,
  type CwdRoute,
  type CwdRouterInput,
  type FoundFolder,
  type RecentChat,
} from '../packages/server-core/src/decisions/cwd-router.ts'

const ROOT_KEY = '(root)'

export interface EvalCase {
  id: string
  message: string
  /** Folder key below the root, or `(root)`. */
  expect: string
  /** Other keys that also count as right. */
  accept?: string[]
  /** `folder`: written for `expect`; `confuser`: sounds like another folder; `root`: belongs to none. */
  kind?: 'folder' | 'confuser' | 'root' | 'real'
  source?: string
  note?: string
  /** The user's latest chats when they wrote it. */
  recent?: RecentChat[]
}

export interface CaseResult {
  id: string
  message: string
  expect: string
  accept?: string[]
  /** Where the session would work, as a project key (a task folder counts as its project). */
  got: string
  /** The folder itself (a task folder below the project, when the route went into one). */
  gotFolder: string
  /** `nested`: a folder above or below the expected one (the agent still reads both AGENTS.md when it went one level deeper). */
  outcome: 'right' | 'nested' | 'wrong_folder' | 'missed' | 'false_move'
  kind?: string
  reason?: CwdRoute['reason']
  rule?: CwdRoute['rule']
  via?: CwdRoute['via']
  confidence?: number
  /** The project the model picked, also when a threshold kept the session at the root (`sweep`). */
  picked?: string
  /** The message names the picked folder (by name or alias): the lower threshold applies. */
  named?: boolean
  /** The decision model's probabilities, best first (`--via jev`). */
  probabilities?: [string, number][]
  /** The small model's reply as given (`--via mini`). */
  reply?: string | null
  timedOut?: boolean
  /** The model could not be asked (rate limit, network): the case says nothing about the router. */
  error?: string
  ms: number
}

// ── Scoring (pure) ──────────────────────────────────────────────────────

/** The project a folder belongs to: the deepest candidate holding it, else the root. */
export function projectOf(folder: string, root: string, candidates: readonly CwdCandidate[]): string {
  if (resolve(folder) === resolve(root)) return ROOT_KEY
  return deepestContaining(candidates, resolve(folder))?.key ?? ROOT_KEY
}

export function scoreCase(expect: string, accept: readonly string[] | undefined, got: string): CaseResult['outcome'] {
  if (got === expect || accept?.includes(got)) return 'right'
  if (expect === ROOT_KEY) return 'false_move'
  if (got === ROOT_KEY) return 'missed'
  return got.startsWith(`${expect}/`) || expect.startsWith(`${got}/`) ? 'nested' : 'wrong_folder'
}

export interface EvalSummary {
  total: number
  right: number
  accuracy: number
  outcomes: Record<CaseResult['outcome'], number>
  byKind: Record<string, { total: number; right: number }>
  /** `expect → got` pairs of wrong picks, most frequent first. */
  confusions: { expect: string; got: string; count: number }[]
  /** Folders whose cases were missed most, with recall. */
  folders: { key: string; total: number; right: number }[]
  latency: { p50: number; p95: number; max: number }
  timeouts: number
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!
}

export function summarize(results: readonly CaseResult[]): EvalSummary {
  const outcomes: EvalSummary['outcomes'] = { right: 0, nested: 0, wrong_folder: 0, missed: 0, false_move: 0 }
  const byKind: EvalSummary['byKind'] = {}
  const pairs = new Map<string, { expect: string; got: string; count: number }>()
  const folders = new Map<string, { key: string; total: number; right: number }>()
  for (const result of results) {
    outcomes[result.outcome]++
    const kind = (byKind[result.kind ?? 'other'] ??= { total: 0, right: 0 })
    kind.total++
    const folder = folders.get(result.expect) ?? { key: result.expect, total: 0, right: 0 }
    folder.total++
    folders.set(result.expect, folder)
    if (result.outcome === 'right') {
      kind.right++
      folder.right++
      continue
    }
    const pairKey = `${result.expect}\u0000${result.got}`
    const pair = pairs.get(pairKey) ?? { expect: result.expect, got: result.got, count: 0 }
    pair.count++
    pairs.set(pairKey, pair)
  }
  const ms = results.map(result => result.ms).sort((a, b) => a - b)
  return {
    total: results.length,
    right: outcomes.right,
    accuracy: results.length ? outcomes.right / results.length : 0,
    outcomes,
    byKind,
    confusions: [...pairs.values()].sort((a, b) => b.count - a.count || a.expect.localeCompare(b.expect)),
    folders: [...folders.values()].filter(folder => folder.right < folder.total).sort((a, b) => a.right / a.total - b.right / b.total || b.total - a.total),
    latency: { p50: percentile(ms, 50), p95: percentile(ms, 95), max: ms.at(-1) ?? 0 },
    timeouts: results.filter(result => result.timedOut).length,
  }
}

const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)}%` : '-')

/** Thresholds `sweep` tries, in percent. */
export const SWEEP_THRESHOLDS = [0, 50, 60, 70, 75, 80, 85, 90, 95]

/**
 * What the results would be if a model's pick needed `threshold` (0–1) to move the session, and a
 * folder the message names `min(threshold, namedThreshold)`. Picks without a confidence and hard
 * signals (a path, a skill) are kept as they were.
 */
export function rescoreAt(results: readonly CaseResult[], threshold: number, namedThreshold = 0.5): CaseResult[] {
  return results.map(result => {
    if (result.picked === undefined || result.confidence === undefined || result.reason === 'path' || result.reason === 'skill') return result
    const needed = result.named ? Math.min(threshold, namedThreshold) : threshold
    const got = result.confidence >= needed ? result.picked : ROOT_KEY
    // A route that went into a task folder keeps it; a simulated move goes to the project itself
    const gotFolder = got === result.got ? result.gotFolder : got
    return { ...result, got, gotFolder, outcome: scoreCase(result.expect, result.accept, got) }
  })
}

export function formatSweep(results: readonly CaseResult[]): string {
  const withConfidence = results.filter(result => result.confidence !== undefined).length
  const lines = [`Threshold sweep (${withConfidence}/${results.length} picks gave a confidence; named folders need min(t, 50)):`,
    '      t   right   ±1 folder   other project   stayed at root   moved when it should stay']
  for (const percent of SWEEP_THRESHOLDS) {
    const summary = summarize(rescoreAt(results, percent / 100))
    lines.push(`    ${String(percent).padStart(3)}  ${pct(summary.right, summary.total).padStart(6)}  ${pct(summary.right + summary.outcomes.nested, summary.total).padStart(10)}  ${String(summary.outcomes.wrong_folder).padStart(14)}  ${String(summary.outcomes.missed).padStart(15)}  ${String(summary.outcomes.false_move).padStart(26)}`)
  }
  return lines.join('\n')
}

export function formatSummary(summary: EvalSummary, label: string): string {
  const lines = [
    `Auto working directory eval${label ? ` — ${label}` : ''}`,
    `  right ${summary.right}/${summary.total} (${pct(summary.right, summary.total)})`,
    `  right or one folder up/down ${summary.right + summary.outcomes.nested}/${summary.total} (${pct(summary.right + summary.outcomes.nested, summary.total)})`,
    `  other project ${summary.outcomes.wrong_folder} · folder above/below ${summary.outcomes.nested} · stayed at root ${summary.outcomes.missed} · moved when it should stay ${summary.outcomes.false_move}`,
    `  latency p50 ${summary.latency.p50} ms · p95 ${summary.latency.p95} ms · max ${summary.latency.max} ms · timeouts ${summary.timeouts}`,
    `  by kind: ${Object.entries(summary.byKind).map(([kind, v]) => `${kind} ${v.right}/${v.total} (${pct(v.right, v.total)})`).join(' · ')}`,
  ]
  if (summary.confusions.length) {
    lines.push('', '  Most frequent misses (expected → got):')
    for (const pair of summary.confusions.slice(0, 15)) lines.push(`    ${String(pair.count).padStart(3)}  ${pair.expect} → ${pair.got}`)
  }
  if (summary.folders.length) {
    lines.push('', '  Weakest folders (right/total):')
    for (const folder of summary.folders.slice(0, 12)) lines.push(`    ${folder.right}/${folder.total}  ${folder.key}`)
  }
  return lines.join('\n')
}

// ── Models ──────────────────────────────────────────────────────────────

type Ask = (prompt: string, options?: { signal?: AbortSignal; maxTokens?: number; temperature?: number; model?: string }) => Promise<string | null>

/** A completion function on an LLM connection (`slug`, else the default), and the models it uses. */
async function connectionModel(slug: string | undefined): Promise<{ ask: Ask; mini: string; main: string; label: string }> {
  const connectionSlug = slug ?? getDefaultLlmConnection()
  const connection = connectionSlug ? getLlmConnection(connectionSlug) : null
  if (!connection) throw new Error(`No LLM connection ${connectionSlug ?? '(no default)'}`)
  const apiKey = await getCredentialManager().getLlmApiKey(connection.slug)
  if (!apiKey) throw new Error(`Connection ${connection.slug} has no API key stored (OAuth sign-ins cannot be asked from this script)`)
  const mini = getMiniModel(connection) ?? connection.defaultModel
  const main = connection.defaultModel ?? mini
  if (!mini || !main) throw new Error(`Connection ${connection.slug} lists no models`)
  const anthropic = connection.providerType === 'anthropic'
  const base = (connection.baseUrl ?? (anthropic ? 'https://api.anthropic.com' : '')).replace(/\/+$/, '')
  if (!base) throw new Error(`Connection ${connection.slug} has no endpoint`)

  const ask: Ask = async (prompt, options = {}) => {
    const model = options.model ?? mini
    const maxTokens = options.maxTokens ?? 200
    const response = anthropic
      ? await fetch(`${base.replace(/\/v1$/, '')}/v1/messages`, {
        method: 'POST',
        signal: options.signal,
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: maxTokens, temperature: options.temperature, messages: [{ role: 'user', content: prompt }] }),
      })
      : await fetch(`${base}/chat/completions`, {
        method: 'POST',
        signal: options.signal,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, max_tokens: maxTokens, temperature: options.temperature, messages: [{ role: 'user', content: prompt }] }),
      })
    if (!response.ok) throw new Error(`${model}: HTTP ${response.status} ${(await response.text()).slice(0, 200)}`)
    const body = await response.json() as { choices?: { message?: { content?: string } }[]; content?: { type: string; text?: string }[] }
    const text = anthropic
      ? body.content?.filter(block => block.type === 'text').map(block => block.text ?? '').join('')
      : body.choices?.[0]?.message?.content
    return text?.trim() || null
  }
  return { ask, mini, main, label: `${connection.slug}` }
}

/** Run `work` over `items` with at most `limit` at once, keeping order. */
async function mapLimit<T, R>(items: readonly T[], limit: number, work: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await work(items[index]!, index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

// ── Generate ────────────────────────────────────────────────────────────

/** How the user writes, for `generate` (`--style` replaces it). */
const DEFAULT_STYLE = [
  'The user writes short, casual chat messages (usually 5–30 words) in the language of the folder descriptions, sometimes with typos.',
  'They rarely write folder paths. They name a website, a tool or a person when it is natural, not always.',
].join(' ')

function wordsOf(text: string): Set<string> {
  return new Set(text.normalize('NFC').toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length >= 4))
}

/** The folders sharing the most words with `folder` (title, description, aliases, path). */
function neighbours(folder: FoundFolder, all: readonly FoundFolder[], count: number): FoundFolder[] {
  const words = (f: FoundFolder) => wordsOf([f.key, f.title, f.description, ...f.aliases].join(' '))
  const mine = words(folder)
  return all
    .filter(other => other.key !== folder.key)
    .map(other => {
      const theirs = words(other)
      let shared = 0
      for (const word of theirs) if (mine.has(word)) shared++
      return { other, score: shared / Math.max(1, Math.min(mine.size, theirs.size)) }
    })
    .filter(entry => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map(entry => entry.other)
}

function agentsBody(folder: FoundFolder, max = 2_500): string {
  try {
    const text = readFileSync(join(folder.path, 'AGENTS.md'), 'utf-8').slice(0, 16 * 1024)
    return splitFrontmatter(text).body.trim().slice(0, max)
  } catch {
    return ''
  }
}

function subfolderNames(folder: FoundFolder, max = 30): string[] {
  try {
    return readdirSync(folder.path, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
      .map(entry => entry.name)
      .slice(0, max)
  } catch {
    return []
  }
}

/** The JSON array of strings in a reply (fenced or not), or `[]`. */
export function parseMessageList(reply: string | null): string[] {
  if (!reply) return []
  const start = reply.indexOf('[')
  const end = reply.lastIndexOf(']')
  if (start < 0 || end <= start) return []
  try {
    const list = JSON.parse(reply.slice(start, end + 1)) as unknown
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map(item => item.trim()) : []
  } catch {
    return []
  }
}

function folderPrompt(folder: FoundFolder, near: readonly FoundFolder[], perFolder: number, style: string): string {
  const confusers = Math.max(1, Math.floor(perFolder / 3))
  return [
    'You write test messages for a router that picks which project folder a new chat belongs in.',
    style,
    '',
    `Folder: ${folder.key}`,
    folder.title ? `Title: ${folder.title}` : '',
    folder.description ? `Description: ${folder.description}` : '',
    '',
    'Start of its AGENTS.md:',
    '<agents_md>',
    agentsBody(folder),
    '</agents_md>',
    '',
    `Its subfolders (often past tasks): ${subfolderNames(folder).join(', ') || '(none)'}`,
    near.length ? `Folders easy to confuse with it: ${near.map(other => `${other.key}${other.title ? ` (${other.title})` : ''}`).join('; ')}` : '',
    '',
    `Write ${perFolder} different first messages the user would send to start a chat whose work belongs in THIS folder by its own rules.`,
    '- At least half must not contain the folder name, its path or its aliases.',
    near.length ? `- ${confusers} of them must touch a topic of one of the easy-to-confuse folders while still belonging here (follow the "not for" rules above).` : '',
    '- Mix requests, questions, quick fixes and continuing a past task; base them on the real work the file and subfolders show.',
    '',
    'Reply with a JSON array of strings only.',
  ].filter(line => line !== '').join('\n')
}

function rootPrompt(folders: readonly FoundFolder[], count: number, style: string): string {
  return [
    'You write test messages for a router that picks which project folder a new chat belongs in. When a message fits none of the folders, the chat stays at the root.',
    style,
    '',
    'The folders:',
    ...folders.map(folder => `- ${folder.key}${folder.title ? `: ${folder.title}` : ''}`),
    '',
    `Write ${count} first messages that belong in NONE of these folders: everyday questions, the user's own computer or apps, quick facts, small one-off tasks.`,
    'Make a third of them share a word with some folder while clearly not being about its work.',
    '',
    'Reply with a JSON array of strings only.',
  ].join('\n')
}

async function generate(args: Record<string, string | string[] | boolean | undefined>): Promise<void> {
  const root = resolveHomePath(String(args.root))
  const out = resolve(String(args.out))
  const perFolder = Number(args['per-folder'] ?? 4)
  const rootCases = Number(args['root-cases'] ?? 12)
  const only = ([] as string[]).concat((args.only as string[] | undefined) ?? [])
  const style = (args.style as string | undefined) ?? DEFAULT_STYLE
  const { ask, main } = await connectionModel(args.connection as string | undefined)
  const model = (args.model as string | undefined) ?? main
  const folders = findAgentsFolders(root, { fresh: true })
  const targets = only.length ? folders.filter(folder => only.includes(folder.key)) : folders
  if (targets.length === 0) throw new Error(`No folder with an AGENTS.md below ${root}`)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, '')
  console.log(`Writing cases for ${targets.length} folders with ${model} → ${out}`)

  let written = 0
  const write = (item: EvalCase) => {
    appendFileSync(out, `${JSON.stringify(item)}\n`)
    written++
  }
  await mapLimit(targets, 4, async folder => {
    const near = neighbours(folder, folders, 4)
    const reply = await ask(folderPrompt(folder, near, perFolder, style), { model, maxTokens: 2_000, temperature: 0.9 }).catch(error => {
      console.warn(`  ${folder.key}: ${error instanceof Error ? error.message : String(error)}`)
      return null
    })
    const messages = parseMessageList(reply)
    const confusers = near.length ? Math.max(1, Math.floor(perFolder / 3)) : 0
    messages.forEach((message, i) => write({
      id: `${folder.key}#${i + 1}`,
      message,
      expect: folder.key,
      // The prompt asks for the confusers last
      kind: i >= messages.length - confusers ? 'confuser' : 'folder',
      source: `generated:${model}`,
    }))
    console.log(`  ${folder.key}: ${messages.length}`)
  })
  if (rootCases > 0) {
    const reply = await ask(rootPrompt(folders, rootCases, style), { model, maxTokens: 2_000, temperature: 0.9 }).catch(() => null)
    parseMessageList(reply).forEach((message, i) => write({ id: `root#${i + 1}`, message, expect: ROOT_KEY, kind: 'root', source: `generated:${model}` }))
  }
  console.log(`Wrote ${written} cases. Review the labels before trusting the score.`)
}

// ── Run ─────────────────────────────────────────────────────────────────

export function readCases(path: string): EvalCase[] {
  return readFileSync(path, 'utf-8')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('//'))
    .map((line, index) => {
      const item = JSON.parse(line) as EvalCase
      if (!item.message || !item.expect) throw new Error(`${path}:${index + 1}: needs message and expect`)
      return { ...item, id: item.id ?? `case#${index + 1}` }
    })
}

/** What the router gets for a case: a new chat at the root, with its recent chats unless `useRecent` is off. */
export function routerInputOf(item: EvalCase, root: string, useRecent: boolean): CwdRouterInput {
  return { root, workingDirectory: root, message: item.message, sessionId: `eval-${item.id}`, recentChats: useRecent ? item.recent : undefined }
}

async function run(args: Record<string, string | string[] | boolean | undefined>): Promise<void> {
  const root = resolveHomePath(String(args.root))
  const cases = readCases(resolve(String(args.cases)))
  const via = String(args.via ?? 'mini')
  const concurrency = Number(args.concurrency ?? (via === 'jev' ? 4 : 6))
  const deadline = args.deadline ? Number(args.deadline) : undefined
  const label = String(args.label ?? via)
  const reportPath = args.report ? resolve(String(args.report)) : undefined

  const folders = findAgentsFolders(root, { fresh: true })
  const candidates = folderCandidates(folders)
  const keys = new Set([ROOT_KEY, ...candidates.map(candidate => candidate.key)])
  const unknown = [...new Set(cases.flatMap(item => [item.expect, ...(item.accept ?? [])]).filter(key => !keys.has(key)))]
  if (unknown.length) console.warn(`Labels naming no folder the router can pick (counted as misses): ${unknown.join(', ')}`)

  let model: Awaited<ReturnType<typeof connectionModel>> | undefined
  if (via === 'jev') {
    // Else the router would quietly ask the small model, or nothing, and the numbers would not be Jev's
    const resolution = await resolveDecisionClient({})
    if (!resolution.ok) throw new Error(`The decision model cannot be asked: ${resolution.failure.message}`)
  }
  if (via === 'mini') model = await connectionModel(args.connection as string | undefined)
  const miniModel = (args.model as string | undefined) ?? model?.mini
  const recorder = new DecisionRecorder({ path: join(reportPath ? dirname(reportPath) : process.cwd(), 'decisions.eval.jsonl') })
  console.log(`Routing ${cases.length} cases below ${root} (${candidates.length} folders) via ${via}${miniModel && via === 'mini' ? ` (${miniModel})` : ''}`)

  let done = 0
  const results = await mapLimit(cases, concurrency, async item => {
    const replies: (string | null)[] = []
    const decisions: DecisionResult[] = []
    const logs: string[] = []
    const started = performance.now()
    let route: CwdRoute | null = null
    try {
      route = await routeWorkingDirectory(
        routerInputOf(item, root, args['no-recent'] !== true),
        {
          log: line => logs.push(line),
          miniModelDeadlineMs: deadline,
          askMiniModel: model
            ? async (prompt, signal) => {
              const reply = await model!.ask(prompt, { signal, model: miniModel, maxTokens: 8_192, temperature: 0 })
              replies.push(reply)
              return reply
            }
            : undefined,
          recorder,
          resolveClient: async options => {
            if (via !== 'jev') return { ok: false, failure: { kind: 'disabled', message: 'not asked' } } as Awaited<ReturnType<typeof resolveDecisionClient>>
            const resolution = await resolveDecisionClient(options)
            if (!resolution.ok) return resolution
            const client = resolution.value.client
            const decide = client.decide.bind(client)
            client.decide = async (...callArgs: Parameters<typeof decide>) => {
              const result = await decide(...callArgs)
              decisions.push(result)
              return result
            }
            return resolution
          },
        },
      )
    } catch (error) {
      logs.push(`error: ${error instanceof Error ? error.message : String(error)}`)
    }
    const ms = Math.round(performance.now() - started)
    const target = route?.action === 'route' && route.target ? route.target : root
    const got = projectOf(target, root, candidates)
    const gotFolder = resolve(target) === resolve(root) ? ROOT_KEY : relative(root, target).split(sep).join('/')
    // The first look, at every folder; the route's confidence also counts the second
    const answer = decisions[0]?.answers.target
    const probabilities = answer?.type === 'choice' && answer.probabilities
      ? Object.entries(answer.probabilities).sort((a, b) => b[1] - a[1]).slice(0, 4)
      : undefined
    done++
    if (done % 20 === 0) console.log(`  ${done}/${cases.length}`)
    return {
      id: item.id,
      message: item.message,
      expect: item.expect,
      got,
      gotFolder,
      outcome: scoreCase(item.expect, item.accept, got),
      accept: item.accept,
      picked: route?.to && route.to !== '(root)' ? projectOf(join(root, route.to), root, candidates) : undefined,
      named: route?.reason === 'name' || route?.reason === 'alias',
      kind: item.kind,
      reason: route?.reason,
      rule: route?.rule,
      via: route?.via,
      confidence: route?.confidence,
      probabilities,
      reply: via === 'mini' ? replies[0] ?? null : undefined,
      timedOut: logs.some(line => line.includes('no answer within')),
      error: logs.find(line => / failed: |^error: /.test(line)),
      ms,
    } satisfies CaseResult
  })

  const summary = summarize(results)
  console.log(`\n${formatSummary(summary, label)}`)
  const failed = results.filter(result => result.error)
  if (failed.length) console.warn(`\n  ${failed.length} cases hit a model error, so these numbers are too low. First: ${failed[0]!.error}`)
  if (results.some(result => result.confidence !== undefined)) console.log(`\n${formatSweep(results)}`)
  const misses = results.filter(result => result.outcome !== 'right')
  if (misses.length) {
    console.log('\n  Misses:')
    for (const miss of misses.slice(0, 40)) {
      const why = [miss.reason, miss.rule, miss.confidence?.toFixed(2), miss.timedOut ? 'timeout' : '', miss.reply && miss.reply.length < 60 && miss.reply !== miss.gotFolder ? `reply "${miss.reply}"` : ''].filter(Boolean).join(', ')
      console.log(`    [${miss.id}] ${miss.expect} → ${miss.gotFolder}${why ? ` (${why})` : ''}\n      ${miss.message.slice(0, 160)}`)
    }
    if (misses.length > 40) console.log(`    … ${misses.length - 40} more in the report`)
  }
  if (reportPath) {
    mkdirSync(dirname(reportPath), { recursive: true })
    writeFileSync(reportPath, `${JSON.stringify({ label, via, model: via === 'mini' ? miniModel : undefined, root, at: new Date().toISOString(), summary, results }, null, 2)}\n`)
    console.log(`\nReport: ${reportPath}`)
  }
}

// ── Main ────────────────────────────────────────────────────────────────

if (import.meta.main) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      root: { type: 'string' },
      out: { type: 'string' },
      cases: { type: 'string' },
      report: { type: 'string' },
      label: { type: 'string' },
      via: { type: 'string' },
      model: { type: 'string' },
      connection: { type: 'string' },
      concurrency: { type: 'string' },
      deadline: { type: 'string' },
      'no-recent': { type: 'boolean' },
      'per-folder': { type: 'string' },
      'root-cases': { type: 'string' },
      style: { type: 'string' },
      only: { type: 'string', multiple: true },
    },
  })
  const command = positionals[0]
  loadStoredConfig()
  if (!values.root) {
    console.error('--root <dir> is required (the workspace working directory)')
    process.exit(2)
  }
  const task = command === 'generate' ? generate(values) : command === 'run' ? run(values) : null
  if (!task) {
    console.error('Usage: auto-working-directory-eval.ts generate|run --root <dir> … (see the header)')
    process.exit(2)
  }
  task.catch(error => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
