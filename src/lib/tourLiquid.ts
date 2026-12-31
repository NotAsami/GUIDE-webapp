/** The tour's liquid: between two steps the callout melts into a drop, flies to
 *  the next control, soaks into it, and the next callout is pulled out of it.
 *  The body is a WebGL signed-distance shader, the ribbons a 2D canvas. Both
 *  draw only while something moves. All numbers are layout px (see uiScale). */

export interface Rect { left: number; top: number; width: number; height: number }
type XY = [number, number]

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(x, b))
const eio = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const eout = (t: number) => 1 - Math.pow(1 - t, 3)
const settle = (t: number) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2) // small overshoot

/* ---- where the drop goes ---- */

export type Path = 'glide' | 'sway' | 'arc' | 'snake' | 'loop' | 'skip' | 'hook' | 'dive'
const PATHS: [Path, number][] = [['arc', 600], ['snake', 680], ['loop', 760], ['skip', 700], ['hook', 660], ['dive', 620]]
/* The first hops a player sees stay gentle. */
const CALM: [Path, number][] = [['glide', 640], ['glide', 640], ['sway', 680]]
/** Path and flight time for the hop that lands on step `n`: neighbours never match. */
export const hop = (n: number): [Path, number] => CALM[n] ?? PATHS[n % PATHS.length]

/** Excursions lean toward the middle of the screen, where there is room. */
export function route(a: XY, b: XY, kind: Path, w: number, h: number): (t: number) => XY {
  const up = (a[1] + b[1]) / 2 > h / 2 ? -1 : 1, side = b[0] < a[0] ? -1 : 1
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d
  const curve = (c1: XY, c2: XY, t: number): XY => {
    const u = 1 - t
    const at = (i: 0 | 1) => u * u * u * a[i] + 3 * u * u * t * c1[i] + 3 * u * t * t * c2[i] + t * t * t * b[i]
    return [at(0), at(1)]
  }
  return t => {
    let x = lerp(a[0], b[0], t), y = lerp(a[1], b[1], t)
    const fade = Math.sin(Math.PI * t)
    const bend = (amount: number) => { x += nx * amount; y += ny * amount }
    /* gentle, but long enough that a short hop still leaves a trail */
    if (kind === 'glide' || kind === 'sway') [x, y] = curve([a[0], a[1] + up * 150], [b[0], b[1] + up * 150], t)
    if (kind === 'sway') bend(Math.sin(t * Math.PI * 2) * 22 * fade)
    if (kind === 'arc') [x, y] = curve([a[0], a[1] + up * 220], [b[0], b[1] + up * 220], t)
    if (kind === 'snake') bend(Math.sin(t * Math.PI * 3) * 62 * fade)
    if (kind === 'loop') {
      const q = clamp((t - 0.2) / 0.6) * Math.PI * 2
      x += side * 68 * Math.sin(q)
      y += up * 68 * (1 - Math.cos(q)) + up * 60 * fade
    }
    if (kind === 'skip') y += up * Math.abs(Math.sin(t * Math.PI * 2)) * (t < 0.5 ? 150 : 80)
    if (kind === 'hook') [x, y] = curve([a[0] + side * 40, a[1] + up * 90], [b[0] + side * 190, b[1] + up * 120], t)
    if (kind === 'dive') [x, y] = curve([a[0] - side * 150, a[1] + up * 110], [b[0] - side * 30, b[1] + up * 170], t)
    return [clamp(x, 30, w - 30), clamp(y, 30, h - 30)]
  }
}

/* ---- shapes ---- */

interface Shape { x: number; y: number; hw: number; hh: number; rr: number; cut: number }
interface Frame { box?: [number, number, number, number]; rr?: number; cut?: number; solid?: number; blobs: number[][]; head?: number[] }
interface Move { ms: number; at: (u: number) => Frame; after?: () => void }

const DROP = 26
const asCard = (r: Rect): Shape => ({ x: r.left + r.width / 2, y: r.top + r.height / 2, hw: r.width / 2, hh: r.height / 2, rr: 0, cut: 10 })
const asDrop = (x: number, y: number): Shape => ({ x, y, hw: DROP, hh: DROP, rr: DROP, cut: 0 })
const asControl = (r: Rect): Shape => ({ ...asCard(r), hw: r.width / 2 + 3, hh: r.height / 2 + 3, rr: 6 })

function morph(A: Shape, B: Shape, k: number, solid: number): Frame {
  const m = (key: keyof Shape) => lerp(A[key], B[key], k)
  const x = m('x'), y = m('y'), hw = m('hw'), hh = m('hh'), bud = Math.sin(Math.PI * clamp(k))
  const blobs = [[-1, -0.6, 0], [1, -0.2, 1.7], [-0.5, 1, 3.1], [0.7, 0.9, 4.4]].map(([sx, sy, ph]) => [
    x + sx * hw * (1 + 0.08 * Math.sin(k * 7 + ph)), y + sy * hh * (1 + 0.1 * Math.cos(k * 6 + ph)), bud * Math.min(15, hh * 0.6),
  ])
  return { box: [x, y, hw, hh], rr: clamp(m('rr'), 0, Math.min(hw, hh)), cut: m('cut'), solid, blobs }
}

const melt = (card: Shape): Move => ({ ms: 300, at: u => morph(card, asDrop(card.x, card.y), eio(u), clamp(1 - u * 2.2)) })
const fly = (ms: number, go: (t: number) => XY): Move => ({
  ms,
  at: u => {
    const t = eio(u), blobs = [0, 1, 2].map(i => [...go(clamp(t - i * 0.035)), DROP * (1 - i * 0.27)])
    return { blobs, head: blobs[0] }
  },
})
const merge = (ctl: Shape): Move => ({ ms: 260, at: u => morph(asDrop(ctl.x, ctl.y), ctl, eout(u), 0) })
/* The card pulls straight out of the control, on a neck that thins and snaps. */
const grow = (ctl: Shape, card: Shape): Move => ({
  ms: 460,
  at: u => {
    const s = morph(ctl, card, settle(u), clamp((u - 0.5) / 0.5)), thin = clamp(1 - u / 0.65)
    for (let i = 1; i <= 6; i++) {
      const f = i / 7
      s.blobs.push([lerp(ctl.x, s.box![0], f), lerp(ctl.y, s.box![1], f), 13 * thin * (1 - 0.4 * Math.sin(Math.PI * f))])
    }
    return s
  },
})

/* ---- ribbons ---- */

/* [side offset, newest age, oldest age, width, colour, wave size]; ages in seconds behind the drop. */
type Stroke = [number, number, number, number, string, number?]
const HOT = '#4dd6ff', MID = '#00a6d6', PALE = '#c9f3ff'
const KEEP = 0.55
const TRAILS: Stroke[][] = [
  /* ribbons */ [[13, .02, .24, 11, HOT], [-15, .05, .33, 9, MID], [3, .24, .43, 6, PALE], [21, .29, .34, 4, HOT], [-22, .37, .42, 3.5, PALE], [16, .42, .45, 3, PALE], [-6, .49, .52, 3, HOT]],
  /* braid   */ [[0, .02, .4, 8, HOT, 19], [0, .02, .4, 8, MID, -19], [0, .42, .46, 3.5, PALE, 14], [0, .49, .53, 3, PALE, -14]],
  /* comet   */ [[0, .02, .46, 15, MID], [0, .03, .27, 7, PALE], [18, .2, .3, 3, HOT], [-20, .28, .37, 3, HOT], [11, .4, .45, 3, PALE], [-9, .5, .54, 3, PALE]],
  /* spray   */ [[12, .03, .11, 7, HOT], [-18, .07, .14, 6, PALE], [4, .14, .22, 7, MID], [26, .18, .23, 4, PALE], [-28, .23, .29, 4, HOT], [-6, .27, .34, 5, PALE], [20, .32, .38, 3.5, HOT], [-22, .39, .43, 3, PALE], [8, .43, .47, 3, HOT], [30, .48, .51, 2.5, PALE], [-14, .51, .54, 2.5, MID]],
  /* fan     */ [[34, .04, .3, 6, HOT], [0, .02, .2, 9, PALE], [-34, .06, .36, 6, MID], [46, .33, .39, 3, PALE], [-48, .4, .46, 3, HOT], [2, .26, .31, 3, HOT]],
]

/* ---- shader ---- */

const BLOBS = 14
const FRAGMENT = `precision highp float;
uniform vec4 box; uniform float rr,cut,on,solid,H,dpr; uniform vec3 b[${BLOBS}];
float smin(float a,float c,float k){float h=clamp(.5+.5*(c-a)/k,0.,1.);return mix(c,a,h)-k*h*(1.-h);}
float map(vec2 p){
  float d=1e4;
  if(on>.5){vec2 q=p-box.xy;vec2 e=abs(q)-box.zw+rr;
    d=length(max(e,0.))+min(max(e.x,e.y),0.)-rr;
    d=max(d,(abs(q.x+q.y)-(box.z+box.w-cut))*.7071);}
  for(int i=0;i<${BLOBS};i++){if(b[i].z>.5) d=smin(d,length(p-b[i].xy)-b[i].z,22.*(1.-solid)+.01);}
  return d;}
void main(){
  vec2 p=vec2(gl_FragCoord.x/dpr,H-gl_FragCoord.y/dpr);
  float d=map(p);
  float glow=(1.-solid)*.45*exp(-max(d,0.)/10.);
  float a=clamp(.5-d*dpr,0.,1.);
  if(a<=0.&&glow<.004){gl_FragColor=vec4(0.);return;}
  float depth=clamp(-d/16.,0.,1.);
  float spec=clamp((map(p-vec2(5.,7.))-d)/-7.,0.,1.);
  vec3 wet=mix(vec3(.30,.84,1.),vec3(.03,.33,.45),sqrt(depth))+vec3(.75,.95,1.)*pow(spec,3.)*(1.-depth)*.7;
  /* dry must match .call in Tour.module.css, so the swap to the DOM is unseen */
  vec3 dry=mix(vec3(.059,.11,.129),vec3(.043,.075,.086),clamp((p.y-box.y)/(2.*box.w)+.5,0.,1.));
  dry=mix(dry,vec3(0.,.651,.839),smoothstep(-1.9,-1.1,d));
  vec3 col=mix(wet,dry,solid);
  float al=max(a,glow);
  gl_FragColor=vec4(mix(vec3(0.,.65,.84),col,a)*al,al);}`

export interface Trip {
  /** The callout being left; null on the first step. */
  from: Rect | null
  control: Rect
  card: Rect
  /** Index of the step being landed on: picks path and trail. */
  step: number
  /** The drop has reached the control. */
  onArrive: () => void
  onDone: () => void
}
export interface Liquid {
  travel: (trip: Trip) => void
  /** Stop and clear, without calling anything back. */
  stop: () => void
}

/** Null when this browser cannot run the shader; the caller fades instead. */
export function createLiquid(body: HTMLCanvasElement, ribbons: HTMLCanvasElement): Liquid | null {
  const gl = body.getContext('webgl', { premultipliedAlpha: true, antialias: false })
  const tc = ribbons.getContext('2d')
  if (!gl || !tc) return null
  const prog = gl.createProgram()!
  for (const [type, src] of [[gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, src)
    gl.compileShader(shader)
    gl.attachShader(prog, shader)
  }
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null
  gl.useProgram(prog)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  const U = Object.fromEntries(['box', 'rr', 'cut', 'on', 'solid', 'H', 'dpr', 'b'].map(n => [n, gl.getUniformLocation(prog, n)]))

  let moves: Move[] = [], index = 0, u = 0, raf = 0, last = 0, clock = 0, deadline = 0, done: (() => void) | null = null
  let path: [number, number, number][] = [] // where the drop has been, and when
  let strokes = TRAILS[0], spin = 1, scale = 1, height = 0

  function dress(n: number) {
    /* calm hops: the plain ribbons, set wide enough to show beside the drop */
    if (n < CALM.length) { spin = 1; strokes = TRAILS[0].map(([off, ...rest]): Stroke => [off * 1.6, ...rest]); return }
    const jitter = () => 0.75 + Math.random() * 0.5, flip = Math.random() < 0.5 ? -1 : 1
    spin = n % 2 ? -1 : 1
    strokes = TRAILS[(n * 3 + 1) % TRAILS.length].map(([off, from, to, w, c, wave = 0]) =>
      [off * flip * jitter(), from, Math.min(from + (to - from) * jitter(), KEEP), w * jitter(), c, wave])
  }

  function draw(f: Frame | null) {
    gl!.disable(gl!.SCISSOR_TEST) // clear() obeys it, and last frame's area must go
    gl!.clear(gl!.COLOR_BUFFER_BIT)
    if (!f) return
    const blobs = new Float32Array(BLOBS * 3)
    f.blobs.slice(0, BLOBS).forEach((c, i) => blobs.set(c, i * 3))
    gl!.uniform4f(U.box, ...(f.box ?? [0, 0, 0, 1]))
    gl!.uniform1f(U.on, f.box ? 1 : 0)
    gl!.uniform1f(U.rr, f.rr ?? 0)
    gl!.uniform1f(U.cut, f.cut ?? 0)
    gl!.uniform1f(U.solid, f.solid ?? 0)
    gl!.uniform1f(U.H, height)
    gl!.uniform1f(U.dpr, scale)
    gl!.uniform3fv(U.b, blobs)
    /* shade only around what is there: a full screen of this is slow on weak GPUs */
    const spans = f.blobs.filter(c => c[2] > 0).map(([x, y, r]) => [x - r, y - r, x + r, y + r])
    if (f.box) { const [x, y, hw, hh] = f.box; spans.push([x - hw, y - hh, x + hw, y + hh]) }
    const pad = 50, x0 = Math.min(...spans.map(a => a[0])) - pad, y0 = Math.min(...spans.map(a => a[1])) - pad
    const x1 = Math.max(...spans.map(a => a[2])) + pad, y1 = Math.max(...spans.map(a => a[3])) + pad
    gl!.enable(gl!.SCISSOR_TEST)
    gl!.scissor(Math.floor(x0 * scale), Math.floor((height - y1) * scale), Math.ceil((x1 - x0) * scale), Math.ceil((y1 - y0) * scale))
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)
  }

  function past(age: number): XY | null {
    const t = clock - age
    if (!path.length || t < path[0][2] || t > path[path.length - 1][2]) return null
    for (let i = path.length - 1; i > 0; i--) {
      const a = path[i - 1], b = path[i]
      if (t >= a[2]) {
        const k = clamp((t - a[2]) / (b[2] - a[2] || 1))
        return [lerp(a[0], b[0], k), lerp(a[1], b[1], k)]
      }
    }
    return null
  }

  /* A pointed stroke through pts, widest a third of the way along. */
  function lens(pts: XY[], width: number, colour: string) {
    if (pts.length < 3) return
    const left: XY[] = [], right: XY[] = []
    pts.forEach(([x, y], i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]
      const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1
      const half = (width / 2) * Math.pow(Math.sin(Math.PI * Math.pow(i / (pts.length - 1), 0.65)), 0.8) || 0
      left.push([x - (dy / d) * half, y + (dx / d) * half])
      right.unshift([x + (dy / d) * half, y - (dx / d) * half])
    })
    tc!.beginPath()
    for (const [x, y] of [...left, ...right]) tc!.lineTo(x, y)
    tc!.fillStyle = colour
    tc!.fill()
  }

  function trail(head?: number[]) {
    tc!.setTransform(1, 0, 0, 1, 0, 0)
    tc!.clearRect(0, 0, ribbons.width, ribbons.height)
    if (!path.length) return
    tc!.setTransform(scale, 0, 0, scale, 0, 0)
    tc!.shadowColor = MID
    tc!.shadowBlur = 16 * scale
    for (const [off, from, to, width, colour, wave = 0] of strokes) {
      const pts: XY[] = []
      for (let i = 0; i <= 36; i++) {
        const age = lerp(from, to, i / 36), p = past(age), older = past(age + 0.02), q = older ?? past(age - 0.02)
        if (!p || !q) continue
        const way = older ? 1 : -1, dx = (p[0] - q[0]) * way, dy = (p[1] - q[1]) * way, d = Math.hypot(dx, dy) || 1
        const o = off * clamp(0.45 + age * 2) + wave * Math.sin(age * 24)
        pts.push([p[0] - (dy / d) * o, p[1] + (dx / d) * o])
      }
      lens(pts, width, colour)
    }
    const before = head && past(0.05)
    if (!head || !before) return
    /* the curl inside the head, turned to the way it travels */
    const [x, y, r] = head, turn = Math.atan2(y - before[1], x - before[0]) + clock * 5 * spin
    const spiral = (a0: number, sweep: number, r0: number, r1: number) => Array.from({ length: 18 }, (_, i): XY => {
      const k = i / 17, a = turn + spin * (a0 + sweep * k), q = r * lerp(r0, r1, k)
      return [x + Math.cos(a) * q, y + Math.sin(a) * q]
    })
    tc!.shadowBlur = 8 * scale
    lens(spiral(2.6, 4.6, 0.95, 0.15), r * 0.6, '#eafaff')
    tc!.shadowBlur = 0
    lens(spiral(5.4, 3.6, 0.72, 0.08), r * 0.3, '#06303f')
  }

  function stop() {
    cancelAnimationFrame(raf)
    raf = 0; moves = []; path = []; done = null
    draw(null); trail()
  }

  function frame(now: number) {
    const dt = last ? Math.min(Math.max(now - last, 0), 100) / 1000 : 0
    deadline ||= now + moves.reduce((ms, m) => ms + m.ms, 0) * 1.5
    /* a device too slow to keep time lands the callout instead of crawling */
    if (now > deadline && done) { const finished = done; stop(); finished(); return }
    last = now; clock += dt
    let f: Frame | null = null
    const move = moves[index]
    if (move) {
      u += (dt * 1000) / move.ms
      f = move.at(Math.min(u, 1))
      if (f.head) path.push([f.head[0], f.head[1], clock])
      if (u >= 1) {
        u = 0
        move.after?.()
        if (++index === moves.length) { const finished = done; done = null; f = null; finished?.() }
      }
    }
    while (path.length > 1 && clock - path[1][2] > KEEP) path.shift()
    const trailing = path.length > 0 && clock - path[path.length - 1][2] < KEEP
    if (index < moves.length || trailing) {
      draw(f); trail(f?.head)
      raf = requestAnimationFrame(frame)
    } else stop()
  }

  function travel({ from, control, card, step, onArrive, onDone }: Trip) {
    stop()
    const w = body.clientWidth, h = body.clientHeight
    scale = Math.min(devicePixelRatio * (Number(document.documentElement.style.zoom) || 1), 1.5)
    height = h
    for (const c of [body, ribbons]) { c.width = Math.round(w * scale); c.height = Math.round(h * scale) }
    gl!.viewport(0, 0, body.width, body.height)
    const ctl = asControl(control), to = asCard(card)
    if (from) {
      const a = asCard(from), [kind, ms] = hop(step)
      moves = [melt(a), { ...fly(ms, route([a.x, a.y], [ctl.x, ctl.y], kind, w, h)), after: onArrive }, merge(ctl), grow(ctl, to)]
      dress(step)
    } else {
      onArrive()
      moves = [grow(ctl, to)]
    }
    index = 0; u = 0; last = 0; deadline = 0; done = onDone
    raf = requestAnimationFrame(frame)
  }

  return { travel, stop }
}
