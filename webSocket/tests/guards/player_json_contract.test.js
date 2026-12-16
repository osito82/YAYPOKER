import { describe, it, expect } from 'vitest'
const Player = require('../../player')
const Communicator = require('../../communicator')

// GUARD (AGENTS.md Rule 8): the public view of a player is a fixed contract.
// Adding a field to Player.toJson must be a conscious decision: update the
// list below only after checking the new field can never carry cards.
const PUBLIC_PLAYER_FIELDS = [
  'chips', 'connected', 'currentBet', 'currentPrize', 'folded', 'handContribution',
  'id', 'isAllIn', 'isBot', 'isSittingOut', 'isStarted', 'lastAction', 'name', 'playerNumber',
].sort()

const CARD = /^[2-9TJQKA][shdc]$/
const cardStrings = (node, path = '', out = []) => {
  if (typeof node === 'string' && CARD.test(node)) out.push(path)
  else if (node && typeof node === 'object')
    for (const [k, v] of Object.entries(node)) cardStrings(v, `${path}.${k}`, out)
  return out
}

const BOARDS = [
  ['Kd', '7c', '2h'], ['Kd', '7c', '2h', '9s'], ['Kd', '7c', '2h', '9s', '3d'],
  ['2h', '5h', '9h'], ['Ah', 'Ad', 'As', '2c', '2d'],
]
const HOLES = [['Ah', 'Ac'], ['Qh', 'Jh'], ['2s', '3s'], ['Kh', 'Kc'], ['7d', '8d']]

describe('GUARD: Player.toJson public contract', () => {
  it('exposes exactly the reviewed fields (secretCode, sessionToken, cards never)', () => {
    const p = new Player('g', 'Alice', '1234', 1000, ['Ah', 'Ac'], 'id-a', 1)
    p.sessionToken = 'tok'
    expect(Object.keys(p.toJson()).sort()).toEqual(PUBLIC_PLAYER_FIELDS)
  })

  for (const board of BOARDS)
    for (const hole of HOLES) {
      if (hole.some((c) => board.includes(c))) continue
      it(`contains no card at all after evaluating ${hole} on ${board}`, () => {
        const p = new Player('g', 'Alice', '1234', 1000, [...hole], 'id-a', 1)
        p.setCurrentPrize(p.checkPrize(board))
        expect(cardStrings(p.toJson())).toEqual([])
      })
    }
})

describe('GUARD: censoredPlayersInfo before the showdown', () => {
  it('no player entry carries a card while the hand is still being played', () => {
    const players = HOLES.slice(0, 3).map((h, i) => {
      const p = new Player('g', 'P' + i, String(1000 + i), 1000, [...h], 'id' + i, i + 1)
      p.setCurrentPrize(p.checkPrize(['9c', '6c', '4d']))
      return p
    })
    const c = new Communicator()
    c.players = players
    c.stepChecker = { checkStep: () => false }
    c.match = { isRunout: false, handEndedByFold: false }
    expect(cardStrings(c.censoredPlayersInfo(players))).toEqual([])
  })
})
