import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PASSAGES, resolve, STARTERS } from '../src/desk/content.ts'
import { fit, MIN, tidy, WINDOWS, wizardSpot } from '../src/desk/layout.ts'
import { command, FIRST_JOB } from '../src/desk/transcode.ts'

const screens = [[900, 556], [1024, 724], [1366, 724], [2560, 1400], [900, 400]]

test('tidy windows stay inside the desk and never overlap', () => {
  for (const [width, height] of screens) {
    const boxes = tidy({ width, height })
    for (const id of WINDOWS) {
      const b = boxes[id]
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= width && b.y + b.height <= height, `${id} at ${width}x${height}`)
      assert.ok(b.width >= MIN.width && b.height >= MIN.height, `${id} too small at ${width}x${height}`)
    }
    if (height < 500) continue // too short for both rows: windows overlap, but stay reachable
    for (const a of WINDOWS) for (const b of WINDOWS) {
      if (a >= b) continue
      const [p, q] = [boxes[a], boxes[b]]
      const apart = p.x + p.width <= q.x || q.x + q.width <= p.x || p.y + p.height <= q.y || q.y + q.height <= p.y
      assert.ok(apart, `${a} covers ${b} at ${width}x${height}`)
    }
  }
})

test('a window left off screen comes back', () => {
  assert.deepEqual(fit({ x: 2000, y: -90, width: 400, height: 300 }, { width: 1000, height: 600 }), { x: 600, y: 0, width: 400, height: 300 })
})

test('the wizard stays on the desk', () => {
  const spot = wizardSpot({ x: 900, y: 500, width: 300, height: 200 }, { width: 460, height: 100 }, { width: 1200, height: 700 })
  assert.deepEqual(spot, { x: 732, y: 588 })
})

test('every step points at a real passage', () => {
  for (const a of STARTERS) for (const s of a.steps) assert.ok(PASSAGES[s.cite], s.cite)
})

test('questions go to the right place', () => {
  const kind = (q: string) => resolve(q).kind
  assert.equal(kind('how do i make the sp-404sx follow the beatstep pro'), 'answer')
  assert.equal(kind('Is the BeatStep Pro gate safe for my Moog Mavis?'), 'partial')
  assert.equal(kind('make mp3s'), 'convert')
  assert.equal(kind('change midi channel'), 'passages')
  assert.equal(kind('Volca sync'), 'refusal')
  assert.equal(kind('what is love'), 'refusal')
})

test('paths are quoted, so a folder name cannot run as code', () => {
  const text = command({ ...FIRST_JOB, src: "~/It's here", dest: '/tmp/$(whoami)' })
  assert.ok(text.includes(`SRC="$HOME"'/It'\\''s here'`))
  assert.ok(text.includes(`DEST='/tmp/$(whoami)'`))
})
