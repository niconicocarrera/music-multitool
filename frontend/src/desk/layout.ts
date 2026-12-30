// Where windows sit. Plain numbers in, plain numbers out.

export type Box = { x: number; y: number; width: number; height: number }
export type Area = { width: number; height: number }
export type WindowId = 'ask' | 'page' | 'convert' | 'library'
export type Boxes = Record<WindowId, Box>

export const WINDOWS: WindowId[] = ['ask', 'page', 'convert', 'library']
export const MIN = { width: 260, height: 160 }

const GAP = 20
const WIZARD = 132 // room kept clear at the bottom for the wizard

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)))

/** Keeps a box inside the desk, and shrinks it if the desk is smaller. */
export function fit(box: Box, area: Area): Box {
  const width = clamp(box.width, MIN.width, area.width)
  const height = clamp(box.height, MIN.height, area.height)
  return { width, height, x: clamp(box.x, 0, area.width - width), y: clamp(box.y, 0, area.height - height) }
}

export const fitAll = (boxes: Boxes, area: Area) =>
  Object.fromEntries(WINDOWS.map((id) => [id, fit(boxes[id], area)])) as Boxes

/** The tidy arrangement: Ask down the left, the manual page and library over Transcode on the right. */
export function tidy(area: Area): Boxes {
  const pair = MIN.width * 2 + GAP // the page and library side by side
  const left = Math.round(Math.min(500, area.width * 0.4, area.width - pair - GAP * 3))
  const right = area.width - left - GAP * 3
  const bottom = area.height - WIZARD
  const split = Math.round(bottom * 0.45)
  const page = Math.min(Math.round((right - GAP) * 0.56), right - GAP - MIN.width)
  const x = left + GAP * 2
  return fitAll({
    ask: { x: GAP, y: GAP, width: left, height: bottom - GAP },
    page: { x, y: GAP, width: page, height: split - GAP },
    library: { x: x + page + GAP, y: GAP, width: right - page - GAP, height: split - GAP },
    convert: { x, y: split + GAP, width: right, height: bottom - split - GAP },
  }, area)
}

/**
 * The wizard slides under the window it is helping with, and never leaves the desk. Where that would
 * cover one of the `others`, it stands at the bottom instead, in the strip kept clear for it.
 */
export function wizardSpot(box: Box, wizard: Area, area: Area, others: Box[] = []) {
  const x = clamp(box.x, 8, area.width - wizard.width - 8)
  const bottom = area.height - wizard.height - 12
  const y = clamp(box.y + box.height + 12, 8, bottom)
  const covers = others.some((o) => x < o.x + o.width && o.x < x + wizard.width && y < o.y + o.height && o.y < y + wizard.height)
  return { x, y: covers ? Math.max(8, bottom) : y }
}
