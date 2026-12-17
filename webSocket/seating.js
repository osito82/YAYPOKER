// Seat order for the next hand under the dead-button rule (Poker TDA, GAM-006).
//
// `players` is the previous hand's order, as the engine uses it:
//   - normally index 0 posted the small blind and index 1 the big blind;
//   - after a dead small blind (`deadSmallBlind`), index 0 posted the big blind;
//   - the last index is the button (heads-up: index 0 is button and small blind).
//
// Rules applied:
//   - the big blind moves to the next live player after the previous big blind;
//     nobody ever skips it;
//   - the small blind is posted by the previous big blind; if they busted, no
//     small blind is posted this hand (dead small blind) and the order starts
//     at the big blind;
//   - heads-up the player who is not the big blind is button and small blind,
//     so nobody posts the big blind twice in a row.
//
// Returns { order, deadSmallBlind }. Action order follows from `order`: pre-flop
// the player after the big blind acts first, after the flop index 0.
function nextHandOrder(players, isLive, deadSmallBlind = false) {
  const n = players.length
  if (n === 0) return { order: [], deadSmallBlind: false }
  const bbIndex = deadSmallBlind || n === 1 ? 0 : 1
  const prevBB = players[bbIndex]

  // Live players in table order, starting right after the previous big blind
  const ring = [...players.slice(bbIndex + 1), ...players.slice(0, bbIndex + 1)].filter(isLive)
  if (ring.length < 2) return { order: ring, deadSmallBlind: false }

  const newBB = ring[0]
  if (ring.length === 2) {
    const other = ring[1]
    return { order: [other, newBB], deadSmallBlind: false }
  }
  if (isLive(prevBB)) {
    // ring ends with prevBB: they post the small blind, newBB the big blind
    return { order: [prevBB, ...ring.slice(0, -1)], deadSmallBlind: false }
  }
  return { order: ring, deadSmallBlind: true }
}

module.exports = { nextHandOrder }
