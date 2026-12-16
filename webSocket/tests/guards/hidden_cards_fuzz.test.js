import { describe, it, expect, beforeAll, afterAll } from 'vitest'
const { server } = require('../../app')
import { createClientFactory, listen } from '../helpers/tableClient'

// GUARD (AGENTS.md Rule 8, GAM-003): plays several real hands with random
// actions and inspects every message each client received. An opponent's
// hole card may only appear from the runout/showDown of that same hand, and
// never in a hand won because everybody else folded.

const CARD = /^[2-9TJQKA][shdc]$/
const collect = (node, out = new Set()) => {
  if (typeof node === 'string' && CARD.test(node)) out.add(node)
  else if (node && typeof node === 'object') Object.values(node).forEach((v) => collect(v, out))
  return out
}
const findKey = (node, key) => {
  if (!node || typeof node !== 'object') return undefined
  if (Array.isArray(node[key])) return node[key]
  for (const v of Object.values(node)) {
    const f = findKey(v, key)
    if (f) return f
  }
  return undefined
}

// Splits a client's stream into hands, delimited by 'gameRestarted'.
const hands = (client) => {
  const out = [[]]
  for (const r of client.responses) {
    if (r.message?.action === 'gameRestarted') out.push([])
    out[out.length - 1].push(r)
  }
  return out
}

// Deterministic PRNG per seed
const prng = (seed) => () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff
  return seed / 0x7fffffff
}

describe('GUARD: opponents\' hole cards never reach a client early (fuzz)', () => {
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

  for (const seed of [1, 2]) {
    it(`seed ${seed}: 3 players, random check/call/bet/fold over several hands`, async () => {
      const rand = prng(seed)
      const gameCode = 'GUARD_' + seed + '_' + Math.random().toString(36).slice(2, 6)
      const names = ['Ann', 'Ben', 'Cid']
      const table = []
      for (const [i, name] of names.entries()) {
        const c = createClient(name, String(8100 + seed * 10 + i), gameCode)
        await c.opened
        c.send({ action: 'signUp', totalChips: 1000 })
        await c.waitFor((r) => r.message?.action === 'signUp' && r.message.type === 'private', 'signUp')
        table.push(c)
      }
      // Random player: answers every private turn
      for (const c of table) {
        c.ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString()).message
          if (!(msg?.type === 'private' && msg.action?.startsWith('bettingCore'))) return
          const opts = msg.data?.action || []
          const roll = rand()
          let payload
          if (roll < 0.15 && opts.includes('fold')) payload = { action: 'fold' }
          else if (roll < 0.35 && opts.includes('bet')) payload = { action: 'setBet', chipsToBet: 40 }
          else payload = { action: opts.includes('check') ? 'setCheck' : 'setCall' }
          setTimeout(() => c.send(payload), 5)
        })
      }
      table[0].send({ action: 'startGame' })

      // Wait for at least 3 finished hands
      await table[0].waitFor(
        () => table[0].responses.filter((r) => r.message?.action === 'gameRestarted').length >= 3,
        '3 hands', { timeout: 45000 },
      )

      const perClient = table.map(hands)
      const handCount = Math.min(...perClient.map((h) => h.length)) - 1 // last may be in progress
      const leaks = []
      let checkedPairs = 0
      for (let k = 0; k < handCount; k++) {
        // Each client learns its own hole cards privately
        const holes = perClient.map((h) => {
          for (const r of h[k]) {
            const own = findKey(r, 'privateCards')
            if (own?.length === 2) return own
          }
          return null
        })
        const foldWin = perClient[0][k].some((r) => r.message?.action === 'winner' && r.message.data?.isFold)
        table.forEach((viewer, v) => {
          let revealed = false
          for (const r of perClient[v][k]) {
            if (!foldWin && ['runout', 'showDown'].includes(r.message?.action)) revealed = true
            if (revealed) continue
            const seen = collect(r)
            holes.forEach((hole, o) => {
              if (o === v || !hole) return
              hole.filter((c) => seen.has(c)).forEach((card) =>
                leaks.push({ hand: k, viewer: viewer.name, owner: names[o], card, action: r.message?.action }))
            })
          }
          holes.forEach((hole, o) => { if (o !== v && hole) checkedPairs++ })
        })
      }
      if (leaks.length) console.log(`[GUARD seed ${seed}]`, leaks.length, 'leaks, e.g.', JSON.stringify(leaks.slice(0, 3)))
      expect(handCount).toBeGreaterThanOrEqual(2)
      expect(checkedPairs).toBeGreaterThan(0)
      expect(leaks).toEqual([])
    }, 60000)
  }
})
