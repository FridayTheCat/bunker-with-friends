// Build shared and server before running. Every test owns a fresh in-memory room.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { RoomManager } = require('../packages/server/dist/room')
const { GameEngine } = require('../packages/server/dist/game')
const { dealCards } = require('../packages/server/dist/cardEngine')
const { setupSockets } = require('../packages/server/dist/sockets')
const { Server } = require('socket.io')
const { io } = require('socket.io-client')

function fixture() {
  const rm = new RoomManager()
  rm.stop()
  const ge = new GameEngine(rm)
  const { room: r, player: h } = rm.joinRoom(undefined, 'Host')
  const [a, b, c] = ['Alpha', 'Bravo', 'Charlie'].map((n) => rm.joinRoom(r.code, n).player)
  ge.updateSettings(r, h.id, { minPlayers: 4 })
  ge.startGame(r, h.id)
  const give = (p, first, second = 'mutation') => {
    p.character.specialCardId = first
    p.character.specialCardId2 = second
    dealCards(p)
  }
  for (const p of r.players.values()) give(p, 'recon')
  const id = (p, i = 0) => Object.values(p.cards.slots)[i].instanceId
  const use = (p, t, key, i = 0) =>
    ge.cards.use(r, p, { instanceId: id(p, i), targetId: t?.id, key, votingId: r.votingId })
  const view = (p) => ge.getPlayerView(r, p.id)
  return { rm, ge, r, h, a, b, c, give, id, use, view }
}

test('Обмен вслепую, история раскрытия, связанные значения, защита от повтора', () => {
  const { ge, r, a, b, give, id, use } = fixture()
  give(a, 'exchange')
  const old = id(a)
  ge.reveal(r, b.id, ['trait'])
  ge.hideReveal(r, b.id, ['trait'])
  assert.throws(() => use(a, b, 'trait'))
  const original = b.character.trait
  b.character.trait = 'Другая черта'
  ge.reveal(r, b.id, ['trait'])
  ge.hideReveal(r, b.id, ['trait'])
  b.character.trait = original
  assert.throws(() => use(a, b, 'trait'))
  assert.throws(() => use(a, b, 'specialCard'))
  assert.throws(() => use(a, a, 'age'))
  assert.throws(() => ge.cards.use(r, b, { instanceId: old, targetId: a.id, key: 'age' }))
  const age = (p) => [p.character.age, p.character.height]
  const before = [age(b), age(a)]
  use(a, b, 'age')
  assert.deepEqual([age(a), age(b)], before)
  assert.throws(() => use(a, b, 'age'))
  assert.throws(() => ge.hideReveal(r, a.id, ['specialCard']))
})

test('Раскрытие блокирует скрытие только до завершения голосования', () => {
  const { ge, r, h, a, b, give, use } = fixture()
  give(a, 'reveal')
  assert.throws(() => use(a, b, 'specialCard'))
  use(a, b, 'age')
  assert.ok(b.revealed.age && b.revealed.height)
  ge.startVoting(r, h.id)
  ge.clearVotes(r, h.id)
  assert.throws(() => ge.hideReveal(r, b.id, ['age']))
  ge.endVoting(r, h.id)
  ge.hideReveal(r, b.id, ['age'])
  assert.equal(b.revealed.height, false)
})

test('Кража переносит весь рюкзак, пустой рюкзак нельзя украсть', () => {
  const { a, b, c, give, use } = fixture()
  give(a, 'theft')
  give(c, 'theft')
  b.character.backpack = 'A, B'
  const bag = a.character.backpack
  use(a, b)
  assert.equal(a.character.backpack, bag + ', A, B')
  assert.equal(b.character.backpack, '')
  assert.throws(() => use(c, b))
  assert.deepEqual(c.cardsUsed, [])
})

test('Подмена по entryId, мутация сохраняет карты и публичные категории', () => {
  const { ge, r, h, a, b, give, id, use, view } = fixture()
  give(a, 'substitute')
  ge.addCharacteristicValue(r, h.id, a.id, 'profession', undefined, true)
  const [first, second] = structuredClone(a.character.professions)
  const [slot1, slot2] = [id(a), id(a, 1)]
  ge.reveal(r, a.id, ['specialCard'])
  const hostOffer = view(h).players.find((p) => p.id === a.id).cardInfo.offers[0]
  assert.equal(hostOffer.professions[0].name, 'Профессия 1')
  ge.cards.use(r, a, { instanceId: slot1, entryId: second.entryId })
  assert.deepEqual(a.character.professions[0], first)
  assert.notEqual(a.character.professions[1].professionId, second.professionId)
  ge.reveal(r, a.id, ['health'])
  const prev = a.character
  use(a, null, undefined, 1)
  assert.notEqual(a.character, prev)
  assert.ok(a.revealed.health)
  assert.deepEqual([id(a), id(a, 1)], [slot1, slot2])
  assert.deepEqual(a.cardsUsed, ['substitute', 'mutation'])
  assert.notEqual(a.character.professions[0].professionId, b.character.professions[0].professionId)
  assert.notEqual(a.character.hobby, b.character.hobby)
  assert.notEqual(a.character.bigInventory, b.character.bigInventory)
})

test('Второй шанс, защита от повторного исключения, возвращение и реванш', () => {
  const { ge, r, h, a, b, c, give, use, view } = fixture()
  give(a, 'second_chance')
  give(b, 'return')
  assert.throws(() => use(b, a))
  assert.equal(ge.manualEliminate(r, h.id, a.id), false)
  assert.throws(() => ge.manualEliminate(r, h.id, a.id))
  ge.startVoting(r, h.id)
  ge.endVoting(r, h.id)
  assert.ok(ge.manualEliminate(r, h.id, a.id))
  const ch = a.character
  assert.throws(() => use(a, null, undefined, 1))
  use(b, a)
  assert.equal(a.character, ch)
  assert.equal(a.status, 'alive')
  assert.deepEqual(a.cardsUsed, ['second_chance'])
  assert.equal(r.seats, 2)
  ge.manualEliminate(r, h.id, a.id)
  ge.manualEliminate(r, h.id, c.id)
  ge.finishGame(r, h.id)
  assert.throws(() => use(b, null, undefined, 1))
  assert.equal(ge.getFullCharacters(r, h.id).length, 4)
  ge.undoFinish(r, h.id)
  assert.equal(view(b).me.cardHistory.length, 1)
  ge.finishGame(r, h.id)
  ge.resetToLobby(r, h.id)
  assert.equal(view(b).me.cardHistory.length, 0)
  assert.equal(view(b).me.cardInfo, undefined)
})

test('Голоса и активации скрыты. Последний голос с Перевесом, Иммунитет и Аннулирование', () => {
  const { ge, r, h, a, b, c, give, id, use, view } = fixture()
  give(a, 'immunity')
  give(b, 'annul')
  give(c, 'swing')
  ge.startVoting(r, h.id)
  use(a)
  use(b)
  ge.vote(r, a.id, b.id)
  ge.vote(r, b.id, a.id)
  ge.vote(r, h.id, a.id)
  assert.deepEqual(view(h).voteCounts, {})
  assert.equal(view(h).players.find((p) => p.id === a.id).voteTarget, null)
  assert.equal(JSON.stringify(view(h)).includes(id(a)), false)
  assert.equal(
    view(h).log.some((e) => e.action === 'Спецкарта'),
    false
  )
  ge.vote(r, c.id, b.id, [id(c)], r.votingId)
  assert.equal(r.voting, false)
  assert.deepEqual(view(h).voteCounts, { [a.id]: 0, [b.id]: 2 })
  assert.deepEqual(view(h).pendingElimination, [b.id])
  assert.throws(() => ge.manualEliminate(r, h.id, a.id))
  ge.clearVotes(r, h.id)
  assert.deepEqual(a.cardsUsed, ['immunity'])
  assert.ok(ge.manualEliminate(r, h.id, a.id, true))
})

test('Несовместимость защит и атомарность голосования, сброс и повтор старого запроса', () => {
  const { ge, r, h, a, b, give, id, use } = fixture()
  give(a, 'immunity', 'annul')
  give(b, 'swing')
  ge.startVoting(r, h.id)
  const old = r.votingId
  assert.throws(() => ge.vote(r, a.id, b.id, [id(a), id(a, 1)], old))
  assert.equal(r.votes.size, 0)
  use(a)
  assert.throws(() => use(a, null, undefined, 1))
  ge.voteBan(r, h.id, b.id)
  assert.throws(() => use(b))
  ge.clearVotes(r, h.id)
  assert.throws(() => ge.vote(r, a.id, b.id, [id(a)], old))
  assert.equal(a.cards.slots.specialCard.status, 'ready')
  use(a)
  ge.endVoting(r, h.id)
  assert.deepEqual(a.cardsUsed, ['immunity'])
  assert.deepEqual(r.finalTally.candidates, [])
})

test('Ведущий управляет публичными картами. Восстановление меняет идентификатор', () => {
  const { ge, r, h, a, b, give, id, use } = fixture()
  give(a, 'theft')
  const old = id(a)
  const request = { action: 'use', playerId: a.id, card: { instanceId: old, targetId: b.id } }
  assert.throws(() => ge.cards.manage(r, h, request))
  ge.reveal(r, a.id, ['specialCard'])
  assert.throws(() => ge.cards.manage(r, b, request))
  ge.cards.manage(r, h, { action: 'block', playerId: a.id, blocked: true })
  assert.throws(() => use(a, b))
  ge.cards.manage(r, h, { action: 'block', playerId: a.id, blocked: false })
  ge.cards.manage(r, h, request)
  ge.cards.manage(r, h, { action: 'restore', playerId: a.id, instanceId: old })
  assert.notEqual(id(a), old)
  assert.throws(() => ge.cards.manage(r, h, request))
})

test('Socket.IO — приватная разведка, заметки, переподключение и голос с картой', async (t) => {
  const { rm, ge, r, h, a, b, id, give } = fixture()
  give(a, 'recon', 'swing')
  const server = new Server()
  setupSockets(server, rm, ge)
  const http = require('node:http').createServer()
  server.attach(http)
  await new Promise((done) => http.listen(0, '127.0.0.1', done))
  const sockets = []
  t.after(() => {
    sockets.forEach((s) => s.close())
    server.close()
  })
  const connect = async (p) => {
    const s = io('http://127.0.0.1:' + http.address().port, { transports: ['websocket'], reconnection: false })
    sockets.push(s)
    s.on('state', ({ view }) => {
      s.latest = view
    })
    s.ask = (name, data) => s.timeout(3000).emitWithAck(name, data)
    assert.ok((await s.ask('reconnect', { token: p.token })).ok)
    return s
  }
  const host = await connect(h)
  const player = await connect(a)
  const marker = 'PRIVATE-TRAIT-ONLY'
  ge.setCharacteristicValue(r, h.id, b.id, 'trait', marker)
  await player.ask('save_note', { note: 'PRIVATE-NOTE' })
  const request = { instanceId: id(a), targetId: b.id, key: 'trait' }
  assert.ok((await player.ask('use_card', request)).ok)
  assert.equal((await player.ask('use_card', request)).ok, false)
  assert.ok(player.latest.me.cardHistory[0].details.includes(marker))
  assert.equal((await host.ask('get_full_characters', {})).ok, false)
  player.close()
  const back = await connect(a)
  assert.ok(back.latest.me.cardHistory[0].details.includes(marker))
  await host.ask('host_action', { type: 'start_voting', payload: {} })
  const cast = new Promise((resolve) => host.once('vote_cast', resolve))
  assert.ok((await back.ask('vote', { targetId: b.id, cards: [id(a, 1)], votingId: r.votingId })).ok)
  assert.equal('votedFor' in (await cast), false)
  assert.doesNotMatch(JSON.stringify(host.latest), /PRIVATE-NOTE|PRIVATE-TRAIT-ONLY/)
  assert.deepEqual(host.latest.voteCounts, {})
  await host.ask('host_action', { type: 'end_voting', payload: {} })
  assert.equal(host.latest.voteCounts[b.id], 2)
})
