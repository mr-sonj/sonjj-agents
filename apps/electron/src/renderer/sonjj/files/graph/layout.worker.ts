import { layoutHost, type Start, type Step } from './layout-host'

const host = layoutHost(placed => postMessage(placed, { transfer: [placed.x.buffer, placed.y.buffer] }))

addEventListener('message', (event: MessageEvent<Start | Step>) => host(event.data))
