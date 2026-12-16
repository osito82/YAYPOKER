import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest'
const { server } = require('../app')
const Torneo = require('../torneo')
const WinnerCertificate = require('../winnerCertificate')
import { createClientFactory, listen, sleep } from './helpers/tableClient'

// GAM-005: leaving once no decision is owed (all-in, or the betting is over)
// keeps the hand live; cards speak (Poker TDA rules 13, 14C, 17). Leaving while
// a decision is still owed folds, as before (GAM-001 R-09).

// Hole cards are dealt one at a time round the table, then the board; no burns.
const rig = (match, holes, board) => {
  const first = holes.map((h) => h[0])
  const second = holes.map((h) => h[1])
  const top = [...first, ...second, ...board]
  const rest = match.dealer.deck.filter((c) => !top.includes(c))
  match.dealer.deck.splice(0, match.dealer.deck.length, ...top, ...rest)
}

describe('GAM-005 leaving keeps a live hand', () => {
  let instance
  const clients = []
  let createClient
  let port = 7400

  beforeAll(async () => {
    instance = await listen(server)
    createClient = createClientFactory(() => instance.address().port, clients)
  })

  afterEach(() => vi.restoreAllMocks())

  afterAll(() => {
    clients.forEach((c) => c.readyState === 1 && c.close())
    return new Promise((resolve) => instance.close(resolve))
  })

  const table = async (seats) => {
    const gameCode = 'G5_' + Math.random().toString(36).slice(2, 7).toUpperCase()
    const out = []
    for (const [name, chips] of seats) {
      const c = createClient(name, String(port++), gameCode)
      await c.opened
      c.send({ action: 'signUp', totalChips: chips })
      await c.waitFor(
        (r) => r.message?.action === 'signUp' && r.message.type === 'private',
        'signUp',
      )
      out.push(c)
    }
    return { match: Torneo.getMatch(gameCode), seats: out }
  }

  const fakeCertificates = () =>
    vi
      .spyOn(WinnerCertificate, 'registerWinner')
      .mockImplementation((torneoId, w) => ({ torneoId, code: '0001', date: 'd', winnerName: w.name }))

  // After the payout the pot is still recorded until the next hand: count stacks
const stacks = (match) => match.players.reduce((sum, p) => sum + p.chips, 0)

const chipsOf = (match, name) => match.players.find((p) => p.name === name)?.chips

  it('AC-01: the best hand sends close at showDown and is still paid (3 players)', async () => {
    fakeCertificates()
    const { match, seats } = await table([['Ann', 1000], ['Ben', 1000], ['Cy', 1000]])
    const [ann, ben, cy] = seats
    rig(match, [['As', 'Ah'], ['Kd', 'Qc'], ['7d', '2c']], ['Ac', '9h', '5s', '3d', 'Jc'])
    seats.forEach((c) => (c.autoAct = 'checkcall'))
    const since = ben.mark()
    ann.send({ action: 'startGame' })

    await ann.waitAction('showDown', { timeout: 20000 })
    ann.send({ action: 'close' })
    const win = await ben.waitAction('winner', { since, timeout: 10000 })

    expect(win.message.data.isFold).toBe(false)
    expect(win.message.data.winners.map((w) => w.name)).toEqual(['Ann'])
    await sleep(50)
    expect(chipsOf(match, 'Ann')).toBe(1040)
    expect(stacks(match)).toBe(3000)
    // her seat is freed when the hand ends; the other two keep playing
    await ben.waitAction('gameRestarted', { since, timeout: 8000 })
    expect(match.players.map((p) => p.name).sort()).toEqual(['Ben', 'Cy'])
    expect(cy.received('winnerTournament', since)).toBe(false)
  }, 40000)

  it('AC-02: all-in player leaves before the runout; the board is dealt and cards speak', async () => {
    fakeCertificates()
    for (const leaverWins of [true, false]) {
      const { match, seats } = await table([['Ali', 500], ['Bo', 1000]])
      const [ali, bo] = seats
      const board = ['2s', '7h', '9c', 'Td', '4s']
      rig(match, leaverWins ? [['Ks', 'Kh'], ['Qd', 'Qs']] : [['Qd', 'Qs'], ['Ks', 'Kh']], board)
      const since = bo.mark()
      ali.send({ action: 'startGame' })

      // heads-up: Ali posts the small blind and acts first
      await ali.waitMyTurn({ timeout: 10000 })
      ali.send({ action: 'setBet', chipsToBet: 500 })
      await sleep(100)
      expect(match.players.find((p) => p.name === 'Ali').isAllIn).toBe(true)
      ali.send({ action: 'close' }) // all-in: nothing is owed any more
      await bo.waitMyTurn({ since, timeout: 10000 })
      bo.send({ action: 'setCall' })

      const win = await bo.waitAction('winner', { since, timeout: 20000 })
      expect(win.message.data.isFold).toBe(false)
      expect(match.dealer.getDealerCards()).toEqual(board)
      expect(win.message.data.winners.map((w) => w.name)).toEqual([leaverWins ? 'Ali' : 'Bo'])
      await sleep(50)
      expect(chipsOf(match, 'Ali')).toBe(leaverWins ? 1000 : 0)
      expect(stacks(match)).toBe(1500)
    }
  }, 60000)

  it('AC-03: a short stack all-in leaves while the others bet on; main and side pots both resolve', async () => {
    fakeCertificates()
    const { match, seats } = await table([['Sam', 300], ['Bea', 1000], ['Cal', 1000]])
    const [sam, bea, cal] = seats
    rig(match, [['As', 'Ad'], ['Ks', 'Kd'], ['8h', '3c']], ['2c', '6d', '9s', 'Jh', '4h'])
    const since = bea.mark()
    sam.send({ action: 'startGame' })

    // 3 players: Sam SB, Bea BB, Cal acts first pre-flop
    await cal.waitMyTurn({ timeout: 10000 })
    bea.autoAct = 'checkcall'
    cal.autoAct = 'checkcall'
    cal.send({ action: 'setCall' })
    await sam.waitMyTurn({ timeout: 10000 })
    sam.send({ action: 'setBet', chipsToBet: 300 })
    await sleep(50)
    expect(match.players.find((p) => p.name === 'Sam').isAllIn).toBe(true)
    sam.send({ action: 'close' })

    const win = await bea.waitAction('winner', { since, timeout: 30000 })
    expect(win.message.data.isFold).toBe(false)
    await sleep(50)
    // main pot 3 × 300 to Sam's aces; nothing above it was contested
    expect(chipsOf(match, 'Sam')).toBe(900)
    expect(stacks(match)).toBe(2300)
  }, 40000)

  it('AC-04: a player facing a bet who leaves still folds', async () => {
    fakeCertificates()
    const { match, seats } = await table([['Dee', 1000], ['Eli', 1000]])
    const [dee, eli] = seats
    rig(match, [['2c', '7d'], ['As', 'Ah']], ['Kc', 'Qh', '9s', '5d', '3c'])
    const since = dee.mark()
    dee.send({ action: 'startGame' })
    await dee.waitMyTurn({ timeout: 10000 })
    dee.send({ action: 'setBet', chipsToBet: 1000 })
    await eli.waitMyTurn({ since, timeout: 10000 })
    await sleep(50)
    eli.send({ action: 'close' }) // facing an all-in: a decision is owed

    const win = await dee.waitAction('winner', { since, timeout: 10000 })
    expect(win.message.data.isFold).toBe(true)
    expect(win.message.data.winners.map((w) => w.name)).toEqual(['Dee'])
    // the folded hand is never shown
    const shown = JSON.stringify(dee.responses.slice(since).filter((r) => r.message?.type === 'public'))
    expect(shown).not.toContain('"As"')
    expect(shown).not.toContain('"Ah"')
  }, 30000)

  it('AC-05: heads-up, the leaver wins the last hand; tournament and certificate go to the seated player', async () => {
    const register = fakeCertificates()
    const { match, seats } = await table([['Fay', 1000], ['Gus', 1000]])
    const [fay, gus] = seats
    rig(match, [['As', 'Ah'], ['Kd', 'Qc']], ['Ac', '9h', '5s', '3d', 'Jc'])
    seats.forEach((c) => (c.autoAct = 'checkcall'))
    const since = gus.mark()
    fay.send({ action: 'startGame' })

    await fay.waitAction('showDown', { timeout: 20000 })
    fay.send({ action: 'close' })
    const win = await gus.waitAction('winner', { since, timeout: 10000 })
    expect(win.message.data.winners.map((w) => w.name)).toEqual(['Fay'])
    const champ = await gus.waitAction('winnerTournament', { since, timeout: 15000 })
    expect(champ.message.data.winner?.name ?? champ.message.data.certificate?.winnerName).toBe('Gus')
    expect(register).toHaveBeenCalledTimes(1)
    expect(register.mock.calls[0][1].name).toBe('Gus')
    expect(stacks(match)).toBe(2000)
  }, 40000)

  it('AC-05b: heads-up, a player leaves between hands; the seated player is declared champion', async () => {
    const register = fakeCertificates()
    const { match, seats } = await table([['Lia', 1000], ['Ned', 1000]])
    const [lia, ned] = seats
    rig(match, [['As', 'Ah'], ['Kd', 'Qc']], ['Ac', '9h', '5s', '3d', 'Jc'])
    seats.forEach((c) => (c.autoAct = 'checkcall'))
    const since = ned.mark()
    lia.send({ action: 'startGame' })

    await lia.waitAction('winner', { since, timeout: 20000 })
    lia.send({ action: 'close' }) // the hand is over: she leaves between hands
    const champ = await ned.waitAction('winnerTournament', { since, timeout: 15000 })
    expect(champ.message.data.winner.name).toBe('Ned')
    expect(register).toHaveBeenCalledTimes(1)
    expect(register.mock.calls[0][1].name).toBe('Ned')
    expect(ned.responses.slice(since).filter((r) => r.message?.action === 'winnerTournament')).toHaveLength(1)
    expect(chipsOf(match, 'Ned')).toBe(980)
    expect(stacks(match)).toBe(2000) // Lia's seat is still there until the next deal
  }, 40000)

  it('AC-06: a bot whose socket closes at showDown is paid when it holds the best hand', async () => {
    fakeCertificates()
    const { match, seats } = await table([['Hal', 1000], ['Max_Bot', 1000]])
    const [hal, bot] = seats
    expect(match.players.find((p) => p.name === 'Max_Bot').isBot).toBe(true)
    rig(match, [['7d', '2c'], ['As', 'Ah']], ['Ac', '9h', '5s', '3d', 'Jc'])
    seats.forEach((c) => (c.autoAct = 'checkcall'))
    const since = hal.mark()
    hal.send({ action: 'startGame' })

    await bot.waitAction('showDown', { timeout: 20000 })
    bot.ws.close()
    const win = await hal.waitAction('winner', { since, timeout: 10000 })
    expect(win.message.data.isFold).toBe(false)
    expect(win.message.data.winners.map((w) => w.name)).toEqual(['Max_Bot'])
    await sleep(50)
    expect(stacks(match)).toBe(2000)
  }, 40000)

  it('AC-08: both players send close at showDown (the 2026-12-16 smoke hand); no winner certificate, no crash', async () => {
    const register = fakeCertificates()
    const errors = vi.spyOn(console, 'error')
    const { match, seats } = await table([['Smo', 1000], ['Kea', 1000]])
    const [a, b] = seats
    rig(match, [['7d', '2c'], ['As', 'Ah']], ['Ac', '9h', '5s', '3d', 'Jc'])
    seats.forEach((c) => (c.autoAct = 'checkcall'))
    a.send({ action: 'startGame' })
    await a.waitAction('showDown', { timeout: 20000 })
    b.send({ action: 'close' })
    a.send({ action: 'close' })
    await sleep(3000)
    expect(register).not.toHaveBeenCalled()
    expect(Torneo.getMatch(match.torneoId)).toBeFalsy()
    expect(errors).not.toHaveBeenCalled()
  }, 40000)

  it('AC-06b: public bot eviction waits for the hand to end (D-3)', async () => {
    fakeCertificates()
    const { match, seats } = await table([
      ['Ivy', 1000], ['Jon', 1000], ['Kim', 1000], ['Neo_Bot', 1000],
    ])
    const botWs = seats[3].ws
    const since = seats[0].mark()
    seats[0].send({ action: 'startGame' })
    await seats[0].waitAction('dealtPrivateCards', { since, timeout: 10000 }).catch(() => {})
    await sleep(800)

    match.isPublic = true // eviction only runs on public tables
    try {
      match.lobby.handlePublicBots()
      await sleep(100)
      const bot = match.players.find((p) => p.name === 'Neo_Bot')
      expect(botWs.readyState).toBe(1)
      expect(bot.folded).toBe(false)
      expect(bot.left).toBeFalsy()
    } finally {
      match.isPublic = false
    }
  }, 30000)
})
