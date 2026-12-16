import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ActionBar from '../../components/ActionBar.vue'

// AUDIT (P0-3 All-In, P0-4 Sit In) — GAM-004 AC-08/AC-09: run against the four responsive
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
    get templateSuffix() {
      return 'Template' + state.screenSize.charAt(0).toUpperCase() + state.screenSize.slice(1)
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

// P0-4 was not reproduced: these pass today and stay as guards. A 0-chip
// seat cannot be sitting out (busted players are removed in restartMatch).
describe('GUARD P0-4: a sitting-out player can sit back in', () => {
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
  }
})

describe('AUDIT P0-3: All-In is a real action', () => {
  for (const size of SIZES) {
    it(`[${size}] All-In asks for confirmation, then sends the allin action`, async () => {
      const w = await mountBar(size, {})
      const btn = w.find(`#hud-allin-button-${suffix(size)}`)
      await btn.trigger('click')
      expect(w.emitted('action'), 'first press must only arm').toBeUndefined()
      expect(btn.text()).toBe('game.confirm_all_in')
      await btn.trigger('click')
      const actions = (w.emitted('action') || []).map((a) => a[0])
      expect(actions, 'All-In emitted no action').toEqual(['allin'])
    })

    it(`[${size}] Esc disarms the All-In confirmation`, async () => {
      const w = await mountBar(size, {})
      const btn = w.find(`#hud-allin-button-${suffix(size)}`)
      await btn.trigger('click')
      await btn.trigger('keydown', { key: 'Escape' })
      expect(btn.text()).toBe('game.all_in')
      await btn.trigger('click')
      expect(w.emitted('action')).toBeUndefined()
    })

    it(`[${size}] All-In is disabled when only call/fold is allowed and the stack covers the call`, async () => {
      state.highestBet = 500
      const w = await mountBar(size, { options: ['fold', 'call'], maxBet: 1000, balance: 1000 })
      expect(w.find(`#hud-allin-button-${suffix(size)}`).element.disabled).toBe(true)
    })

    it(`[${size}] All-In is enabled as a call for less when the stack does not cover the call`, async () => {
      state.highestBet = 500
      const w = await mountBar(size, { options: ['fold', 'call'], maxBet: 300, balance: 300 })
      expect(w.find(`#hud-allin-button-${suffix(size)}`).element.disabled).toBe(false)
    })

    it(`[${size}] short stack (maxBet === minBet) goes all-in through All-In, not Raise`, async () => {
      // Facing a bet of 40 with 100 behind: the legal raise is the whole stack.
      state.highestBet = 40
      const w = await mountBar(size, { betAmount: 100, minBet: 100, maxBet: 100, balance: 100 })
      const raise = w.find(`#hud-raise-bet-button-${suffix(size)}`)
      expect(raise.element.disabled, 'Raise has no range to choose from').toBe(true)
      const allIn = w.find(`#hud-allin-button-${suffix(size)}`)
      expect(allIn.element.disabled).toBe(false)
      await allIn.trigger('click')
      await allIn.trigger('click')
      expect((w.emitted('action') || []).map((a) => a[0])).toEqual(['allin'])
    })

    it(`[${size}] the All-In confirmation expires after 4 s`, async () => {
      vi.useFakeTimers()
      try {
        const w = await mountBar(size, {})
        const btn = w.find(`#hud-allin-button-${suffix(size)}`)
        await btn.trigger('click')
        vi.advanceTimersByTime(3900)
        await w.vm.$nextTick()
        expect(btn.text()).toBe('game.confirm_all_in')
        vi.advanceTimersByTime(200)
        await w.vm.$nextTick()
        expect(btn.text()).toBe('game.all_in')
        await btn.trigger('click')
        expect(w.emitted('action')).toBeUndefined()
      } finally {
        vi.useRealTimers()
      }
    })

    it(`[${size}] leaving the All-In button (blur) disarms it`, async () => {
      const w = await mountBar(size, {})
      const btn = w.find(`#hud-allin-button-${suffix(size)}`)
      await btn.trigger('click')
      await btn.trigger('blur')
      expect(btn.text()).toBe('game.all_in')
      await btn.trigger('click')
      expect(w.emitted('action')).toBeUndefined()
    })

    it(`[${size}] losing the turn disarms All-In`, async () => {
      const w = await mountBar(size, {})
      const btn = w.find(`#hud-allin-button-${suffix(size)}`)
      await btn.trigger('click')
      await w.setProps({ isMyTurn: false })
      await w.setProps({ isMyTurn: true })
      expect(btn.text()).toBe('game.all_in')
    })
  }
})
