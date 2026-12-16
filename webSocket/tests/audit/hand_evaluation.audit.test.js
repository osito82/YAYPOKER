import { describe, it, expect } from 'vitest'
const PokerCore = require('../../pokerCore')
const { WinnerCore } = require('../../winnerCore')
const R = require('./referenceEvaluator')

// AUDIT (P0-2): reproduces hand-ranking defects with real cards (no mocks),
// comparing the engine against an independent reference evaluator.
// These tests assert correct poker; a failure here is a confirmed bug.

const ENGINE_RANK = {
  royalFlush: 1, straightFlush: 2, fourOfaKind: 3, fullHouse: 4, flush: 5,
  straight: 6, threeOfAKind: 7, twoPairs: 8, pairs: 9, highCard: 10,
}
const REF_TO_ENGINE = ['highCard', 'pairs', 'twoPairs', 'threeOfAKind', 'straight',
  'flush', 'fullHouse', 'fourOfaKind', 'straightFlush']

// Same pipeline as the showdown (match/actions.js -> potDistributor).
function engineWinners(board, players) {
  const evals = players.map((p) => ({
    ...PokerCore.betterHand(board, p.hole),
    playerId: p.id,
  }))
  return WinnerCore.Winner(evals).map((w) => w.playerId).sort()
}

function engineCategory(board, hole) {
  const h = PokerCore.betterHand(board, hole)
  return h.pokerHand === 'royalFlush' ? 'straightFlush' : h.pokerHand
}

describe('AUDIT oracle self-check', () => {
  it('reference evaluator reproduces the 2,598,960 five-card category counts', () => {
    const counts = new Array(9).fill(0)
    const deck = R.fullDeck()
    const n = deck.length
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++)
        for (let c = b + 1; c < n; c++)
          for (let d = c + 1; d < n; d++)
            for (let e = d + 1; e < n; e++)
              counts[R.bestScore([deck[a], deck[b], deck[c], deck[d], deck[e]])[0]]++
    expect(counts).toEqual([1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40])
  }, 120000)
})

describe('AUDIT P0-2: straights, including the wheel (A-2-3-4-5)', () => {
  const STRAIGHTS = ['A2345', '23456', '34567', '45678', '56789', '6789T', '789TJ', '89TJQ', '9TJQK', 'TJQKA']

  for (const s of STRAIGHTS) {
    it(`detects the straight ${s} (mixed suits, 5 cards)`, () => {
      const cards = s.split('').map((r, i) => r + 'shdcs'[i])
      expect(engineCategory(cards.slice(0, 3), cards.slice(3))).toBe('straight')
    })
    it(`detects the straight flush ${s}`, () => {
      const cards = s.split('').map((r) => r + 'h')
      expect(engineCategory(cards.slice(0, 3), cards.slice(3))).toBe('straightFlush')
    })
  }

  it('wheel on a 7-card board beats a pair of kings', () => {
    const board = ['As', '2d', '3c', 'Kh', '9s']
    const winners = engineWinners(board, [
      { id: 'wheel', hole: ['4h', '5c'] },
      { id: 'kings', hole: ['Kd', 'Qc'] },
    ])
    expect(winners).toEqual(['wheel'])
  })

  it('steel wheel (A-5 straight flush) beats a plain ace-high flush', () => {
    const board = ['As', '2s', '3s', 'Kh', '9d']
    const winners = engineWinners(board, [
      { id: 'steel', hole: ['4s', '5s'] },
      { id: 'flush', hole: ['Ks', 'Qs'] },
    ])
    expect(winners).toEqual(['steel'])
  })

  it('6-high straight beats the wheel', () => {
    const board = ['As', '2d', '3c', '4h', '9s']
    const winners = engineWinners(board, [
      { id: 'wheel', hole: ['5c', 'Kd'] },
      { id: 'six', hole: ['5d', '6h'] },
    ])
    expect(winners).toEqual(['six'])
  })
})

describe('AUDIT: best-five selection and kickers', () => {
  const cases = [
    {
      name: 'pair: kicker decides (AK vs AQ on A-7-4-3-2... no straight)',
      board: ['Ad', '7c', '4h', '9s', '2c'],
      players: [{ id: 'AK', hole: ['Ac', 'Kh'] }, { id: 'AQ', hole: ['Ah', 'Qd'] }],
    },
    {
      name: 'two pair: higher top pair wins over higher card sum',
      board: ['Kd', 'Kc', '4h', '4s', '2c'],
      players: [{ id: 'AA', hole: ['Ac', 'Ah'] }, { id: 'QQ', hole: ['Qd', 'Qh'] }],
    },
    {
      name: 'two pair: picks the best two of three pairs',
      board: ['9d', '9c', '5h', '5s', 'Kc'],
      players: [{ id: 'KK3', hole: ['Kd', '3h'] }, { id: 'Q5', hole: ['Qs', '2d'] }],
    },
    {
      name: 'flush: highest card of the flush, not the board sum',
      board: ['2h', '5h', '9h', 'Kc', '3d'],
      players: [{ id: 'Ah', hole: ['Ah', '4h'] }, { id: 'KQh', hole: ['Kh', 'Qh'] }],
    },
    {
      name: 'full house: trips decide before pair',
      board: ['8d', '8c', '3h', '3s', 'Kc'],
      players: [{ id: '888', hole: ['8h', '2d'] }, { id: '333', hole: ['3d', 'Ad'] }],
    },
    {
      name: 'split: board plays for both',
      board: ['As', 'Kd', 'Qc', 'Jh', 'Ts'],
      players: [{ id: 'p1', hole: ['2c', '3d'] }, { id: 'p2', hole: ['4c', '5d'] }],
    },
    {
      name: 'high card: fifth kicker decides',
      board: ['Ad', 'Jc', '8h', '6s', '3c'],
      players: [{ id: '9', hole: ['9d', '2h'] }, { id: '7', hole: ['7d', '2s'] }],
    },
  ]
  for (const c of cases) {
    it(c.name, () => {
      expect(engineWinners(c.board, c.players)).toEqual(R.referenceWinners(c.board, c.players))
    })
  }
})

// Randomized differential test: a fixed seed keeps it reproducible.
describe('AUDIT: randomized showdowns vs reference (seeded)', () => {
  const runDeals = (seed, deals, nPlayers) => {
    const rand = R.mulberry32(seed)
    const deck = R.fullDeck()
    const stats = { deals, categoryMismatch: 0, winnerMismatch: 0, byCategory: {}, examples: [] }
    for (let i = 0; i < deals; i++) {
      const d = R.shuffled(deck, rand)
      const board = d.slice(0, 5)
      const players = Array.from({ length: nPlayers }, (_, k) => ({
        id: 'P' + k, hole: d.slice(5 + 2 * k, 7 + 2 * k),
      }))
      for (const p of players) {
        const ref = REF_TO_ENGINE[R.bestScore(board.concat(p.hole))[0]]
        if (engineCategory(board, p.hole) !== ref) {
          stats.categoryMismatch++
          stats.byCategory[ref] = (stats.byCategory[ref] || 0) + 1
        }
      }
      const want = R.referenceWinners(board, players)
      let got
      try { got = engineWinners(board, players) } catch (e) { got = ['THROW: ' + e.message] }
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        stats.winnerMismatch++
        if (stats.examples.length < 8) stats.examples.push({ board, players, want, got })
      }
    }
    return stats
  }

  it('heads-up: 8,000 deals pick the same winner(s) as the reference', () => {
    const stats = runDeals(20261216, 8000, 2)
    console.log('[AUDIT heads-up]', JSON.stringify(stats, null, 1))
    expect(stats.winnerMismatch).toBe(0)
  }, 120000)

  it('6-handed: 2,000 deals pick the same winner(s) as the reference', () => {
    const stats = runDeals(42, 2000, 6)
    console.log('[AUDIT 6-max]', JSON.stringify({ ...stats, examples: stats.examples.slice(0, 3) }, null, 1))
    expect(stats.winnerMismatch).toBe(0)
  }, 120000)

  it('every hand category is classified like the reference (8,000 heads-up deals)', () => {
    const stats = runDeals(7, 8000, 2)
    expect(stats.byCategory).toEqual({})
  }, 120000)
})

// Control: rules out the suspected "sum of card values" tie-break bug.
// Deals where nobody holds a wheel must all agree with the reference.
describe('AUDIT control: everything except the wheel agrees (15,000 3-way deals)', () => {
  it('no winner mismatch outside wheel hands', () => {
    const rand = R.mulberry32(99)
    const isWheel = (c) => { const s = R.bestScore(c); return (s[0] === 4 || s[0] === 8) && s[1] === 5 }
    const bad = []
    for (let i = 0; i < 15000; i++) {
      const d = R.shuffled(R.fullDeck(), rand)
      const board = d.slice(0, 5)
      const players = [0, 1, 2].map((k) => ({ id: 'P' + k, hole: d.slice(5 + 2 * k, 7 + 2 * k) }))
      if (players.some((p) => isWheel(board.concat(p.hole)))) continue
      const want = R.referenceWinners(board, players)
      const got = engineWinners(board, players)
      if (JSON.stringify(got) !== JSON.stringify(want) && bad.length < 5) bad.push({ board, players, want, got })
    }
    expect(bad).toEqual([])
  }, 180000)
})

void ENGINE_RANK
