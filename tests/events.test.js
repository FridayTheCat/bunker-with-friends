const { test } = require('node:test')
const assert = require('node:assert/strict')
const shared = require('@bunker/shared')
const { RoomManager } = require('../packages/server/dist/room')
const { GameEngine } = require('../packages/server/dist/game')
const { replaceCard } = require('../packages/server/dist/cardEngine')

function fixture(opts = {}, packId = 'base') {
  const rm = new RoomManager()
  rm.stop()
  const { room: r, player: h } = rm.joinRoom(undefined, 'Host')
  const g = new GameEngine(rm)
  const [p, q, t] = ['Alex', 'Sam', 'Drew'].map((name) => rm.joinRoom(r.code, name).player)
  g.updateSettings(r, h.id, { minPlayers: 4, packId, events: { choices: true, critical: true, ...opts } })
  g.startGame(r, h.id)
  const act = (who, data) => g.events.act(r, who, shared.eventCommand.parse({ eventId: r.events.active?.id, ...data }))
  const start = (id, difficulty) => act(h, { type: 'start', id, difficulty })
  const view = (who) => g.getPlayerView(r, who.id).events
  const set = (player, name, months) => {
    const prof = shared.getPack(packId).professions.find((x) => x.name === name)
    const e = { entryId: crypto.randomUUID(), professionId: prof.id, experienceMonths: months }
    player.character.professions = [e]
    return e.entryId
  }
  return { g, r, h, p, q, t, act, start, view, set, rm }
}
test('Both packs: all skill links, equipment and 60 events are valid', () => {
  for (const data of shared.listPacks()) {
    assert.deepEqual(shared.validatePack(data), [])
    assert.equal(data.events.length, 60)
    for (const p of data.professions) {
      assert.equal(Object.keys(p.abilities).length, 4)
      for (const a of Object.values(p.abilities)) {
        assert.ok(shared.effectTexts[a.effect])
        assert.doesNotMatch(a.name, /тестовое/)
      }
    }
    for (const item of [...data.bigInventory, ...data.backpack, ...data.hobbies, ...data.bunker.contents])
      assert.ok(shared.skillNames[item.skill])
  }
})
test('Every event and every outcome resolves, including each route', () => {
  for (const e of shared.BASE_PACK.events) {
    for (const [index, route] of (e.routes ?? [null]).entries()) {
      for (let level = 0; level < 4; level++) {
        const { g, r, h, p, q, start, act } = fixture()
        if (e.id === 'station') r.bunker.features.push('Связь со станцией')
        if (e.requires) r.bunker.contents.push(shared.BASE_PACK.bunker.contents.find((x) => x.id === e.requires).name)
        if (e.id === 'exiles') g.manualEliminate(r, h.id, q.id, true)
        start(e.id)
        if (route) act(h, { type: 'commitRoute', index })
        const targetId = e.id === 'exiles' ? q.id : p.id
        act(h, { type: 'finish', level, targetId, secondTargetId: q.id })
        assert.equal(r.events.active, undefined)
        assert.equal(r.events.history.length, 1)
        assert.ok(r.seats >= 2 && r.seats < 4)
        assert.ok(r.events.history[0].changes.every(Boolean), e.id)
      }
    }
  }
})
test('Reserved gear and profession cannot be stolen, changed or used twice. Cancel refunds both', () => {
  const { r, g, h, p, q, act, start, view, set } = fixture()
  const id = set(p, 'Инженер-механик', 61)
  p.character.backpack = 'Изолента, Чай'
  replaceCard(q, 'specialCard', 'theft')
  start('vent', 4)
  const eventId = r.events.active.id
  assert.throws(() => g.finishGame(r, h.id), /событие/)
  assert.throws(() => g.startVoting(r, h.id), /событие/)
  assert.throws(() => act(p, { type: 'finish' }))
  const item = view(p).active.offers.find((x) => x.label === 'Изолента').id
  const main = id
  const help = () => act(p, { type: 'contribute', main, item })
  help()
  assert.throws(help)
  assert.throws(() => g.cards.use(r, q, { instanceId: q.cards.slots.specialCard.instanceId, targetId: p.id }))
  assert.throws(() => g.setCharacteristicValue(r, h.id, p.id, 'стаж', '13'))
  assert.throws(() => g.swapCharacteristic(r, h.id, p.id, q.id, 'profession'))
  assert.equal(view(q).active.entries.find((x) => x.name === p.name).label, 'Механика')
  assert.equal(view(q).active.entries.find((x) => x.name === p.name).points, 3)
  assert.ok(!JSON.stringify(view(q).active.entries).includes('Инженер'))
  act(p, { type: 'ability', effect: 'repair', entryId: id })
  act(h, { type: 'cancel' })
  assert.equal(p.character.backpack, 'Изолента, Чай')
  assert.deepEqual(r.events.spent, [])
  start('vent', 4)
  assert.throws(() => act(p, { eventId, type: 'contribute', main, item }))
  help()
  act(p, { type: 'ability', effect: 'repair', entryId: id })
  act(h, { type: 'finish' })
  assert.equal(p.character.backpack, 'Чай')
  assert.deepEqual(r.events.spent, [id])
  assert.equal(view(p).talents[0].status, 'Использовано')
  assert.ok(!p.revealed.profession)
  assert.equal(p.revealed['professionAbility:' + id], true)
  assert.throws(() => act(h, { type: 'finish' }))
})
test('Private result, admin restore, ability follows entry across swaps, substitutions and mutations', () => {
  const { g, r, h, p, q, act, view, set } = fixture()
  const id = set(p, 'Хирург', 13)
  const action = { type: 'ability', entryId: id, effect: 'inspect', targets: [q.id] }
  act(p, action)
  assert.throws(() => act(p, action))
  assert.equal(view(h).privateLog.length, 0)
  assert.ok(view(p).privateLog[0].includes(q.character.health))
  assert.equal(
    r.log.some((x) => x.details.includes(q.character.health)),
    false
  )
  assert.ok(!p.revealed['professionAbility:' + id])
  g.swapCharacteristic(r, h.id, p.id, q.id, 'profession')
  assert.equal(view(q).talents[0].status, 'Использовано')
  replaceCard(q, 'specialCard', 'substitute')
  g.cards.use(r, q, { instanceId: q.cards.slots.specialCard.instanceId })
  assert.ok(r.events.spent.includes(q.character.professions[0].entryId))
  replaceCard(q, 'specialCard2', 'mutation')
  g.cards.use(r, q, { instanceId: q.cards.slots.specialCard2.instanceId })
  assert.ok(r.events.spent.includes(q.character.professions[0].entryId))
  act(h, { type: 'manage', mode: 'restore', playerId: q.id, index: 0 })
  assert.ok(!r.events.spent.includes(q.character.professions[0].entryId))
})
test('Treatment preserves body build. Teaching unlocks ability without restoring spent actions', () => {
  const { r, h, p, q, t, set, act, view } = fixture()
  const id = set(p, 'Хирург', 100)
  q.character.health = 'Астма (средняя) · телосложение: Худощавое'
  act(p, { type: 'ability', entryId: id, effect: 'cure', targets: [q.id] })
  assert.equal(q.character.health, 'Идеально здоров · телосложение: Худощавое')
  const teacher = set(t, 'Учитель истории', 80)
  set(h, 'Психолог', 4)
  assert.ok(!view(h).talents[0].effect)
  act(t, { type: 'ability', entryId: teacher, effect: 'mentor', targets: [h.id] })
  assert.equal(view(h).talents[0].effect, 'readFear')
  assert.ok(r.events.spent.includes(id))
})
test('Separate votes, spectators, ties and seats under pressure', () => {
  const { g, rm, r, h, p, q, start, act, view } = fixture()
  const spectator = rm.joinRoom(r.code, 'Later').player
  start('last')
  assert.throws(() => act(spectator, { type: 'route', index: 0 }))
  act(p, { type: 'route', index: 0 })
  act(q, { type: 'route', index: 1 })
  assert.equal(r.votes.size, 0)
  assert.throws(() => act(h, { type: 'commitRoute' }))
  act(p, { type: 'route', index: 1 })
  act(h, { type: 'commitRoute' })
  assert.equal(view(q).active.route, 1)
  q.character.health = p.character.health = 'Астма (средняя)'
  assert.throws(() => act(h, { type: 'finish', level: 2, targetId: q.id, secondTargetId: q.id }))
  act(h, { type: 'finish', level: 2, targetId: q.id, secondTargetId: p.id })
  assert.equal(q.character.health, 'Астма (лёгкая)')
  assert.equal(p.character.health, q.character.health)
  start('cavein')
  act(h, { type: 'finish', level: 3 })
  assert.equal(r.seats, 3)
  g.manualEliminate(r, h.id, q.id, true)
  g.finishGame(r, h.id)
  g.resetToLobby(r, h.id)
  assert.equal(view(q), undefined)
})
test('Automatic frequency and disabled features', () => {
  for (const frequency of ['each', 'second', 'vote', 'manual']) {
    const { g, r, h, p, q } = fixture({ frequency })
    if (frequency === 'vote') {
      g.startVoting(r, h.id)
      g.endVoting(r, h.id)
    } else g.manualEliminate(r, h.id, p.id, true)
    if (frequency === 'second') {
      assert.equal(r.events.active, undefined)
      g.manualEliminate(r, h.id, q.id, true)
    }
    assert.equal(!!r.events.active, frequency !== 'manual')
  }
  const { r, h, act, start, set, p } = fixture({ enabled: false, abilities: false })
  assert.throws(() => start('vent'))
  assert.throws(() => act(p, { type: 'ability', entryId: set(p, 'Хирург', 13), effect: 'inspect', targets: [h.id] }))
  assert.equal(r.events.active, undefined)
})

test('Every unique talent can be activated, resolves and spends a single charge', () => {
  const seen = new Set()
  const months = { amateur: 13, experienced: 25, professional: 61, expert: 121 }
  const events = {
    help: 'sleep',
    master: 'sleep',
    diagnose: 'vent',
    repair: 'vent',
    rally: 'vent',
    defend: 'raid',
    repel: 'raid',
    unity: 'panic',
    improvise: 'panic',
    inspire: 'panic',
    coach: 'panic'
  }
  for (const prof of shared.BASE_PACK.professions)
    for (const [tier, { effect }] of Object.entries(prof.abilities)) {
      if (seen.has(effect)) continue
      const { r, p, q, h, act, start, view, set } = fixture()
      const entryId = set(p, prof.name, months[tier])
      set(q, 'Хирург', 4)
      p.character.hobby = q.character.hobby = 'Рыбалка (Любитель)'
      q.character.health = 'Астма (средняя)'
      q.character.phobia = 'Темнота (выраженная)'
      r.bunker.food = 'scarce'
      r.events.damaged.push('Сейф')
      if (events[effect]) start(events[effect], 4)
      if (effect === 'inspire' || effect === 'coach') act(q, { type: 'contribute', main: 'labor' })
      if (effect === 'defend') act(p, { type: 'contribute', main: entryId })
      const talent = view(p).talents[0]
      assert.equal(talent.status, undefined, effect)
      const command = {
        type: 'ability',
        effect,
        entryId,
        targets: talent.limit ? [talent.choices.find((x) => x.id === q.id)?.id ?? talent.choices[0].id] : []
      }
      act(p, command)
      if (effect === 'choose') {
        assert.equal(talent.choices.length, 0)
        assert.ok(r.events.spent.includes(entryId))
        const options = view(p).talents[0].choices
        assert.equal(options.length, 3)
        assert.equal(view(q).privateLog.length, 0)
        act(p, { ...command, targets: [options[2].id] })
        assert.equal(r.events.deck[0], options[2].id)
      }
      if (events[effect]) {
        assert.ok(
          view(p).active.entries.some((x) => x.name === p.name && x.label === 'Особая помощь' && x.points > 0),
          effect
        )
        act(h, { type: 'finish' })
      }
      assert.deepEqual(r.events.spent, [entryId], effect)
      assert.throws(() => act(p, command), /Использовано/)
      seen.add(effect)
    }
  assert.equal(seen.size, Object.keys(shared.effectTexts).length)
})

test('The station is unlocked by radio, then extends the whole stay interval', () => {
  const { h, r, start, view, act } = fixture()
  r.bunker.stayDuration = '2-3 года'
  assert.throws(() => start('station'))
  start('radio')
  act(h, { type: 'finish', level: 3 })
  assert.equal(view(h).deck[0].id, 'station')
  start('station')
  act(h, { type: 'finish', level: 3 })
  assert.equal(r.bunker.stayDuration, '25–37 мес.')
  assert.throws(() => start('station'))
})

test('Removing the last item keeps the game view available to the owner of Theft', () => {
  const { g, r, h, p, q, view } = fixture()
  replaceCard(q, 'specialCard', 'theft')
  p.character.backpack = 'Изолента'
  g.removeCharacteristicValue(r, h.id, p.id, 'backpack', 'Изолента')
  assert.ok(view(q))
  assert.equal(p.character.backpack, '')
})
test('Return cannot take the only target away from the exiles vote', () => {
  const { g, r, h, p, q, start, act } = fixture()
  g.manualEliminate(r, h.id, p.id, true)
  replaceCard(q, 'specialCard', 'return')
  start('exiles')
  act(h, { type: 'commitRoute', index: 0 })
  assert.throws(() => g.cards.use(r, q, { instanceId: q.cards.slots.specialCard.instanceId, targetId: p.id }), /событи/)
  assert.equal(q.cards.slots.specialCard.status, 'ready')
  act(h, { type: 'finish', targetId: p.id })
  assert.equal(p.status, 'alive')
})
test('Publicly offered items stay ineligible for blind exchange after cancellation', () => {
  const { g, r, p, q, h, start, act, view } = fixture()
  replaceCard(q, 'specialCard', 'exchange')
  p.character.backpack = 'Изолента'
  q.character.backpack = 'Чай'
  const exchange = () =>
    g.cards.use(r, q, { instanceId: q.cards.slots.specialCard.instanceId, targetId: p.id, key: 'backpack' })
  start('vent')
  act(p, { type: 'contribute', item: view(p).active.offers.find((x) => x.kind === 'backpack').id })
  act(h, { type: 'cancel' })
  assert.throws(exchange)
  assert.equal(p.character.backpack, 'Изолента')
})
test('Eliminations during voting trigger events in order only after vote closure', () => {
  for (const frequency of ['each', 'second']) {
    const { g, r, p, q, h, act } = fixture({ frequency })
    r.events.deck = ['vent', 'panic', 'raid']
    g.startVoting(r, h.id)
    for (const player of [p, q]) g.manualEliminate(r, h.id, player.id, true)
    assert.equal(r.events.active, undefined)
    g.endVoting(r, h.id)
    assert.equal(r.events.active?.event.id, 'vent')
    act(h, { type: 'finish', level: 2 })
    if (frequency === 'each') {
      assert.equal(r.events.active?.event.id, 'panic')
      act(h, { type: 'cancel' })
    }
    assert.equal(r.events.active, undefined)
    assert.equal(r.events.eliminations, 2)
  }
})
test('No hidden substitute consequence when equipment cannot be broken or repaired', () => {
  const { r, start, act, h } = fixture()
  r.bunker.contents = []
  r.bunker.stayDuration = '6 месяцев'
  for (const [id, level] of [
    ['rot', 1],
    ['tools', 2]
  ]) {
    start(id)
    act(h, { type: 'finish', level })
    assert.deepEqual(r.events.history.at(-1).changes, ['Без изменений'])
  }
  assert.equal(r.bunker.stayDuration, '6 месяцев')
  assert.deepEqual(r.bunker.contents, [])
})

test('The bodyguard protects a player once, independently of display name', () => {
  const { g, r, p, q, h, act, set, view } = fixture()
  const entryId = set(p, 'Егерь', 61)
  act(p, { type: 'ability', effect: 'escort', entryId, targets: [q.id] })
  q.name = 'Новое имя'
  assert.deepEqual(view(h).wards, ['Телохранитель · Новое имя'])
  q.character.backpack = 'Чай'
  for (const [who, expected] of [
    [h, 'Чай'],
    [p, '']
  ]) {
    replaceCard(who, 'specialCard', 'theft')
    g.cards.use(r, who, { instanceId: who.cards.slots.specialCard.instanceId, targetId: q.id })
    assert.equal(q.character.backpack, expected)
    assert.deepEqual(view(h).wards, [])
  }
})
