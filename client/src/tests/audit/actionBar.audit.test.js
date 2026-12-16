import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ActionBar from '../../components/ActionBar.vue'

// AUDIT (P0-3 All-In, P0-4 Sit In): run against the four responsive
// templates. These tests assert the intended behaviour; failures = bugs.

const state = vi.hoisted(() => ({ screenSize: 'large', sittingOut: false, highestBet: 0 }))

vi.mock('../../store/pokerStore', () => ({
  usePokerStore: vi.fn(() => ({
    getOdds: { win: 0.5, tie: 0.1 },
    getCurrentHand: { pokerHand: 'Pair', prizeRank: 1 },
    getActivePlayerId: 'me',
    get getPlayers() {
      return [{ id: 'me', name: 'Memo', isSittingOut: state.sittingOut }]
    },
    myInfo: { id: 'me' },
    get getCurrentHighestBet() {
      return state.highestBet
    },
    getAutofoldStartTime: null,
    getAutofoldDuration: 600,
  })),
}))
vi.mock('../../store/responsiveStore', () => ({
  useResponsiveStore: vi.fn(() => ({
    get screenSize() {
      return state.screenSize
    },
  })),
}))
vi.mock('../../components/Card.vue', () => ({ default: { template: '<div>Card</div>' } }))
vi.mock('../../components/CardBack.vue', () => ({ default: { template: '<div>CardBack</div>' } }))
vi.mock('../../components/OddsDisplay.vue', () => ({ default: { template: '<div>OddsDisplay</div>' } }))

const SIZES = ['large', 'medium', 'small', 'xsmall']
const suffix = (s) => 'Template' + s.charAt(0).toUpperCase() + s.slice(1)
const global = { mocks: { $t: (k) => k } }

const base = {
  isMyTurn: true,
  options: ['fold', 'call', 'raise'],
  balance: 1000,
  currentBet: 0,
  betAmount: 40,
  minBet: 40,
  maxBet: 1000,
  playerCards: ['Ah', 'Kh'],
}

// A click cannot reach an element if it or an ancestor has pointer-events:none
// or is disabled.
const isClickable = (el) => {
  if (el.disabled) return false
  for (let n = el; n; n = n.parentElement) {
    if (n.classList?.contains('pointer-events-none')) return false
  }
  return true
}

const mountBar = async (size, props) => {
  state.screenSize = size
  const w = mount(ActionBar, { props: { ...base, ...props }, global })
  await flushPromises()
  return w
}

beforeEach(() => {
  setActivePinia(createPinia())
  state.sittingOut = false
  state.highestBet = 0
})

describe('AUDIT P0-4: a sitting-out player can sit back in', () => {
  for (const size of SIZES) {
    it(`[${size}] Sit In button exists and is clickable`, async () => {
      state.sittingOut = true
      const w = await mountBar(size, { isMyTurn: false })
      const btn = w.find(`#hud-sitout-button-${suffix(size)}`)
      expect(btn.exists(), 'Sit In button not rendered').toBe(true)
      expect(btn.text()).toBe('game.sit_in')
      expect(isClickable(btn.element), 'Sit In is inside a pointer-events-none area').toBe(true)
    })

    it(`[${size}] clicking Sit In emits the sitIn action`, async () => {
      state.sittingOut = true
      const w = await mountBar(size, { isMyTurn: false })
      await w.find(`#hud-sitout-button-${suffix(size)}`).trigger('click')
      expect((w.emitted('action') || []).map((a) => a[0])).toEqual(['sitIn'])
    })

    it(`[${size}] Sit In is still offered with 0 chips between hands (no cards)`, async () => {
      state.sittingOut = true
      const w = await mountBar(size, { isMyTurn: false, balance: 0, playerCards: [] })
      expect(w.find(`#hud-sitout-button-${suffix(size)}`).exists()).toBe(true)
    })
  }
})

describe('AUDIT P0-3: All-In is a real action', () => {
  for (const size of SIZES) {
    it(`[${size}] clicking All-In sends an action (not only moves the slider)`, async () => {
      const w = await mountBar(size, {})
      await w.find(`#hud-allin-button-${suffix(size)}`).trigger('click')
      const actions = (w.emitted('action') || []).map((a) => a[0])
      expect(actions, 'All-In emitted no action').toContain('allin')
    })

    it(`[${size}] short stack (maxBet === minBet) can still go all-in`, async () => {
      // Facing a bet of 40 with 100 behind: the legal raise is the whole stack.
      state.highestBet = 40
      const w = await mountBar(size, { betAmount: 100, minBet: 100, maxBet: 100, balance: 100 })
      await w.find(`#hud-allin-button-${suffix(size)}`).trigger('click')
      await flushPromises()
      const raise = w.find(`#hud-raise-bet-button-${suffix(size)}`)
      if (raise.exists() && isClickable(raise.element)) await raise.trigger('click')
      const actions = (w.emitted('action') || []).map((a) => a[0])
      const committed = actions.some((a) => ['allin', 'raise', 'bet'].includes(a))
      expect(committed, `no way to commit the stack; actions=${JSON.stringify(actions)}`).toBe(true)
    })
  }
})
