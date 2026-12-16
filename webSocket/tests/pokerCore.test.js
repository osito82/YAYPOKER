import { describe, it, expect } from 'vitest'
import PokerCore from '../pokerCore'

// Real card values, no mocks (GAM-004 T6): the old version mocked `utils`,
// so it never noticed that A-2-3-4-5 was not a straight. The exhaustive
// comparison against a reference evaluator lives in
// tests/audit/hand_evaluation.audit.test.js.
describe('PokerCore hand detection (real cards)', () => {
  const hand = (cards) => PokerCore.betterHand([], cards)

  it('detects a royal flush', () => {
    const result = hand(['Th', 'Jh', 'Qh', 'Kh', 'Ah'])
    expect(result.pokerHand).toBe('royalFlush')
    expect(result.prizeRank).toBe(1)
  })

  it('detects a straight flush', () => {
    const result = hand(['5h', '6h', '7h', '8h', '9h'])
    expect(result.pokerHand).toBe('straightFlush')
    expect(result.prizeRank).toBe(2)
    expect(result.straightHigh).toBe(9)
  })

  it('detects the steel wheel (A-2-3-4-5 suited) as a 5-high straight flush', () => {
    const result = hand(['Ad', '2d', '3d', '4d', '5d'])
    expect(result.pokerHand).toBe('straightFlush')
    expect(result.straightHigh).toBe(5)
    expect(result.cards).toEqual(['5d', '4d', '3d', '2d', 'Ad'])
  })

  it('detects four of a kind', () => {
    const result = hand(['9h', '9d', '9s', '9c', '2h'])
    expect(result.pokerHand).toBe('fourOfaKind')
    expect(result.show.length).toBe(4)
  })

  it('detects a full house', () => {
    expect(hand(['Th', 'Td', 'Ts', '9c', '9d']).pokerHand).toBe('fullHouse')
  })

  it('detects a flush', () => {
    const result = hand(['2h', '5h', '8h', 'Jh', 'Kh'])
    expect(result.pokerHand).toBe('flush')
    expect(result.prizeRank).toBe(5)
  })

  it('detects a straight', () => {
    const result = hand(['3h', '4d', '5s', '6c', '7h'])
    expect(result.pokerHand).toBe('straight')
    expect(result.prizeRank).toBe(6)
    expect(result.straightHigh).toBe(7)
  })

  it('detects the wheel (A-2-3-4-5) as a 5-high straight', () => {
    const result = hand(['As', '2d', '3c', '4h', '5c'])
    expect(result.pokerHand).toBe('straight')
    expect(result.straightHigh).toBe(5)
  })

  it('does not wrap around the ace (Q-K-A-2-3 is not a straight)', () => {
    expect(hand(['Qs', 'Kd', 'Ac', '2h', '3c']).pokerHand).toBe('highCard')
  })

  it('prefers 2-3-4-5-6 over the wheel when both are in seven cards', () => {
    const result = PokerCore.betterHand(['As', '2d', '3c', '4h', '9s'], ['5c', '6d'])
    expect(result.pokerHand).toBe('straight')
    expect(result.straightHigh).toBe(6)
  })

  it('detects three of a kind', () => {
    const result = hand(['Qh', 'Qd', 'Qs', '2c', '5h'])
    expect(result.pokerHand).toBe('threeOfAKind')
    expect(result.show.length).toBe(3)
  })

  it('detects two pairs', () => {
    const result = hand(['Kh', 'Kd', '5s', '5c', '2h'])
    expect(result.pokerHand).toBe('twoPairs')
    expect(result.show.length).toBe(2)
  })

  it('detects one pair', () => {
    const result = hand(['Ah', 'Ad', '7s', '3c', '2h'])
    expect(result.pokerHand).toBe('pairs')
    expect(result.show.length).toBe(2)
  })

  it('detects high card', () => {
    const result = hand(['2h', '4d', '6s', '8c', 'Kh'])
    expect(result.pokerHand).toBe('highCard')
    expect(result.show).toBe('Kh')
  })

  it('chooses the best hand among all seven-card combinations', () => {
    const result = PokerCore.betterHand(['Th', 'Jh', '2c'], ['Qh', 'Kh', 'Ah', '2d'])
    expect(result.pokerHand).toBe('royalFlush')
    expect(result.prizeRank).toBe(1)
  })
})
