import { describe, it, expect, vi } from 'vitest'
const MatchActions = require('../match/actions')
const Dealer = require('../dealer')
const Player = require('../player')
const Socket = require('../sockets')

// GAM-004 (review finding): a player who joined a public table mid-hand holds
// no cards. They must get no evaluated hand, no handUpdate and no showDown
// entry with hand fields (otherwise the board alone is shown as "their" hand).
const BOARD = ['7h', '7d', 'Kc', '2s', '9h']

const table = () => {
  const alice = new Player('g', 'Alice', '1', 1000, ['Ah', 'Qc'], 'a', 1)
  const late = new Player('g', 'Late', '2', 1000, [], 'l', 2)
  late.isStarted = false // seated mid-hand, not dealt in
  const players = [alice, late]
  const dealer = new Dealer('g', players, [], 't', 0, [...BOARD])
  dealer.log = { Template: () => ({ R: () => {} }) }
  return { alice, late, players, dealer }
}

describe('players not dealt into the hand', () => {
  it('checkPrizes evaluates and notifies only players holding cards', () => {
    const { alice, late, players, dealer } = table()
    const sent = []
    const spy = vi.spyOn(Socket, 'sendToPlayer').mockImplementation((t, p, msg) => sent.push(p.name))
    const actions = new MatchActions({
      match: { players, torneoId: 't' },
      emitter: { emit: () => {} },
      log: { Template: () => ({ R: () => {} }) },
      communicator: { msgBuilder: () => {}, getMsg: () => ({}) },
      dealer,
      stepChecker: { grantStep: () => {}, checkStep: () => true },
    })
    actions.checkPrizes()
    spy.mockRestore()

    expect(alice.getOwnHand()).not.toBe(null)
    expect(late.getOwnHand()).toBe(null)
    expect(sent).toEqual(['Alice'])
  })

  it('the payout evaluates only dealt-in hands, from the final board', () => {
    const { alice, late, players, dealer } = table()
    alice.setCurrentPrize({ pokerHand: 'royalFlush', prizeRank: 1, cards: [] }) // stale, must be ignored
    late.setCurrentPrize({ pokerHand: 'royalFlush', prizeRank: 1, cards: [] })
    const actions = new MatchActions({
      match: { players, torneoId: 't' },
      emitter: { emit: () => {} },
      log: { Template: () => ({ R: () => {} }) },
      communicator: { msgBuilder: () => {}, getMsg: () => ({}) },
      dealer,
      stepChecker: { grantStep: () => {}, checkStep: () => true },
    })
    const evals = actions.showdownEvaluations()
    expect(evals.map((e) => e.name)).toEqual(['Alice'])
    expect(evals[0].pokerHand).toBe('pairs') // 7-7 on the board, A-Q kickers
    expect(evals[0].playerCards).toEqual(['Ah', 'Qc'])
  })

  it('setFinalHands gives no hand fields to a player without cards', () => {
    const { late, players, dealer } = table()
    late.setCurrentPrize({ pokerHand: 'pairs', prizeRank: 9, show: ['7h', '7d'], cards: BOARD })
    dealer.setFinalHands()
    const entry = dealer.getFinalHands().find((h) => h.name === 'Late')
    expect(entry.pokerHand).toBeUndefined()
    expect(entry.show).toBeUndefined()
    expect(players).toHaveLength(2)
  })
})
