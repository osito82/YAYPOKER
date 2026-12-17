import { describe, it, expect, beforeAll, afterAll } from 'vitest'
const { server } = require('../app')
const Torneo = require('../torneo')
import { createClientFactory, listen } from './helpers/tableClient'

// GAM-006: dead button (Poker TDA). The big blind moves exactly one live seat
// each hand and nobody skips it; when the previous big blind busts, no small
// blind is posted that hand.
//
// Replays production table 5F6BC-79ADE (2026-12-17): seats in sign-up order
// Lococo, ori, shai, EL GRAN PATRIARCA, pitoñico; Lococo busted in h3, ori (the
// big blind of h4) busted in h4. In h5 production posted SB shai / BB
// EL GRAN PATRIARCA: shai skipped the big blind.
describe('GAM-006 blinds when a player busts', () => {
  let instance
  const clients = []
  let createClient
  let port = 6100

  beforeAll(async () => {
    instance = await listen(server)
    createClient = createClientFactory(() => instance.address().port, clients)
  })

  afterAll(() => {
    clients.forEach((c) => c.readyState === 1 && c.close())
    return new Promise((resolve) => instance.close(resolve))
  })

  // Every player folds whenever it is their turn: each hand ends quickly and
  // only the blinds matter here.
  const seatFolders = async (names) => {
    const gameCode = 'G6_' + Math.random().toString(36).slice(2, 7).toUpperCase()
    const seated = []
    for (const name of names) {
      const c = createClient(name, String(port++), gameCode)
      await c.opened
      c.send({ action: 'signUp', totalChips: 1000 })
      await c.waitFor(
        (r) => r.message?.action === 'signUp' && r.message.type === 'private',
        'signUp',
      )
      c.ws.on('message', (raw) => {
        const m = JSON.parse(raw.toString()).message
        if (m?.type === 'private' && m.action?.startsWith('bettingCore')) {
          const opts = m.data?.action || []
          setTimeout(() => c.send({ action: opts.includes('check') ? 'setCheck' : 'fold' }), 10)
        }
      })
      seated.push(c)
    }
    return { gameCode, seated, match: Torneo.getMatch(gameCode) }
  }

  // Plays `hands` hands; after hand i ends, the players in busts[i] lose their
  // chips (as if eliminated) before the next deal. Returns each hand's blinds
  // and its first player to act pre-flop.
  const play = async ({ seated, match }, hands, busts = {}, released = {}) => {
    const observer = seated[0]
    const result = []
    let since = 0
    seated[0].send({ action: 'startGame' })
    for (let h = 0; h < hands; h++) {
      const blinds = await observer.waitFor(
        (r) => r.message?.action === 'blindsPosted',
        `blinds h${h}`,
        { since, timeout: 15000 },
      )
      const firstTurn = await observer.waitFor(
        (r) => r.message?.type === 'public' && r.message.action?.startsWith('bettingCore'),
        `first turn h${h}`,
        { since, timeout: 15000 },
      )
      const posts = blinds.message.data.posts.filter((p) => p.type !== 'ANTE')
      result.push({
        SB: posts.find((p) => p.type === 'SB')?.name ?? null,
        BB: posts.find((p) => p.type === 'BB')?.name,
        first: match.players.find((p) => p.id === firstTurn.message.data.messageForId)?.name,
      })
      const win = await observer.waitFor((r) => r.message?.action === 'winner', `winner h${h}`, {
        since,
        timeout: 20000,
      })
      since = observer.responses.indexOf(win) + 1
      for (const name of busts[h] || []) {
        const p = match.players.find((x) => x.name === name)
        p.chips = 0 // eliminated in this hand
      }
      // a public table frees a seat disconnected too long, between hands
      for (const name of released[h] || []) {
        match.lobby.removeFromTable(match.players.find((x) => x.name === name))
      }
    }
    return result
  }

  it('AC-01: replays 5F6BC-79ADE; after the big blind busts the next player posts the big blind', async () => {
    const table = await seatFolders(['Lococo', 'ori', 'shai', 'Patriarca', 'pito'])
    const hands = await play(table, 7, { 3: ['Lococo'], 4: ['ori'] })

    const blinds = hands.map(({ SB, BB }) => ({ SB, BB }))
    expect(blinds.slice(0, 5)).toEqual([
      { SB: 'Lococo', BB: 'ori' },
      { SB: 'ori', BB: 'shai' },
      { SB: 'shai', BB: 'Patriarca' },
      { SB: 'Patriarca', BB: 'pito' },
      { SB: 'pito', BB: 'ori' }, // Lococo's seat is skipped: same as production
    ])
    // h5: ori (big blind of h4) busted → dead small blind, shai posts the big blind
    expect(blinds[5]).toEqual({ SB: null, BB: 'shai' })
    // first to act pre-flop is the player after the big blind
    expect(hands[5].first).toBe('Patriarca')
    // h6: the big blind keeps moving one seat; shai, last big blind, posts the small blind
    expect(blinds[6]).toEqual({ SB: 'shai', BB: 'Patriarca' })
  }, 120000)

  it('AC-02: three players, the big blind busts; heads-up gives the big blind to the next player', async () => {
    const table = await seatFolders(['Ana', 'Ben', 'Cris'])
    const hands = await play(table, 2, { 0: ['Ben'] })
    expect(hands[0]).toMatchObject({ SB: 'Ana', BB: 'Ben' })
    // heads-up: the button posts the small blind; nobody posts the big blind twice
    expect(hands[1]).toMatchObject({ SB: 'Ana', BB: 'Cris', first: 'Ana' })
  }, 60000)

  it('AC-03: the small blind busts; the big blind still moves one seat and is posted', async () => {
    const table = await seatFolders(['Dan', 'Eva', 'Fer', 'Gil'])
    const hands = await play(table, 2, { 0: ['Dan'] })
    expect(hands[1]).toMatchObject({ SB: 'Eva', BB: 'Fer', first: 'Gil' })
  }, 60000)

  it('AC-04: the big blind and the next player bust together; the next live player posts the big blind', async () => {
    const table = await seatFolders(['Hal', 'Ivo', 'Jon', 'Kai', 'Leo'])
    const hands = await play(table, 3, { 0: ['Ivo', 'Jon'] })
    expect(hands[1]).toMatchObject({ SB: null, BB: 'Kai', first: 'Leo' })
    expect(hands[2]).toMatchObject({ SB: 'Kai', BB: 'Leo' })
  }, 90000)

  it('AC-05: the seat of the big blind is released between hands; the next player still posts the big blind', async () => {
    const table = await seatFolders(['Mia', 'Nil', 'Oto', 'Pau'])
    const hands = await play(table, 2, {}, { 0: ['Nil'] })
    expect(hands[0]).toMatchObject({ SB: 'Mia', BB: 'Nil' })
    expect(hands[1]).toMatchObject({ SB: null, BB: 'Oto', first: 'Pau' })
  }, 60000)
})
