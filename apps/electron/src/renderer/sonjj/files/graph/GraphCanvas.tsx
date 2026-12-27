/** The notes as dots with lines for their links. Drag to move about, scroll to zoom, click a note to open it. */

import * as React from 'react'
import type { GraphNode } from '@craft-agent/shared/sonjj/files/types'
import { useTheme } from '@/hooks/useTheme'
import type { Point } from './layout'
import LayoutWorker from './layout.worker?worker'
import { MovingLayout } from './moving-layout'
import { dotSize, nameFade, NameRoom, nameSize } from './names'
import { byAge, keyOf, neighborsOf, titleOf, type Part } from './parts'
import type { GraphSettings } from './settings'
import { MIN_ZOOM, newStand, pinch, zoomAt, type Stand } from './stand'

/** A few notes do not fill the whole tab */
const MAX_FIT = 6
/** Moved less than this, it was a click */
const CLICK = 4

export interface GraphView { fit: () => void; animate: () => void }

interface Props {
  part: Part
  /** For each node the color of its group; null for none */
  colors: Array<string | null>
  /** The note it is all about */
  center: string | null
  settings: GraphSettings
  label: string
  onOpen: (node: GraphNode) => void
  /** Before a menu opens on a node */
  onMenu: (node: GraphNode) => void
  /** Where everything was, for it to stay there when other nodes come or go */
  places: Map<string, Point>
  /** What it is a graph of. With another one all of it comes into view; with other notes in the same the user stays where they are */
  subject: string
  stand: Stand
  /** It cannot be laid out */
  onFailed: () => void
  view: React.MutableRefObject<GraphView | null>
}

const between = (low: number, value: number, high: number) => Math.min(high, Math.max(low, value))

export function GraphCanvas(props: Props) {
  const { part, colors, center, settings, label, view: control } = props
  const { arrows, textFade, nodeSize, lineSize } = settings
  const { isDark } = useTheme()
  const ref = React.useRef<HTMLCanvasElement>(null)
  const latest = React.useRef(props)
  latest.current = props
  const redraw = React.useRef<(() => void) | null>(null)
  const current = React.useRef<MovingLayout | null>(null)

  React.useEffect(() => {
    const canvas = ref.current!
    const { places, stand: view, subject } = latest.current
    if (view.of !== subject) Object.assign(view, newStand(subject))
    const neighbors = neighborsOf(part)
    const { nodes, links } = part
    const keys = nodes.map(keyOf)
    const titles = nodes.map(titleOf)
    const byLinks = nodes.map((_, i) => i).sort((a, b) => neighbors[b]!.length - neighbors[a]!.length)
    const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches
    const nearOf = (i: number, isThere: (other: number) => Point | undefined): Point | undefined => {
      const beside = neighbors[i]!.map(isThere).find(place => place !== undefined)
      return beside && { x: beside.x + 10 * Math.cos(i), y: beside.y + 10 * Math.sin(i) }
    }
    // Most of the way before it is first seen, or all of it for who wants no motion
    const layout = new MovingLayout(new LayoutWorker(), nodes.length, links, latest.current.settings,
      i => places.get(keys[i]!) ?? nearOf(i, other => places.get(keys[other]!)),
      isStill ? { known: 2000, fresh: 2000 } : { known: 0, fresh: 150 }, () => wake(), () => latest.current.onFailed())
    current.current = layout

    let width = 0
    let height = 0
    let hovered: number | null = null
    /** The last one hovered, while the rest comes back */
    let lit: number | null = null
    let glow = 0
    let frame = 0
    let growing: { order: number[]; shown: number; start: number; time: number } | null = null

    const fitView = () => {
      let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity]
      for (let i = 0; i < nodes.length; i++) {
        if (!layout.present[i]) continue
        left = Math.min(left, layout.x[i]!)
        right = Math.max(right, layout.x[i]!)
        top = Math.min(top, layout.y[i]!)
        bottom = Math.max(bottom, layout.y[i]!)
      }
      if (width === 0 || left > right) return
      view.zoom = between(MIN_ZOOM, Math.min((width - 100) / (right - left + 1), (height - 100) / (bottom - top + 1)), MAX_FIT)
      view.x = (left + right) / 2
      view.y = (top + bottom) / 2
    }
    const toScreen = (i: number) => [(layout.x[i]! - view.x) * view.zoom + width / 2, (layout.y[i]! - view.y) * view.zoom + height / 2] as const
    const toGraph = (x: number, y: number): Point => ({ x: (x - width / 2) / view.zoom + view.x, y: (y - height / 2) / view.zoom + view.y })
    // Dots shrink slower than the distances between them
    const radiusOf = (i: number) =>
      Math.max(1, dotSize(neighbors[i]!.length) * latest.current.settings.nodeSize * Math.sqrt(view.zoom))

    const draw = () => {
      const context = canvas.getContext('2d')
      if (!context || width === 0) return
      const { colors, center, settings } = latest.current
      const style = getComputedStyle(canvas)
      const ink = style.color
      const paper = style.backgroundColor
      const accent = style.getPropertyValue('--accent')
      const inks: Record<GraphNode['kind'], [color: string, alpha: number]> = {
        note: [ink, 0.55], missing: [ink, 0.22], tag: [style.getPropertyValue('--success'), 1], file: [style.getPropertyValue('--info'), 1],
      }
      const ratio = window.devicePixelRatio || 1
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio)
        canvas.height = Math.round(height * ratio)
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.clearRect(0, 0, width, height)

      const near = lit === null ? null : new Set([lit, ...neighbors[lit]!])
      const others = 1 - 0.85 * glow
      const drawLinks = (isLit: boolean) => {
        context.beginPath()
        const heads = new Path2D()
        for (const [from, to] of links) {
          if (!layout.present[from] || !layout.present[to] || (lit !== null && (from === lit || to === lit)) !== isLit) continue
          const [x, y] = toScreen(from)
          const [toX, toY] = toScreen(to)
          context.moveTo(x, y)
          context.lineTo(toX, toY)
          if (!settings.arrows || view.zoom < 0.5) continue
          const angle = Math.atan2(toY - y, toX - x)
          const size = 3 + 2 * settings.lineSize
          const edge = radiusOf(to) + 1
          const [tipX, tipY] = [toX - edge * Math.cos(angle), toY - edge * Math.sin(angle)]
          heads.moveTo(tipX, tipY)
          for (const side of [-0.45, 0.45]) heads.lineTo(tipX - 2 * size * Math.cos(angle + side), tipY - 2 * size * Math.sin(angle + side))
          heads.closePath()
        }
        context.lineWidth = settings.lineSize * between(0.5, Math.sqrt(view.zoom), 2)
        context.globalAlpha = isLit ? 0.2 + 0.8 * glow : 0.2 * others
        context.strokeStyle = context.fillStyle = isLit ? accent : ink
        context.stroke()
        context.globalAlpha = Math.min(1, context.globalAlpha * 2)
        context.fill(heads)
      }
      drawLinks(false)
      if (lit !== null) drawLinks(true)

      const middle = center === null ? -1 : nodes.findIndex(({ kind, path }) => kind === 'note' && path === center)
      const isOut = (x: number, y: number) => x < -100 || y < -30 || x > width + 100 || y > height + 30
      const seen: number[] = []
      for (let i = 0; i < nodes.length; i++) {
        if (!layout.present[i]) continue
        const [x, y] = toScreen(i)
        if (isOut(x, y)) continue
        seen.push(i)
        const [color, alpha] = i === lit || i === middle ? [accent, 1] as const : colors[i] ? [colors[i]!, 1] as const : inks[nodes[i]!.kind]
        context.beginPath()
        context.arc(x, y, radiusOf(i), 0, Math.PI * 2)
        // The lines end at the dot, also when it is faint
        context.globalAlpha = 1
        context.fillStyle = paper
        context.fill()
        context.globalAlpha = near && !near.has(i) ? alpha * others : alpha
        context.fillStyle = color
        context.fill()
      }

      // Names come up as one zooms in, those with most links first, and only where there is room; that of the node under the mouse always
      const size = nameSize(view.zoom)
      const room = new NameRoom()
      context.textAlign = 'center'
      context.textBaseline = 'top'
      context.lineJoin = 'round'
      context.lineWidth = 3
      context.strokeStyle = paper
      context.fillStyle = ink
      const name = (i: number, alpha: number, isBold: boolean) => {
        if (alpha < 0.02) return
        const [x, y] = toScreen(i)
        const title = titles[i]!.length > 50 && !isBold ? `${titles[i]!.slice(0, 49)}…` : titles[i]!
        const top = y + radiusOf(i) + 4
        const font = `${isBold ? 600 : 400} ${isBold ? size + 1 : size}px ${style.fontFamily}`
        // Slow to set, and nearly always the same
        if (font !== lastFont) context.font = lastFont = font
        const width = context.measureText(title).width
        if (!room.take(x - width / 2, top, width, size) && !isBold) return
        context.globalAlpha = alpha
        context.strokeText(title, x, top)
        context.fillText(title, x, top)
      }
      let lastFont = ''
      const fadeOf = (i: number) => 0.85 * nameFade(view.zoom, settings.textFade, neighbors[i]!.length)
      if (lit !== null && layout.present[lit]) name(lit, Math.max(fadeOf(lit), glow), true)
      const isSeen = new Set(seen)
      const isOther = (i: number) => i !== lit && isSeen.has(i)
      if (middle >= 0 && isOther(middle)) name(middle, fadeOf(middle) * (near && !near.has(middle) ? others : 1), false)
      if (near) for (const i of byLinks) if (isOther(i) && i !== middle && near.has(i)) name(i, fadeOf(i), false)
      for (const i of byLinks) if (isOther(i) && i !== middle && !near?.has(i)) name(i, fadeOf(i) * (near ? others : 1), false)
      context.globalAlpha = 1
    }

    const grow = () => {
      if (!growing) return
      const { order, start, time } = growing
      const wanted = Math.ceil(order.length * Math.min(1, (performance.now() - start) / time))
      for (; growing.shown < wanted; growing.shown++) {
        const i = order[growing.shown]!
        const place = nearOf(i, other => layout.present[other] ? { x: layout.x[other]!, y: layout.y[other]! } : undefined)
          ?? { x: 60 * Math.cos(i * 2.4), y: 60 * Math.sin(i * 2.4) }
        layout.add(i, place)
      }
      if (wanted === order.length) growing = null
    }

    const step = () => {
      frame = 0
      // Not on screen: it goes on when it is back
      if (width === 0 || !layout.isPlaced) return
      grow()
      layout.step()
      if (view.isFitting) fitView()
      const wanted = hovered === null ? 0 : 1
      glow = isStill || Math.abs(wanted - glow) < 0.02 ? wanted : glow + (wanted - glow) * 0.25
      if (glow === 0) lit = null
      draw()
      // While the notes move, each answer of the worker asks for the next frame
      if (growing || glow !== wanted) wake()
    }
    const wake = () => { frame ||= requestAnimationFrame(step) }
    redraw.current = wake
    control.current = {
      fit: () => { view.isFitting = true; wake() },
      animate: () => {
        if (nodes.length === 0) return
        layout.clear()
        hovered = lit = null
        view.isFitting = true
        growing = { order: byAge(part), shown: 0, start: performance.now(), time: between(3000, nodes.length * 30, 15000) }
        wake()
      },
    }

    const resized = new ResizeObserver(() => {
      width = canvas.clientWidth
      height = canvas.clientHeight
      wake()
    })
    resized.observe(canvas)

    const nodeAt = (x: number, y: number): number | null => {
      let best: number | null = null
      let least = Infinity
      if (!layout.isPlaced) return best
      for (let i = 0; i < nodes.length; i++) {
        if (!layout.present[i]) continue
        const [atX, atY] = toScreen(i)
        const distance = Math.hypot(atX - x, atY - y) - radiusOf(i)
        if (distance < 4 && distance < least) [best, least] = [i, distance]
      }
      return best
    }
    const hover = (node: number | null) => {
      if (node === hovered) return
      hovered = node
      if (node !== null) lit = node
      canvas.style.cursor = node === null ? 'grab' : 'pointer'
      wake()
    }
    /** Where each finger is, or the mouse while its button is down */
    const pointers = new Map<number, Point>()
    const fromMiddle = (event: MouseEvent): Point => ({ x: event.offsetX - width / 2, y: event.offsetY - height / 2 })
    let press: { x: number; y: number; node: number | null; from: Point; isDrag: boolean } | null = null
    const onDown = (event: PointerEvent) => {
      // ⌃ and a click is the menu on a Mac
      if (event.button !== 0 || event.ctrlKey || pointers.size === 2) return
      canvas.setPointerCapture(event.pointerId)
      pointers.set(event.pointerId, fromMiddle(event))
      if (pointers.size === 2) {
        // What the first finger began ends here
        press = null
        layout.release()
        return hover(null)
      }
      press = { x: event.offsetX, y: event.offsetY, node: nodeAt(event.offsetX, event.offsetY), from: { x: view.x, y: view.y }, isDrag: false }
    }
    const onMove = (event: PointerEvent) => {
      const { offsetX: x, offsetY: y } = event
      const pointer = pointers.get(event.pointerId)
      if (pointer && pointers.size === 2) {
        const at = fromMiddle(event)
        const other = [...pointers].find(([id]) => id !== event.pointerId)![1]
        pinch(view, [pointer, other], [at, other])
        pointers.set(event.pointerId, at)
        return wake()
      }
      // One finger left of two does nothing more
      if (!press) return pointers.size > 0 ? undefined : hover(nodeAt(x, y))
      if (!press.isDrag && Math.hypot(x - press.x, y - press.y) < CLICK) return
      press.isDrag = true
      view.isFitting = false
      if (press.node === null) {
        view.x = press.from.x - (x - press.x) / view.zoom
        view.y = press.from.y - (y - press.y) / view.zoom
      } else {
        const to = toGraph(x, y)
        layout.hold(press.node, to)
      }
      wake()
    }
    const onUp = (event: PointerEvent) => {
      // A third finger, or another button
      if (!pointers.delete(event.pointerId)) return
      const ended = press
      press = null
      layout.release()
      if (event.type === 'pointerup' && ended && !ended.isDrag && ended.node !== null) latest.current.onOpen(nodes[ended.node]!)
    }
    const onLeave = () => { if (!press) hover(null) }
    const onDouble = (event: MouseEvent) => { if (nodeAt(event.offsetX, event.offsetY) === null) control.current?.fit() }
    const onContext = (event: MouseEvent) => {
      const node = nodeAt(event.offsetX, event.offsetY)
      if (node !== null) return latest.current.onMenu(nodes[node]!)
      // Nothing there to have a menu
      event.preventDefault()
      event.stopPropagation()
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const pixels = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1)
      // Pinching comes as small steps with ctrlKey
      zoomAt(view, Math.exp(-pixels * (event.ctrlKey ? 0.01 : 0.002)), fromMiddle(event))
      wake()
    }
    const listeners = new AbortController()
    const { signal } = listeners
    canvas.addEventListener('pointerdown', onDown, { signal })
    canvas.addEventListener('pointermove', onMove, { signal })
    canvas.addEventListener('pointerup', onUp, { signal })
    canvas.addEventListener('pointercancel', onUp, { signal })
    canvas.addEventListener('pointerleave', onLeave, { signal })
    canvas.addEventListener('dblclick', onDouble, { signal })
    canvas.addEventListener('contextmenu', onContext, { signal })
    canvas.addEventListener('wheel', onWheel, { signal, passive: false })
    return () => {
      layout.end()
      keys.forEach((key, i) => { if (layout.isPlaced && layout.present[i]) places.set(key, { x: layout.x[i]!, y: layout.y[i]! }) })
      cancelAnimationFrame(frame)
      resized.disconnect()
      listeners.abort()
      redraw.current = null
      control.current = null
      current.current = null
    }
  }, [part, control])

  React.useEffect(() => redraw.current?.(), [colors, center, isDark, arrows, textFade, nodeSize, lineSize])

  const { center: pull, repel, link, distance } = settings
  const forces = React.useRef('')
  React.useEffect(() => {
    const wanted = [pull, repel, link, distance].join()
    // A new layout has them already
    if (forces.current && forces.current !== wanted) current.current?.setForces({ center: pull, repel, link, distance })
    forces.current = wanted
    redraw.current?.()
  }, [pull, repel, link, distance])

  return <canvas ref={ref} role="img" aria-label={label} className="absolute inset-0 size-full cursor-grab touch-none rounded-b-xl bg-paper text-foreground" />
}
