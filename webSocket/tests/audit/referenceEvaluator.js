// Independent Texas Hold'em evaluator used only as a test oracle.
// Score = [category, ...tiebreak values]; higher compares greater.
// Categories: 8 straight flush, 7 quads, 6 full house, 5 flush, 4 straight,
// 3 trips, 2 two pair, 1 pair, 0 high card.
const RANKS = '23456789TJQKA'
const SUITS = 'shdc'

const value = (card) => RANKS.indexOf(card[0]) + 2

function straightHigh(values) {
  const set = new Set(values)
  if (set.has(14)) set.add(1) // the ace also plays low (A-2-3-4-5)
  for (let high = 14; high >= 5; high--) {
    let ok = true
    for (let v = high; v > high - 5; v--) if (!set.has(v)) ok = false
    if (ok) return high
  }
  return 0
}

function score5(cards) {
  const values = cards.map(value).sort((a, b) => b - a)
  const flush = cards.every((c) => c[1] === cards[0][1])
  const sHigh = straightHigh(values)
  const counts = {}
  values.forEach((v) => (counts[v] = (counts[v] || 0) + 1))
  const groups = Object.entries(counts)
    .map(([v, n]) => [Number(v), n])
    .sort((a, b) => b[1] - a[1] || b[0] - a[0])
  const shape = groups.map((g) => g[1]).join('')
  const byGroup = groups.map((g) => g[0])

  if (flush && sHigh) return [8, sHigh]
  if (shape === '41') return [7, ...byGroup]
  if (shape === '32') return [6, ...byGroup]
  if (flush) return [5, ...values]
  if (sHigh) return [4, sHigh]
  if (shape === '311') return [3, ...byGroup]
  if (shape === '221') return [2, ...byGroup]
  if (shape === '2111') return [1, ...byGroup]
  return [0, ...values]
}

function compare(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0)
    if (d) return d
  }
  return 0
}

function combos(arr, k, start = 0, acc = [], out = []) {
  if (acc.length === k) out.push([...acc])
  else
    for (let i = start; i < arr.length; i++) {
      acc.push(arr[i])
      combos(arr, k, i + 1, acc, out)
      acc.pop()
    }
  return out
}

function bestScore(cards) {
  let best = null
  for (const c of combos(cards, 5)) {
    const s = score5(c)
    if (!best || compare(s, best) > 0) best = s
  }
  return best
}

// Returns the ids of the winners among { id, hole: [c1, c2] }.
function referenceWinners(board, players) {
  const scored = players.map((p) => ({ id: p.id, s: bestScore(board.concat(p.hole)) }))
  let top = scored[0].s
  for (const p of scored) if (compare(p.s, top) > 0) top = p.s
  return scored.filter((p) => compare(p.s, top) === 0).map((p) => p.id).sort()
}

const CATEGORY_NAMES = [
  'highCard', 'pair', 'twoPairs', 'threeOfAKind', 'straight',
  'flush', 'fullHouse', 'fourOfaKind', 'straightFlush',
]

function fullDeck() {
  const deck = []
  for (const r of RANKS) for (const s of SUITS) deck.push(r + s)
  return deck
}

// Deterministic PRNG so failures are reproducible.
function mulberry32(seed) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffled(deck, rand) {
  const d = [...deck]
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[d[i], d[j]] = [d[j], d[i]]
  }
  return d
}

module.exports = {
  bestScore, referenceWinners, compare, CATEGORY_NAMES, fullDeck, mulberry32, shuffled, combos,
}
