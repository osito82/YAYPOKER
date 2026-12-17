import { describe, it, expect } from 'vitest'
const { nextHandOrder } = require('../seating')

// GAM-006: the engine's seat order is checked against an independent model of
// the Poker TDA dead-button rule on a fixed ring of physical seats.

// Oracle: BB moves to the next live seat after the previous BB; SB = previous BB
// if alive, else dead; heads-up the non-BB player is SB and button.
function tdaBlinds(seating, bustsByHand) {
  const live = new Set(seating)
  const n = seating.length
  const nextLive = (i) => {
    for (let k = 1; k <= n; k++) {
      const p = seating[(i + k) % n]
      if (live.has(p)) return p
    }
  }
  let sb = seating[0]
  let bb = seating[1]
  const out = []
  for (let h = 0; live.size >= 2; h++) {
    if (live.size === 2) out.push({ SB: [...live].find((p) => p !== bb), BB: bb })
    else out.push({ SB: live.has(sb) ? sb : null, BB: bb })
    for (const p of bustsByHand[h] || []) live.delete(p)
    if (live.size < 2 || h >= bustsByHand.length) break
    const newBB = nextLive(seating.indexOf(bb))
    sb = bb
    bb = newBB
  }
  return out
}

// The engine: blinds read from the order exactly as postBlinds does
function engineBlinds(seating, bustsByHand) {
  let order = [...seating]
  let dead = false
  const out = []
  const busted = new Set()
  for (let h = 0; order.length >= 2; h++) {
    out.push(dead ? { SB: null, BB: order[0] } : { SB: order[0], BB: order[1] })
    for (const p of bustsByHand[h] || []) busted.add(p)
    if (h >= bustsByHand.length) break
    ;({ order, deadSmallBlind: dead } = nextHandOrder(order, (p) => !busted.has(p), dead))
  }
  return out
}

describe('GAM-006 nextHandOrder (dead button)', () => {
  it('no bust: everyone moves one seat', () => {
    expect(nextHandOrder(['A', 'B', 'C', 'D'], () => true)).toEqual({
      order: ['B', 'C', 'D', 'A'],
      deadSmallBlind: false,
    })
  })

  it('replays 5F6BC-79ADE: ori (big blind) busts in h4 → dead small blind, shai big blind', () => {
    const seats = ['Lococo', 'ori', 'shai', 'Patriarca', 'pito']
    const blinds = engineBlinds(seats, [[], [], [], ['Lococo'], ['ori'], []])
    expect(blinds).toEqual([
      { SB: 'Lococo', BB: 'ori' },
      { SB: 'ori', BB: 'shai' },
      { SB: 'shai', BB: 'Patriarca' },
      { SB: 'Patriarca', BB: 'pito' },
      { SB: 'pito', BB: 'ori' },
      { SB: null, BB: 'shai' }, // production posted SB shai / BB Patriarca
      { SB: 'shai', BB: 'Patriarca' },
    ])
  })

  it('heads-up keeps alternating and nobody posts the big blind twice in a row', () => {
    const blinds = engineBlinds(['A', 'B', 'C'], [['B'], [], [], []])
    expect(blinds).toEqual([
      { SB: 'A', BB: 'B' },
      { SB: 'A', BB: 'C' },
      { SB: 'C', BB: 'A' },
      { SB: 'A', BB: 'C' },
      { SB: 'C', BB: 'A' },
    ])
  })

  it('matches the TDA model in 20,000 random tournaments (2–10 players, 1–3 busts at once)', () => {
    let seed = 42
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
    for (let t = 0; t < 20000; t++) {
      const seats = 'ABCDEFGHIJ'.split('').slice(0, 2 + Math.floor(rnd() * 9))
      const busts = []
      let alive = [...seats]
      while (alive.length > 2) {
        const k = rnd() < 0.25 ? 1 + Math.floor(rnd() * Math.min(3, alive.length - 2)) : 0
        const out = [...alive].sort(() => rnd() - 0.5).slice(0, k)
        busts.push(out)
        alive = alive.filter((p) => !out.includes(p))
      }
      busts.push([], [])
      expect(engineBlinds(seats, busts)).toEqual(tdaBlinds(seats, busts))
    }
  })
})
