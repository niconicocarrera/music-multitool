import { createChange, createResize, definePrimitive, live, type ResizeBox, type ResizeDraft } from '@ui-sdk/core'
import { createParts } from '@ui-sdk/react/primitive'
import { MIN, type Area } from './layout'

type DeskOptions = {
  boxes: Record<string, ResizeBox>
  onBoxesChange?: (boxes: Record<string, ResizeBox>) => void
  area: Area
  names: Record<string, string>
}
type DeskState = { boxes: Record<string, ResizeBox>; draft: ResizeDraft | null }

// ui-sdk owns dragging, resizing, limits, Escape and what screen readers hear.
// React owns which windows are open and which is in front.
const desk = definePrimitive({
  name: 'desk',
  options: { boxes: 'value', onBoxesChange: 'callback', area: 'value', names: 'value' },
  controlled: ['boxes'],
  live: ['draft'],
  state: (options: DeskOptions): DeskState => ({ boxes: options.boxes, draft: null }),
  sync: (options) => ({ boxes: options.boxes }),
  api: (context) => {
    const change = createChange(context)
    return {
      resize: createResize(context, {
        boxes: (state) => state.boxes,
        draft: 'draft',
        set: (value, details) => change('boxes', value, details),
        min: () => MIN,
        bounds: () => {
          const { width, height } = context.options().area
          return { left: 0, top: 0, right: width, bottom: height }
        },
        largeStep: () => 40,
        step: () => 8,
        label: (key) => context.options().names[key],
      }),
    }
  },
  slots: (slot) => ({
    root: slot({}),
    window: slot<{ value: string }>({
      props: { value: 'string' },
      attrs: (state, { key, api }) => ({ style: api.resize.boxStyle(state, key) }),
      live: live((state, { key, api }) => ({
        style: api.resize.style(state, key),
        'data-dragging': api.resize.dragging(state, key) ? '' : undefined,
      })),
    }),
    bar: slot<{ value: string }>({
      props: { value: 'string' },
      on: {
        pointerdown: (event, { el, api, props }) => {
          if ((event.target as Element).closest('[data-close]')) return
          api.resize.pointerdown(event, props.value, 'move', el!)
        },
      },
    }),
    mover: slot<{ value: string }>({
      props: { value: 'string' },
      attrs: () => ({ type: 'button' }),
      on: { keydown: (event, { api, props }) => { api.resize.keydown(event, props.value, 'move') } },
    }),
    corner: slot<{ value: string }>({
      props: { value: 'string' },
      attrs: (_state, { api }) => ({ type: 'button', ...api.resize.handleAttrs('se') }),
      on: {
        pointerdown: (event, { el, api, props }) => api.resize.pointerdown(event, props.value, 'se', el!),
        keydown: (event, { api, props }) => { api.resize.keydown(event, props.value, 'se') },
      },
    }),
  }),
})

export const {
  Root: Desk,
  Window: DeskWindow,
  Bar: DeskBar,
  Mover: DeskMover,
  Corner: DeskCorner,
} = createParts(desk, { root: 'div', window: 'section', bar: 'div', mover: 'button', corner: 'button' })
