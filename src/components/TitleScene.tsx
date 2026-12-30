import { useEffect, useRef } from 'react'
import {
  asciiRows, band, composition, ditherInto, glints, lake, perforation, sky, warmPalette,
  type Composition, type Rgb,
} from '../lib/titleRender'
import styles from './TitleScene.module.css'

/** Dither pixels per CSS pixel: the scene is drawn at a third and upscaled, pixelated. */
const PX = 3
/** ASCII and slow dither drift both read fine at 20 fps, and it keeps the loop cheap. */
const FPS = 20

type Surface = { cv: HTMLCanvasElement; img: ImageData | null; aspect: number }

/**
 * The title screen's backdrop: sky, letterbox band and lake as three dithered
 * canvases, the film perforation and the lake's glints as ASCII. Decorative
 * only. Pauses with the tab; under reduced motion it paints one frame.
 */
export function TitleScene({ dim = false }: { dim?: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  const skyCv = useRef<HTMLCanvasElement>(null)
  const bandCv = useRef<HTMLCanvasElement>(null)
  const lakeCv = useRef<HTMLCanvasElement>(null)
  const edgePre = useRef<HTMLPreElement>(null)
  const glintPre = useRef<HTMLPreElement>(null)

  useEffect(() => {
    const el = root.current!
    const css = getComputedStyle(document.documentElement)
    const tok = (n: string) => css.getPropertyValue(n)
    const pal: Rgb[] = warmPalette({ violet: tok('--violet'), cyanDim: tok('--cyan-dim'), cyan: tok('--cyan'), beige: tok('--beige') })
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches

    const surfaces = [skyCv, bandCv, lakeCv].map(r => ({ cv: r.current!, img: null, aspect: 1 } as Surface))
    const [S, B, L] = surfaces
    let rSky = 1, rLake = 1, k: Composition = composition(2)
    const grids = new Map<HTMLPreElement, { cols: number; rows: number }>()

    function measure() {
      for (const s of surfaces) {
        const w = Math.max(1, Math.round(s.cv.clientWidth / PX)), h = Math.max(1, Math.round(s.cv.clientHeight / PX))
        if (s.cv.width !== w || s.cv.height !== h) { s.cv.width = w; s.cv.height = h; s.img = null }
        s.aspect = s.cv.clientWidth / Math.max(1, s.cv.clientHeight)
      }
      const bh = Math.max(1, B.cv.clientHeight)
      rSky = S.cv.clientHeight / bh; rLake = L.cv.clientHeight / bh
      k = composition(B.aspect)
      const ctx = document.createElement('canvas').getContext('2d')!
      for (const pre of [edgePre.current!, glintPre.current!]) {
        const st = getComputedStyle(pre), fs = parseFloat(st.fontSize)
        ctx.font = `${fs}px ${st.fontFamily}`
        const cw = ctx.measureText('M').width || fs * 0.6
        grids.set(pre, { cols: Math.ceil(pre.clientWidth / cw), rows: Math.ceil(pre.clientHeight / fs) })
      }
    }

    function paint(s: Surface, field: (u: number, v: number, a: number) => number) {
      const ctx = s.cv.getContext('2d')
      if (!ctx) return
      s.img ??= ctx.createImageData(s.cv.width, s.cv.height)
      ditherInto(s.img.data, s.cv.width, s.cv.height, pal, field, s.aspect)
      ctx.putImageData(s.img, 0, 0)
    }

    function draw(t: number) {
      paint(S, (u, v, a) => sky(u, v, t, a, rSky, k))
      paint(B, (u, v, a) => band(u, v, t, a, k))
      paint(L, (u, v, a) => lake(u, v, t, a, rLake, k))
      const e = grids.get(edgePre.current!), g = grids.get(glintPre.current!)
      if (e) edgePre.current!.textContent = asciiRows(e.cols, e.rows, (_u, _v, c) => perforation(c, t))
      if (g) glintPre.current!.textContent = asciiRows(g.cols, g.rows, (u, v) => glints(u, v, t, k))
    }

    let raf = 0, last = 0
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      if (now - last < 1000 / FPS) return
      last = now; draw(now / 1000)
    }
    const run = () => {
      cancelAnimationFrame(raf)
      if (!still && !document.hidden) raf = requestAnimationFrame(tick)
    }
    const refresh = () => { measure(); draw(performance.now() / 1000) }

    let alive = true
    refresh(); run()
    const ro = new ResizeObserver(refresh); ro.observe(el)
    document.fonts?.ready.then(() => { if (alive) refresh() })   // glyph widths change once the mono face lands
    document.addEventListener('visibilitychange', run)
    return () => { alive = false; cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('visibilitychange', run) }
  }, [])

  return (
    <div ref={root} className={`${styles.scene} ${dim ? styles.dim : ''}`} aria-hidden="true">
      <div className={styles.sky}><canvas ref={skyCv} /></div>
      <div className={styles.band}><canvas ref={bandCv} /></div>
      <div className={styles.lake}><canvas ref={lakeCv} /></div>
      <pre ref={glintPre} className={styles.glints} />
      <pre ref={edgePre} className={styles.edge} />
    </div>
  )
}
