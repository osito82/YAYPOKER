const Socket = require('../sockets')
const { WinnerCore } = require('../winnerCore')
const PokerCore = require('../pokerCore')
const { distributePot } = require('../potDistributor')
const { GAME_RULES, TIMEOUTS } = require('../constants')
const WinnerCertificate = require('../winnerCertificate')
const { validateBet } = require('./betting')

class MatchActions {
  constructor(context) {
    this.match = context.match
    this.emitter = context.emitter
    this.log = context.log
    this.communicator = context.communicator
    this.dealer = context.dealer
    this.stepChecker = context.stepChecker
  }

  // --- PRIVATE / PUBLIC DIFFERENTIATION HELPERS ---

  isPublic = () => {
    return !!this.match.isPublic
  }

  getMinPlayers = () => {
    return this.isPublic()
      ? GAME_RULES.MIN_PLAYERS_PUBLIC
      : GAME_RULES.MIN_PLAYERS
  }

  resetConsecutiveAutofolds = (player) => {
    if (player) player.consecutiveAutofolds = 0
  }

  disconnectPlayer = (player) => {
    if (!player) return
    this.log
      .Template({
        name: 'brakets',
        title: 'MATCH:PLAYER_ABANDONED',
        date: true,
      })
      .R({
        torneoId: this.match.torneoId,
        playerName: player.name,
        reason: 'Consecutive autofolds',
      })

    // Find and close the actual socket
    const torneoSockets = Socket.getSocketsByTorneo(this.match.torneoId)
    if (torneoSockets) {
      for (const [secretCode, socketWrapper] of torneoSockets.entries()) {
        if (socketWrapper.id === player.id) {
          // Send a last message to the player explaining why they are being disconnected
          if (socketWrapper.socket && socketWrapper.socket.readyState === 1) {
            this.communicator.msgBuilder('disconnected', 'private', player, {
              reason: 'abandoned',
              displayMsg:
                'You have been disconnected for being inactive for 2 consecutive turns.',
            })
            socketWrapper.socket.send(
              JSON.stringify({ message: this.communicator.getMsg() }),
            )

            setTimeout(() => {
              if (
                socketWrapper.socket &&
                socketWrapper.socket.readyState === 1
              ) {
                socketWrapper.socket.close(1000, 'Abandoned')
              }
            }, 500)
          }
          torneoSockets.delete(secretCode)
          break
        }
      }
    }
    // Abandoning is leaving: the seat is folded now and removed after the hand
    this.match.lobby.playerLeave(player.id)
  }

  // --- CORE GAME LOGIC ---

  autofold = () => {
    const foundPlayer = this.match.players.find(
      (p) => p.id == this.match.activePlayerId,
    )
    if (foundPlayer) {
      foundPlayer.consecutiveAutofolds++

      this.log
        .Template({ name: 'brakets', title: 'ACTION:AUTOFOLD', date: true })
        .R({
          torneoId: this.match.torneoId,
          handId: this.match.currentHandId,
          playerName: foundPlayer.name,
          playerId: foundPlayer.id,
          consecutive: foundPlayer.consecutiveAutofolds,
          limit: GAME_RULES.MAX_CONSECUTIVE_AUTOFOLDS,
          isPublic: this.isPublic(),
          reason: 'Timeout',
        })

      // Timing out never costs a free card: check when there is nothing to call.
      // During the blinds step a timeout still folds (the blind is not posted).
      const canCheck =
        this.stepChecker.checkStep('blindsBetting') &&
        foundPlayer.getCurrentBet() === this.dealer.getCurrentHighestBet()
      if (canCheck) {
        this.setCheck({ id: foundPlayer.id }, true)
      } else {
        this.fold({ id: foundPlayer.id }, true)
      }

      // A disconnected player is not abandoning: their seat is kept (GAM-001)
      const isAbandoned =
        this.isPublic() &&
        foundPlayer.connected &&
        foundPlayer.consecutiveAutofolds >= GAME_RULES.MAX_CONSECUTIVE_AUTOFOLDS

      if (isAbandoned) {
        this.disconnectPlayer(foundPlayer)
      } else if (
        foundPlayer.consecutiveAutofolds >= GAME_RULES.MAX_CONSECUTIVE_AUTOFOLDS
      ) {
        foundPlayer.isSittingOut = true
        this.communicator.msgBuilder('playerSitOut', 'public', foundPlayer, {
          displayMsg: `${foundPlayer.name} is now sitting out due to inactivity.`,
          isSittingOut: true,
        })
        Socket.broadcastToTorneo(
          this.match.torneoId,
          this.communicator.getMsg(),
        )
      }
    }
  }

  startAutofold = (duration = this.match.autofoldDuration) => {
    this.clearAutofold()
    this.match.autofoldTimer = setTimeout(() => {
      this.autofold()
    }, Math.max(0, duration))
  }

  // Time left on the active player's normal turn clock
  remainingTurnTime = () =>
    (this.match.turnStartedAt || Date.now()) +
    this.match.autofoldDuration -
    Date.now()

  // The active player lost the connection: give them at most disconnectedTurn
  shortenTurnForDisconnect = () => {
    if (!this.match.autofoldTimer) return
    this.startAutofold(
      Math.min(this.remainingTurnTime(), TIMEOUTS.disconnectedTurn),
    )
  }

  clearAutofold = () => {
    if (this.match.autofoldTimer) {
      clearTimeout(this.match.autofoldTimer)
      this.match.autofoldTimer = null
    }
  }

  fold = (thisSocket, isAutofold = false) => {
    if (
      !this.match.activePlayerId ||
      this.match.activePlayerId !== thisSocket.id
    )
      return

    const foundPlayer = this.match.players.find((p) => p.id == thisSocket.id)
    if (foundPlayer && !foundPlayer.folded) {
      if (!isAutofold) this.resetConsecutiveAutofolds(foundPlayer)
      this.clearAutofold()
      if (this.match.acceptingPlayers) {
        this.match.lobby.noMorePlayers()
      }
      this.match.activePlayerId = null

      foundPlayer.setLastAction('Fold')
      foundPlayer.setFolded(true)
      this.match.playersFold.push(foundPlayer.name)
      this.dealer.setPlayerActed(foundPlayer.id)

      this.log
        .Template({ name: 'brakets', title: 'ACTION:FOLD', date: true })
        .R({
          torneoId: this.match.torneoId,
          handId: this.match.currentHandId,
          player: foundPlayer.name,
          playerCards: foundPlayer.muckedCards,
          dealerCards: this.match.cardsDealer,
          pot: this.dealer.getPot(),
        })

      this.communicator.msgBuilder('fold', 'public', foundPlayer, {
        displayMsg: `${foundPlayer.name} folded.`,
      })
      Socket.broadcastToTorneo(this.match.torneoId, this.communicator.getMsg())
      this.match.comms.sendOdds()

      const activePlayers = this.match.getActivePlayers()

      if (activePlayers.length === 1) {
        return this.winner(activePlayers[0], true)
      }

      this.emitter.emit('CONTINUE', thisSocket, TIMEOUTS.fast)
    }
  }

  performCheck = (foundPlayer, isAutoCheck = false) => {
    if (foundPlayer.getCurrentBet() === this.dealer.getCurrentHighestBet()) {
      if (!isAutoCheck) this.resetConsecutiveAutofolds(foundPlayer)
      this.clearAutofold()
      this.match.activePlayerId = null
      this.dealer.setPlayerActed(foundPlayer.id)

      foundPlayer.setLastAction(isAutoCheck ? 'Check (timeout)' : 'Check')
      this.log
        .Template({
          name: 'brakets',
          title: 'ACTION:CHECK',
          date: true,
        })
        .R({
          torneoId: this.match.torneoId,
          handId: this.match.currentHandId,
          player: foundPlayer.name,
          playerCards: foundPlayer.cards,
          dealerCards: this.match.cardsDealer,
          pot: this.dealer.getPot(),
        })
      this.communicator.msgBuilder('setCheck', 'public', foundPlayer, {
        displayMsg: `${foundPlayer.name} checks`,
      })
      Socket.broadcastToTorneo(this.match.torneoId, this.communicator.getMsg())
      return true
    } else {
      this.log
        .Template({
          name: 'brakets',
          title: 'ERROR:INVALID_CHECK',
          date: true,
        })
        .R({
          torneoId: this.match.torneoId,
          handId: this.match.currentHandId,
          player: foundPlayer.name,
          playerCards: foundPlayer.cards,
          dealerCards: this.match.cardsDealer,
          currentBet: foundPlayer.getCurrentBet(),
          maxBet: this.dealer.getCurrentHighestBet(),
        })

      this.communicator.msgBuilder('actionRejected', 'private', foundPlayer, {
        reason: 'check',
        displayMsg: 'Check invalid: there is an active bet.',
      })
      Socket.sendToPlayer(this.match.torneoId, foundPlayer,
        this.communicator.getMsg(),
      )
      return false
    }
  }

  setCheck = (thisSocket, isAutoCheck = false) => {
    if (
      !this.match.activePlayerId ||
      this.match.activePlayerId !== thisSocket.id
    )
      return

    const foundPlayer = this.match.players.find((p) => p.id == thisSocket.id)
    if (foundPlayer) {
      const success = this.performCheck(foundPlayer, isAutoCheck)
      if (success) {
        this.emitter.emit('CONTINUE', thisSocket, TIMEOUTS.fast)
      } else {
        // Invalid check: the turn is still theirs — keep the clock running
        this.startAutofold()
      }
    }
  }

  setCall = (thisSocket) => {
    if (
      !this.match.activePlayerId ||
      this.match.activePlayerId !== thisSocket.id
    )
      return

    const foundPlayer = this.match.players.find((p) => p.id == thisSocket.id)
    if (!foundPlayer) return

    const currentMaxBet = this.dealer.getCurrentHighestBet()
    let amountAdded = currentMaxBet - foundPlayer.getCurrentBet()

    if (amountAdded <= 0) {
      return this.setCheck(thisSocket)
    }

    this.resetConsecutiveAutofolds(foundPlayer)
    this.clearAutofold()
    if (this.match.acceptingPlayers) {
      this.match.lobby.noMorePlayers()
    }

    const currentBetBefore = foundPlayer.getCurrentBet()
    const success = foundPlayer.setTotalBet(currentMaxBet)
    if (!success) return

    this.match.activePlayerId = null
    const currentBetAfter = foundPlayer.getCurrentBet()
    amountAdded = currentBetAfter - currentBetBefore

    this.dealer.setPlayerActed(foundPlayer.id)
    this.dealer.setPot(amountAdded)

    let actionType = 'Call'
    if (foundPlayer.isAllIn) {
      actionType = 'All-In'
    }

    foundPlayer.setLastAction(`${actionType} $${currentBetAfter}`)

    this.log
      .Template({
        name: 'brakets',
        title: `ACTION:${actionType.toUpperCase()}`,
        date: true,
      })
      .R({
        torneoId: this.match.torneoId,
        handId: this.match.currentHandId,
        player: foundPlayer.name,
        playerCards: foundPlayer.cards,
        dealerCards: this.match.cardsDealer,
        added: amountAdded,
        totalBet: foundPlayer.getCurrentBet(),
        remainingChips: foundPlayer.chips,
        newPot: this.dealer.getPot(),
      })

    this.communicator.msgBuilder('setCall', 'public', foundPlayer, {
      displayMsg: `${foundPlayer.name} ${actionType === 'All-In' ? 'goes all-in' : 'calls'}`,
      name: foundPlayer.name,
      bet: foundPlayer.getCurrentBet(),
    })

    Socket.broadcastToTorneo(this.match.torneoId, this.communicator.getMsg())
    this.emitter.emit('CONTINUE', thisSocket, TIMEOUTS.fast)
  }

  // Bets and raises: `chipsToBet` is the player's new total bet this street.
  // Every amount goes through validateBet (GAM-002).
  setBet = (thisSocket, chipsToBet, type = 'setBet') => {
    if (
      !this.match.activePlayerId ||
      this.match.activePlayerId !== thisSocket.id
    ) {
      this.log
        .Template({
          name: 'brakets',
          title: 'ERROR:ACTION_REJECTED',
          date: true,
        })
        .R({
          torneoId: this.match.torneoId,
          handId: this.match.currentHandId,
          player: thisSocket.name,
          reason: 'Not your turn or no active player',
          expected: this.match.activePlayerId,
          received: thisSocket.id,
        })
      return
    }

    const foundPlayer = this.match.players.find((p) => p.id == thisSocket.id)
    if (!foundPlayer) return

    const amount = Number(chipsToBet)
    const previousMaxBet = this.dealer.getCurrentHighestBet()
    const lastRaise = this.dealer.getLastRaiseAmount() || this.match.bigBlind
    const check = validateBet({
      amount,
      currentBet: foundPlayer.getCurrentBet(),
      chips: foundPlayer.chips,
      maxBet: previousMaxBet,
      lastRaise,
      bigBlind: this.match.bigBlind,
      canRaise: !this.dealer.getPlayersActed().includes(foundPlayer.id),
    })

    if (!check.ok) {
      // The turn and its clock stay with the player
      this.log
        .Template({ name: 'brakets', title: 'ERROR:BET_REJECTED', date: true })
        .R({
          torneoId: this.match.torneoId,
          handId: this.match.currentHandId,
          player: foundPlayer.name,
          playerCards: foundPlayer.cards,
          dealerCards: this.match.cardsDealer,
          type,
          amount: chipsToBet,
          currentMax: previousMaxBet,
          requiredMinRaise: lastRaise,
          minLegal: check.minLegal,
          reason: check.reason,
        })
      this.communicator.msgBuilder('actionRejected', 'private', foundPlayer, {
        reason: check.reason,
        displayMsg: check.displayMsg,
        minLegal: check.minLegal,
      })
      Socket.sendToPlayer(this.match.torneoId, foundPlayer,
        this.communicator.getMsg(),
      )
      return
    }

    if (check.kind === 'call') return this.setCall(thisSocket)

    this.resetConsecutiveAutofolds(foundPlayer)
    this.clearAutofold()
    if (this.match.acceptingPlayers) {
      this.match.lobby.noMorePlayers()
    }

    const currentBetBefore = foundPlayer.getCurrentBet()
    foundPlayer.setTotalBet(check.total)
    this.match.activePlayerId = null
    const currentBetAfter = foundPlayer.getCurrentBet()
    const addedChips = currentBetAfter - currentBetBefore

    let actionType = check.kind === 'bet' ? 'Bet' : 'Raise'
    let broadcastAction = 'setBet'
    if (foundPlayer.isAllIn) {
      actionType = 'All-In'
      broadcastAction = 'setCall'
    }

    foundPlayer.setLastAction(`${actionType} $${currentBetAfter}`)
    this.dealer.setPot(addedChips)
    if (currentBetAfter > previousMaxBet) {
      this.dealer.setCurrentHighestBet(currentBetAfter)
      // Only a full bet/raise sets the next minimum raise and reopens the
      // betting; an incomplete all-in raise does neither (opening bets
      // always reopen: nobody faced a bet yet).
      if (check.isFullRaise || previousMaxBet === 0) {
        this.dealer.setLastRaiseAmount(
          Math.max(currentBetAfter - previousMaxBet, this.match.bigBlind),
        )
        this.dealer.setLastRaiser(foundPlayer.id)
        this.dealer.clearActedPlayers()
      }
    }
    this.dealer.setPlayerActed(foundPlayer.id)

    this.log
      .Template({
        name: 'brakets',
        title: `ACTION:${actionType.toUpperCase()}`,
        date: true,
      })
      .R({
        torneoId: this.match.torneoId,
        handId: this.match.currentHandId,
        player: foundPlayer.name,
        playerCards: foundPlayer.cards,
        dealerCards: this.match.cardsDealer,
        added: addedChips,
        totalBet: currentBetAfter,
        newPot: this.dealer.getPot(),
      })

    this.communicator.msgBuilder(broadcastAction, 'public', foundPlayer, {
      displayMsg: `${foundPlayer.name} ${actionType === 'All-In' ? 'goes all-in' : check.kind === 'bet' ? 'bets' : 'raises to'} ${currentBetAfter}`,
      name: foundPlayer.name,
      bet: currentBetAfter,
    })
    Socket.broadcastToTorneo(this.match.torneoId, this.communicator.getMsg())
    this.emitter.emit('CONTINUE', thisSocket, TIMEOUTS.fast)
  }

  setRise = (thisSocket, chipsToBet) => {
    this.setBet(thisSocket, chipsToBet, 'setRise')
  }

  sendCurrentPrompt = (player) => {
    if (!player) return
    const sc = this.stepChecker
    if (!sc.checkStep('blindsBetting')) {
      return // blinds are posted by the server, there is no prompt
    } else if (!sc.checkStep('firstBetting')) {
      this.bettingCore(player, 'firstBetting', true)
    } else if (!sc.checkStep('flop_Bet_Step')) {
      this.bettingCore(player, 'flopBetting', true)
    } else if (!sc.checkStep('turn_Bet_Step')) {
      this.bettingCore(player, 'turnBetting', true)
    } else if (!sc.checkStep('river_Bet_Step')) {
      this.bettingCore(player, 'riverBetting', true)
    }
  }

  // Blinds and antes are forced bets: the server posts them when the hand
  // starts (GAM-002). A short stack posts what it has and is all-in.
  postBlinds = (thisSocket) => {
    if (this.stepChecker.checkStep('blindsBetting')) return
    const seats = this.match.handSeats().filter((p) => !p.folded && !p.left)
    const minPlayers = this.getMinPlayers()

    if (seats.length < minPlayers) {
      this.log
        .Template({
          name: 'brakets',
          title: 'MATCH:NOT_ENOUGH_PLAYERS',
          date: true,
        })
        .R({
          torneoId: this.match.torneoId,
          handId: this.match.currentHandId,
          activeCount: seats.length,
          totalCount: this.match.players.length,
        })
      if (seats.length === 1) this.winner(seats[0], true)
      return
    }

    const posts = []
    const ante = this.match.ante || 0
    if (ante > 0) {
      for (const p of seats) {
        const amount = Math.min(ante, p.chips)
        if (amount <= 0) continue
        // The ante is dead money: in the pot, not part of the street bet
        p.chips -= amount
        p.setHandContribution(p.getHandContribution() + amount)
        if (p.chips === 0) p.setAllIn(true)
        this.dealer.setPot(amount)
        posts.push({ playerId: p.id, name: p.name, type: 'ANTE', amount, isAllIn: p.isAllIn })
      }
    }

    const postBlind = (p, blind, type) => {
      const before = p.getCurrentBet()
      if (p.chips > 0) p.setTotalBet(before + blind)
      const amount = p.getCurrentBet() - before
      this.dealer.setPot(amount)
      p.setLastAction(`${type} $${amount}`)
      posts.push({ playerId: p.id, name: p.name, type, amount, isAllIn: p.isAllIn })
    }
    // The next hand's blinds rotate from this order (GAM-006)
    this.match.lastHandOrder = [...this.match.players]
    // Dead small blind (GAM-006): the previous big blind busted, so this hand
    // only the big blind is posted and it sits at index 0
    if (this.match.deadSmallBlind && seats.length > 2) {
      postBlind(seats[0], this.match.bigBlind, 'BB')
    } else {
      postBlind(seats[0], this.match.smallBlind, 'SB')
      postBlind(seats[1], this.match.bigBlind, 'BB')
    }

    this.dealer.setCurrentHighestBet(
      Math.max(...seats.map((p) => p.getCurrentBet())),
    )
    // Posting the BB is not a raise: the minimum raise starts at one big blind
    this.dealer.setLastRaiseAmount(this.match.bigBlind)
    this.dealer.setLastRaiser(null)
    this.dealer.clearActedPlayers()
    this.dealer.setLastActorId(null)
    this.match.activePlayerId = null
    this.stepChecker.grantStep('blindsBetting')

    this.log
      .Template({ name: 'brakets', title: 'MATCH:BLINDS_POSTED', date: true })
      .R({
        torneoId: this.match.torneoId,
        handId: this.match.currentHandId,
        posts: posts.map(({ name, type, amount, isAllIn }) => ({ name, type, amount, isAllIn })),
        pot: this.dealer.getPot(),
      })

    const blindText = posts
      .filter((p) => p.type !== 'ANTE')
      .map((p) => `${p.name} posts ${p.type} ${p.amount}`)
      .join(', ')
    this.communicator.msgBuilder('blindsPosted', 'public', null, {
      smallBlind: this.match.smallBlind,
      bigBlind: this.match.bigBlind,
      ante,
      posts,
      displayMsg: blindText,
    })
    Socket.broadcastToTorneo(this.match.torneoId, this.communicator.getMsg())
    this.emitter.emit('CONTINUE', thisSocket, TIMEOUTS.standard)
  }

  winner = (winnerData, isFold = false) => {
    if (this.stepChecker.checkStep('winner')) return

    this.stepChecker.grantStep('blindsBetting')
    this.stepChecker.grantStep('dealtPrivateCards')
    this.stepChecker.grantStep('firstBetting')
    this.stepChecker.grantStep('flop_Dealer_Hand')
    this.stepChecker.grantStep('flop_Check_Prize_Step')
    this.stepChecker.grantStep('flop_Bet_Step')
    this.stepChecker.grantStep('turn_Dealer_Hand')
    this.stepChecker.grantStep('turn_Check_Prize_Step')
    this.stepChecker.grantStep('turn_Bet_Step')
    this.stepChecker.grantStep('river_Dealer_Hand')
    this.stepChecker.grantStep('river_Check_Prize_Step')
    this.stepChecker.grantStep('river_Bet_Step')
    this.stepChecker.grantStep('finalHands')
    this.stepChecker.grantStep('showDown')
    this.stepChecker.grantStep('winner')

    this.match.activePlayerId = null
    this.match.handEndedByFold = !!isFold
    this.clearAutofold()

    let winnersInfo = winnerData

    if (winnersInfo && !Array.isArray(winnersInfo)) {
      winnersInfo = [winnersInfo]
    }

    if (!winnersInfo || winnersInfo.length === 0) {
      if (isFold) {
        // Find the only player who didn't fold
        const lastPlayer = this.match.players.find((p) => !p.folded)
        if (lastPlayer) {
          winnersInfo = [
            {
              name: lastPlayer.name,
              playerId: lastPlayer.id,
              pokerHand: 'High Card',
              prizeRank: 10,
            },
          ]
        }
      }

      if (!winnersInfo || winnersInfo.length === 0) {
        // Evaluate hands if not already done
        const dealerCards = this.dealer.getDealerCards()
        const playerEvaluations = this.match.players.map((p) => {
          let prize = p.folded
            ? { prizeRank: 11, pokerHand: 'folded' }
            : PokerCore.betterHand(dealerCards, p.cards)

          if (!prize) {
            prize = { prizeRank: 10, pokerHand: 'High Card' }
          }

          return {
            ...prize,
            name: p.name,
            playerId: p.id,
            gameId: p.gameId,
            chips: p.chips,
            playerCards: p.cards,
            folded: p.folded,
          }
        })
        winnersInfo = WinnerCore.Winner(playerEvaluations)
      }
    }

    // NORMALIZE: Ensure each entry has playerId and other expected fields
    // This handles cases where a Player object was passed directly
    const currentPot = this.dealer.getPot()
    winnersInfo = winnersInfo.map((w) => {
      const isPlayerObject = typeof w.getPlayerId === 'function'
      const pId = isPlayerObject ? w.id : w.playerId || w.id

      return {
        name: w.name,
        playerId: pId,
        pokerHand: isPlayerObject ? 'High Card' : w.pokerHand || 'High Card',
        prizeRank: isPlayerObject ? 10 : w.prizeRank || 10,
        handName: isPlayerObject ? 'High Card' : w.pokerHand || 'High Card',
        amount: 0,
      }
    })

    // === PAYOUT (official Texas Hold'em rules) ===
    // The pot is settled layer by layer (main pot + side pots). A player can
    // only win from each opponent up to the amount that opponent could match;
    // any unmatched portion of a bet is returned to its owner and can never
    // be won by the opponents.
    const showdownEvaluations = this.showdownEvaluations()

    const { payouts, earned, returned, layerSummaries } = distributePot(
      this.dealer.calculatePots(),
      showdownEvaluations,
      {
        isFold,
        fallbackWinnerIds: winnersInfo.map((w) => w.playerId),
        totalPot: currentPot,
        seatOrderOf: (id) =>
          this.match.players.find((p) => p.id === id)?.playerNumber || 0,
      },
    )

    for (const [playerId, amount] of payouts) {
      const player = this.match.players.find((p) => p.id === playerId)
      if (player) player.chips += amount
    }

    // Public winner list: players who actually WON chips (uncalled bet
    // returns are not wins and are not shown as such)
    const publicWinners = []
    for (const summary of layerSummaries) {
      if (summary.isUncalledReturn) continue
      for (const id of summary.winnerIds) {
        if (publicWinners.some((w) => w.playerId === id)) continue
        const evalData =
          showdownEvaluations.find((e) => e.playerId === id) ||
          winnersInfo.find((w) => w.playerId === id)
        const player = this.match.players.find((p) => p.id === id)
        publicWinners.push({
          name: evalData?.name || player?.name,
          playerId: id,
          pokerHand: evalData?.pokerHand || 'High Card',
          prizeRank: evalData?.prizeRank ?? 10,
          handName: evalData?.pokerHand || 'High Card',
          amount: earned.get(id) || 0,
        })
      }
    }
    if (publicWinners.length > 0) {
      winnersInfo = publicWinners
    } else {
      winnersInfo = winnersInfo.map((w) => ({
        ...w,
        amount: earned.get(w.playerId) || payouts.get(w.playerId) || 0,
      }))
    }

    const finalHands = this.dealer.getFinalHands()
    const pot = currentPot

    this.log
      .Template({ name: 'brakets', title: 'MATCH:HAND_RESULT', date: true })
      .R({
        torneoId: this.match.torneoId,
        handId: this.match.currentHandId,
        winners: winnersInfo.map((w) => w.name),
        pot,
        payouts: Object.fromEntries(payouts),
        returned: Object.fromEntries(returned),
        layers: layerSummaries,
        isFold,
        dealerCards: this.match.cardsDealer,
      })

    let displayMsg = ''
    const contestedLayers = layerSummaries.filter((s) => !s.isUncalledReturn)
    if (isFold) {
      const w = winnersInfo[0]
      displayMsg = `${w.name} wins ${w.amount || pot} (others folded)`
    } else if (contestedLayers.length <= 1 && winnersInfo.length === 1) {
      const w = winnersInfo[0]
      displayMsg = `${w.name} wins ${w.amount} with ${w.pokerHand}`
    } else if (contestedLayers.length <= 1) {
      displayMsg = `Split pot: ${winnersInfo.map((w) => `${w.name} win ${w.amount}`).join(', ')}`
    } else {
      displayMsg = contestedLayers
        .map((s, i) => {
          const names = s.winnerIds.map(
            (id) =>
              this.match.players.find((p) => p.id === id)?.name || 'Unknown',
          )
          const label = i === 0 ? 'main pot' : `side pot ${i}`
          return `${names.join(' & ')} win ${s.amount} (${label})`
        })
        .join(' — ')
    }
    for (const [id, amount] of returned) {
      const player = this.match.players.find((p) => p.id === id)
      if (player && amount > 0) {
        displayMsg += `. ${player.name} takes back ${amount} (uncalled bet)`
      }
    }

    this.communicator.msgBuilder('winner', 'public', null, {
      method: 'winner',
      displayMsg,
      winners: winnersInfo,
      allHands: finalHands,
      isFold,
      isTournamentWinner: false,
    })

    Socket.broadcastToTorneo(this.match.torneoId, this.communicator.getMsg())

    // Disconnected players with chips are still in the tournament (GAM-001)
    const playersWithChips = this.match.getPlayersWithChips()

    const isTournamentWinner = playersWithChips.length === 1

    if (isTournamentWinner) {
      this.match.awaitingManualNextRound = true
      // The champion is the last seated player with chips, who may not have
      // won this hand: a player who left keeps a live hand (GAM-005 R-04)
      const champion = playersWithChips[0]
      const championInfo = winnersInfo.find(
        (w) => w.playerId === champion.id,
      ) || { name: champion.name, playerId: champion.id, amount: champion.chips }
      this.winnerTournament([
        championInfo,
        ...winnersInfo.filter((w) => w.playerId !== champion.id),
      ])
    } else {
      this.winnerHand(winnersInfo, isFold, pot, finalHands)
    }

    this.match.waitingForNextRound = true

    // handCount is the 0-based index of the hand that just ended
    if (this.match.handsPlayed() % GAME_RULES.BLIND_INCREASE_INTERVAL === 0) {
      this.match.increaseBlinds()
    }

    if (!isTournamentWinner) {
      // Siempre intentamos ir a la siguiente ronda de forma automática, sea pública o privada
      // Si todos foldearon (isFold = true), reiniciamos en 2 segundos para agilizar el ritmo del juego
      const delay = isFold ? 2000 : TIMEOUTS.nextRound
      setTimeout(() => {
        this.emitter.emit('NEXT_ROUND')
      }, delay)
    }
  }

  winnerHand = (winnersInfo, isFold, pot, finalHands) => {
    if (!winnersInfo || winnersInfo.length === 0) {
      this.log
        .Template({ name: 'brakets', title: 'MATCH:WINNER', date: true })
        .R({ info: 'No winners to announce' })
      return
    }

    winnersInfo.forEach((winner, index) => {
      this.log
        .Template({
          name: 'brakets',
          title: `MATCH:POT_${index}_WINNER`,
          date: true,
        })
        .R({
          torneoId: this.match.torneoId,
          handId: this.match.currentHandId,
          winner: winner.name,
          potIndex: index,
          amount: winner.amount || pot,
          isFold,
        })
    })
  }

  winnerTournament = (winnersInfo) => {
    const winnerData = winnersInfo[0]
    // Everyone who played this tournament, not just who is left at the end
    const totalPlayers = Math.max(
      this.match.entrants.size,
      this.match.players.length,
    )

    const realPlayer = this.match.players.find(
      (p) => p.id === winnerData.playerId,
    )

    const winnerForCert = {
      ...winnerData,
      secretCode: realPlayer ? realPlayer.secretCode : '0000',
      amount: realPlayer ? realPlayer.chips : winnerData.amount || 0,
    }

    this.log
      .Template({
        name: 'brakets',
        title: 'MATCH:TOURNAMENT_WINNER',
        date: true,
      })
      .R({
        torneoId: this.match.torneoId,
        handId: this.match.currentHandId,
        winner: winnerForCert.name,
        playerId: winnerForCert.playerId,
        dealerCards: this.match.cardsDealer,
        chipsWon: winnerForCert.amount,
      })

    // Bots never get a certificate (GAM-003 R-04)
    const isBotWinner = realPlayer ? realPlayer.isBot : false
    const certificate = isBotWinner
      ? null
      : WinnerCertificate.registerWinner(
          this.match.torneoId,
          winnerForCert,
          totalPlayers,
        )

    const finalHands = this.dealer.getFinalHands()

    this.communicator.msgBuilder('winnerTournament', 'public', null, {
      method: 'winnerTournament',
      displayMsg: `${winnerForCert.name} wins the tournament!`,
      // Never broadcast the winner's secret code
      winner: (({ secretCode, ...rest }) => rest)(winnerForCert),
      isTournamentWinner: true,
      allHands: finalHands,
      certificate: certificate
        ? {
            code: certificate.code,
            torneoId: certificate.torneoId,
            date: certificate.date,
          }
        : null,
    })

    Socket.broadcastToTorneo(this.match.torneoId, this.communicator.getMsg())
  }

  bettingCore = (thisSocket, bettingFor, isRefresh = false) => {
    if (this.stepChecker.checkStep('winner')) return

    const activePlayers = this.match.getActivePlayers()

    if (activePlayers.length === 1) {
      this.winner(activePlayers[0], true)
      return
    }

    const maxBet = this.dealer.getCurrentHighestBet()
    const actedPlayers = this.dealer.getPlayersActed()
    const canActPlayers = activePlayers.filter((p) => !p.isAllIn)

    const steps = {
      firstBetting: 'firstBetting',
      flopBetting: 'flop_Bet_Step',
      turnBetting: 'turn_Bet_Step',
      riverBetting: 'river_Bet_Step',
    }

    if (
      !this.match.isRunout &&
      canActPlayers.length <= 1 &&
      activePlayers.length > 1
    ) {
      const p = canActPlayers[0]
      if (!p || (p.getCurrentBet() >= maxBet && actedPlayers.includes(p.id))) {
        this.match.isRunout = true
        this.stepChecker.grantStep('showDown')
        this.log
          .Template({ name: 'brakets', title: 'MATCH:RUNOUT', date: true })
          .R({
            torneoId: this.match.torneoId,
            handId: this.match.currentHandId,
            gameId: this.match.gameId,
            dealerCards: this.match.cardsDealer,
          })

        this.communicator.msgBuilder('runout', 'public', null, {
          displayMsg: 'All-in runout! Dealing remaining cards...',
          pot: this.dealer.getPot(),
        })
        Socket.broadcastToTorneo(
          this.match.torneoId,
          this.communicator.getMsg(),
        )
      }
    }

    if (this.match.isRunout) {
      this.stepChecker.grantStep(steps[bettingFor])
      return this.emitter.emit('CONTINUE', thisSocket)
    }

    // Pre-flop: the seat after the big blind (heads-up: the small blind).
    // Post-flop: the first seat after the button (heads-up: the big blind).
    // After someone acted, the turn moves on clockwise from them.
    const seats = this.match.handSeats()
    const n = seats.length
    const lastIdx = seats.findIndex((s) => s.id === this.dealer.getLastActorId())
    const start =
      lastIdx !== -1
        ? (lastIdx + 1) % n
        : bettingFor === 'firstBetting'
          ? n === 2 ? 0 : (this.match.deadSmallBlind ? 1 : 2) % n
          : n === 2 ? 1 : 0
    const sorted = [...seats.slice(start), ...seats.slice(0, start)]

    const playersToAct = sorted.filter(
      (p) =>
        !p.left &&
        !p.folded &&
        !p.isAllIn &&
        p.isStarted &&
        (p.getCurrentBet() < maxBet || !actedPlayers.includes(p.id)),
    )

    if (playersToAct.length === 0) {
      this.log
        .Template({
          name: 'brakets',
          title: 'MATCH:BETTING_FINISHED',
          date: true,
        })
        .R({
          torneoId: this.match.torneoId,
          handId: this.match.currentHandId,
          pot: this.dealer.getPot(),
          dealerCards: this.match.cardsDealer,
        })
      this.match.activePlayerId = null
      this.dealer.clearActedPlayers()
      this.dealer.setLastActorId(null)
      this.dealer.setCurrentHighestBet(0)
      this.dealer.setLastRaiseAmount(0)
      this.dealer.setLastRaiser(null)

      this.stepChecker.grantStep(steps[bettingFor])
      this.emitter.emit('CONTINUE', thisSocket, TIMEOUTS.collectChips)
    } else {
      const p = playersToAct[0]

      if (p.isSittingOut) {
        this.match.activePlayerId = p.id
        const canCheck = maxBet === 0 || p.getCurrentBet() === maxBet
        if (canCheck) {
          this.log
            .Template({ name: 'brakets', title: 'SITOUT:AUTO_CHECK', date: true })
            .R({ info: `Player ${p.name} auto-checked.` })
          this.setCheck({ id: p.id })
        } else {
          this.log
            .Template({ name: 'brakets', title: 'SITOUT:AUTO_FOLD', date: true })
            .R({ info: `Player ${p.name} auto-folded.` })
          this.fold({ id: p.id }, true)
        }
        return
      }

      if (!isRefresh && this.match.activePlayerId === p.id) return

      // A refresh (reconnect) re-sends the prompt but keeps the turn clock
      const isSameTurn = isRefresh && this.match.activePlayerId === p.id
      this.match.activePlayerId = p.id
      if (!isSameTurn) this.match.turnStartedAt = Date.now()

      if (p.lastAction !== 'Out') p.setLastAction('')

      let opts = []
      if (maxBet === 0) {
        opts = ['check', 'bet', 'fold']
      } else if (p.getCurrentBet() < maxBet) {
        // Already acted and facing only an incomplete all-in raise: no reopen
        opts = actedPlayers.includes(p.id)
          ? ['fold', 'call']
          : ['fold', 'call', 'raise']
      } else {
        opts = ['check', 'raise', 'fold']
      }

      this.log
        .Template({
          name: 'brakets',
          title: isRefresh ? 'MATCH:REFRESH_TURN' : 'MATCH:WAITING_PLAYER',
          date: true,
        })
        .R({
          torneoId: this.match.torneoId,
          handId: this.match.currentHandId,
          player: p.name,
          playerCards: p.cards,
          dealerCards: this.match.cardsDealer,
          options: opts,
          maxBetOnTable: maxBet,
          playerMaxPotential: p.chips + p.getCurrentBet(),
          playerBet: p.getCurrentBet(),
          playerChips: p.chips,
          actedPlayers: actedPlayers.map(
            (id) => this.match.players.find((pl) => pl.id === id)?.name,
          ),
        })

      this.communicator.msgBuilder(`bettingCore-${bettingFor}`, 'private', p, {
        messageForId: p.id,
        action: opts,
        displayMsg: 'Your turn',
        playerChips: p.chips,
        playerBet: p.getCurrentBet(),
        maxBetOnTable: maxBet,
      })
      Socket.sendToPlayer(this.match.torneoId, p,
        this.communicator.getMsg(),
      )
      this.communicator.msgBuilder(`bettingCore-${bettingFor}`, 'public', p, {
        messageForId: p.id,
        action: opts,
        displayMsg: `Waiting for ${p.name}`,
      })
      Socket.broadcastToTorneo(this.match.torneoId, this.communicator.getMsg())
      if (!isSameTurn) {
        this.startAutofold(
          p.connected ? this.match.autofoldDuration : TIMEOUTS.disconnectedTurn,
        )
      } else if (thisSocket?.id === p.id && p.connected) {
        // The active player came back: the rest of their normal turn
        this.startAutofold(this.remainingTurnTime())
      }
    }
  }

  dealerHand = (thisSocket, whatHand) => {
    this.dealer.dealCardsDealer(whatHand === 'flop' ? 3 : 1)
    const steps = {
      flop: 'flop_Dealer_Hand',
      turn: 'turn_Dealer_Hand',
      river: 'river_Dealer_Hand',
    }
    this.stepChecker.grantStep(steps[whatHand])

    this.log
      .Template({
        name: 'brakets',
        title: 'DEALER:STREET',
        date: true,
      })
      .R({
        torneoId: this.match.torneoId,
        handId: this.match.currentHandId,
        street: whatHand.toUpperCase(),
        dealerCards: this.match.cardsDealer,
        pot: this.dealer.getPot(),
      })

    this.communicator.msgBuilder(`dealerHand-${whatHand}`, 'public', null, {
      displayMsg: `Dealer deals the ${whatHand}`,
      pot: this.dealer.getPot(),
    })
    Socket.broadcastToTorneo(this.match.torneoId, this.communicator.getMsg())
    this.match.comms.sendOdds()
    this.emitter.emit('CONTINUE', thisSocket, TIMEOUTS.standard)
  }

  // Hands that compete for the pot: dealt in and not folded, always evaluated
  // from the final board (GAM-004 R-05). A player seated mid-hand holds no
  // cards and never competes.
  showdownEvaluations = () => {
    const dealerCards = this.dealer.getDealerCards()
    return this.match.players
      .filter((p) => !p.folded && p.cards?.length > 0)
      .map((p) => {
        let prize = PokerCore.betterHand(dealerCards, p.cards)
        if (!prize) prize = { prizeRank: 10, pokerHand: 'High Card' }
        return {
          ...prize,
          name: p.name,
          playerId: p.id,
          gameId: p.gameId,
          playerCards: p.cards,
          folded: false,
        }
      })
  }

  checkPrizes = (thisSocket) => {
    const cards = this.dealer.getDealerCards()
    const cardCount = cards.length

    if (cardCount >= 3) {
      this.match.players.forEach((p) => {
        // Only hands dealt into this hand: a player seated mid-hand has no
        // cards and the board alone is not their hand (GAM-004)
        if (!p || p.folded || !p.cards?.length) return
        p.setCurrentPrize(p.checkPrize(cards))
        // The hand name goes only to its owner (GAM-004 R-02)
        this.communicator.msgBuilder('handUpdate', 'private', p, {
          messageForId: p.id,
          ...p.getOwnHand(),
        })
        Socket.sendToPlayer(this.match.torneoId, p, this.communicator.getMsg())
      })
    }

    const steps = {
      3: 'flop_Check_Prize_Step',
      4: 'turn_Check_Prize_Step',
      5: 'river_Check_Prize_Step',
    }

    const stepToGrant = steps[cardCount]
    if (stepToGrant) {
      this.stepChecker.grantStep(stepToGrant)
    } else {
      // Emergency: If we're here but have wrong number of cards, we must still progress
      // to avoid infinite loops. We'll grant the next expected step.
      const sc = this.stepChecker
      if (!sc.checkStep('flop_Check_Prize_Step')) {
        sc.grantStep('flop_Check_Prize_Step')
      } else if (!sc.checkStep('turn_Check_Prize_Step')) {
        sc.grantStep('turn_Check_Prize_Step')
      } else if (!sc.checkStep('river_Check_Prize_Step')) {
        sc.grantStep('river_Check_Prize_Step')
      }
    }

    this.log
      .Template({
        name: 'brakets',
        title: 'DEALER:CHECK_PRIZES',
        date: true,
      })
      .R({
        torneoId: this.match.torneoId,
        handId: this.match.currentHandId,
        cardsCount: cardCount,
        dealerCards: cards,
      })

    this.emitter.emit('CONTINUE', thisSocket, TIMEOUTS.fast)
  }

  dealtPrivateCards = (thisSocket) => {
    try {
      this.dealer.dealCardsEachPlayer(GAME_RULES.INITIAL_CARDS_PER_PLAYER)
      this.match.registerEntrants()
      this.stepChecker.grantStep('dealtPrivateCards')
      this.dealer.clearActedPlayers()

      this.log
        .Template({
          name: 'brakets',
          title: 'DEALER:PRIVATE_CARDS',
          date: true,
        })
        .R({
          torneoId: this.match.torneoId,
          handId: this.match.currentHandId,
          players: this.match.players.map((p) => ({
            name: p.name,
            playerCards: p.cards,
          })),
          dealerCards: this.match.cardsDealer,
        })

      this.communicator.msgBuilder('dealtPrivateCards', 'public', null, {
        displayMsg: 'Cards dealt!',
      })
      Socket.broadcastToTorneo(this.match.torneoId, this.communicator.getMsg())

      for (const player of this.match.players) {
        this.communicator.msgBuilder('dealtPrivateCards', 'private', player, {})
        Socket.sendToPlayer(this.match.torneoId, player,
          this.communicator.getMsg(),
        )
      }
      this.match.comms.sendOdds()
      this.emitter.emit('CONTINUE', thisSocket, TIMEOUTS.standard)
    } catch (error) {
      console.error('Error in dealtPrivateCards:', error)
    }
  }

  setSitOut = (thisSocket, isSittingOut) => {
    const foundPlayer = this.match.players.find((p) => p.id === thisSocket.id)
    if (foundPlayer) {
      foundPlayer.isSittingOut = !!isSittingOut
      if (isSittingOut) {
        foundPlayer.consecutiveAutofolds = 0
        this.log
          .Template({ name: 'brakets', title: 'SITOUT:MANUAL', date: true })
          .R({
            info: `Player ${foundPlayer.name} sat out manually.`,
          })
      } else {
        this.log
          .Template({ name: 'brakets', title: 'SITOUT:RETURN', date: true })
          .R({
            info: `Player ${foundPlayer.name} returned to table.`,
          })
      }

      this.communicator.msgBuilder('playerSitOut', 'public', foundPlayer, {
        displayMsg: `${foundPlayer.name} is ${isSittingOut ? 'sitting out' : 'back in the game'}.`,
        isSittingOut: foundPlayer.isSittingOut,
      })
      Socket.broadcastToTorneo(this.match.torneoId, this.communicator.getMsg())

      if (!isSittingOut && this.match.idleAllSittingOut) {
        this.match.idleAllSittingOut = false
        this.match.waitingForNextRound = true
        this.match.nextRound()
        return
      }

      // Si es su turno y acaba de entrar a Sit Out, forzar el auto-check/fold
      if (isSittingOut && this.match.activePlayerId === foundPlayer.id) {
        this.clearAutofold()
        const maxBet = this.dealer.getCurrentHighestBet()
        const canCheck = maxBet === 0 || foundPlayer.getCurrentBet() === maxBet
        if (canCheck) {
          this.setCheck({ id: foundPlayer.id })
        } else {
          this.fold({ id: foundPlayer.id }, true)
        }
      }
    }
  }
}

module.exports = MatchActions
