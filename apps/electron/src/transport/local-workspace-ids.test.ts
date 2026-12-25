import { expect, it } from 'bun:test'
import type { WsRpcClient } from './client'
import { withLocalWorkspaceIds } from './local-workspace-ids'
import { RoutedClient } from './routed-client'

function fakeClient() {
  const callbacks = new Set<(...args: unknown[]) => void>()
  return {
    emit: (...args: unknown[]) => callbacks.forEach(callback => callback(...args)),
    on: (_channel: string, callback: (...args: unknown[]) => void) => { callbacks.add(callback); return () => callbacks.delete(callback) },
    onConnectionStateChanged: () => () => {},
  }
}

it("gives events of a remote workspace the app's own id for it", () => {
  const remote = fakeClient()
  const routed = new RoutedClient(fakeClient() as unknown as WsRpcClient, remote as unknown as WsRpcClient)
  const seen: unknown[][] = []
  const stop = withLocalWorkspaceIds(routed).on('projects:changed', (...args) => seen.push(args))
  const projects = [{ workspaceId: 'remote' }]

  remote.emit('remote', projects)
  routed.setWorkspaceMapping('local', 'remote')
  remote.emit('remote', projects)
  remote.emit('another', projects)
  expect(seen).toEqual([['remote', projects], ['local', projects], ['another', projects]])

  stop()
  remote.emit('remote', projects)
  expect(seen).toHaveLength(3)
})
