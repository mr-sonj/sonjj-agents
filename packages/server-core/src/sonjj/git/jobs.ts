/**
 * The app gives up on a request after 30 seconds, and a push or a model may take longer. What is not done in time is
 * answered with `{ pending }`, for the app to ask again with that id.
 */

import { randomUUID } from 'node:crypto'
import type { GitPending } from '@craft-agent/shared/sonjj/files/types'

const PATIENCE_MS = 20_000
/** How long an answer nobody came back for is kept */
const KEPT_MS = 10 * 60_000

const jobs = new Map<string, Promise<unknown>>()

export async function inTime<T>(job: Promise<T>, patience = PATIENCE_MS, id: string = randomUUID()): Promise<T | GitPending> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<GitPending>(resolve => { timer = setTimeout(() => resolve({ pending: id }), patience) })
  let answer: T | GitPending | undefined
  try {
    answer = await Promise.race([job, late])
    return answer
  } finally {
    clearTimeout(timer)
    const isLate = typeof answer === 'object' && answer !== null && 'pending' in answer
    if (!isLate) jobs.delete(id)
    else if (!jobs.has(id)) {
      jobs.set(id, job)
      const forget = () => { setTimeout(() => jobs.delete(id), KEPT_MS).unref() }
      job.then(forget, forget)
    }
  }
}

export async function wait(id: string, patience?: number): Promise<unknown> {
  const job = jobs.get(id)
  if (!job) throw new Error('The server no longer knows how this ended')
  return inTime(job, patience, id)
}
