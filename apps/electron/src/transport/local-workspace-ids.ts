import type { RpcClient } from '@craft-agent/server-core/transport'

/**
 * `client`, with a remote server's workspace id in its events replaced by the local one, as RoutedClient does
 * the other way for calls. Without it a listener takes the events of its own workspace for another's.
 */
export function withLocalWorkspaceIds(client: RpcClient & { toLocalWorkspaceId(value: unknown): unknown }): RpcClient {
  return {
    invoke: (channel, ...args) => client.invoke(channel, ...args),
    on: (channel, callback) => client.on(channel, (...args) => callback(...args.map(arg => client.toLocalWorkspaceId(arg)))),
    handleCapability: (channel, handler) => client.handleCapability(channel, handler),
  }
}
