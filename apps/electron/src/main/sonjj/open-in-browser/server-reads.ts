import type { RemoteServerConfig } from '@craft-agent/core/types'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import type { PooledClient, RemoteConnections } from '../../crafty/remote-connections'
import { atMost } from './limit'

/** A connection can look alive long after the computer slept */
const PATIENCE_MS = 12_000

/** Files of a page come over one connection. All asked at once, on a slow one the last would count as lost. */
const REQUESTS_AT_ONCE = 4

interface Client extends PooledClient { invoke(channel: string, ...args: unknown[]): Promise<unknown> }

const late = Symbol('late')

/** Asks servers for files of pages, again when the connection was lost. */
export class ServerReads<C extends Client> {
  /** One for each workspace: a server that does not answer holds up no pages of another */
  private readonly turns = new Map<string, ReturnType<typeof atMost>>()
  /** When something last came over a connection */
  private readonly heard = new WeakMap<C, number>()

  constructor(private readonly connections: Pick<RemoteConnections<C>, 'get' | 'discard'>, private readonly patience = PATIENCE_MS) {}

  ask(workspaceId: string, server: RemoteServerConfig, request: unknown): Promise<unknown> {
    let inTurn = this.turns.get(workspaceId)
    if (!inTurn) this.turns.set(workspaceId, inTurn = atMost(REQUESTS_AT_ONCE))
    return inTurn(() => this.read(workspaceId, server, request, false))
  }

  private async read(workspaceId: string, server: RemoteServerConfig, request: unknown, isRetry: boolean): Promise<unknown> {
    const client = await this.connections.get(workspaceId, server)
    try {
      const answer = await this.inTime(client, client.invoke(RPC_CHANNELS.sonjj.FILES, server.remoteWorkspaceId, request))
      if (answer !== late) return answer
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error)
      if (/unknown file operation|no handler|not found: sonjj|has no working directory/i.test(text)) {
        throw new Error('The server of this workspace runs an older version that cannot show files in the browser. Update it.')
      }
      // Reading again does no harm, and the connection may only have been lost
      if (isRetry || client.getConnectionState().status === 'connected') throw error
    }
    this.connections.discard(workspaceId, client)
    if (isRetry) throw new Error('The server of this workspace does not answer')
    return this.read(workspaceId, server, request, true)
  }

  /** Answers come one after the other: on a slow connection, each that arrives gives the others more time. */
  private inTime(client: C, answer: Promise<unknown>): Promise<unknown> {
    const asked = Date.now()
    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout>
      const wait = () => {
        const left = Math.max(asked, this.heard.get(client) ?? 0) + this.patience - Date.now()
        if (left <= 0) resolve(late)
        else timer = setTimeout(wait, left)
      }
      wait()
      answer.then(value => {
        this.heard.set(client, Date.now())
        resolve(value)
      }, reject).finally(() => clearTimeout(timer))
    })
  }
}
