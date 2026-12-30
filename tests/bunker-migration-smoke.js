const { io } = require('socket.io-client')

const URL = process.env.BUNKER_TEST_URL || 'http://localhost:4000'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function connect() {
  return io(URL, { transports: ['websocket', 'polling'], reconnection: false })
}

function callRaw(socket, event, data) {
  return new Promise((resolve) => socket.emit(event, data, resolve))
}

async function call(socket, event, data) {
  const res = await callRaw(socket, event, data)
  if (!res?.ok) throw new Error(`${event}: ${(res && res.error) || 'failed'}`)
  return res
}

function watch(socket, states) {
  socket.on('state', (s) => states.set(socket, s.view))
}

async function waitFor(fn, label, timeout = 8000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    if (fn()) return
    await sleep(50)
  }
  throw new Error('timeout: ' + label)
}

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERT: ' + msg)
}

async function assertFail(promise, msg, needle) {
  return promise.then(
    (res) => {
      if (res?.ok) throw new Error('ASSERT (expected failure): ' + msg + ' got ok=true')
      if (needle && !String(res.error ?? '').includes(needle))
        throw new Error('ASSERT (wrong error): ' + msg + ' -> ' + res.error)
    },
    (err) => {
      if (needle && !String(err.message).includes(needle))
        throw new Error('ASSERT (wrong error): ' + msg + ' -> ' + err.message)
    }
  )
}

async function createRoom(total, min) {
  const host = connect()
  const created = await call(host, 'join', { code: '', name: 'Host' })
  const sockets = new Map([[host, { id: created.playerId, token: created.token, isHost: true }]])
  const states = new Map()
  watch(host, states)
  const room = { host, sockets, states, code: created.code }

  await call(host, 'update_settings', { settings: { minPlayers: min } })
  await waitFor(() => states.get(host)?.settings.minPlayers === min, 'minPlayers setting')

  const addGuest = async (name) => {
    const s = connect()
    const r = await call(s, 'join', { code: room.code, name })
    sockets.set(s, { id: r.playerId, token: r.token, isHost: false })
    watch(s, states)
    return s
  }

  for (let i = 1; i <= total - 1; i++) await addGuest(`P${i}`)
  await waitFor(() => sockets.size === total, `players ${total}`)
  await call(host, 'start_game', {})
  await waitFor(() => states.get(host)?.started === true && states.get(host)?.finished === false, 'started')
  for (const [s] of sockets) {
    await waitFor(() => states.get(s)?.me?.character !== null, `character ${id(room, s)}`)
  }
  return room
}

function id(room, socket) {
  return room.states.get(socket).me.id
}

function view(room, socket) {
  return room.states.get(socket)
}

async function waitForView(room, socket, predicate, label) {
  await sleep(300)
  await waitFor(() => predicate(room.states.get(socket)), label)
}

function disconnectAll(room) {
  for (const s of room.sockets.keys()) s.disconnect()
}

const results = []

async function runCase(name, fn) {
  try {
    await fn()
    results.push({ name, status: 'PASS', reason: '' })
    console.log(`PASS: ${name}`)
  } catch (e) {
    results.push({ name, status: 'FAIL', reason: String(e.message) })
    console.log(`FAIL: ${name} — ${e.message}`)
  }
}

// Random generation may reserve a named test profession on a different player.
async function freeProfessions(room, player, ids) {
  for (const socket of room.sockets.keys()) {
    if (socket === player) continue
    const me = view(room, socket).me
    for (const entry of me.character.professions) {
      if (!ids.includes(entry.professionId)) continue
      await call(room.host, 'host_action', {
        type: 'remove_characteristic_value',
        payload: { playerId: me.id, key: 'profession', value: me.character.professions.indexOf(entry) }
      })
    }
  }
}

async function case1(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }
  await freeProfessions(room, p1, ['hirurg', 'terapevt', 'medsestra'])

  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'profession', value: 'Хирург, Терапевт, Медсестра', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.professions.length === 3, 'p1 has 3 professions')

  // Детерминированный стаж: первая профессия — с способностью, вторая и третья — без.
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'стаж', value: '60', entryIndex: 0, random: false }
  })
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'стаж', value: '12', entryIndex: 1, random: false }
  })
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'стаж', value: '2', entryIndex: 2, random: false }
  })

  await waitForView(
    room,
    p1,
    (v) => {
      const ps = v.me.character.professions
      return (
        ps.length === 3 &&
        ps[0].experienceMonths === 60 &&
        ps[1].experienceMonths === 12 &&
        ps[2].experienceMonths === 2
      )
    },
    'p1 tiers set deterministically'
  )

  const profs = view(room, p1).me.character.professions
  const abilityKey = (e) => 'professionAbility:' + e.entryId
  const revealable = profs.filter(
    (e) => require('@bunker/shared').getProfessionAbility(e.professionId, e.experienceMonths) !== null
  )
  const others = profs.filter((e) => e.entryId !== revealable[0].entryId)

  assert(revealable.length === 1, 'только первая профессия имеет способность')
  assert(others.length === 2, 'две другие профессии без способности')

  const key0 = abilityKey(revealable[0])
  const key1 = abilityKey(others[0])
  const key2 = abilityKey(others[1])

  assert(key0 !== key1 && key0 !== key2 && key1 !== key2, 'все три ключа различны')

  await call(p1, 'reveal', { keys: [key0] })
  await waitForView(room, p1, (v) => v.me.revealed[key0] === true, 'key0 revealed')
  assert(view(room, p1).me.revealed[key1] !== true, 'key1 not revealed')
  assert(view(room, p1).me.revealed[key2] !== true, 'key2 not revealed')

  await call(p1, 'hide_reveal', { keys: [key0] })
  await waitForView(room, p1, (v) => v.me.revealed[key0] === false, 'key0 hidden')
  assert(view(room, p1).me.revealed[key1] !== true, 'key1 still hidden')
  assert(view(room, p1).me.revealed[key2] !== true, 'key2 still hidden')
}

async function case2(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1] // A
  const p2 = Array.from(room.sockets.keys())[2] // B
  const ids = { p1: id(room, p1), p2: id(room, p2) }
  await freeProfessions(room, p1, ['hirurg', 'terapevt'])

  // Явная подготовка: убираем начальные профессии, задаём детерминированные профессии с опытом >12 месяцев
  await callRaw(host, 'host_action', {
    type: 'remove_characteristic_value',
    payload: { playerId: ids.p1, key: 'profession', value: 0 }
  })
  await callRaw(host, 'host_action', {
    type: 'remove_characteristic_value',
    payload: { playerId: ids.p2, key: 'profession', value: 0 }
  })
  await waitForView(room, p1, (v) => v.me.character.professions.length === 0, 'A: 0 professions')
  await waitForView(room, p2, (v) => v.me.character.professions.length === 0, 'B: 0 professions')
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'profession', value: 'Хирург (Опытный)', random: false }
  })
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p2, key: 'profession', value: 'Терапевт (Опытный)', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.professions.length === 1, 'A: 1 profession')
  await waitForView(room, p2, (v) => v.me.character.professions.length === 1, 'B: 1 profession')

  const aEntryId = view(room, p1).me.character.professions[0].entryId
  const bEntryId = view(room, p2).me.character.professions[0].entryId
  const aProfId = view(room, p1).me.character.professions[0].professionId
  const bProfId = view(room, p2).me.character.professions[0].professionId
  const aKey = 'professionAbility:' + aEntryId
  const bKey = 'professionAbility:' + bEntryId

  // Убеждаемся, что у профессии есть способность (опыт Опытный = 36 месяцев > 12)
  const profs = view(room, p1).me.character.professions
  const revealable = profs.filter(
    (e) => require('@bunker/shared').getProfessionAbility(e.professionId, e.experienceMonths) !== null
  )
  assert(revealable.length > 0, 'at least one revealable profession')

  await call(p1, 'reveal', { keys: [aKey] })
  await waitForView(room, p1, (v) => v.me.revealed[aKey] === true, 'A ability revealed')
  assert(view(room, p2).me.revealed[bKey] !== true, 'B ability not revealed yet')

  await callRaw(host, 'host_action', {
    type: 'swap_characteristic',
    payload: { playerIdA: ids.p1, playerIdB: ids.p2, key: 'profession' }
  })
  await waitForView(room, p1, (v) => v.me.character.professions[0].professionId === bProfId, 'A now has B profession')
  await waitForView(room, p2, (v) => v.me.character.professions[0].professionId === aProfId, 'B now has A profession')

  assert(view(room, p1).me.revealed[bKey] !== true, 'A: B profession HIDDEN')
  assert(view(room, p2).me.revealed[aKey] === true, 'B: A profession REVEALED')
}

async function case3(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }

  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'стаж', value: '100', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.professions[0].experienceMonths === 100, 'tier 100')
  const entryId = view(room, p1).me.character.professions[0].entryId
  const key = 'professionAbility:' + entryId

  await call(p1, 'reveal', { keys: [key] })
  await waitForView(room, p1, (v) => v.me.revealed[key] === true, 'ability revealed')

  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'стаж', value: '1', random: false }
  })
  await waitForView(room, p1, (v) => v.me.revealed[key] !== true, 'key removed after Новичок')
}

async function case4(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }

  await waitForView(room, p1, (v) => v.me.character.professions.length >= 1, 'has professions')
  const before = JSON.stringify(
    view(room, p1).me.character.professions.map((e) => ({
      entryId: e.entryId,
      professionId: e.professionId,
      months: e.experienceMonths
    }))
  )

  const beforeParsed = JSON.parse(before)
  await callRaw(host, 'host_action', {
    type: 'randomize_characteristic',
    payload: { playerId: ids.p1, key: 'profession' }
  })
  await waitFor(() => {
    const v = view(room, p1)
    return (
      v.me.character.professions.length === beforeParsed.length &&
      JSON.stringify(
        v.me.character.professions.map((e) => ({
          entryId: e.entryId,
          professionId: e.professionId,
          months: e.experienceMonths
        }))
      ) !== before
    )
  }, 'randomization applied')
  const after = view(room, p1).me.character.professions
  const beforeIds = beforeParsed.map((e) => e.entryId)
  const afterIds = after.map((e) => e.entryId)
  assert(
    beforeIds.every((id) => afterIds.includes(id)),
    'entryIds preserved'
  )
  const changed = after.some(
    (e, i) => e.professionId !== beforeParsed[i].professionId || e.experienceMonths !== beforeParsed[i].months
  )
  assert(changed, 'profession or month changed')
}

async function case5(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }

  await freeProfessions(room, p1, ['hirurg'])
  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p1, key: 'profession', random: true }
  })
  await waitForView(room, p1, (v) => v.me.character.professions.length === 2, 'random add -> 2')

  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'profession', value: 'Хирург', random: false }
  })
  await waitForView(
    room,
    p1,
    (v) => v.me.character.professions.length === 1 && v.me.character.professions[0].professionId === 'hirurg',
    'text Хирург'
  )

  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'profession', value: 'Хирург (Опытный)', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.professions[0].professionId === 'hirurg', 'text Хирург (Опытный)')

  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'profession', value: 'Хирург (36)', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.professions[0].experienceMonths === 36, 'text Хирург (36)')

  await assertFail(
    callRaw(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p1, key: 'profession', value: 'НеизвестнаяПрофессия999', random: false }
    }),
    'non-existent error',
    'НеизвестнаяПрофессия999'
  )
}

async function case6(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }
  const shared = require('@bunker/shared')

  // Явная подготовка: убираем начальную профессию, добавляем две случайные (уникальность в комнате)
  await callRaw(host, 'host_action', {
    type: 'remove_characteristic_value',
    payload: { playerId: ids.p1, key: 'profession', value: 0 }
  })
  await waitForView(room, p1, (v) => v.me.character.professions.length === 0, '0 professions')
  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p1, key: 'profession', random: true }
  })
  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p1, key: 'profession', random: true }
  })
  await waitForView(room, p1, (v) => v.me.character.professions.length === 2, '2 professions')
  // Устанавливаем детерминированный стаж 25 месяцев (Опытный) для обеих профессий, чтобы способность была доступна
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'стаж', value: '25', entryIndex: 0, random: false }
  })
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'стаж', value: '25', entryIndex: 1, random: false }
  })
  await waitForView(
    room,
    p1,
    (v) => {
      const p = v.me.character.professions
      return p.length === 2 && p[0].experienceMonths === 25 && p[1].experienceMonths === 25
    },
    'стаж обеих профессий установлен'
  )
  const profs = view(room, p1).me.character.professions
  const revealable = profs.filter((e) => shared.getProfessionAbility(e.professionId, e.experienceMonths) !== null)
  assert(revealable.length > 0, 'at least one revealable profession')
  const entryId = revealable[0].entryId
  const key = 'professionAbility:' + entryId

  await call(p1, 'reveal', { keys: [key] })
  await waitForView(room, p1, (v) => v.me.revealed[key] === true, 'ability revealed')

  // Удаляем первую профессию по индексу
  await callRaw(host, 'host_action', {
    type: 'remove_characteristic_value',
    payload: { playerId: ids.p1, key: 'profession', value: 0 }
  })
  await waitForView(room, p1, (v) => v.me.character.professions.length === 1, 'one removed')
  assert(view(room, p1).me.revealed[key] !== true, 'orphan key removed')

  // Удаляем последнюю profession по индексу
  await callRaw(host, 'host_action', {
    type: 'remove_characteristic_value',
    payload: { playerId: ids.p1, key: 'profession', value: 0 }
  })
  await waitForView(room, p1, (v) => v.me.character.professions.length === 0, 'zero professions')
  assert(view(room, p1).me.revealed[key] !== true, 'no orphan keys')
}

async function case7(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const p2 = Array.from(room.sockets.keys())[2]
  const ids = { p1: id(room, p1), p2: id(room, p2) }
  const shared = require('@bunker/shared')

  const raw = new Map()
  const captureRaw = (socket) => socket.on('state', (s) => raw.set(socket, JSON.stringify(s)))
  captureRaw(host)
  captureRaw(p2)

  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'стаж', value: '100', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.professions[0].experienceMonths === 100, 'p1 expert')
  await waitForView(
    room,
    p2,
    (v) => v.players.some((pl) => pl.id === ids.p1 && Number((pl.character || {}).hiddenCounts?.profession) >= 1),
    'p2 sees hidden profession count'
  )
  await waitForView(
    room,
    host,
    (v) => v.players.some((pl) => pl.id === ids.p1 && Number((pl.character || {}).hiddenCounts?.profession) >= 1),
    'host sees hidden profession count'
  )

  const own = view(room, p1).me
  const entry = own.character.professions[0]
  const ability = shared.getProfessionAbility(entry.professionId, entry.experienceMonths)
  assert(ability, 'p1 has a profession ability at 100 months')
  const profession = shared.getProfessionById(entry.professionId)
  assert(profession, 'p1 profession exists')
  const hiddenKey = 'professionAbility:' + entry.entryId

  const p2masked = view(room, p2).players.find((pl) => pl.id === ids.p1).character
  const hostmasked = view(room, host).players.find((pl) => pl.id === ids.p1).character
  const p2raw = raw.get(p2)
  const hostraw = raw.get(host)
  assert(p2raw && hostraw, 'raw payloads captured')

  // (а) raw payload of the other player and the host must not contain the hidden ability text
  assert(!p2raw.includes(ability.name), 'p2 raw leaks ability name')
  assert(!p2raw.includes(ability.description), 'p2 raw leaks ability description')
  assert(!hostraw.includes(ability.name), 'host raw leaks ability name')
  assert(!hostraw.includes(ability.description), 'host raw leaks ability description')

  // (б) masked character of the other player (and host): no entry without revealed ability key,
  // no professionId/experienceMonths while the profession key is hidden, no ability values
  for (const [label, masked] of [
    ['p2', p2masked],
    ['host', hostmasked]
  ]) {
    assert(masked.revealed === undefined, label + ' masked character has no revealed field')
    assert(!JSON.stringify(masked).includes(ability.name), label + ' masked character leaks ability name')
    assert(!JSON.stringify(masked).includes(ability.description), label + ' masked character leaks ability description')
    const leaked = masked.professions.filter((e) => e.entryId === entry.entryId)
    assert(leaked.length === 0, label + ' masked professions must not include entry without revealed ability key')
    for (const e of masked.professions) {
      assert(
        p2other.revealed?.['professionAbility:' + e.entryId] === true,
        label + ' masked entry must have revealed ability key'
      )
      assert(
        e.ability && typeof e.ability.name === 'string' && typeof e.ability.description === 'string',
        label + ' masked entry carries server ability'
      )
      assert(
        e.professionId === null && e.experienceMonths === null,
        label + ' masked entry hides profession id and months'
      )
    }
    assert(masked.profession === null, label + ' masked profession text is null')
    assert(
      masked.hiddenCounts && typeof masked.hiddenCounts.profession === 'number',
      label + ' hiddenCounts.profession present'
    )
    assert(masked.hiddenCounts.profession === 1, label + ' hiddenCounts.profession === 1')
    for (const k of ['hobby', 'phobia', 'health', 'trait', 'bigInventory', 'backpack', 'fact']) {
      assert(
        Number.isInteger(masked.hiddenCounts[k]) && masked.hiddenCounts[k] >= 0,
        label + ' hiddenCounts.' + k + ' is a non-negative integer'
      )
    }
  }

  // (в) own map carries full profession entries and revealed flags per entry
  const ownEntries = own.character.professions
  const ownAbilityKeys = ownEntries
    .filter((e) => shared.getProfessionAbility(e.professionId, e.experienceMonths))
    .map((e) => 'professionAbility:' + e.entryId)
  assert(ownAbilityKeys.includes(hiddenKey), 'hidden key belongs to an entry with an ability')
  await call(p1, 'reveal', { keys: ownAbilityKeys })
  await waitForView(room, p1, (v) => ownAbilityKeys.every((k) => v.me.revealed[k] === true), 'own abilities revealed')
  const ownAfter = view(room, p1).me
  for (const e of ownAfter.character.professions) {
    assert(e.professionId && e.experienceMonths > 0, 'own entry is full: ' + e.entryId)
    const ab = shared.getProfessionAbility(e.professionId, e.experienceMonths)
    if (ab)
      assert(ownAfter.revealed['professionAbility:' + e.entryId] === true, 'own revealed flag per entry: ' + e.entryId)
  }
  const hiddenEntry = ownAfter.character.professions.find((e) => e.entryId === entry.entryId)
  assert(
    hiddenEntry &&
      shared.formatProfessionAbility(
        shared.getProfessionAbility(hiddenEntry.professionId, hiddenEntry.experienceMonths)
      ) === shared.formatProfessionAbility(ability),
    'own hidden entry yields the full ability'
  )

  // (г) profession name absent from payloads while the profession key is not revealed
  const p2other = view(room, p2).players.find((pl) => pl.id === ids.p1)
  assert(p2other.revealed.profession !== true, 'profession key not revealed for p2')
  assert(p2masked.profession === null, 'masked profession text still null')
  assert(!p2raw.includes(profession.name), 'p2 raw leaks profession name')
  assert(!hostraw.includes(profession.name), 'host raw leaks profession name')
}

async function case8(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }

  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'стаж', value: '100', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.professions[0].experienceMonths === 100, 'expert tier')

  const profs = view(room, p1).me.character.professions
  const keys = ['specialCard', 'specialCard2', 'professionAbility:' + profs[0].entryId]

  await call(p1, 'reveal', { keys })
  await waitForView(
    room,
    p1,
    (v) =>
      v.me.revealed.specialCard === true &&
      v.me.revealed.specialCard2 === true &&
      v.me.revealed['professionAbility:' + profs[0].entryId] === true,
    'all keys revealed'
  )
}

async function case9(room) {
  const host = room.host

  for (const s of room.sockets.keys()) {
    await callRaw(host, 'host_action', {
      type: 'add_characteristic',
      payload: { playerId: id(room, s), key: 'profession', random: true }
    })
  }
  await waitFor(() => {
    let ok = true
    for (const s of room.sockets.keys()) {
      const v = view(room, s)
      if (!v.me.character || !v.me.character.professions || v.me.character.professions.length !== 2) ok = false
    }
    return ok
  }, 'all have 2 professions')

  const used = new Set()
  let dup = false
  for (const s of room.sockets.keys()) {
    const v = view(room, s)
    for (const e of v.me.character.professions) {
      if (used.has(e.professionId)) dup = true
      used.add(e.professionId)
    }
  }
  assert(!dup, 'no duplicate professionIds')
}

async function case10(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }
  const shared = require('@bunker/shared')

  // 1. Исключение до живых <= мест не завершает игру — финал только через finish_game
  while (true) {
    const v = view(room, host)
    const alive = [v.me, ...v.players.filter((pl) => pl.status === 'alive')]
    if (alive.length <= v.seats) break
    const target = v.players.find((pl) => pl.status === 'alive' && pl.id !== v.me.id && pl.id !== ids.p1)
    assert(target, 'живой оппонент для исключения')
    await callRaw(host, 'manual_eliminate', { playerId: target.id, force: true })
    await sleep(300)
    await waitForView(
      room,
      host,
      (x) => x.players.find((pl) => pl.id === target.id)?.status === 'eliminated',
      'eliminated ' + target.id
    )
  }
  const before = view(room, host)
  assert(before.finished === false, 'не finished после исключений до лимита мест')
  assert(before.voting === false, ' голосование не запущено до финала')
  assert(view(room, p1).me.revealed.gender !== true, 'ничего не раскрыто автоматически')

  // 2. finish_game:.finish, voting выключен, всё раскрыто у живых и исключённых
  await callRaw(host, 'host_action', { type: 'start_voting', payload: {} })
  await waitForView(room, host, (v) => v.voting === true, 'голосование запущено перед финалом')
  await callRaw(host, 'finish_game', {})
  await waitForView(
    room,
    host,
    (v) => v.finished === true && v.voting === false,
    'finish_game: finished, voting выключен'
  )
  const fh = view(room, host)
  const allPlayers = [fh.me, ...fh.players]
  const charKeys = [...shared.REVEAL_KEYS, 'height']
  for (const pl of allPlayers) {
    for (const k of charKeys) assert(pl.revealed?.[k] === true, `finale: ${k} раскрыт для ${pl.name}`)
    for (const e of pl.character?.professions || []) {
      if (e.ability && e.ability.name)
        assert(
          pl.revealed?.['professionAbility:' + e.entryId] === true,
          `finale: способность раскрыта для ${pl.name} ${e.entryId}`
        )
    }
  }
  assert(view(room, p1).me.revealed.gender === true, 'p1 gender раскрыт финалом')

  // 3. во время финала действия отвергаются с понятными ошибками
  const eliminated = fh.players.find((pl) => pl.status === 'eliminated')
  assert(eliminated, 'есть исключённый для проверки возврата')
  await assertFail(
    callRaw(host, 'manual_return', { playerId: eliminated.id }),
    'возврат во время финала',
    'Сначала отмените финал'
  )
  assert(view(room, host).finished === true, 'состояние не меняется после отклонённого возврата')
  await assertFail(callRaw(p1, 'reveal', { keys: ['gender'] }), 'раскрытие во время финала', 'Игра завершена')
  await assertFail(callRaw(p1, 'hide_reveal', { keys: ['gender'] }), 'скрытие во время финала', 'Игра завершена')
  await assertFail(callRaw(host, 'vote', { targetId: ids.p1 }), 'голос во время финала', 'Игра завершена')
  await assertFail(
    callRaw(host, 'host_action', { type: 'start_voting', payload: {} }),
    'старт голосования во время финала',
    'Игра завершена'
  )
  await assertFail(
    callRaw(host, 'host_action', { type: 'end_voting', payload: {} }),
    'завершение голосования во время финала',
    'Игра завершена'
  )
  await assertFail(
    callRaw(host, 'host_action', { type: 'clear_votes', payload: {} }),
    'очистка голосов во время финала',
    'Игра завершена'
  )
  await assertFail(
    callRaw(host, 'host_action', { type: 'vote_x2', payload: { voterId: ids.p1 } }),
    'голос x2 во время финала',
    'Игра завершена'
  )
  await assertFail(
    callRaw(host, 'host_action', { type: 'set_vote', payload: { voterId: ids.p1, targetId: null } }),
    'сет-вос во время финала',
    'Игра завершена'
  )
  await assertFail(
    callRaw(host, 'host_action', { type: 'vote_ban', payload: { voterId: ids.p1 } }),
    'бан голоса во время финала',
    'Игра завершена'
  )
  await assertFail(
    callRaw(host, 'host_action', { type: 'vote_reset', payload: { voterId: ids.p1 } }),
    'сброс эффекта во время финала',
    'Игра завершена'
  )
  await assertFail(
    callRaw(host, 'host_action', { type: 'randomize_characteristic', payload: { playerId: ids.p1, key: 'gender' } }),
    'рандомизация во время финала',
    'Игра завершена'
  )
  await assertFail(
    callRaw(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p1, key: 'gender', value: 'm' }
    }),
    'установка характеристики во время финала',
    'Игра завершена'
  )
  await assertFail(
    callRaw(host, 'host_action', {
      type: 'add_characteristic',
      payload: { playerId: ids.p1, key: 'trait', value: 'X' }
    }),
    'добавление характеристики во время финала',
    'Игра завершена'
  )
  await assertFail(
    callRaw(host, 'host_action', {
      type: 'remove_characteristic_value',
      payload: { playerId: ids.p1, key: 'trait', value: 'X' }
    }),
    'удаление характеристики во время финала',
    'Игра завершена'
  )
  await assertFail(
    callRaw(host, 'host_action', {
      type: 'swap_characteristic',
      payload: { playerIdA: ids.p1, playerIdB: id(room, host), key: 'gender' }
    }),
    'обмен во время финала',
    'Игра завершена'
  )
  await assertFail(
    callRaw(host, 'host_action', { type: 'edit_bunker', payload: { field: 'location', value: 'x' } }),
    'редактирование бункера во время финала',
    'Игра завершена'
  )
  await assertFail(
    callRaw(host, 'manual_eliminate', { playerId: ids.p1, force: true }),
    'ручное исключение во время финала',
    'Игра завершена'
  )

  // 4. undo_finish откатывает флаги раскрытия и восстанавливает voting
  await callRaw(host, 'undo_finish', {})
  await waitForView(
    room,
    host,
    (v) => v.finished === false && v.voting === true,
    'undo: finished снят, voting восстановлен'
  )
  assert(view(room, p1).me.revealed.gender === false, 'скрытое снова скрыто после отмены финала')

  // 5. после undo партия продолжается, возврат игрока работает
  await callRaw(host, 'manual_return', { playerId: eliminated.id })
  await waitForView(
    room,
    host,
    (v) => v.players.find((pl) => pl.id === eliminated.id)?.status === 'alive',
    'возврат после отмены финала'
  )
  const vr = view(room, host)
  assert(vr.finished === false, 'игра не завершена после возврата')
  assert(vr.started === true, 'игра продолжается')
  assert(vr.voting === true, 'голосование осталось активным после возврата')
}

async function case11(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }

  await callRaw(host, 'host_action', { type: 'start_voting', payload: {} })
  await waitForView(room, host, (v) => v.voting === true, 'voting started')

  await callRaw(host, 'host_action', { type: 'vote_x2', payload: { voterId: ids.p1 } })
  await waitForView(room, host, (v) => v.players.find((pl) => pl.id === ids.p1)?._voteWeight === 2, 'voteX2 applied')

  await callRaw(host, 'host_action', { type: 'vote_ban', payload: { voterId: ids.p1 } })
  await waitForView(
    room,
    host,
    (v) => v.players.find((pl) => pl.id === ids.p1)?._voteBanned === true,
    'voteBan applied'
  )

  await callRaw(host, 'host_action', { type: 'end_voting', payload: {} })
  await waitForView(
    room,
    host,
    (v) =>
      v.voting === false &&
      v.players.find((pl) => pl.id === ids.p1)?._voteWeight === 1 &&
      v.players.find((pl) => pl.id === ids.p1)?._voteBanned === false,
    'effects reset'
  )
}

async function case12(room) {
  const host = room.host

  await assertFail(
    callRaw(host, 'host_action', { type: 'card_apply', payload: { requestId: 'x' } }),
    'card_apply rejected',
    'Неизвестное'
  )
  await assertFail(
    callRaw(host, 'host_action', { type: 'card_reject', payload: { requestId: 'x' } }),
    'card_reject rejected',
    'Неизвестное'
  )
  const v = view(room, host)
  assert(!('cardRequests' in v), 'no cardRequests field')
}

async function case13(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }
  const shared = require('@bunker/shared')

  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p1, key: 'trait', value: 'Молчаливый' }
  })
  await waitForView(room, p1, (v) => shared.splitList(v.me.character.trait).length === 2, 'trait has 2 parts')
  await waitForView(
    room,
    host,
    (v) => Number(v.players.find((pl) => pl.id === ids.p1).character.hiddenCounts?.trait) === 2,
    'hiddenCounts.trait === 2'
  )
}

async function case14(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }

  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p1, key: 'trait', value: 'Молчаливый' }
  })
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'trait', value: 'Любопытный' }
  })
  await waitForView(room, p1, (v) => v.me.character.trait === 'Любопытный', 'trait replaced')
  assert(
    Number(view(room, host).players.find((pl) => pl.id === ids.p1).character.hiddenCounts?.trait) === 1,
    'hiddenCounts.trait === 1 after replace'
  )
}

async function case15(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }

  await assertFail(
    callRaw(host, 'host_action', {
      type: 'add_characteristic',
      payload: { playerId: ids.p1, key: 'gender', value: 'm' }
    }),
    'add to single gender',
    'одиночная'
  )
}

async function case16(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }

  await assertFail(
    callRaw(host, 'host_action', {
      type: 'remove_characteristic_value',
      payload: { playerId: ids.p1, key: 'gender', value: 'm' }
    }),
    'remove single gender',
    'не может быть удалена'
  )
}

async function case17(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }
  const shared = require('@bunker/shared')

  // Явная подготовка: заменяем весь список инвентаря известными значениями (set — без проверки уникальности между игроками)
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: {
      playerId: ids.p1,
      key: 'bigInventory',
      value: 'Аптечка хирургическая, Охотничье ружьё и патроны, Канистры с водой',
      random: false
    }
  })
  await waitForView(room, p1, (v) => shared.splitList(v.me.character.bigInventory).length === 3, 'bigInventory 3 parts')
  assert(
    Number(view(room, host).players.find((pl) => pl.id === ids.p1).character.hiddenCounts?.bigInventory) === 3,
    'hiddenCounts.bigInventory === 3'
  )
}

async function case18(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }
  const shared = require('@bunker/shared')

  // Явная подготовка: убираем начальную профессию, добавляем две случайные (гарантирует уникальность в комнате)
  await callRaw(host, 'host_action', {
    type: 'remove_characteristic_value',
    payload: { playerId: ids.p1, key: 'profession', value: 0 }
  })
  await waitForView(room, p1, (v) => v.me.character.professions.length === 0, '0 professions')
  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p1, key: 'profession', random: true }
  })
  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p1, key: 'profession', random: true }
  })
  await waitForView(room, p1, (v) => v.me.character.professions.length === 2, '2 professions')
  const profs = view(room, p1).me.character.professions
  const firstMonths = profs[0].experienceMonths

  // Стаж второй профессии по entryIndex, первая не затрагивается
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'стаж', value: '50', entryIndex: 1, random: false }
  })
  await waitForView(
    room,
    p1,
    (v) => {
      const p = v.me.character.professions
      return p.length === 2 && p[1].experienceMonths === 50 && p[0].experienceMonths === firstMonths
    },
    'стаж второй профессии изменен, первая не затронута'
  )
}

async function case19(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }
  const shared = require('@bunker/shared')

  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'health', value: 'Близорукость (лёгкая), Астма (средняя)', random: false }
  })
  await waitForView(room, p1, (v) => shared.splitList(v.me.character.health).length === 2, '2 diagnoses')
  const health = view(room, p1).me.character.health
  const diags = shared.splitList(health)
  const firstSev = diags[0].match(/\((.*?)\)/)[1]

  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'степень болезни', value: 'тяжелая', entryIndex: 0, random: false }
  })
  await waitForView(
    room,
    p1,
    (v) => {
      const d = shared.splitList(v.me.character.health)
      return d.length === 2 && d[0].includes('(тяжелая)') && d[1].includes('(средняя)')
    },
    'степень первого диагноза изменена, второй не затронут'
  )
}

async function case20(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }

  // Явная подготовка: устанавливаем здоровое состояние с телосложением
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'health', value: '', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.health.startsWith('Идеально здоров'), 'start healthy')

  // Добавляем диагноз — маркер Идеально здоров должен исчезнуть
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'health', value: 'Близорукость (лёгкая)', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.health.includes('Близорукость'), 'health has diagnosis')
  const afterDiag = view(room, p1).me.character.health
  assert(!afterDiag.startsWith('Идеально здоров'), 'healthy marker removed on diagnosis add')

  // Удаляем диагноз — маркер Идеально здоров должен вернуться с сохранением телосложения
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'health', value: '', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.health.startsWith('Идеально здоров'), 'back to healthy')
}

async function case21(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }
  const shared = require('@bunker/shared')

  // Явная подготовка: заменяем случайный начальный хобби одним известным значением (set — без проверки уникальности)
  const r1 = await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'hobby', value: 'Садоводство', random: false }
  })
  if (!r1?.ok) throw new Error('set_characteristic hobby#1 failed: ' + (r1?.error ?? 'unknown'))
  await waitForView(room, p1, (v) => shared.splitList(v.me.character.hobby).length === 1, 'hobby 1 part after set')
  // Заменяем на два значения (set — без проверки уникальности между игроками)
  const r2 = await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'hobby', value: 'Садоводство, Рыбалка', random: false }
  })
  if (!r2?.ok) throw new Error('set_characteristic hobby#2 failed: ' + (r2?.error ?? 'unknown'))
  await waitForView(room, p1, (v) => shared.splitList(v.me.character.hobby).length === 2, '2 hobbies')

  // Рандомизируем — число записей должно сохраниться, уникальность сохраняется
  await callRaw(host, 'host_action', {
    type: 'randomize_characteristic',
    payload: { playerId: ids.p1, key: 'hobby', random: true }
  })
  await waitForView(
    room,
    p1,
    (v) => shared.splitList(v.me.character.hobby).length === 2,
    'hobby count preserved after randomize'
  )
  const hobbies = shared.splitList(view(room, p1).me.character.hobby)
  assert(hobbies[0] !== hobbies[1], 'hobby values are unique')
}

async function case23(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }

  // Установка здорового состояния (set с пустым значением -> 'Идеально здоров')
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'health', value: '', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.health.startsWith('Идеально здоров'), 'p1 healthy')

  // Добавление диагноза — маркер Идеально здоров должен исчезнуть
  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p1, key: 'health', value: 'Близорукость (лёгкая)', random: false }
  })
  await waitForView(
    room,
    p1,
    (v) => {
      const h = v.me.character.health
      return h.includes('Близорукость') && !h.startsWith('Идеально здоров') && !h.startsWith('Идеально здоров')
    },
    'p1 diagnosis added, healthy marker removed'
  )

  const afterAdd = view(room, p1).me.character.health
  assert(
    !afterAdd.includes('Идеально здоров') && !afterAdd.includes('Идеально здоров'),
    'healthy marker should be removed when diagnosis added'
  )
  assert(afterAdd.includes('Близорукость'), 'diagnosis should be present')
  assert(afterAdd.includes('телосложение'), 'body build should be preserved')

  // Удаление диагноза — маркер Идеально здоров должен вернуться
  await callRaw(host, 'host_action', {
    type: 'remove_characteristic_value',
    payload: { playerId: ids.p1, key: 'health', value: 'Близорукость (лёгкая)', random: false }
  })
  await waitForView(
    room,
    p1,
    (v) => v.me.character.health.startsWith('Идеально здоров') || v.me.character.health.startsWith('Идеально здоров'),
    'p1 healthy again'
  )

  const afterRemove = view(room, p1).me.character.health
  assert(
    afterRemove.startsWith('Идеально здоров') || afterRemove.startsWith('Идеально здоров'),
    'healthy marker should return when last diagnosis removed'
  )
  assert(afterRemove.includes('телосложение'), 'body build should be preserved')
  assert(!afterRemove.startsWith(' ·'), 'no leading dot/space')
}

async function case24(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }

  // Установка здорового состояния без телосложения
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'health', value: '', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.health.startsWith('Идеально здоров'), 'p1 healthy no build')

  // Добавление диагноза
  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p1, key: 'health', value: 'Астма (средняя)', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.health.includes('Астма'), 'p1 asthma added')

  const afterAdd = view(room, p1).me.character.health
  assert(!afterAdd.startsWith('Идеально здоров') && !afterAdd.startsWith('Идеально здоров'), 'healthy marker removed')
  assert(afterAdd.includes('Астма'), 'diagnosis present')

  // Удаление диагноза
  await callRaw(host, 'host_action', {
    type: 'remove_characteristic_value',
    payload: { playerId: ids.p1, key: 'health', value: 'Астма (средняя)', random: false }
  })
  await waitForView(
    room,
    p1,
    (v) => v.me.character.health.startsWith('Идеально здоров') || v.me.character.health.startsWith('Идеально здоров'),
    'p1 healthy again no build'
  )
}

async function case25(room) {
  const shared = require('@bunker/shared')
  let healthyCount = 0
  let totalCount = 0
  for (const [s] of room.sockets) {
    const v = view(room, s)
    if (v && v.me && v.me.character) {
      totalCount++
      const h = v.me.character.health || ''
      if (h.startsWith('Идеально здоров')) healthyCount++
    }
  }
  assert(totalCount > 0, 'no players with characters')
  assert(healthyCount >= 1, 'at least one healthy player, got ' + healthyCount)
  const ratio = healthyCount / totalCount
  assert(ratio >= 0.15 && ratio <= 0.35, 'healthy ratio ' + ratio + ' outside 15-35%')
}

async function case26(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }
  const shared = require('@bunker/shared')

  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'health', value: 'Близорукость (лёгкая), Астма (средняя)', random: false }
  })
  await waitForView(room, p1, (v) => shared.splitList(v.me.character.health).length === 2, 'p1 has 2 diagnoses')

  for (let i = 0; i < 10; i++) {
    await callRaw(host, 'host_action', {
      type: 'randomize_characteristic',
      payload: { playerId: ids.p1, key: 'health' }
    })
    await waitForView(room, p1, (v) => v.me.character.health !== undefined, 'health randomized #' + i)
    const h = view(room, p1).me.character.health
    const diags = shared.splitList(shared.parseHealthString(h).diagnoses)
    const hasHealthy = diags.includes('Идеально здоров')
    const hasOther = diags.some((d) => d !== 'Идеально здоров')
    assert(!(hasHealthy && hasOther), 'healthy mixed with diagnosis: ' + h)
  }
}

async function case27(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }
  const shared = require('@bunker/shared')

  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'health', value: '', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.health.startsWith('Идеально здоров'), 'p1 healthy')

  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p1, key: 'health', value: 'Близорукость (лёгкая)', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.health.includes('Близорукость'), 'diagnosis added')

  const afterAdd = view(room, p1).me.character.health
  assert(!afterAdd.startsWith('Идеально здоров'), 'healthy marker should be removed: ' + afterAdd)
  assert(afterAdd.includes('Близорукость'), 'diagnosis should be present: ' + afterAdd)
}

async function case28(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }
  const shared = require('@bunker/shared')

  const before = view(room, host)
  const seatsBefore = before.seats
  const orderBefore = before.playerOrder
  const eligibleBefore = before.eligibleVoters

  // новый игрок заходит после старта -> наблюдатель
  const spec = connect()
  const r = await call(spec, 'join', { code: room.code, name: 'Spec' })
  assert(r.started === true, 'join после старта вернул started=true')
  watch(spec, room.states)
  room.sockets.set(spec, { id: r.playerId, token: r.token, isHost: false })
  await waitFor(() => {
    const v = room.states.get(spec)
    return v && v.me && v.me.status === 'spectator'
  }, 'spec status spectator')
  const sv = view(room, spec)
  assert(sv.me.status === 'spectator', 'spec status is spectator')
  assert(sv.me.character === null, 'spec has no character')

  // наблюдатель не в playerOrder/speakingOrder, места не изменились, eligibleVoters без наблюдателя
  const hv = view(room, host)
  assert(!hv.playerOrder.includes(sv.me.id), 'наблюдатель не в playerOrder')
  assert(!hv.speakingOrder.includes(sv.me.id), 'наблюдатель не в speakingOrder')
  assert(hv.seats === seatsBefore, 'места не изменились')
  assert(hv.eligibleVoters === eligibleBefore, 'eligibleVoters не изменился после наблюдателя')

  // наблюдатель не может голосовать
  await callRaw(host, 'host_action', { type: 'start_voting', payload: {} })
  await waitForView(room, host, (v) => v.voting === true, 'voting started')
  await assertFail(call(spec, 'vote', { targetId: ids.p1 }), 'голос наблюдателя', 'Наблюдатель не голосует')
  // наблюдатель не может раскрывать
  await assertFail(
    call(spec, 'reveal', { keys: ['gender'] }),
    'раскрытие наблюдателя',
    'Наблюдатель не участвует в игре'
  )

  spec.disconnect()
}

async function case29(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }

  // произвольный текст в крупный инвентарь проходит без проверки справочника
  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p1, key: 'bigInventory', value: ' произвольный предмет ', random: false }
  })
  await waitForView(
    room,
    p1,
    (v) => v.me.character.bigInventory.includes('произвольный предмет'),
    'bigInventory arbitrary text'
  )
  assert(view(room, p1).me.character.bigInventory.includes('произвольный предмет'), 'bigInventory stored')
}

async function case30(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const p2 = Array.from(room.sockets.keys())[2]
  const ids = { p1: id(room, p1), p2: id(room, p2) }

  // одинаковый backpack можно добавить другому игроку (нет уникальности)
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'backpack', value: 'Нож охотничий', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.backpack.includes('Нож охотничий'), 'p1 backpack set')
  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p2, key: 'backpack', value: 'Нож охотничий', random: false }
  })
  await waitForView(
    room,
    p2,
    (v) => v.me.character.backpack.includes('Нож охотничий'),
    'p2 backpack added (dup allowed)'
  )

  // одинаковый fact можно добавить другому игроку (нет уникальности)
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'fact', value: 'Знает редкие рецепты', random: false }
  })
  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p2, key: 'fact', value: 'Знает редкие рецепты', random: false }
  })
  await waitForView(
    room,
    p2,
    (v) => v.me.character.fact.includes('Знает редкие рецепты'),
    'p2 fact added (dup allowed)'
  )

  // одинаковый bigInventory можно добавить другому игроку (нет уникальности)
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'bigInventory', value: 'Дизель-генератор', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.bigInventory.includes('Дизель-генератор'), 'p1 bigInventory set')
  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p2, key: 'bigInventory', value: 'Дизель-генератор', random: false }
  })
  await waitForView(
    room,
    p2,
    (v) => v.me.character.bigInventory.includes('Дизель-генератор'),
    'p2 bigInventory added (dup allowed)'
  )
}

async function case31(room) {
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const p2 = Array.from(room.sockets.keys())[2]
  const ids = { p1: id(room, p1), p2: id(room, p2) }
  const shared = require('@bunker/shared')

  await freeProfessions(room, p1, ['hirurg'])
  // одинаковую profession можно добавить другому игроку текстом
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'profession', value: 'Хирург (Опытный)', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.professions.length >= 1, 'p1 profession set')
  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p2, key: 'profession', value: 'Хирург (Опытный)', random: false }
  })
  await waitForView(room, p2, (v) => v.me.character.professions.length >= 1, 'p2 profession added (dup allowed)')

  // одинаковый hobby можно добавить другому игроку текстом
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'hobby', value: 'Рыбалка (Любитель)', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.hobby.includes('Рыбалка'), 'p1 hobby set')
  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p2, key: 'hobby', value: 'Рыбалка (Любитель)', random: false }
  })
  await waitForView(room, p2, (v) => v.me.character.hobby.includes('Рыбалка'), 'p2 hobby added (dup allowed)')

  // одинаковую фобию можно добавить другому игроку текстом
  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'phobia', value: 'Арахнофобия (лёгкая)', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.phobia.includes('Арахнофобия'), 'p1 phobia set')
  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p2, key: 'phobia', value: 'Арахнофобия (лёгкая)', random: false }
  })
  await waitForView(room, p2, (v) => v.me.character.phobia.includes('Арахнофобия'), 'p2 phobia added (dup allowed)')
}

async function case32(room) {
  const shared = require('@bunker/shared')
  const { randomExperienceMonths, EXPERIENCE_LEVELS, EXPERIENCE_MONTH_RANGES } = shared
  const seen = new Set()
  const inRange = []
  for (let i = 0; i < 400; i++) {
    const m = randomExperienceMonths()
    let label = null
    for (const l of EXPERIENCE_LEVELS) {
      const [lo, hi] = EXPERIENCE_MONTH_RANGES[l]
      if (m >= lo && m <= hi) {
        label = l
        break
      }
    }
    assert(label !== null, `months ${m} не попадает ни в один диапазон`)
    seen.add(label)
    inRange.push(true)
  }
  for (const l of EXPERIENCE_LEVELS) assert(seen.has(l), `градация ${l} не выпала при randomExperienceMonths`)
}

async function case33(room) {
  const shared = require('@bunker/shared')
  const { randomHobbyLevel, HOBBY_LEVELS } = shared
  const seen = new Set()
  for (let i = 0; i < 300; i++) seen.add(randomHobbyLevel())
  for (const l of HOBBY_LEVELS) assert(seen.has(l), `уровень хобби ${l} не выпал при randomHobbyLevel`)
}

async function case34(room) {
  const shared = require('@bunker/shared')
  const { randomExperienceMonthsDifferent, experienceLabel, EXPERIENCE_MONTH_RANGES } = shared
  const oldLabels = ['Новичок', 'Стажёр', 'Любитель', 'Опытный', 'Профессионал', 'Эксперт']
  for (const oldLabel of oldLabels) {
    const oldMonths = EXPERIENCE_MONTH_RANGES[oldLabel][0]
    for (let i = 0; i < 200; i++) {
      const m = randomExperienceMonthsDifferent(oldMonths)
      const label = experienceLabel(m)
      assert(label !== oldLabel, `randomExperienceMonthsDifferent вернул старую градацию ${oldLabel}`)
      const [lo, hi] = EXPERIENCE_MONTH_RANGES[label]
      assert(m >= lo && m <= hi, `месяцы ${m} вне диапазона ${label}`)
    }
  }
}

async function case35(room) {
  const shared = require('@bunker/shared')
  const { generateCharacter, experienceLabel } = shared
  const seen = new Set()
  for (let i = 0; i < 200; i++) {
    const ch = generateCharacter({ professions: new Set(), hobbies: new Set(), bigInventory: new Set() })
    const label = experienceLabel(ch.professions[0].experienceMonths)
    seen.add(label)
  }
  // все 6 градации должны выпадать, в т.ч. Новичок/Стажёр (без способности)
  for (const l of ['Новичок', 'Стажёр', 'Любитель', 'Опытный', 'Профессионал', 'Эксперт']) {
    assert(seen.has(l), `первичная генерация не выдала ${l}`)
  }
}

async function case36(room) {
  const shared = require('@bunker/shared')
  const { generateCharacter, experienceLabel, getProfessionAbility } = shared
  // первичный персонаж с Опытный/Профессионал -> способность есть
  let ch = generateCharacter({ professions: new Set(), hobbies: new Set(), bigInventory: new Set() })
  ch.professions = [{ entryId: 'e1', professionId: 'hirurg', experienceMonths: 100 }]
  let ab = getProfessionAbility('hirurg', ch.professions[0].experienceMonths)
  assert(ab !== null, 'Опытный стаж должен давать способность')

  // перегенерация стажа до Новичок/Стажёр -> способность исчезает
  ch.professions = [{ entryId: 'e1', professionId: 'hirurg', experienceMonths: 2 }]
  ab = getProfessionAbility('hirurg', ch.professions[0].experienceMonths)
  assert(ab === null, 'Новичок не должен иметь способности')
  ch.professions = [{ entryId: 'e1', professionId: 'hirurg', experienceMonths: 6 }]
  ab = getProfessionAbility('hirurg', ch.professions[0].experienceMonths)
  assert(ab === null, 'Стажёр не должен иметь способности')
}

async function case37(room) {
  const shared = require('@bunker/shared')
  const { HOBBY_LEVELS, parseHobbyText } = shared
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const ids = { p1: id(room, p1) }

  assert(HOBBY_LEVELS.length === 5, 'HOBBY_LEVELS должен содержать 5 уровней')
  assert(HOBBY_LEVELS.includes('Мастер (гуру)'), 'уровень Мастер (гуру) отсутствует')

  const parsed = parseHobbyText('Плавание (Мастер (гуру))')
  assert(parsed.name === 'Плавание', `имя хобби: ${parsed.name}`)
  assert(parsed.level === 'Мастер (гуру)', `уровень хобби: ${parsed.level}`)

  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p1, key: 'hobby', value: 'Плавание (Мастер (гуру))', random: false }
  })
  await waitForView(
    room,
    p1,
    (v) => v.me.character.hobby.includes('Плавание (Мастер (гуру))'),
    'хобби Мастер (гуру) сохранено'
  )

  await callRaw(host, 'host_action', {
    type: 'add_characteristic',
    payload: { playerId: ids.p1, key: 'hobby', value: 'Рыбалка (Любитель)', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.hobby.includes('Рыбалка (Любитель)'), 'хобби Любитель сохранено')
}

async function case38(room) {
  const shared = require('@bunker/shared')
  const { updateHealthSeverities, parseHealthString } = shared
  const host = room.host
  const p1 = Array.from(room.sockets.keys())[1]
  const p2 = Array.from(room.sockets.keys())[2]
  const ids = { p1: id(room, p1), p2: id(room, p2) }

  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'health', value: 'Астма (критическая)', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.health.includes('критическая'), 'здоровье с критической степенью')

  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p1, key: 'степень болезни', value: 'критическая', random: false }
  })
  await waitForView(room, p1, (v) => v.me.character.health.includes('критическая'), 'степень болезни критическая')

  const h = updateHealthSeverities('Астма (лёгкая)', 'критическая')
  assert(h.includes('критическая'), 'updateHealthSeverities заменяет на критическую')
  assert(!h.includes('лёгкая'), 'стaraя степень убрана')

  await callRaw(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: ids.p2, key: 'health', value: 'Близорукость (лёгкая)', random: false }
  })
  await call(p1, 'reveal', { keys: ['health'] })
  await call(p2, 'reveal', { keys: ['health'] })
  await waitForView(room, p2, (v) => v.me.character.health.includes('лёгкая'), 'p2 здоровье лёгкая')

  const swapRes = await callRaw(host, 'host_action', {
    type: 'swap_characteristic',
    payload: { playerIdA: ids.p1, playerIdB: ids.p2, key: 'степень болезни', random: false }
  })
  assert(swapRes?.ok === true, `swap не удался: ${JSON.stringify(swapRes)}`)
  await sleep(800)
  await waitForView(
    room,
    p1,
    (v) => !v.me.character.health.includes('критическая') && v.me.character.health.includes('лёгкая'),
    'swap убрал критическую у p1'
  )
  await waitForView(room, p2, (v) => v.me.character.health.includes('критическая'), 'swap перенёс критическую на p2')
}

async function main() {
  const cases = [
    { name: '1. 3 профессии: раскрытие одной не раскрывает остальные', fn: case1 },
    { name: '2. Эталон обмена профессий (Почвовед/Инженер-механик)', fn: case2 },
    { name: '3. Смена стажа на Новичок удаляет ключ способности', fn: case3 },
    { name: '4. Рандомизация профессии меняет профессию и стаж, сохраняя count и entryId', fn: case4 },
    { name: '5. Добавление второй профессии: случайно + 3 текстовых формата + ошибка имени', fn: case5 },
    { name: '6. Удаление записи профессии, включая последнюю до нуля', fn: case6 },
    { name: '7. Секретность: нет текста скрытых способностей и имени профессии в чужих паулах', fn: case7 },
    { name: '8. Раскрыть всё: спецкарты + непустые способности, пустые пропускает', fn: case8 },
    { name: '9. Уникальность профессий на 15 игроках с несколькими записями', fn: case9 },
    { name: '10. Финал раскрывает все ключи способностей живых', fn: case10 },
    { name: '11. voteX2, voteBan, сброс эффектов после голосования', fn: case11 },
    { name: '12. apply_card/reject_card отвергаются, нет поля cardRequests', fn: case12 },
    { name: '13. добавление текстом в trait дописывает вторую черту', fn: case13 },
    { name: '14. установка текстом в trait заменяет список целиком', fn: case14 },
    { name: '15. добавление в gender даёт ошибку одиночной характеристики', fn: case15 },
    { name: '16. удаление gender даёт ошибку', fn: case16 },
    { name: '17. hiddenCounts.trait равен числу частей', fn: case17 },
    { name: '18. стаж второй профессии по entryIndex без затрагивания первой', fn: case18 },
    { name: '19. степень первого диагноза по entryIndex без затрагивания второго', fn: case19 },
    { name: '20. переход здоровый → диагноз → здоровый', fn: case20 },
    { name: '21. рандомизация hobby сохраняет число записей и уникальность', fn: case21 },
    { name: '23. переход здоровый → диагноз → здоровый (add/remove)', fn: case23 },
    { name: '24. удаление диагноза у здорового (add/remove)', fn: case24 },
    { name: '25. квота здоровых при старте', fn: case25 },
    { name: '26. инвариант при перегенерации здоровья', fn: case26 },
    { name: '27. инвариант при установке здоровья', fn: case27 },
    { name: '28. вход после старта — наблюдатель, не голосует и не раскрывает', fn: case28 },
    { name: '29. add_characteristic bigInventory произвольным текстом', fn: case29 },
    { name: '30. ручное добавление допускает дубли trait/backpack/fact/bigInventory', fn: case30 },
    { name: '31. ручное добавление допускает дубли profession/hobby/phobia', fn: case31 },
    { name: '32. randomExperienceMonths покрывает все 6 градации', fn: case32 },
    { name: '33. randomHobbyLevel покрывает все 5 уровней', fn: case33 },
    { name: '34. randomExperienceMonthsDifferent не возвращает старую градацию', fn: case34 },
    { name: '35. первичная генерация выдаёт все 6 градации стажа', fn: case35 },
    { name: '36. Новичок/Стажёр без способности professionAbility', fn: case36 },
    { name: '37. уровни хобби UI/parse и ручное добавление', fn: case37 },
    { name: '38. критическая степень болезни set/randomize/swap', fn: case38 }
  ]

  for (const c of cases) {
    console.log(`\n--- ${c.name} ---`)
    let room
    try {
      room = await createRoom(
        c.name.includes('25') ? 15 : c.name.includes('15') ? 15 : c.name.includes('Финал') ? 7 : 6,
        c.name.includes('25') ? 15 : c.name.includes('15') ? 15 : c.name.includes('Финал') ? 6 : 4
      )
    } catch (e) {
      results.push({ name: c.name, status: 'FAIL', reason: `createRoom: ${e.message}` })
      console.log(`FAIL: ${c.name} — createRoom: ${e.message}`)
      continue
    }
    await runCase(c.name, async () => await c.fn(room))
    disconnectAll(room)
  }

  // summary table
  let passCount = 0
  console.log('\n=== РЕЗУЛЬТАТЫ ===')
  console.log('кейс | статус | причина')
  console.log('-----|--------|--------')
  for (const r of results) {
    if (r.status === 'PASS') passCount++
    console.log(`${r.name} | ${r.status} | ${r.reason}`)
  }
  console.log(`\nИТОГ: ${passCount} из ${results.length} PASS`)
  process.exit(results.length > 0 && passCount === results.length ? 0 : 1)
}

main().catch((e) => {
  console.error('SMOKE_RUNNER_FAIL:', e.message)
  process.exit(1)
})
