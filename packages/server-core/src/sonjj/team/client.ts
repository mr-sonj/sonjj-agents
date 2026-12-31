/** Syncthing's REST API on this machine. */

import { request } from 'node:http'

export class SyncthingError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

const PATIENCE_MS = 30_000

export class Client {
  constructor(private readonly address: string, private readonly key: string) {}

  /** Not with `fetch`: the app sends that through the user's proxy, which cannot reach this machine and must not see the key */
  call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const [host, port] = this.address.split(':')
    return new Promise<T>((resolve, reject) => {
      const asked = request({
        host, port, method, path: `/rest/${path}`, agent: false, signal: AbortSignal.timeout(PATIENCE_MS),
        headers: { 'X-API-Key': this.key, 'Content-Type': 'application/json' },
      }, answer => {
        let text = ''
        answer.setEncoding('utf8')
        answer.on('data', part => { text += part })
        answer.on('error', reject)
        answer.on('end', () => {
          const status = answer.statusCode ?? 0
          if (status < 200 || status > 299) return reject(new SyncthingError(status, `Syncthing: ${path.split('?')[0]}: ${text.trim() || status}`))
          try {
            resolve((text && answer.headers['content-type']?.includes('json') ? JSON.parse(text) : undefined) as T)
          } catch (error) {
            reject(error)
          }
        })
      })
      asked.on('error', reject)
      asked.end(body === undefined ? undefined : JSON.stringify(body))
    })
  }

  get = <T>(path: string) => this.call<T>('GET', path)
  post = <T = void>(path: string, body?: unknown) => this.call<T>('POST', path, body)
  put = (path: string, body: unknown) => this.call<void>('PUT', path, body)
  patch = (path: string, body: unknown) => this.call<void>('PATCH', path, body)
  delete = (path: string) => this.call<void>('DELETE', path)
}
