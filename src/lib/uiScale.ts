/* The app is drawn for a 1920x1080 screen. Bigger screens get the same layout,
   magnified with CSS `zoom` on <html>; at 1080p and below nothing changes.

   Under zoom, mouse positions and getBoundingClientRect() are in window px while
   `style`, offsetWidth and offsetHeight are in layout px. Anything that mixes
   the two goes through local() / localRect() / viewport(). */

/** Screen size, not window size, so the browser's own zoom still works on top.
 *  The window only caps it: a half-width window must not be magnified into a
 *  layout narrower than the widest breakpoint (1550px). */
export function fitScale(screenW: number, screenH: number, windowW: number): number {
  return Math.max(1, Math.min(screenW / 1920, screenH / 1080, windowW / 1600))
}

export const uiScale = (): number => Number(globalThis.document?.documentElement.style.zoom) || 1

export const local = (windowPx: number): number => windowPx / uiScale()

export function localRect(el: Element): DOMRect {
  const r = el.getBoundingClientRect(), s = uiScale()
  return new DOMRect(r.x / s, r.y / s, r.width / s, r.height / s)
}

export const viewport = () => ({ w: local(window.innerWidth), h: local(window.innerHeight) })

export function watchUiScale(): void {
  const apply = () => {
    const s = fitScale(window.screen.width, window.screen.height, window.innerWidth)
    const root = document.documentElement.style
    root.zoom = String(s)
    root.setProperty('--ui-scale', String(s)) // CSS vh / vw ignore zoom; divide by this
  }
  apply()
  window.addEventListener('resize', apply)
}
