import { describe, it, expect, beforeAll, afterAll } from 'vitest'
const { server } = require('../../app')
const Torneo = require('../../torneo')
const Player = require('../../player')
import { createClientFactory, listen, sleep } from '../helpers/tableClient'

// AUDIT (P0-1): hole cards must never reach another client before a real
// showdown/runout (AGENTS.md Rule 8, GAM-003). These tests assert that rule.

// Unit level -------------------------------------------------------------
describe('AUDIT P0-1 (unit): Player.toJson never carries hole cards', () => {
  const boards = [
    { name: 'pair made with a hole card', board: ['Kd', '7c', '2h'], hole: ['Ah', 'Ac'] },
    { name: 'flush on the turn', board: ['2h', '5h', '9h', 'Kc'], hole: ['Ah', '4h'] },
    { name: 'high card only', board: ['Kd', '7c', '2h', '9s', '3d'], hole: ['Ah', 'Jc'] },
    { name: 'board plays (hole cards not in best five)', board: ['As', 'Kd', 'Qc', 'Jh', 'Ts'], hole: ['2c', '3d'] },
  ]
  for (const b of boards) {
    it(`after checkPrize on the ${b.name}`, () => {
      const p = new Player('g', 'Alice', '1111', 1000, [...b.hole], 'id-a', 1)
      p.setCurrentPrize(p.checkPrize(b.board))
      const json = JSON.stringify(p.toJson())
      for (const card of b.hole) expect(json).not.toContain(`"${card}"`)
    })
  }
})

// Integration level ------------------------------------------------------
describe('AUDIT P0-1 (integration): what an opponent receives over the wire', () => {
  let instance
  const clients = []
  let createClient

  beforeAll(async () => {
    instance = await listen(server)
    createClient = createClientFactory(() => instance.address().port, clients)
  })
  afterAll(() => {
    clients.forEach((c) => c.readyState === 1 && c.close())
    return new Promise((resolve) => instance.close(resolve))
  })

  const seat = async (gameCode, names, base) => {
    const seated = []
    for (const [i, name] of names.entries()) {
      const c = createClient(name, String(base + i), gameCode)
      await c.opened
      c.send({ action: 'signUp', totalChips: 1000 })
      await c.waitFor((r) => r.message?.action === 'signUp' && r.message.type === 'private', 'signUp')
      seated.push(c)
    }
    return seated
  }

  // Returns [{ index, action, path }] for every message that contains one of `cards`.
  const leaks = (client, cards, from = 0, to = client.responses.length) => {
    const found = []
    client.responses.slice(from, to).forEach((r, i) => {
      const walk = (node, path) => {
        if (typeof node === 'string') {
          if (cards.includes(node)) found.push({ index: from + i, action: r.message?.action, path, card: node })
        } else if (node && typeof node === 'object') {
          for (const [k, v] of Object.entries(node)) walk(v, `${path}.${k}`)
        }
      }
      walk(r, '')
    })
    return found
  }

  const firstIndex = (client, pred) => {
    const i = client.responses.findIndex(pred)
    return i === -1 ? client.responses.length : i
  }

  it('check-down: no opponent hole card reaches a player before the showdown', async () => {
    const gameCode = 'AUDLEAK_' + Math.random().toString(36).slice(2, 7)
    const [alice, bob] = await seat(gameCode, ['Alice', 'Bob'], 7100)
    alice.send({ action: 'startGame' })
    alice.autoAct = 'checkcall'
    bob.autoAct = 'checkcall'
    await alice.waitAction('showDown', { timeout: 20000 })
    await bob.waitAction('showDown', { timeout: 5000 })

    const match = Torneo.getMatch(gameCode)
    const holes = Object.fromEntries(match.players.map((p) => [p.name, [...p.cards]]))
    const isReveal = (r) => ['showDown', 'winner'].includes(r.message?.action) || r.message?.data?.isRunout
    const bobView = leaks(bob, holes.Alice, 0, firstIndex(bob, isReveal))
    const aliceView = leaks(alice, holes.Bob, 0, firstIndex(alice, isReveal))
    console.log('[AUDIT leak check-down] Bob saw Alice cards in:', JSON.stringify(bobView.slice(0, 5)))
    console.log('[AUDIT leak check-down] Alice saw Bob cards in:', JSON.stringify(aliceView.slice(0, 5)))
    expect(bobView).toEqual([])
    expect(aliceView).toEqual([])
  }, 30000)

  it('fold on the flop: the winner\'s cards are never revealed, in this hand or the next', async () => {
    const gameCode = 'AUDFOLD_' + Math.random().toString(36).slice(2, 7)
    const [alice, bob] = await seat(gameCode, ['Alice', 'Bob'], 7200)
    alice.send({ action: 'startGame' })
    const match = Torneo.getMatch(gameCode)

    // Pre-flop: whoever is asked first calls, the other checks
    const first = await Promise.race([
      alice.waitMyTurn({ timeout: 8000 }).then(() => alice),
      bob.waitMyTurn({ timeout: 8000 }).then(() => bob),
    ])
    const second = first === alice ? bob : alice
    first.send({ action: 'setCall' })
    const m2 = second.mark()
    await second.waitMyTurn({ since: m2, timeout: 8000 })
    second.send({ action: 'setCheck' })

    // Flop: the first player to act bets, the other folds
    await alice.waitFor((r) => r.message?.action === 'dealerHand-flop', 'flop', { timeout: 8000 })
    const holes = Object.fromEntries(match.players.map((p) => [p.name, [...p.cards]]))
    const ma = alice.mark()
    const mb = bob.mark()
    const bettor = await Promise.race([
      alice.waitMyTurn({ since: ma, timeout: 8000 }).then(() => alice),
      bob.waitMyTurn({ since: mb, timeout: 8000 }).then(() => bob),
    ])
    const folder = bettor === alice ? bob : alice
    const mf = folder.mark()
    bettor.send({ action: 'setBet', chipsToBet: 40 })
    await folder.waitMyTurn({ since: mf, timeout: 8000 })
    folder.send({ action: 'fold' })
    await folder.waitAction('winner', { since: mf, timeout: 8000 })

    // Let the next hand start so its first broadcasts are captured too
    await folder.waitAction('gameRestarted', { since: mf, timeout: 10000 }).catch(() => {})
    await sleep(800)

    // In the next hand the deck is reshuffled: the folder may be dealt one of
    // those cards as their own, so after gameRestarted only the public
    // player list counts (where a stale prize would leak).
    const restart = firstIndex(folder, (r) => r.message?.action === 'gameRestarted')
    const seen = [
      ...leaks(folder, holes[bettor.name], 0, restart),
      ...leaks(folder, holes[bettor.name], restart).filter((l) => l.path.startsWith('.message.players')),
    ]
    console.log(`[AUDIT leak fold] ${folder.name} saw ${bettor.name}'s cards in:`, JSON.stringify(seen.slice(0, 5)))
    expect(seen).toEqual([])
  }, 40000)

  it('a new hand starts with no evaluated prize from the previous hand', async () => {
    const gameCode = 'AUDSTALE_' + Math.random().toString(36).slice(2, 7)
    const [alice, bob] = await seat(gameCode, ['Alice', 'Bob'], 7300)
    alice.send({ action: 'startGame' })
    alice.autoAct = 'checkcall'
    bob.autoAct = 'checkcall'
    await alice.waitAction('showDown', { timeout: 20000 })
    const m = alice.mark()
    alice.autoAct = null
    bob.autoAct = null
    await alice.waitAction('gameRestarted', { since: m, timeout: 15000 })
    // first private turn of the new hand = pre-flop, no board yet
    await Promise.race([alice.waitMyTurn({ since: m, timeout: 8000 }), bob.waitMyTurn({ since: m, timeout: 8000 })])

    const match = Torneo.getMatch(gameCode)
    expect(match.dealer.getDealerCards()).toHaveLength(0)
    for (const p of match.players) {
      const prize = p.getCurrentPrize()
      expect(prize?.cards ?? [], `${p.name} still holds last hand's prize`).toEqual([])
      expect(prize?.prizeRank, `${p.name} still holds last hand's rank`).toBeUndefined()
    }
  }, 40000)
  it('AC-04: a player who folded after the flop is not revealed in showDown', async () => {
    const gameCode = 'AUDFLDSD_' + Math.random().toString(36).slice(2, 7)
    const table = await seat(gameCode, ['Alice', 'Bob', 'Carl'], 7400)
    const match = Torneo.getMatch(gameCode)
    table.forEach((c) => (c.autoAct = 'checkcall'))
    table[0].send({ action: 'startGame' })

    // Once the flop is out, the next player asked to act folds instead
    await table[0].waitFor((r) => r.message?.action === 'dealerHand-flop', 'flop', { timeout: 15000 })
    const folderSeat = match.players.find((p) => p.id === match.activePlayerId) ||
      match.players[0]
    const folder = table.find((c) => c.name === folderSeat.name)
    const holes = [...folderSeat.cards]
    folder.autoAct = null
    const mark = folder.mark()
    await folder.waitMyTurn({ since: mark - 1, timeout: 8000 }).catch(() => {})
    folder.send({ action: 'fold' })

    const viewer = table.find((c) => c !== folder)
    const show = await viewer.waitAction('showDown', { timeout: 20000 })
    const entry = show.message.data.showDown.find((h) => h.name === folder.name)
    const seen = JSON.stringify(entry ?? {})
    for (const card of holes) expect(seen, `${folder.name}'s folded card ${card} revealed`).not.toContain(`"${card}"`)
  }, 40000)
})
