import { describe, it, expect, beforeAll, afterAll } from 'vitest'
const { server } = require('../app')
const Torneo = require('../torneo')
import { createClientFactory, listen } from './helpers/tableClient'

// GAM-004 R-02 / AC-05: each player learns their own hand name privately on
// every street, and private messages carry it in myPlayerInfo (reconnects).
describe('GAM-004 private hand updates', () => {
  let instance
  const clients = []
  let createClient

  beforeAll(async () => {
    instance = await listen(server)
    createClient = createClientFactory(() => instance.address().port, clients)
  })
  afterAll(() => {
    clients.forEach((ws) => ws.readyState === 1 && ws.close())
    return new Promise((resolve) => instance.close(resolve))
  })

  it('AC-05: handUpdate on flop, turn and river, only to its owner', async () => {
    const gameCode = 'HANDUPD_' + Math.random().toString(36).slice(2, 7)
    const table = []
    for (const [i, name] of ['Alice', 'Bob'].entries()) {
      const c = createClient(name, String(7600 + i), gameCode)
      await c.opened
      c.send({ action: 'signUp', totalChips: 1000 })
      await c.waitFor((r) => r.message?.action === 'signUp' && r.message.type === 'private', 'signUp')
      table.push(c)
    }
    const [alice, bob] = table
    alice.autoAct = 'checkcall'
    bob.autoAct = 'checkcall'
    alice.send({ action: 'startGame' })
    await alice.waitAction('showDown', { timeout: 20000 })

    const match = Torneo.getMatch(gameCode)
    for (const c of table) {
      const updates = c.responses.filter((r) => r.message?.action === 'handUpdate')
      expect(updates.length, `${c.name} handUpdates`).toBe(3) // flop, turn, river
      for (const u of updates) {
        expect(u.message.type).toBe('private')
        expect(u.message.data.messageForId).toBe(c.myId)
        expect(typeof u.message.data.pokerHand).toBe('string')
        expect(typeof u.message.data.prizeRank).toBe('number')
        expect(JSON.stringify(u.message.data)).not.toMatch(/"show"|"cards"/)
      }
      // Private messages after the flop carry the same hand in myPlayerInfo
      const lastPrivate = [...c.responses].reverse().find(
        (r) => r.message?.type === 'private' && r.message.myPlayerInfo?.currentHand,
      )
      expect(lastPrivate?.message.myPlayerInfo.currentHand.pokerHand).toBe(
        updates[updates.length - 1].message.data.pokerHand,
      )
    }
    // No player list entry ever carries a hand name
    for (const c of table)
      for (const r of c.responses)
        for (const p of r.message?.players || []) expect(p.currentPrize).toBeUndefined()
    expect(match).toBeTruthy()
  }, 30000)
})
