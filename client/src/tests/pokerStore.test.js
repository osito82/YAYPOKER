import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { usePokerStore } from '../store/pokerStore'

describe('Poker Store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('initializes with default state', () => {
    const store = usePokerStore()
    expect(store.connected).toBe(false)
    expect(store.players).toEqual([])
    expect(store.pot).toBe(0)
    expect(store.activePlayerId).toBe(null)
    expect(store.bettingOptions).toEqual([])
  })

  it('updates state from socket messages (bettingCore)', () => {
    const store = usePokerStore()
    const message = JSON.stringify({
      message: {
        action: 'bettingCore-firstBetting',
        pot: 100,
        currentHighestBet: 20,
        data: {
          messageForId: 'player-1',
          action: ['call', 'raise', 'fold'],
        },
      },
    })

    store.setSocketMessage(message)

    expect(store.pot).toBe(100)
    expect(store.currentHighestBet).toBe(20)
    expect(store.activePlayerId).toBe('player-1')
    expect(store.bettingOptions).toEqual(['call', 'raise', 'fold'])
  })

  it('preserves turn when receiving non-action messages (like oddsUpdate)', () => {
    const store = usePokerStore()

    // Set initial turn
    store.setSocketMessage(
      JSON.stringify({
        message: {
          action: 'bettingCore-firstBetting',
          data: {
            messageForId: 'my-id',
            action: ['check', 'bet'],
          },
        },
      }),
    )

    expect(store.activePlayerId).toBe('my-id')

    // Receive oddsUpdate which is NOT in the clearing list
    store.setSocketMessage(
      JSON.stringify({
        message: {
          action: 'oddsUpdate',
          data: {
            odds: { win: 0.5, tie: 0.1 },
          },
        },
      }),
    )

    // Should still be my turn
    expect(store.activePlayerId).toBe('my-id')
    expect(store.bettingOptions).toEqual(['check', 'bet'])
  })

  it('clears turn when receiving public action confirmations without next turn info', () => {
    const store = usePokerStore()

    store.setSocketMessage(
      JSON.stringify({
        message: {
          action: 'bettingCore-firstBetting',
          data: {
            messageForId: 'my-id',
            action: ['check', 'bet'],
          },
        },
      }),
    )

    // Receive a public setBet message (no messageForId)
    store.setSocketMessage(
      JSON.stringify({
        message: {
          action: 'setBet',
          data: { displayMsg: 'Someone bet' },
        },
      }),
    )

    // It SHOULD clear because an action happened and we don't know who is next yet
    expect(store.activePlayerId).toBe(null)
    expect(store.bettingOptions).toEqual([])
  })

  it('updates winner info and clears turn', () => {
    const store = usePokerStore()
    store.activePlayerId = 'player-1'

    const winnerData = {
      winners: [{ name: 'Mimoso', amount: 500 }],
    }

    store.setSocketMessage(
      JSON.stringify({
        message: {
          action: 'winner',
          data: winnerData,
        },
      }),
    )

    expect(store.winnerInfo).toEqual(winnerData)
    expect(store.activePlayerId).toBe(null)
    expect(store.bettingOptions).toEqual([])
  })

  it('handles gameRestarted correctly', () => {
    const store = usePokerStore()
    store.pot = 500
    store.communityCards = ['Ah', 'Kh']
    store.currentHighestBet = 100

    store.setSocketMessage(
      JSON.stringify({
        message: {
          action: 'gameRestarted',
          data: { newGameId: 'new-id' },
        },
      }),
    )

    expect(store.pot).toBe(0)
    expect(store.communityCards).toEqual([])
    expect(store.currentHighestBet).toBe(0)
  })
  it('updates bigBlind and smallBlind when receiving signUp', () => {
    const store = usePokerStore()
    
    // Default values before message
    expect(store.bigBlind).toBe(20)
    expect(store.smallBlind).toBe(10)

    store.setSocketMessage(
      JSON.stringify({
        message: {
          action: 'signUp',
          type: 'private',
          data: { id: 'player-123' },
          bigBlind: 400,
          smallBlind: 200,
        },
      }),
    )

    expect(store.bigBlind).toBe(400)
    expect(store.smallBlind).toBe(200)
  })

  // GAM-004 AC-10: the own hand comes from private data, never from players[]
  it('reads the own hand from handUpdate / myPlayerInfo, not from the player list', () => {
    const store = usePokerStore()
    const send = (message) => store.setSocketMessage(JSON.stringify({ message }))
    send({
      action: 'signUp', type: 'private',
      myPlayerInfo: { playerId: 'me', privateCards: ['Ah', 'Ac'], currentHand: null },
      players: [{ id: 'me', name: 'Me', currentPrize: { pokerHand: 'flush', prizeRank: 5 } }],
    })
    expect(store.getCurrentHand).toBe(null)

    send({ action: 'handUpdate', type: 'private', data: { messageForId: 'me', pokerHand: 'pairs', prizeRank: 9 } })
    expect(store.getCurrentHand).toEqual({ pokerHand: 'pairs', prizeRank: 9 })

    send({
      action: 'bettingCore-turnBetting', type: 'private',
      myPlayerInfo: { playerId: 'me', currentHand: { pokerHand: 'twoPairs', prizeRank: 8 } },
      data: { messageForId: 'me', action: ['check'] },
    })
    expect(store.getCurrentHand).toEqual({ pokerHand: 'twoPairs', prizeRank: 8 })

    send({ action: 'gameRestarted', type: 'public', data: {} })
    expect(store.getCurrentHand).toBe(null)
  })
})
