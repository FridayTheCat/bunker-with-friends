/*
 * Правило секретности в тестах:
 * - наблюдатель и цель — всегда разные игроки;
 * - своя карта лежит в me, чужие — в players;
 * - перед reveal ключ должен быть скрыт, перед hide — раскрыт;
 * - waitFor обязан ждать изменения состояния, а не констатировать уже истинное условие.
 */
const { io } = require('socket.io-client')
const shared = require('@bunker/shared')
const path = require('path')
const fs = require('fs')
const { pathToFileURL } = require('node:url')

const MINI_DIR = path.resolve(__dirname, '../packages/shared/src/content/packs/mini')
const mread = (name) => require(path.join(MINI_DIR, name))
const miniPack = {
  id: mread('pack.json').id,
  version: mread('pack.json').version,
  name: mread('pack.json').name,
  professions: mread('professions.json'),
  specialCards: mread('specialCards.json'),
  catastrophes: mread('catastrophes.json'),
  hobbies: mread('hobbies.json'),
  phobias: mread('phobias.json'),
  diagnoses: mread('diagnoses.json'),
  traits: mread('traits.json'),
  orientations: mread('orientations.json'),
  builds: mread('builds.json'),
  bigInventory: mread('bigInventory.json'),
  backpack: mread('backpack.json'),
  facts: mread('facts.json'),
  bunker: mread('bunker.json')
}
shared.registerPack(miniPack)

const URL = process.env.BUNKER_SERVER_URL || 'http://localhost:4000'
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

async function waitFor(fn, label, timeout = 3000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    try {
      if (fn()) return
    } catch {
      // состояние ещё не пришло / промежуточное undefined — продолжаем ждать
    }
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
      console.log('  ok (rejected): ' + msg)
    },
    (err) => {
      if (needle && !String(err.message).includes(needle))
        throw new Error('ASSERT (wrong error): ' + msg + ' -> ' + err.message)
      console.log('  ok (rejected): ' + msg)
    }
  )
}

async function testPacksApi() {
  console.log('\n-- packs API tests --')
  const { validatePack, BASE_PACK, getPack, hasPack, listPacks, registerPack } = shared

  const baseErrors = validatePack(BASE_PACK)
  assert(baseErrors.length === 0, 'BASE_PACK валиден: ' + JSON.stringify(baseErrors))
  console.log('  ok: validatePack(BASE_PACK) пуст')

  // НОВОЕ: base-профессии — реальные abilities, skills и effect (из форка)
  const knownSkills = new Set(shared.SKILLS.map((s) => s.id))
  assert(knownSkills.size === 18, 'SKILLS: 18 навыков')
  assert(BASE_PACK.professions.length === 154, 'base: 154 профессии')
  const placeholder = /тестовое (название|описание)/
  for (const prof of BASE_PACK.professions) {
    assert(
      Array.isArray(prof.skills) && prof.skills.length >= 1 && prof.skills.length <= 3,
      `base ${prof.id}: skills 1..3`
    )
    assert(new Set(prof.skills).size === prof.skills.length, `base ${prof.id}: дублей skills нет`)
    for (const skill of prof.skills) {
      assert(knownSkills.has(skill), `base ${prof.id}: неизвестный skill "${skill}"`)
    }
    const tiers = Object.keys(prof.abilities)
    assert(tiers.length === 4, `base ${prof.id}: 4 градации`)
    for (const tier of tiers) {
      const ab = prof.abilities[tier]
      assert(ab.name && ab.description, `base ${prof.id}/${tier}: name/description непустые`)
      assert(!placeholder.test(ab.name) && !placeholder.test(ab.description), `base ${prof.id}/${tier}: не заглушка`)
      assert(typeof ab.effect === 'string' && ab.effect.length > 0, `base ${prof.id}/${tier}: effect есть`)
    }
  }
  console.log('  ok: base профессии — реальные abilities, skills, effect')

  const effectIds = shared.EFFECT_IDS
  const effects = shared.EFFECTS
  const abilityEntries = BASE_PACK.professions.flatMap((prof) =>
    Object.entries(prof.abilities).map(([tier, ab]) => ({ prof, tier, ab }))
  )
  const unknownEffects = abilityEntries.filter(({ ab }) => !effectIds.has(ab.effect))
  assert(unknownEffects.length === 0, 'base: все effect известны таксономии')
  const counts = { manual: 0, inspect: 0, events: 0, rewrite: 0 }
  for (const { ab } of abilityEntries) counts[effects[ab.effect].kind] += 1
  const totalAbilities = abilityEntries.length
  const totalCounts = Object.values(counts).reduce((n, c) => n + c, 0)
  assert(totalCounts === totalAbilities, 'распределение по kind покрывает все способности')
  console.log(
    `  распределение по kind: manual=${counts.manual}, inspect=${counts.inspect}, events=${counts.events}, rewrite=${counts.rewrite} (всего ${totalCounts})`
  )
  assert(validatePack(BASE_PACK).length === 0, 'BASE_PACK проходит проверку effect')

  // НОВОЕ: skill у рюкзака, крупного инвентаря, хобби и содержимого бункера
  for (const section of ['backpack', 'bigInventory']) {
    for (const item of BASE_PACK[section]) {
      assert(
        typeof item.skill === 'string' && knownSkills.has(item.skill),
        `base ${section} ${item.id}: skill известен`
      )
    }
  }
  for (const item of BASE_PACK.hobbies) {
    assert(typeof item.skill === 'string' && knownSkills.has(item.skill), `base hobby ${item.id}: skill известен`)
  }
  for (const item of BASE_PACK.bunker.contents) {
    assert(
      typeof item.skill === 'string' && knownSkills.has(item.skill),
      `base bunker.content ${item.id}: skill известен`
    )
  }
  console.log('  ok: base backpack/bigInventory/hobbies/bunker.contents — skill')

  const clone = (p) => JSON.parse(JSON.stringify(p))

  {
    const p = clone(BASE_PACK)
    p.hobbies = [...p.hobbies, { id: p.hobbies[0].id, name: 'Дубль' }]
    assert(validatePack(p).length > 0, 'дубль id должен отклоняться')
    console.log('  ok: дубль id отклонён')
  }
  {
    const p = clone(BASE_PACK)
    p.hobbies = [...p.hobbies]
    p.hobbies[0].name = 'А, Б'
    assert(validatePack(p).length > 0, 'имя с ", " должно отклоняться')
    console.log('  ok: имя с ", " отклонено')
  }
  {
    const p = clone(BASE_PACK)
    p.hobbies = [...p.hobbies]
    p.hobbies[0].name = 'Хобби (скобки)'
    assert(validatePack(p).length > 0, 'хобби со скобками должно отклоняться')
    console.log('  ok: хобби со скобками отклонено')
  }
  {
    const p = clone(BASE_PACK)
    p.bunker = JSON.parse(JSON.stringify(p.bunker))
    p.bunker.preferredContents = { 'нет-такой-катастрофы': ['Запас батареек'] }
    assert(validatePack(p).length > 0, 'битая ссылка preferredContents должна отклоняться')
    console.log('  ok: битая ссылка preferredContents отклонена')
  }
  {
    const p = clone(BASE_PACK)
    p.hobbies = []
    assert(validatePack(p).length > 0, 'пустая секция должна отклоняться')
    console.log('  ok: пустая секция отклонена')
  }
  {
    const p = clone(BASE_PACK)
    p.professions = [...p.professions]
    p.professions[0].abilities = { unknownTier: { name: 'x', description: 'y' } }
    assert(validatePack(p).length > 0, 'неизвестный tier должен отклоняться')
    console.log('  ok: неизвестный tier отклонён')
  }
  {
    const p = clone(BASE_PACK)
    p.professions = [...p.professions]
    p.professions[0].skills = ['not-a-skill']
    assert(validatePack(p).length > 0, 'неизвестный skill должен отклоняться')
    console.log('  ok: неизвестный skill отклонён')
  }
  {
    const p = clone(BASE_PACK)
    p.professions = [...p.professions]
    p.professions[0].skills = [p.professions[0].skills[0], p.professions[0].skills[0]]
    assert(validatePack(p).length > 0, 'дубль skills должен отклоняться')
    console.log('  ok: дубль skills отклонён')
  }

  {
    const p = clone(BASE_PACK)
    p.professions = [...p.professions]
    p.professions[0].abilities = {
      ...p.professions[0].abilities,
      professional: { name: 'Тест', description: 'Тест', effect: 'no-such-effect' }
    }
    const errs = validatePack(p)
    assert(
      errs.some((e) => e.message.includes('unknown effect "no-such-effect"')),
      'неизвестный effect должен отклоняться валидатором'
    )
    console.log('  ok: неизвестный effect отклонён')
  }

  registerPack(miniPack)
  const mini = getPack('mini')
  assert(mini && mini.id === 'mini', 'getPack(mini) возвращает мини')
  console.log('  ok: registerPack(mini) + getPack(mini)')

  await assertFail(
    Promise.resolve().then(() => getPack('нет-такого')),
    'неизвестный пак бросает ошибку',
    'Пак не найден'
  )
  console.log('  ok: getPack(нет-такого) бросает "Пак не найден"')

  const ids = listPacks().map((p) => p.id)
  assert(ids.includes('base') && ids.includes('mini'), 'listPacks содержит base и mini: ' + JSON.stringify(ids))
  assert(hasPack('base') && hasPack('mini'), 'hasPack(base/mini)')
  console.log('  ok: listPacks/hasPack')
  console.log('-- packs API tests done --')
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
  return room
}

function id(room, socket) {
  return room.states.get(socket).me.id
}

function view(room, socket) {
  return room.states.get(socket)
}

async function waitForView(room, socket, predicate, label, timeout = 5000) {
  try {
    await waitFor(() => predicate(room.states.get(socket)), label, timeout)
  } catch (e) {
    const hostView = room.states.get(room.host) || {}
    const players = (hostView.players || []).map((p) => ({
      id: p.id,
      name: p.name,
      status: p.status,
      offline: p.offline
    }))
    const sockStates = [...room.sockets.keys()].map((s) => ({
      connected: s.connected,
      id: room.sockets.get(s)?.id,
      viewId: room.states.get(s)?.me?.id
    }))
    console.error(
      'TIMEOUT DEBUG: ' +
        label +
        ' | hostView players=' +
        JSON.stringify(players) +
        ' | sockets=' +
        JSON.stringify(sockStates) +
        ' | error=' +
        e.message
    )
    throw e
  }
}

function hostView(room) {
  return room.states.get(room.host)
}
function aliveCount(room) {
  const v = hostView(room)
  return 1 + v.players.filter((p) => p.status === 'alive').length
}
async function socketForPlayer(room, playerId) {
  for (const [s, info] of room.sockets.entries()) {
    if (s.connected && info.id === playerId) return s
  }
  const info = [...room.sockets.values()].find((i) => i.id === playerId)
  const s = connect()
  watch(s, room.states)
  if (info?.token) {
    await call(s, 'reconnect', { token: info.token })
  } else {
    const v = hostView(room).players.find((p) => p.id === playerId)
    const r = await call(s, 'join', { code: room.code, name: v?.name ?? 'Rejoin' })
    room.sockets.set(s, { id: r.playerId, token: r.token, isHost: false })
  }
  if (!room.sockets.has(s)) room.sockets.set(s, { id: playerId, token: info?.token, isHost: false })
  await waitFor(() => Boolean(room.states.get(s)), 'socket for ' + playerId)
  return s
}
async function getLiveGuestSocket(room) {
  const guest = hostView(room).players.find((p) => !p.isHost && p.status === 'alive' && !p.offline)
  if (!guest) throw new Error('no online alive guest in host view')
  return socketForPlayer(room, guest.id)
}
async function ensurePlayers(room, min) {
  let n = 0
  while (aliveCount(room) < min) {
    const s = connect()
    watch(s, room.states)
    const r = await call(s, 'join', { code: room.code, name: 'Extra' + ++n })
    room.sockets.set(s, { id: r.playerId, token: r.token, isHost: false })
    await waitFor(() => Boolean(room.states.get(s)), 'extra join')
  }
}
async function toFinish(room) {
  let tried = 0
  while (tried++ < 30) {
    const v = hostView(room)
    if (v.finished) return
    const alive = [v.me, ...v.players.filter((p) => p.status === 'alive')]
    if (alive.length <= v.seats) break
    const victim =
      v.players.find((p) => p.status === 'alive' && !p.isHost) || v.players.find((p) => p.status === 'alive')
    if (!victim) break
    await call(room.host, 'manual_eliminate', { playerId: victim.id })
    await sleep(100)
  }
  if (hostView(room).finished) return
  await call(room.host, 'finish_game', {})
  await waitForView(room, room.host, (v) => v.finished === true, 'finish')
}
async function ensureLobby(room) {
  const v = hostView(room)
  if (v.finished) {
    await call(room.host, 'host_action', { type: 'reset_to_lobby', payload: {} })
    await waitForView(room, room.host, (v) => !v.started && !v.finished, 'reset to lobby')
    return
  }
  if (v.started) {
    await toFinish(room)
    await call(room.host, 'host_action', { type: 'reset_to_lobby', payload: {} })
    await waitForView(room, room.host, (v) => !v.started && !v.finished, 'reset to lobby')
  }
}
async function startGame(room) {
  await ensureLobby(room)
  await ensurePlayers(room, hostView(room).settings.minPlayers)
  await call(room.host, 'start_game', {})
  await waitForView(room, room.host, (v) => v.started === true, 'start')
}
async function eliminateTo(room, target) {
  while (aliveCount(room) > target) {
    const v = hostView(room)
    const victim = v.players.find((p) => p.status === 'alive' && !p.isHost)
    assert(victim, 'есть живой гость для исключения')
    await call(room.host, 'manual_eliminate', { playerId: victim.id })
    await sleep(50)
  }
  return aliveCount(room)
}
async function testManualSeatsAndNotes() {
  console.log('\n-- manual seats and notes --')
  const shared = require('@bunker/shared')
  const room = await createRoom(8, 7)
  try {
    await ensureLobby(room)
    assert(hostView(room).seatsOverride === null, 'lobby starts with auto seats')

    await call(room.host, 'host_action', { type: 'set_seats', payload: { value: 3 } })
    await waitForView(room, room.host, (v) => v.seatsOverride === 3 && v.seats === 3, 'override 3 in lobby')
    await startGame(room)
    assert(hostView(room).seats === 3, 'override 3 survives start')

    await ensureLobby(room)
    assert(hostView(room).seatsOverride === null, 'reset clears override')
    assert(hostView(room).seats === shared.seatsFor(aliveCount(room)), 'auto seats after reset')

    const participantCount = 1 + hostView(room).players.length
    await assertFail(
      callRaw(room.host, 'host_action', { type: 'set_seats', payload: { value: 1 } }),
      'value 1 rejected',
      'Мест должно быть от 2'
    )
    await assertFail(
      callRaw(room.host, 'host_action', { type: 'set_seats', payload: { value: participantCount + 1 } }),
      'value above participants rejected',
      'Мест должно быть от 2'
    )
    await assertFail(
      callRaw(room.host, 'host_action', { type: 'set_seats', payload: { value: 2.5 } }),
      'non-integer rejected',
      'целым'
    )
    await call(room.host, 'host_action', { type: 'set_seats', payload: { value: null } })
    await waitForView(
      room,
      room.host,
      (v) => v.seatsOverride === null && v.seats === shared.seatsFor(aliveCount(room)),
      'null override clears'
    )

    await call(room.host, 'host_action', { type: 'set_seats', payload: { value: 2 } })
    await waitForView(room, room.host, (v) => v.seatsOverride === 2 && v.seats === 2, 'override 2')
    await startGame(room)

    const guestEntries = [...room.sockets.entries()].filter(([s]) => s !== room.host)
    const guestA = guestEntries[0][0]
    const guestB = guestEntries[1][0]
    const note = `ТЕКСТ_${Date.now()}_${Math.floor(Math.random() * 1e6)}`
    await call(guestA, 'save_note', { note })
    await waitForView(room, guestA, (v) => v.me.notes === note, 'guest own note')
    assert(hostView(room).players.find((p) => p.id === id(room, guestA))?.notes === note, 'host sees guest note')
    assert(
      view(room, guestB).players.find((p) => p.id === id(room, guestA))?.notes === '',
      'other guest sees empty note'
    )

    await assertFail(
      callRaw(guestA, 'host_action', { type: 'set_seats', payload: { value: 3 } }),
      'non-host set_seats rejected',
      'Только ведущий'
    )

    assert((await eliminateTo(room, 3)) === 3, 'alive is 3 before finish')
    await assertFail(callRaw(room.host, 'finish_game', {}), 'finish blocked at alive 3 with seats 2', 'Финал доступен')
    await eliminateTo(room, 2)
    await call(room.host, 'finish_game', {})
    await waitForView(room, room.host, (v) => v.finished === true, 'finish ok at alive 2')
    await assertFail(
      callRaw(room.host, 'host_action', { type: 'set_seats', payload: { value: 3 } }),
      'host set_seats rejected after finish',
      'Игра завершена'
    )

    await call(room.host, 'host_action', { type: 'reset_to_lobby', payload: {} })
    await waitForView(room, room.host, (v) => !v.started && !v.finished, 'reset after finish')
    assert(hostView(room).seatsOverride === null, 'reset clears override')
    assert(hostView(room).seats === shared.seatsFor(aliveCount(room)), 'reset auto seats')

    await startGame(room)
    assert(hostView(room).seats === shared.seatsFor(aliveCount(room)), 'restart uses auto seats')
    console.log('  ok: manual seats bounds, override survival, finish gate, reset/restart, guest notes')
  } finally {
    for (const [s] of room.sockets) if (s.connected) s.disconnect()
  }
}

async function testPayloadLeaks(room) {
  console.log('\n-- payload leak regressions --')

  async function resetAndStart() {
    await ensureLobby(room)
    await ensurePlayers(room, hostView(room).settings.minPlayers)
    await call(room.host, 'start_game', {})
    await waitForView(room, room.host, (v) => v.started === true && v.finished === false, 'fresh game started')
  }

  async function syncGuest(socket) {
    const v = view(room, socket)
    const hidden = shared.REVEAL_KEYS.find((k) => v.me.revealed[k] !== true)
    assert(hidden, 'есть скрытая характеристика для синхронизации')
    await call(socket, 'reveal', { keys: [hidden] })
    await waitForView(
      room,
      socket,
      (x) => x.log.some((e) => e.action === 'Раскрытие характеристик' && e.details.includes(hidden)),
      'гость догнал состояние'
    )
  }

  async function assertNoSecret(socket, secret, label) {
    assert(!JSON.stringify(view(room, socket).log).includes(secret), label + ': значение утекло в журнал гостя')
  }

  // 1. Журнал: hostOnly скрывает скрытые значения у не-ведущего
  await resetAndStart()
  {
    const live = hostView(room).players.filter((p) => !p.isHost && p.status === 'alive' && !p.offline)
    assert(live.length >= 3, 'нужно минимум три живых игрока')
    const target = live[0]
    const observer = live[1]
    const targetSocket = await socketForPlayer(room, target.id)
    const observerSocket = await socketForPlayer(room, observer.id)

    const targetView = view(room, targetSocket)
    if (targetView.me.revealed.hobby === true) {
      await call(targetSocket, 'hide_reveal', { keys: ['hobby'] })
      await waitForView(room, targetSocket, (v) => v.me.revealed.hobby === false, 'hobby скрыт')
    }

    const unique = (prefix) => `${prefix}_${Date.now()}_${Math.floor(Math.random() * 1e6)}`
    const setSecret = unique('СЕТ')
    const pack = shared.getPack(hostView(room).settings.packId)
    const currentHobby = view(room, targetSocket).me.character?.hobby ?? ''
    const hobbyName = pack.hobbies.map((h) => h.name).find((n) => !currentHobby.includes(n))
    assert(hobbyName, 'есть свободное хобби')
    const hobbyValue = `${hobbyName} (Новичок)`

    await call(room.host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: target.id, key: 'trait', value: setSecret }
    })
    await waitForView(room, room.host, (v) => JSON.stringify(v.log).includes(setSecret), 'host log set')
    await syncGuest(observerSocket)
    assert(
      view(room, room.host).log.some((e) => e.hostOnly === true && e.details.includes(setSecret)),
      'host set log entry has hostOnly'
    )
    assertNoSecret(observerSocket, setSecret, 'set_characteristic')

    await call(room.host, 'host_action', {
      type: 'add_characteristic',
      payload: { playerId: target.id, key: 'hobby', value: hobbyValue }
    })
    await waitForView(room, room.host, (v) => JSON.stringify(v.log).includes(hobbyValue), 'host log add')
    await syncGuest(observerSocket)
    assert(
      view(room, room.host).log.some((e) => e.hostOnly === true && e.details.includes(hobbyValue)),
      'host add log entry has hostOnly'
    )
    assertNoSecret(observerSocket, hobbyValue, 'add_characteristic')

    await call(room.host, 'host_action', {
      type: 'remove_characteristic_value',
      payload: { playerId: target.id, key: 'hobby', value: hobbyValue }
    })
    await waitForView(
      room,
      room.host,
      (v) => JSON.stringify(v.log).includes(`убрано '${hobbyValue}'`),
      'host log remove'
    )
    await syncGuest(observerSocket)
    assert(
      view(room, room.host).log.some((e) => e.hostOnly === true && e.details.includes(`убрано '${hobbyValue}'`)),
      'host remove log entry has hostOnly'
    )
    assertNoSecret(observerSocket, hobbyValue, 'remove_characteristic_value')
  }

  // 2. Заметки: чужие заметки видны только ведущему
  await resetAndStart()
  {
    const live = hostView(room).players.filter((p) => !p.isHost && p.status === 'alive' && !p.offline)
    assert(live.length >= 2, 'нужно минимум два живых игрока')
    const target = live[0]
    const observer = live[1]
    assert(target.id !== observer.id, 'наблюдатель и цель — разные игроки')
    const observerSocket = await socketForPlayer(room, observer.id)

    const note = `ЗАМЕТКА_${Date.now()}_${Math.floor(Math.random() * 1e6)}`
    await call(room.host, 'save_note', { playerId: target.id, note })
    await syncGuest(observerSocket)

    const hostTarget = view(room, room.host).players.find((p) => p.id === target.id)
    assert(hostTarget?.hostNotes === note, 'host sees host note')
    assert(hostTarget?.notes === '', 'host own notes not overwritten by host note')
    assert(
      view(room, observerSocket).players.find((p) => p.id === target.id)?.notes === '',
      'guest sees empty note for other'
    )
    assert(
      view(room, observerSocket).players.find((p) => p.id === target.id)?.hostNotes === '',
      'guest sees empty host note for other'
    )
    assert(view(room, observerSocket).me.notes === '', 'guest own notes untouched')
    assert(view(room, observerSocket).me.hostNotes === '', 'guest own hostNotes empty')

    const guestOwn = `МОЯ_ЗАМЕТКА_${Date.now()}_${Math.floor(Math.random() * 1e6)}`
    await call(observerSocket, 'save_note', { note: guestOwn })
    await syncGuest(observerSocket)
    assert(view(room, room.host).me.notes === '', 'host own notes not overwritten by guest note')
    assert(view(room, room.host).me.hostNotes === '', 'host own hostNotes empty')
    assert(
      view(room, room.host).players.find((p) => p.id === observer.id)?.notes === guestOwn,
      'host sees guest own note'
    )
    assert(
      view(room, room.host).players.find((p) => p.id === observer.id)?.hostNotes === '',
      'host sees empty hostNotes for guest'
    )
    assert(view(room, observerSocket).me.notes === guestOwn, 'guest sees own note')
    assert(view(room, observerSocket).me.hostNotes === '', 'guest own hostNotes empty')
    assert(
      view(room, room.host).players.find((p) => p.id === target.id)?.hostNotes === note,
      'host host note survives guest own note'
    )
    assert(
      view(room, room.host).players.find((p) => p.id === target.id)?.notes === '',
      'guest own note does not overwrite host host note'
    )
    const guestB = live[2]
    const socketB = await socketForPlayer(room, guestB.id)
    await syncGuest(socketB)
    assert(
      view(room, socketB).players.find((p) => p.id === target.id)?.notes === '' &&
        view(room, socketB).players.find((p) => p.id === target.id)?.hostNotes === '',
      'other guest sees no note or host note on target'
    )
    assert(
      view(room, socketB).me.notes === '' && view(room, socketB).me.hostNotes === '',
      'other guest own notes empty'
    )
  }

  // 3. Сброс в лобби очищает оба поля заметок
  await resetAndStart()
  {
    const hv = hostView(room)
    for (const p of hv.players) {
      assert(p.notes === '', `reset: notes очищены у ${p.id}`)
      assert(p.hostNotes === '', `reset: hostNotes очищены у ${p.id}`)
    }
  }

  // 4. Голосование: цели и распределение скрыты и у гостя, и у ведущего
  await resetAndStart()
  {
    const live = hostView(room).players.filter((p) => !p.isHost && p.status === 'alive' && !p.offline)
    assert(live.length >= 3, 'нужно минимум три живых игрока')
    const voter = live[0]
    const target = live[1]
    const observer = live[2]
    assert(new Set([voter.id, target.id, observer.id]).size === 3, 'голосующий, цель и наблюдатель — разные игроки')
    const voterSocket = await socketForPlayer(room, voter.id)
    const observerSocket = await socketForPlayer(room, observer.id)

    await call(room.host, 'host_action', { type: 'start_voting', payload: {} })
    await waitForView(room, room.host, (v) => v.voting === true && v.votedCount === 0, 'voting started')
    await call(voterSocket, 'vote', { targetId: target.id })
    await waitForView(
      room,
      voterSocket,
      (v) => v.myVote === target.id && v.voters.includes(voter.id) && v.votedCount === 1,
      'vote recorded'
    )

    const checkHidden = (v, label) => {
      assert(Object.keys(v.voteCounts).length === 0, label + ': voteCounts visible during voting')
      assert(v.pendingElimination.length === 0, label + ': pendingElimination visible during voting')
      assert(
        v.players.every((p) => p.voteTarget === null),
        label + ': other voteTarget visible during voting'
      )
      assert(v.voters.includes(voter.id), label + ': voter missing from voters')
      assert(v.votedCount === 1, label + ': votedCount wrong')
      const voteEntries = v.log.filter((e) => e.action === 'Голос' || e.action === 'Голос установлен ведущим')
      assert(
        voteEntries.every((e) => !e.details.includes(target.name) && !e.details.includes(target.id)),
        label + ': цель голоса в журнале'
      )
    }
    checkHidden(view(room, voterSocket), 'guest voter')
    checkHidden(view(room, observerSocket), 'guest observer')
    checkHidden(view(room, room.host), 'host')

    await call(room.host, 'host_action', { type: 'end_voting', payload: {} })
    await waitForView(room, room.host, (v) => !v.voting && Object.keys(v.voteCounts).length > 0, 'voting ended')
    await waitForView(
      room,
      voterSocket,
      (v) => !v.voting && v.voteCounts[target.id] === 1 && v.pendingElimination.includes(target.id),
      'guest sees final tally'
    )
    const h = view(room, room.host)
    assert(h.voteCounts[target.id] === 1, 'host final vote count')
    assert(h.pendingElimination.includes(target.id), 'host final candidates')
    const gv = view(room, voterSocket)
    assert(gv.voteCounts[target.id] === 1, 'guest final vote count')
    assert(gv.pendingElimination.includes(target.id), 'guest final candidates')
    assert(gv.myVote === target.id, 'guest keeps own vote after end')
    const voteEntries = gv.log.filter((e) => e.action === 'Голос' || e.action === 'Голос установлен ведущим')
    const badVoteEntries = voteEntries.filter((e) => e.details.includes(target.name) || e.details.includes(target.id))
    if (badVoteEntries.length) {
      console.log(
        '  BAD VOTE ENTRIES:',
        JSON.stringify(badVoteEntries.map((e) => ({ action: e.action, details: e.details })))
      )
    }
    assert(badVoteEntries.length === 0, 'цель голоса в журнале после завершения')

    const full = (await call(room.host, 'get_full_characters', {})).characters
    assert(full.length > 0, 'host gets full characters')
    await assertFail(
      call(observerSocket, 'get_full_characters', {}),
      'guest get_full_characters rejected',
      'Только ведущий'
    )
  }

  await ensureLobby(room)
  console.log('  ok: журнал hostOnly, чужие заметки, приватность голосования, get_full_characters')
}

async function testVoteEventPrivacy(room) {
  console.log('\n-- vote event privacy (outgoing events) --')

  await ensureLobby(room)
  await ensurePlayers(room, hostView(room).settings.minPlayers)
  await call(room.host, 'start_game', {})
  await waitForView(room, room.host, (v) => v.started === true && v.finished === false, 'fresh game started')

  const live = hostView(room).players.filter((p) => !p.isHost && p.status === 'alive' && !p.offline)
  assert(live.length >= 3, 'нужно минимум три живых игрока')
  const voter = live[0]
  const target = live[1]
  const observer = live[2]
  assert(new Set([voter.id, target.id, observer.id]).size === 3, 'голосующий, цель и наблюдатель — разные игроки')
  const voterSocket = await socketForPlayer(room, voter.id)
  const observerSocket = await socketForPlayer(room, observer.id)

  const received = []
  const onVoteCast = (payload) => received.push(payload)
  voterSocket.on('vote_cast', onVoteCast)
  observerSocket.on('vote_cast', onVoteCast)

  await call(room.host, 'host_action', { type: 'start_voting', payload: {} })
  await waitForView(room, room.host, (v) => v.voting === true && v.votedCount === 0, 'voting started')
  await call(voterSocket, 'vote', { targetId: target.id })
  await waitForView(room, voterSocket, (v) => v.myVote === target.id && v.votedCount === 1, 'vote recorded')

  if (received.length === 0) {
    console.log('  ok: vote_cast не эмитится')
  } else {
    assert(
      received.every((p) => !Object.prototype.hasOwnProperty.call(p, 'votedFor')),
      'vote_cast содержит votedFor'
    )
    assert(
      received.every(
        (p) =>
          !Object.prototype.hasOwnProperty.call(p, 'votedFor') &&
          p.votedFor !== target.id &&
          !Object.prototype.hasOwnProperty.call(p, 'targetId') &&
          !Object.prototype.hasOwnProperty.call(p, 'targetName') &&
          !(typeof p.name === 'string' && p.name === target.name)
      ),
      'vote_cast раскрывает цель голоса'
    )
    console.log('  ok: vote_cast без цели голоса')
  }

  await call(room.host, 'host_action', { type: 'end_voting', payload: {} })
  await waitForView(room, room.host, (v) => !v.voting, 'voting ended')
}

async function testPrivatePeek() {
  console.log('\n-- private peek privacy and delivery --')
  const room = await createRoom(6, 6)
  const host = room.host
  const alive = hostView(room).players.filter((p) => !p.isHost && p.status === 'alive' && !p.offline)
  assert(alive.length >= 4, 'нужно минимум четыре гостя')

  const full = (await call(host, 'get_full_characters', {})).characters
  const fullById = new Map(full.map((c) => [c.id, c.character]))
  const hostHealth = hostView(room).me.character?.health ?? ''
  const candidates = alive.filter((p) => {
    const h = fullById.get(p.id)?.health
    return h && h !== hostHealth
  })
  assert(candidates.length >= 2, 'есть гости с другим здоровьем')
  const source = candidates[0]
  const receiver = candidates.find((p) => p.id !== source.id)

  const fullSource = fullById.get(source.id)
  assert(fullSource, 'у источника есть полный персонаж')
  const value = fullSource.health
  assert(typeof value === 'string' && value.length > 0, 'health источника непустой')
  const observer = alive.find((p) => p.id !== source.id && p.id !== receiver.id && fullById.get(p.id)?.health !== value)
  assert(observer, 'есть наблюдатель с другим здоровьем')

  const sourceSocket = await socketForPlayer(room, source.id)
  const receiverSocket = await socketForPlayer(room, receiver.id)
  const observerSocket = await socketForPlayer(room, observer.id)
  const spectatorSocket = connect()
  watch(spectatorSocket, room.states)
  const spectator = await call(spectatorSocket, 'join', { code: room.code, name: 'Spec' })

  const sourcePeeks = []
  const observerPeeks = []
  const receiverPeeks = []
  sourceSocket.on('private_peek', (p) => sourcePeeks.push(p))
  observerSocket.on('private_peek', (p) => observerPeeks.push(p))
  receiverSocket.on('private_peek', (p) => receiverPeeks.push(p))

  const sourceRevealedBefore = view(room, observerSocket).players.find((p) => p.id === source.id)?.revealed
  const maskedBefore = view(room, observerSocket).players.find((p) => p.id === source.id)?.character?.health
  assert(maskedBefore !== value, 'маскированная health не содержит полного значения')

  const res = await call(host, 'host_action', {
    type: 'private_peek',
    payload: { sourceId: source.id, receiverId: receiver.id, key: 'health' }
  })
  assert(res.ok === true, 'private_peek принят ведущим: ' + JSON.stringify(res))

  await waitFor(() => receiverPeeks.length === 1, 'receiver получил private_peek', 5000)
  assert(receiverPeeks[0].value === value, 'receiver получил полное значение health')
  assert(receiverPeeks[0].sourceName === source.name, 'receiver получил имя источника')
  assert(receiverPeeks[0].key === 'health', 'receiver получил ключ')
  assert(receiverPeeks[0].expiresAt > Date.now(), 'expiresAt в будущем')
  assert(receiverPeeks[0].expiresAt > Date.now() + 14_000, 'TTL не меньше 15с')
  assert(receiverPeeks[0].expiresAt <= Date.now() + 16_000, 'TTL не больше 15с')

  await waitForView(room, observerSocket, (v) => v.players.some((p) => p.id === source.id), 'observer view')
  assert(sourcePeeks.length === 0, 'источник не получил private_peek')
  assert(observerPeeks.length === 0, 'наблюдатель не получил private_peek')

  const afterHost = hostView(room)
  const hostSource = afterHost.players.find((p) => p.id === source.id)
  assert(hostSource && hostSource.character?.health !== value, 'host view не содержит полного health источника')
  assert(JSON.stringify(afterHost).includes(value) === false, 'host view JSON не содержит приватного значения')
  const obsView = view(room, observerSocket)
  const obsSource = obsView.players.find((p) => p.id === source.id)
  assert(obsSource.character?.health !== value, 'guest view не содержит полного health источника')
  assert(JSON.stringify(obsView).includes(value) === false, 'guest view JSON не содержит приватного значения')
  assert(JSON.stringify(sourceRevealedBefore) === JSON.stringify(obsSource.revealed), 'revealed источника не изменился')

  const peekLog = afterHost.log.filter((e) => e.action === 'Тайный просмотр')
  assert(peekLog.length === 1, 'в журнале хоста одна запись «Тайный просмотр»')
  assert(peekLog[0].details.includes(`${source.name} → ${receiver.name}: health`), 'журнал содержит факт передачи')
  assert(!peekLog[0].details.includes(value), 'журнал не содержит приватного значения')
  assert(peekLog[0].hostOnly === true, 'журнал hostOnly')
  assert(
    view(room, receiverSocket).log.filter((e) => e.action === 'Тайный просмотр').length === 0,
    'у получателя нет записи в журнале'
  )
  assert(
    view(room, sourceSocket).log.filter((e) => e.action === 'Тайный просмотр').length === 0,
    'у источника нет записи в журнале'
  )

  await assertFail(
    call(sourceSocket, 'host_action', {
      type: 'private_peek',
      payload: { sourceId: receiver.id, receiverId: observer.id, key: 'health' }
    }),
    'не-ведущий не может private_peek',
    'Только ведущий'
  )
  await assertFail(
    call(host, 'host_action', {
      type: 'private_peek',
      payload: { sourceId: receiver.id, receiverId: observer.id, key: 'nope' }
    }),
    'недопустимый ключ',
    'Недопустимый ключ'
  )
  await assertFail(
    call(host, 'host_action', {
      type: 'private_peek',
      payload: { sourceId: spectator.playerId, receiverId: receiver.id, key: 'health' }
    }),
    'спектатор как источник',
    'Источник недоступен'
  )
  await assertFail(
    call(host, 'host_action', {
      type: 'private_peek',
      payload: { sourceId: receiver.id, receiverId: receiver.id, key: 'health' }
    }),
    'источник и получатель совпадают',
    'Выберите разных игроков'
  )

  await toFinish(room)
  await waitForView(room, host, (v) => v.finished === true, 'finished')
  await assertFail(
    call(host, 'host_action', {
      type: 'private_peek',
      payload: { sourceId: source.id, receiverId: receiver.id, key: 'health' }
    }),
    'private_peek после finish',
    'Игра не идёт'
  )

  for (const s of [host, sourceSocket, receiverSocket, observerSocket, spectatorSocket]) s.disconnect()
  console.log(
    '  ok: private_peek доставлен одному получателю, приватное значение не в state/журнале, негативы отклонены'
  )
}

async function testDescriptionResolver(room) {
  console.log('\n-- description resolver tests --')
  const shared = require('@bunker/shared')
  const { getPack, resolveDescriptions } = shared
  const pack = getPack('base')
  assert(shared.normalize('Ёлка') === 'елка', 'normalize ё→е')
  assert(shared.normalize('  АстМА ') === 'астма', 'normalize trim/case')

  const pilot = pack.diagnoses.find((d) => d.description)
  assert(pilot, 'base есть диагноз с описанием')
  const byHealth = resolveDescriptions('health', ` ${pilot.name.toUpperCase()} (тяжелая) · телосложение: X `, pack)
  assert(byHealth.length === 1, `health: одна запись, получено ${byHealth.length}`)
  assert(byHealth[0].name === pilot.name, 'health: имя совпадает с паком')
  assert(byHealth[0].description === pilot.description, 'health: описание из пака')
  assert(!byHealth[0].description.includes('(тяжелая)'), 'health: степень не попала в описание')

  const phobia = pack.phobias.find((p) => p.description)
  assert(phobia, 'base есть фобия с описанием')
  const byPhobia = resolveDescriptions('phobia', `${phobia.name.toUpperCase()} (выраженная)`, pack)
  assert(byPhobia.length === 1 && byPhobia[0].name === phobia.name, 'phobia: нормализация и степень')

  assert(resolveDescriptions('health', 'СуперБолезнь', pack).length === 0, 'health: неизвестное имя → []')
  assert(resolveDescriptions('nope', pilot.name, pack).length === 0, 'неизвестный ключ → []')

  // полное покрытие описаний
  for (const key of ['diagnoses', 'phobias']) {
    const items = pack[key]
    assert(items.length === (key === 'diagnoses' ? 77 : 54), `${key} count`)
    const descs = items.map((x) => x.description)
    for (const d of items) {
      assert(d.description && d.description.trim().length > 0, `${key} ${d.id} has description`)
      assert(d.description.length <= 160, `${key} ${d.id} <=160`)
      assert(!d.description.includes('\\n'), `${key} ${d.id} no newline`)
      assert(!/[A-Za-z]/.test(d.description), `${key} ${d.id} no latin`)
    }
    const uniq = new Set(descs)
    assert(uniq.size === descs.length, `${key} all texts unique`)
    for (const d of items) {
      const r = resolveDescriptions(key === 'diagnoses' ? 'health' : 'phobia', d.name, pack)
      assert(r.length === 1, `${key} ${d.id} resolves`)
    }
  }
  const nycto = pack.phobias.find((p) => p.id === 'niktofobiya')
  assert(nycto && /темнот|ноч/i.test(nycto.description), 'nyctophobia mentions darkness/night')
  assert(nycto && !/одиночеств/i.test(nycto.description), 'nyctophobia not loneliness')

  const locations = pack.bunker.locations
  assert(locations.length === 30, 'base: 30 локаций')
  const locTexts = locations.map((l) => l.description)
  for (const l of locations) {
    assert(l.description && l.description.trim().length > 0, `location ${l.id} has description`)
    assert(l.description.length <= 260, `location ${l.id} <=260`)
    assert(!l.description.includes('\n'), `location ${l.id} no newline`)
    assert(!/[A-Za-z]/.test(l.description), `location ${l.id} no latin`)
  }
  assert(new Set(locTexts).size === locTexts.length, 'base: all location texts unique')

  assert(
    shared.resolveBunkerLocation(pack, locations[0].name) === locations[0].description,
    'resolveBunkerLocation: по имени'
  )
  const variantSource = locations.find((l) => /[еЕ]/.test(l.name)) ?? locations[0]
  const variant = variantSource.name.toUpperCase().replace(/[ЕЁ]/g, 'Ё')
  assert(variant !== variantSource.name, 'resolveBunkerLocation: вариант меняет регистр/ё')
  assert(
    shared.resolveBunkerLocation(pack, variant) === variantSource.description,
    'resolveBunkerLocation: регистр и ё→е'
  )
  assert(
    shared.resolveBunkerLocation(pack, 'Несуществующая локация') === null,
    'resolveBunkerLocation: неизвестное → null'
  )
  const mini = getPack('mini')
  const emptyMini = mini.bunker.locations.find((l) => !l.description)
  assert(emptyMini, 'mini есть локация без описания')
  assert(
    shared.resolveBunkerLocation(mini, emptyMini.name) === null,
    'resolveBunkerLocation: mini с пустым описанием → null'
  )

  const delivered = await callRaw(room.host, 'get_pack', { packId: 'base' })
  assert(delivered.ok, 'get_pack(base) ok')
  for (const key of ['diagnoses', 'phobias']) {
    const items = delivered.pack[key]
    for (let i = 0; i < 5; i++) {
      assert(
        items[i] && items[i].description && items[i].description.trim().length > 0,
        `get_pack base ${key}[${i}] description`
      )
    }
  }
  const fromDelivery = resolveDescriptions(
    'health',
    delivered.pack.diagnoses.find((d) => d.description).name,
    delivered.pack
  )
  assert(fromDelivery.length === 1, 'get_pack(base) резолвит пилотный диагноз')
  const deliveredLocations = delivered.pack.bunker?.locations ?? []
  assert(deliveredLocations.length === locations.length, 'get_pack(base) доставляет все локации')
  for (const l of deliveredLocations) {
    assert(typeof l.description === 'string' && l.description.length > 0, `get_pack(base) location ${l.id} description`)
    const source = locations.find((x) => x.id === l.id)
    assert(source && l.description === source.description, `get_pack(base) location ${l.id} text intact`)
  }
  console.log('  ok: normalize, health/phobia, пустой description, get_pack(base) 5+5')
  console.log('  ok: base locations 30/30, resolveBunkerLocation, get_pack(base) delivery')
}

async function main() {
  const shared = require('@bunker/shared')
  const room = await createRoom(7, 6)
  const host = room.host
  const guests = Array.from(room.sockets.entries()).filter(([s]) => s !== host)
  const p1 = guests[0][0],
    p2 = guests[1][0],
    p3 = guests[2][0],
    p4 = guests[3][0],
    p5 = guests[4][0],
    p6 = guests[5][0]
  const ids = {
    p1: id(room, p1),
    p2: id(room, p2),
    p3: id(room, p3),
    p4: id(room, p4),
    p5: id(room, p5),
    p6: id(room, p6),
    host: id(room, host)
  }
  console.log('room', room.code, 'ids', ids)

  const v0 = view(room, host)
  assert(v0.started === true, 'game started')
  assert(v0.finished === false, 'game not finished')
  assert(v0.phase === undefined, 'no phase in view')
  assert(v0.round === undefined, 'no round in view')
  assert(v0.voting === false, 'voting starts inactive')
  assert(v0.me.muted === undefined, 'muted field removed')
  assert(v0.silenced === undefined, 'silenced field removed')
  assert(
    v0.players.every((p) => p.muted === undefined),
    'muted removed from players'
  )
  console.log('  ok: started, no phase/round, voting inactive, no mute/silence fields')

  // 1. reveal / hide own characteristics
  await call(p1, 'reveal', { keys: ['gender'] })
  await waitForView(room, p1, (v) => v.me.revealed.gender === true, 'p1 gender revealed')
  await call(p1, 'hide_reveal', { keys: ['gender'] })
  await waitForView(room, p1, (v) => v.me.revealed.gender === false, 'p1 gender hidden')
  await call(p1, 'reveal', { keys: ['age', 'hobby'] })
  await waitForView(room, p1, (v) => v.me.revealed.age && v.me.revealed.hobby, 'p1 multi-reveal')
  await assertFail(callRaw(p1, 'reveal', { keys: ['age'] }), 'same key cannot be revealed twice', 'уже раскрыты')
  console.log('  ok: reveal and hide own characteristics')

  // 2. voting is host-started; votes rejected before start
  await assertFail(
    callRaw(p2, 'vote', { targetId: ids.p3 }),
    'vote rejected before host starts',
    'Голосование не активно'
  )
  await callRaw(host, 'host_action', { type: 'start_voting', payload: {} })
  await waitForView(room, host, (v) => v.voting === true && v.votedCount === 0, 'voting started')
  await call(p2, 'vote', { targetId: ids.p3 })
  await waitForView(room, host, (v) => v.voters.includes(ids.p2) && v.votedCount === 1, 'vote counted while active')
  console.log('  ok: voting starts on host command and accepts votes')

  // 3. host ends voting; votes locked, can start a new round
  await callRaw(host, 'host_action', { type: 'end_voting', payload: {} })
  await assertFail(callRaw(p3, 'vote', { targetId: ids.p4 }), 'vote rejected after host ends', 'Голосование не активно')
  await callRaw(host, 'host_action', { type: 'start_voting', payload: {} })
  await waitForView(room, host, (v) => v.voting === true && v.votedCount === 0, 'new voting round started and cleared')
  await call(p3, 'vote', { targetId: ids.p4 })
  await waitForView(room, host, (v) => v.voters.includes(ids.p3) && v.votedCount === 1, 'vote in new round')
  console.log('  ok: host ends voting and starts a new round')

  // 4. host can reset votes inside active voting
  await call(host, 'clear_votes', {})
  await waitForView(room, host, (v) => v.voting === true && v.voters.length === 0, 'votes reset inside active voting')
  await call(p4, 'vote', { targetId: ids.p5 })
  await waitForView(room, host, (v) => v.voters.includes(ids.p4) && v.votedCount === 1, 'vote after reset')
  console.log('  ok: host resets votes while voting is active')

  // 6. old phase action rejected
  await assertFail(
    callRaw(host, 'host_action', { type: 'finish_round', payload: {} }),
    'finish_round rejected',
    'Неизвестное действие ведущего'
  )
  console.log('  ok: old phase actions rejected')

  // 7. Исключение до мест не завершает игру; finish_game/undo_finish и блокировки во время финала
  await call(host, 'manual_eliminate', { playerId: ids.p1 })
  await waitForView(room, host, (v) => v.players.find((p) => p.id === ids.p1)?.status === 'eliminated', 'p1 eliminated')
  await call(host, 'manual_eliminate', { playerId: ids.p2 })
  await waitForView(room, host, (v) => v.players.find((p) => p.id === ids.p2)?.status === 'eliminated', 'p2 eliminated')
  await call(host, 'manual_eliminate', { playerId: ids.p3 })
  await waitForView(room, host, (v) => v.players.find((p) => p.id === ids.p3)?.status === 'eliminated', 'p3 eliminated')
  await call(host, 'manual_eliminate', { playerId: ids.p4 })
  await waitForView(room, host, (v) => v.players.find((p) => p.id === ids.p4)?.status === 'eliminated', 'p4 eliminated')
  await callRaw(host, 'host_action', { type: 'end_voting', payload: {} })
  await waitForView(room, host, (v) => v.voting === false, ' голосование завершено перед проверкой финала')
  const mid = view(room, host)
  assert(mid.finished === false, 'не finished при живых <= мест без finish_game')
  assert(mid.voting === false, ' голосование не активно до финала')
  assert(mid.me.revealed.gender !== true, 'ничего не раскрыто автоматически')
  const aliveAtSeats = [mid.me, ...mid.players.filter((p) => p.status === 'alive')]
  assert(aliveAtSeats.length === 3, `alive should be 3, got ${aliveAtSeats.length}`)

  // Маска чужих карт до финала: в замаскированном professions нет записей без раскрытого ключа способности;
  // у записей с раскрытой способностью professionId/experienceMonths равны null, если ключ profession не раскрыт
  for (const p of mid.players) {
    if (p.id === mid.me.id) continue
    const ch = p.character
    if (!ch) continue
    for (const e of ch.professions || []) {
      const key = 'professionAbility:' + e.entryId
      assert(p.revealed?.[key] === true, `foreign profession ${e.entryId} masked with revealed ability`)
      if (p.revealed.profession !== true) {
        assert(e.professionId === null, `foreign profession ${e.entryId} professionId not null when profession hidden`)
        assert(
          e.experienceMonths === null,
          `foreign profession ${e.entryId} experienceMonths not null when profession hidden`
        )
      }
    }
  }

  await callRaw(host, 'finish_game', {})
  await waitForView(room, host, (v) => v.finished === true && v.voting === false, 'finished by finish_game')
  const fh = view(room, host)
  const alivePlayers = [fh.me, ...fh.players.filter((p) => p.status === 'alive')]
  assert(alivePlayers.length === 3, `alive should be 3, got ${alivePlayers.length}`)
  for (const p of alivePlayers) {
    for (const k of [...shared.REVEAL_KEYS, 'height']) {
      assert(p.revealed?.[k] === true, `stat ${k} revealed for ${p.name}`)
    }
    for (const e of p.character?.professions || []) {
      const key = 'professionAbility:' + e.entryId
      const ability = shared.getProfessionAbility(e.professionId, e.experienceMonths, shared.BASE_PACK)
      if (ability !== null) {
        assert(p.revealed?.[key] === true, `ability revealed for ${p.name} ${e.entryId}`)
      } else {
        assert(p.revealed?.[key] !== true, `empty ability key removed for ${p.name} ${e.entryId}`)
      }
    }
  }
  const excluded = fh.players.filter((p) => p.status === 'eliminated')
  assert(excluded.length === 4, `excluded should be 4, got ${excluded.length}`)
  for (const p of excluded) {
    for (const k of [...shared.REVEAL_KEYS, 'height']) {
      assert(p.revealed?.[k] === true, `excluded stat ${k} revealed for ${p.name}`)
    }
    for (const e of p.character?.professions || []) {
      const key = 'professionAbility:' + e.entryId
      const ability = shared.getProfessionAbility(e.professionId, e.experienceMonths, shared.BASE_PACK)
      if (ability !== null) {
        assert(p.revealed?.[key] === true, `excluded ability revealed for ${p.name} ${e.entryId}`)
      } else {
        assert(p.revealed?.[key] !== true, `excluded empty ability key removed for ${p.name} ${e.entryId}`)
      }
    }
  }
  assert(fh.voting === false, 'voting stops when game finishes')
  console.log('  ok: finish_game reveals all alive and excluded')

  await assertFail(callRaw(host, 'reveal', { keys: ['gender'] }), 'reveal after finish rejected', 'Игра завершена')
  await assertFail(callRaw(host, 'hide_reveal', { keys: ['gender'] }), 'hide after finish rejected', 'Игра завершена')
  await assertFail(callRaw(host, 'vote', { targetId: ids.p5 }), 'vote after finish rejected', 'Игра завершена')
  await assertFail(
    callRaw(host, 'manual_return', { playerId: ids.p1 }),
    'return after finish rejected',
    'Сначала отмените финал'
  )
  assert(view(room, host).finished === true, 'still finished after rejected return')
  console.log('  ok: actions rejected after finish')

  await call(host, 'undo_finish', {})
  await waitForView(room, host, (v) => v.finished === false && v.voting === false, 'un-finished after undo')
  assert(view(room, host).me.revealed.gender !== true, 'gender hidden again after undo')
  console.log('  ok: undo_finish rolls back reveals')

  await call(host, 'manual_return', { playerId: ids.p1 })
  await waitForView(
    room,
    host,
    (v) => v.finished === false && v.players.find((p) => p.id === ids.p1)?.status === 'alive',
    'returned after undo'
  )
  console.log('  ok: manual return works after undo')

  // Desync regression: host slot index must align with server array index, not reveal order
  {
    // clear P1 professions
    for (let i = 0; i < 4; i++) {
      await call(host, 'host_action', {
        type: 'remove_characteristic_value',
        payload: { playerId: ids.p1, key: 'profession', value: 0 }
      })
      await sleep(120)
    }
    await waitForView(room, p1, (v) => (v.me.character?.professions || []).length === 0, 'p1 zero professions')
    await call(host, 'host_action', {
      type: 'add_characteristic',
      payload: { playerId: ids.p1, key: 'profession', random: true }
    })
    await call(host, 'host_action', {
      type: 'add_characteristic',
      payload: { playerId: ids.p1, key: 'profession', random: true }
    })
    await waitForView(room, p1, (v) => (v.me.character?.professions || []).length === 2, 'p1 two professions')
    // Детерминированно: entry 0 = Новичок (нет способности), entry 1 = Профессионал (есть способность)
    await call(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p1, key: 'стаж', value: 'Новичок', entryIndex: 0 }
    })
    await call(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p1, key: 'стаж', value: 'Профессионал', entryIndex: 1 }
    })
    await waitForView(
      room,
      p1,
      (v) => {
        const ps = v.me.character?.professions || []
        return (
          ps.length === 2 &&
          shared.getProfessionAbility(ps[0].professionId, ps[0].experienceMonths, shared.BASE_PACK) === null &&
          shared.getProfessionAbility(ps[1].professionId, ps[1].experienceMonths, shared.BASE_PACK) !== null
        )
      },
      'p1 entry0 Новичок без способности, entry1 Профессионал со способностью'
    )
    const profs = view(room, p1).me.character.professions
    assert(profs.length === 2, 'p1 has 2 professions')
    const e0 = profs[0],
      e1 = profs[1]
    assert(
      shared.getProfessionAbility(e0.professionId, e0.experienceMonths, shared.BASE_PACK) === null,
      'entry0 has no ability (Новичок)'
    )
    assert(
      shared.getProfessionAbility(e1.professionId, e1.experienceMonths, shared.BASE_PACK) !== null,
      'entry1 has ability (Профессионал)'
    )
    // host's masked view of P1: slotCounts.profession === 2 total, independent of reveal
    const masked = view(room, host).players.find((p) => p.id === ids.p1)
    assert(
      masked && masked.character && masked.character.slotCounts && masked.character.slotCounts.profession === 2,
      'slotCounts.profession === 2 total'
    )
    // раскрытие обязательно: только у второй записи
    await call(p1, 'reveal', { keys: ['professionAbility:' + e1.entryId] })
    await waitForView(
      room,
      p1,
      (v) => v.me.revealed['professionAbility:' + e1.entryId] === true,
      'p1 entry1 ability revealed'
    )
    // замаскированный вид хоста: professions содержит ровно одну запись, её entryId = entryId второй, slotCounts.profession === 2
    const maskedAfter = view(room, host).players.find((p) => p.id === ids.p1)
    assert(
      maskedAfter && maskedAfter.character && maskedAfter.character.professions.length === 1,
      'masked professions has exactly 1 entry'
    )
    assert(
      maskedAfter.character.professions[0].entryId === e1.entryId,
      'masked entryId === entryId второй (' + e1.entryId + ')'
    )
    assert(
      maskedAfter.character.professions[0].ability && maskedAfter.character.professions[0].ability.name,
      'masked entry has ability name'
    )
    // host sets стаж по слоту 1 (entryIndex 0) -> серверный индекс 0 = e0 (Новичок), вторая (e1) не меняется
    const before0 = e0.experienceMonths
    const before1 = e1.experienceMonths
    await call(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p1, key: 'стаж', value: 'Эксперт', entryIndex: 0 }
    })
    await waitForView(
      room,
      p1,
      (v) => {
        const ps = v.me.character?.professions || []
        return (
          ps.length === 2 &&
          ps.find((e) => e.entryId === e0.entryId)?.experienceMonths !== before0 &&
          ps.find((e) => e.entryId === e1.entryId)?.experienceMonths === before1
        )
      },
      'p1 server index 0 changed, index 1 unchanged'
    )
    const after2 = view(room, p1).me.character.professions
    const a0 = after2.find((e) => e.entryId === e0.entryId)
    const a1 = after2.find((e) => e.entryId === e1.entryId)
    assert(a0 && a0.experienceMonths !== before0, 'server index 0 profession changed (' + e0.entryId + ')')
    assert(a1 && a1.experienceMonths === before1, 'server index 1 profession unchanged (' + e1.entryId + ')')
    console.log('  ok: host slot index aligns with server array index (desync fixed)')
  }

  // НОВЫЕ КЕЙСЫ: раскрытая profession из полного списка, обменvisibility, сброс бана, числовые поля бункера

  // НОВОЕ: раскрытая профессия видна другим по полному списку, даже без раскрытых способностей
  {
    // P1: две профессии, entry0 Новичок (нет способности), entry1 Профессионал (есть способность)
    for (let i = 0; i < 4; i++) {
      await call(host, 'host_action', {
        type: 'remove_characteristic_value',
        payload: { playerId: ids.p1, key: 'profession', value: 0 }
      })
      await sleep(120)
    }
    await call(host, 'host_action', {
      type: 'add_characteristic',
      payload: { playerId: ids.p1, key: 'profession', random: true }
    })
    await call(host, 'host_action', {
      type: 'add_characteristic',
      payload: { playerId: ids.p1, key: 'profession', random: true }
    })
    await waitForView(room, p1, (v) => (v.me.character?.professions || []).length === 2, 'p1 two professions')
    await call(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p1, key: 'стаж', value: 'Новичок', entryIndex: 0 }
    })
    await call(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p1, key: 'стаж', value: 'Профессионал', entryIndex: 1 }
    })
    await waitForView(
      room,
      p1,
      (v) => {
        const ps = v.me.character?.professions || []
        return (
          ps.length === 2 &&
          shared.getProfessionAbility(ps[0].professionId, ps[0].experienceMonths, shared.BASE_PACK) === null &&
          shared.getProfessionAbility(ps[1].professionId, ps[1].experienceMonths, shared.BASE_PACK) !== null
        )
      },
      'p1 entry0 Новичок, entry1 Профессионал'
    )
    const p1Profs = view(room, p1).me.character.professions
    assert(p1Profs.length === 2, 'p1 has 2 professions')

    // раскрыт ТОЛЬКО ключ profession, способности не раскрыты
    await call(p1, 'reveal', { keys: ['profession'] })
    await waitForView(room, p1, (v) => v.me.revealed.profession === true, 'p1 profession key revealed')
    assert(
      view(room, p1).me.revealed['professionAbility:' + p1Profs[1].entryId] !== true,
      'ability of entry1 not revealed'
    )

    const profText = (ch) =>
      (ch.profession || [])
        .map((e) => {
          const prof = shared.PROFESSIONS.find((x) => x.id === e.professionId)
          return `${prof?.name ?? e.professionId} (${shared.experienceLabel(e.experienceMonths)})`
        })
        .join(', ')

    const p0Name = shared.getProfessionById(p1Profs[0].professionId, shared.BASE_PACK).name
    const p1Name = shared.getProfessionById(p1Profs[1].professionId, shared.BASE_PACK).name

    // маска хоста: profession содержит обе записи, текст содержит оба названия
    const hMask = view(room, host).players.find((pl) => pl.id === ids.p1).character
    assert(hMask && hMask.profession && hMask.profession.length === 2, 'host mask profession has 2 entries')
    assert(
      hMask.profession
        .map((e) => e.entryId)
        .sort()
        .join(',') ===
        p1Profs
          .map((e) => e.entryId)
          .sort()
          .join(','),
      'host mask profession entryIds match'
    )
    assert(
      profText(hMask).includes(p0Name) && profText(hMask).includes(p1Name),
      'host mask profession text contains both names'
    )

    // маска второго игрока (P2 смотрит на P1): то же самое
    const p2Mask = view(room, p2).players.find((pl) => pl.id === ids.p1).character
    assert(p2Mask && p2Mask.profession && p2Mask.profession.length === 2, 'p2 mask profession has 2 entries')
    assert(
      profText(p2Mask).includes(p0Name) && profText(p2Mask).includes(p1Name),
      'p2 mask profession text contains both names'
    )

    // при НЕраскрытом ключе profession значения нет: profession === null, текст пуст
    await call(p1, 'hide_reveal', { keys: ['profession'] })
    await waitForView(room, p1, (v) => v.me.revealed.profession === false, 'p1 profession key hidden')
    const hMask2 = view(room, host).players.find((pl) => pl.id === ids.p1).character
    assert(hMask2.profession === null, 'host mask profession is null when key hidden')
    assert(profText(hMask2) === '', 'host mask profession text empty when key hidden')
    console.log('  ok: revealed profession renders from full list in host and other-player masks')
  }

  // НОВОЕ: обмен профессией — флаг revealed.profession остаётся у игрока; ключи способностей переезжают с записями
  {
    // P2 тоже получает профессию
    for (let i = 0; i < 4; i++) {
      await call(host, 'host_action', {
        type: 'remove_characteristic_value',
        payload: { playerId: ids.p2, key: 'profession', value: 0 }
      })
      await sleep(120)
    }
    await call(host, 'host_action', {
      type: 'add_characteristic',
      payload: { playerId: ids.p2, key: 'profession', random: true }
    })
    await waitForView(room, p2, (v) => (v.me.character?.professions || []).length === 1, 'p2 one profession')
    const p1ProfsBefore = view(room, p1).me.character.professions.map((e) => e.entryId)
    const p2ProfsBefore = view(room, p2).me.character.professions.map((e) => e.entryId)
    assert(p1ProfsBefore.length === 2 && p2ProfsBefore.length === 1, 'preconditions: p1 2 professions, p2 1 profession')

    // у P1 раскрыт ключ profession, у P2 нет — флаги остаются у своих игроков после обмена
    await call(p1, 'reveal', { keys: ['profession'] })
    await waitForView(room, p1, (v) => v.me.revealed.profession === true, 'p1 profession revealed')
    assert(view(room, p2).me.revealed.profession !== true, 'p2 profession not revealed')

    const beforeMaskP1 = view(room, host).players.find((pl) => pl.id === ids.p1).character
    const beforeMaskP2 = view(room, host).players.find((pl) => pl.id === ids.p2).character
    assert(
      beforeMaskP1.profession && beforeMaskP1.profession.length === 2,
      'before: p1 profession visible in host mask'
    )
    assert(beforeMaskP2.profession === null, 'before: p2 profession hidden in host mask')

    await callRaw(host, 'host_action', {
      type: 'swap_characteristic',
      payload: { playerIdA: ids.p1, playerIdB: ids.p2, key: 'profession' }
    })
    await waitForView(room, p1, (v) => v.me.character.professions.length === 1, 'p1 has 1 profession after swap')
    await waitForView(room, p2, (v) => v.me.character.professions.length === 2, 'p2 has 2 professions after swap')
    assert(view(room, p1).me.character.professions[0].entryId === p2ProfsBefore[0], 'p1 got p2 profession')
    assert(
      view(room, p2)
        .me.character.professions.map((e) => e.entryId)
        .sort()
        .join(',') === p1ProfsBefore.sort().join(','),
      'p2 got p1 professions'
    )

    // флаг раскрытия остаётся у игрока: P1 видит свою (теперь одну) профессию, P2 не видит свои (теперь две)
    const afterMaskP1 = view(room, host).players.find((pl) => pl.id === ids.p1).character
    const afterMaskP2 = view(room, host).players.find((pl) => pl.id === ids.p2).character
    assert(
      afterMaskP1.profession && afterMaskP1.profession.length === 1,
      'after: p1 profession visible (флаг остался у P1)'
    )
    assert(afterMaskP2.profession === null, 'after: p2 profession hidden (флаг остался у P2)')
    await waitForView(room, p1, (v) => v.me.revealed.profession === true, 'p1 own reveal flag after swap')
    assert(view(room, p1).me.revealed.profession === true, 'after: p1 own flag revealed.profession === true (остался)')
    assert(
      view(room, p2).me.revealed.profession !== true,
      'after: p2 own flag revealed.profession !== true (остался скрытым)'
    )
    console.log('  ok: swap keeps reveal flag with each player; ability keys move with entries')
  }

  // НОВОЕ: сброс эффекта голосования vote_reset возвращает забаненному игроку право голосовать
  {
    await callRaw(host, 'host_action', { type: 'start_voting', payload: {} })
    await waitForView(room, host, (v) => v.voting === true, 'voting started')
    await callRaw(host, 'host_action', { type: 'vote_ban', payload: { voterId: ids.p1 } })
    await waitForView(room, host, (v) => v.players.find((pl) => pl.id === ids.p1)?._voteBanned === true, 'p1 banned')
    await waitForView(room, p1, (v) => v.me._voteBanned === true, 'p1 sees own ban')
    assert(view(room, p1).me._voteBanned === true, 'p1 sees own ban')
    await assertFail(callRaw(p1, 'vote', { targetId: ids.p3 }), 'banned p1 cannot vote', 'запрещено')
    await callRaw(host, 'host_action', { type: 'vote_reset', payload: { voterId: ids.p1 } })
    await waitForView(
      room,
      host,
      (v) => {
        const pl = v.players.find((p) => p.id === ids.p1)
        return pl && pl._voteBanned === false && pl._voteWeight === 1
      },
      'p1 effect reset'
    )
    await waitForView(room, p1, (v) => v.me._voteBanned === false && v.me._voteWeight === 1, 'p1 sees own reset')
    assert(view(room, p1).me._voteBanned === false && view(room, p1).me._voteWeight === 1, 'p1 sees own reset')
    await call(p1, 'vote', { targetId: ids.p5 })
    await waitForView(room, host, (v) => v.voters.includes(ids.p1), 'p1 vote counted after reset')
    console.log('  ok: vote_reset unbans player and they can vote again')
  }

  // НОВОЕ: vote_ban не блокирует раскрытие/скрытие, только голосование
  {
    await waitForView(room, host, (v) => v.voting === true, 'voting is active')
    await callRaw(host, 'host_action', { type: 'vote_ban', payload: { voterId: ids.p1 } })
    await waitForView(room, host, (v) => v.players.find((pl) => pl.id === ids.p1)?._voteBanned === true, 'p1 banned')
    await waitForView(room, p1, (v) => v.me._voteBanned === true, 'p1 sees own ban')
    assert(view(room, p1).me._voteBanned === true, 'p1 sees own ban')
    // раскрытие и скрытие работают несмотря на бан голосования
    await callRaw(p1, 'hide_reveal', { keys: ['age'] })
    await waitForView(room, p1, (v) => v.me.revealed.age !== true, 'p1 age скрыт перед проверкой')
    await call(p1, 'reveal', { keys: ['age'] })
    await waitForView(room, p1, (v) => v.me.revealed.age === true, 'p1 age revealed despite ban')
    await call(p1, 'hide_reveal', { keys: ['age'] })
    await waitForView(room, p1, (v) => v.me.revealed.age === false, 'p1 age hidden despite ban')
    // голосование всё ещё запрещено
    await assertFail(callRaw(p1, 'vote', { targetId: ids.p3 }), 'banned p1 cannot vote', 'запрещено')
    // чистим бан и завершаем голосование, чтобы не ломать следующие кейсы
    await callRaw(host, 'host_action', { type: 'vote_reset', payload: { voterId: ids.p1 } })
    await waitForView(room, host, (v) => v.players.find((p) => p.id === ids.p1)?._voteBanned === false, 'p1 unbanned')
    await callRaw(host, 'host_action', { type: 'end_voting', payload: {} })
    await waitForView(room, host, (v) => v.voting === false, 'voting ended')
    console.log('  ok: vote_ban не блокирует раскрытие, только голосование')
  }

  // НОВОЕ: set_support — жетоны поддержки и общий жетон
  {
    await callRaw(host, 'host_action', { type: 'set_support', payload: { playerId: ids.p1, value: 1 } })
    await waitForView(room, host, (v) => v.players.find((p) => p.id === ids.p1)?._supportToken === 1, 'p1 token 1')
    await waitForView(room, p1, (v) => v.me._supportToken === 1, 'p1 sees own token')
    await waitForView(room, p2, (v) => v.players.find((p) => p.id === ids.p1)?._supportToken === 1, 'p2 sees p1 token')
    assert(view(room, p1).me._supportToken === 1, 'p1 me token 1')
    assert(view(room, p2).players.find((p) => p.id === ids.p1)?._supportToken === 1, 'p2 sees p1 token')

    await callRaw(host, 'host_action', { type: 'set_support', payload: { playerId: ids.p5, value: 2 } })
    await waitForView(room, host, (v) => v.players.find((p) => p.id === ids.p5)?._supportToken === 2, 'p5 token 2')
    await waitForView(room, p5, (v) => v.me._supportToken === 2, 'p5 sees own token 2')
    await waitForView(
      room,
      p6,
      (v) => v.players.find((p) => p.id === ids.p5)?._supportToken === 2,
      'p6 sees p5 token 2'
    )
    assert(view(room, host).players.find((p) => p.id === ids.p5)?._supportToken === 2, 'host sees p5 token 2')

    await assertFail(
      callRaw(host, 'host_action', { type: 'set_support', payload: { playerId: ids.p1, value: 2 } }),
      'p1 already has token',
      'У игрока уже есть жетон поддержки'
    )

    await callRaw(host, 'host_action', { type: 'set_support', payload: { playerId: ids.p1, value: 0 } })
    await waitForView(
      room,
      host,
      (v) => v.players.find((p) => p.id === ids.p1)?._supportToken === 0,
      'p1 token cleared'
    )
    await waitForView(room, p1, (v) => v.me._supportToken === 0, 'p1 sees own token cleared')

    await callRaw(host, 'host_action', { type: 'set_support', payload: { playerId: 'group', value: 1 } })
    await waitForView(room, host, (v) => v.groupSupportToken === true, 'group token active')
    await waitForView(room, p6, (v) => v.groupSupportToken === true, 'p6 sees group token')
    await callRaw(host, 'host_action', { type: 'set_support', payload: { playerId: 'group', value: 0 } })
    await waitForView(room, host, (v) => v.groupSupportToken === false, 'group token cleared')

    await assertFail(
      callRaw(p1, 'host_action', { type: 'set_support', payload: { playerId: ids.p5, value: 1 } }),
      'non-host cannot set support',
      'Только ведущий'
    )
    assert(view(room, p1).me._supportToken === 0, 'p1 token still 0 after non-host attempt')

    await call(host, 'manual_eliminate', { playerId: ids.p6 })
    await waitForView(
      room,
      host,
      (v) => v.players.find((p) => p.id === ids.p6)?._supportToken === 0,
      'p6 token burned on eliminate'
    )
    await assertFail(
      callRaw(host, 'host_action', { type: 'set_support', payload: { playerId: ids.p6, value: 1 } }),
      'eliminated cannot receive token',
      'Игрок исключён'
    )

    assert(view(room, host).players.find((p) => p.id === ids.p2)?.status === 'eliminated', 'p2 eliminated')
    console.log('  ok: set_support personal/group tokens, duplicate guard, elimination burn')
  }

  // НОВОЕ: set_support — очистка личных и общего жетонов при reset_to_lobby и повторном старте
  {
    await callRaw(host, 'host_action', { type: 'set_support', payload: { playerId: ids.p1, value: 1 } })
    await callRaw(host, 'host_action', { type: 'set_support', payload: { playerId: 'group', value: 1 } })
    await waitForView(
      room,
      host,
      (v) => v.players.find((p) => p.id === ids.p1)?._supportToken === 1 && v.groupSupportToken === true,
      'tokens before reset'
    )

    await toFinish(room)
    await call(host, 'host_action', { type: 'reset_to_lobby', payload: {} })
    await waitForView(room, host, (v) => !v.started && !v.finished, 'reset to lobby')
    assert(hostView(room).groupSupportToken === false, 'group token falsy after reset')
    assert(
      hostView(room).players.every((p) => !p._supportToken),
      'personal tokens falsy after reset'
    )

    await startGame(room)
    await waitForView(room, host, (v) => v.started === true, 'restart')
    assert(hostView(room).groupSupportToken === false, 'group token falsy after restart')
    assert(
      hostView(room).players.every((p) => !p._supportToken),
      'personal tokens falsy after restart'
    )
    console.log('  ok: set_support tokens cleared on reset_to_lobby and stay empty after restart')
  }

  // НОВОЕ: edit_bunker — числовые поля только числами, нечисловой ввод отвергается
  {
    const b0 = view(room, host).bunker
    assert(
      typeof b0.year === 'number' && typeof b0.areaM2 === 'number' && typeof b0.bedrooms === 'number',
      'initial bunker has numeric year/areaM2/bedrooms'
    )
    await callRaw(host, 'host_action', { type: 'edit_bunker', payload: { field: 'year', value: '2024' } })
    await waitForView(
      room,
      host,
      (v) => v.bunker.year === 2024 && typeof v.bunker.year === 'number',
      'year set as number'
    )
    assert(typeof view(room, host).bunker.year === 'number', 'snapshot year is a number')

    await assertFail(
      callRaw(host, 'host_action', { type: 'edit_bunker', payload: { field: 'year', value: 'abc' } }),
      'non-numeric year rejected',
      'должно быть числом'
    )
    assert(view(room, host).bunker.year === 2024, 'year unchanged after rejected input')
    await assertFail(
      callRaw(host, 'host_action', { type: 'edit_bunker', payload: { field: 'year', value: '' } }),
      'empty year rejected',
      'должно быть числом'
    )
    assert(view(room, host).bunker.year === 2024, 'year still 2024 after empty input')

    await callRaw(host, 'host_action', { type: 'edit_bunker', payload: { field: 'areaM2', value: '250' } })
    await waitForView(
      room,
      host,
      (v) => v.bunker.areaM2 === 250 && typeof v.bunker.areaM2 === 'number',
      'areaM2 set as number'
    )
    await callRaw(host, 'host_action', { type: 'edit_bunker', payload: { field: 'bedrooms', value: '5' } })
    await waitForView(
      room,
      host,
      (v) => v.bunker.bedrooms === 5 && typeof v.bunker.bedrooms === 'number',
      'bedrooms set as number'
    )

    await callRaw(host, 'host_action', {
      type: 'edit_bunker',
      payload: { field: 'location', value: 'Заброшенная шахта' }
    })
    await waitForView(
      room,
      host,
      (v) => v.bunker.location === 'Заброшенная шахта' && typeof v.bunker.location === 'string',
      'location is string'
    )
    await callRaw(host, 'host_action', { type: 'edit_bunker', payload: { field: 'stayDuration', value: '3-5 лет' } })
    await waitForView(
      room,
      host,
      (v) => v.bunker.stayDuration === '3-5 лет' && typeof v.bunker.stayDuration === 'string',
      'stayDuration is string'
    )
    await callRaw(host, 'host_action', { type: 'edit_bunker', payload: { field: 'foodNote', value: 'Еды мало' } })
    await waitForView(
      room,
      host,
      (v) => v.bunker.foodNote === 'Еды мало' && typeof v.bunker.foodNote === 'string',
      'foodNote is string'
    )
    console.log('  ok: edit_bunker coerces year/areaM2/bedrooms to numbers and rejects non-numeric input')
  }

  // НОВОЕ: обмен ростом — значения меняются местами у обоих
  {
    await callRaw(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p1, key: 'рост', value: '180' }
    })
    await callRaw(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p2, key: 'рост', value: '160' }
    })
    await waitForView(room, p1, (v) => v.me.character.height === 180, 'p1 height 180')
    await waitForView(room, p2, (v) => v.me.character.height === 160, 'p2 height 160')
    await callRaw(host, 'host_action', {
      type: 'swap_characteristic',
      payload: { playerIdA: ids.p1, playerIdB: ids.p2, key: 'рост' }
    })
    await waitForView(room, p1, (v) => v.me.character.height === 160, 'p1 height swapped to 160')
    await waitForView(room, p2, (v) => v.me.character.height === 180, 'p2 height swapped to 180')
    console.log('  ok: обмен ростом меняет значения у обоих')
  }

  // НОВОЕ: обмен спецкартой — значения меняются местами, флаги revealed.specialCard остаются у своих игроков
  {
    const cards = shared.SPECIAL_CARDS
    const choose = (blocked) => cards.find((c) => !blocked.has(c.id))
    const p1Cur = view(room, p1).me.character
    const blocked1 = new Set([p1Cur.specialCardId, p1Cur.specialCardId2].filter(Boolean))
    const cardA = choose(blocked1)
    await call(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p1, key: 'specialCard', value: cardA.name }
    })
    await waitForView(room, p1, (v) => v.me.character.specialCardId === cardA.id, 'p1 specialCard set by name')
    await assertFail(
      call(host, 'host_action', {
        type: 'set_characteristic',
        payload: { playerId: ids.p1, key: 'specialCard2', value: cardA.name }
      }),
      'спецкарта уже в другом слоте',
      'уже назначена'
    )
    const cardB = choose(new Set([cardA.id]))
    await call(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p1, key: 'specialCard2', value: cardB.name }
    })
    await waitForView(room, p1, (v) => v.me.character.specialCardId2 === cardB.id, 'p1 specialCard2 set')
    const p2Cur = view(room, p2).me.character
    const blocked2 = new Set([p2Cur.specialCardId, p2Cur.specialCardId2].filter(Boolean))
    const cardC = choose(blocked2)
    await call(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p2, key: 'specialCard', value: cardC.name }
    })
    await waitForView(room, p2, (v) => v.me.character.specialCardId === cardC.id, 'p2 specialCard set')
    await call(p1, 'reveal', { keys: ['specialCard'] })
    await waitForView(room, p1, (v) => v.me.revealed.specialCard === true, 'p1 specialCard revealed')
    assert(view(room, p2).me.revealed.specialCard !== true, 'p2 specialCard not revealed')
    await callRaw(host, 'host_action', {
      type: 'swap_characteristic',
      payload: { playerIdA: ids.p1, playerIdB: ids.p2, key: 'specialCard' }
    })
    await waitForView(room, p1, (v) => v.me.character.specialCardId === cardC.id, 'p1 got p2 card')
    await waitForView(room, p2, (v) => v.me.character.specialCardId === cardA.id, 'p2 got p1 card')
    const hP1 = view(room, host).players.find((pl) => pl.id === ids.p1)
    const hP2 = view(room, host).players.find((pl) => pl.id === ids.p2)
    // флаги остаются у своих игроков: у P1 флаг раскрыт, у P2 скрыт
    assert(hP1.revealed.specialCard === true, 'отдавший: флаг specialCard остался раскрытым')
    assert(hP2.revealed.specialCard !== true, 'принявший: флаг specialCard остался скрытым')
    // значения поменялись местами: у P1 карта P2 (видна, т.к. флаг у P1 раскрыт), у P2 скрыта
    assert(hP1.character.specialCard === cardC.id, 'отдавший: спецкарта видна хосту (значение P2)')
    assert(hP2.character.specialCard === null, 'принявший: спецкарта скрыта хосту (флаг у P2 скрыт)')
    console.log('  ok: обмен спецкартой — значения местами, флаги revealed у своих игроков')
  }

  // НОВОЕ: обмен хобби/крупным инвентарём — флаги revealed остаются у игроков, значения меняются местами
  {
    await callRaw(p1, 'hide_reveal', { keys: ['hobby', 'bigInventory'] })
    await callRaw(p2, 'hide_reveal', { keys: ['hobby', 'bigInventory'] })
    await waitForView(
      room,
      p1,
      (v) => v.me.revealed.hobby !== true && v.me.revealed.bigInventory !== true,
      'p1 ключи скрыты перед проверкой'
    )
    await waitForView(
      room,
      p2,
      (v) => v.me.revealed.hobby !== true && v.me.revealed.bigInventory !== true,
      'p2 ключи скрыты перед проверкой'
    )
    await call(p1, 'reveal', { keys: ['hobby', 'bigInventory'] })
    await waitForView(
      room,
      p1,
      (v) => v.me.revealed.hobby === true && v.me.revealed.bigInventory === true,
      'p1 hobby+bigInventory revealed'
    )
    assert(
      view(room, p2).me.revealed.hobby !== true && view(room, p2).me.revealed.bigInventory !== true,
      'p2 hobby+bigInventory not revealed'
    )

    const p1HobbyBefore = view(room, p1).me.character.hobby
    const p1InvBefore = view(room, p1).me.character.bigInventory
    const p2HobbyBefore = view(room, p2).me.character.hobby
    const p2InvBefore = view(room, p2).me.character.bigInventory

    await callRaw(host, 'host_action', {
      type: 'swap_characteristic',
      payload: { playerIdA: ids.p1, playerIdB: ids.p2, key: 'hobby' }
    })
    await callRaw(host, 'host_action', {
      type: 'swap_characteristic',
      payload: { playerIdA: ids.p1, playerIdB: ids.p2, key: 'bigInventory' }
    })

    await waitForView(room, p1, (v) => v.me.character.hobby === p2HobbyBefore, 'p1 hobby = p2 hobby')
    await waitForView(room, p2, (v) => v.me.character.hobby === p1HobbyBefore, 'p2 hobby = p1 hobby')
    await waitForView(room, p1, (v) => v.me.character.bigInventory === p2InvBefore, 'p1 bigInventory = p2 bigInventory')
    await waitForView(room, p2, (v) => v.me.character.bigInventory === p1InvBefore, 'p2 bigInventory = p1 bigInventory')

    // флаги остались у своих игроков
    assert(
      view(room, p1).me.revealed.hobby === true && view(room, p1).me.revealed.bigInventory === true,
      'p1 флаги остались раскрыты'
    )
    assert(
      view(room, p2).me.revealed.hobby !== true && view(room, p2).me.revealed.bigInventory !== true,
      'p2 флаги остались скрыты'
    )

    // маски хоста: у P1 значения видны (флаг P1 раскрыт), у P2 скрыты (null)
    const m1 = view(room, host).players.find((pl) => pl.id === ids.p1).character
    const m2 = view(room, host).players.find((pl) => pl.id === ids.p2).character
    assert(
      m1.hobby === p2HobbyBefore && m1.bigInventory === p2InvBefore,
      'хост видит у P1 значения P2 (флаг P1 раскрыт)'
    )
    assert(m2.hobby === null && m2.bigInventory === null, 'хост не видит у P2 значения (флаг P2 скрыт)')
    console.log('  ok: обмен хобби/инвентарём — флаги у игроков, значения местами')
  }

  // НОВОЕ: обмен телосложения — только телосложение меняется, диагнозы остаются
  {
    await callRaw(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p1, key: 'health', value: 'Близорукость (лёгкая)' }
    })
    await callRaw(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p1, key: 'телосложение', value: 'Атлетическое' }
    })
    await callRaw(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p2, key: 'health', value: 'Аллергия на пыльцу (средняя)' }
    })
    await callRaw(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p2, key: 'телосложение', value: 'Худощавое' }
    })
    await waitForView(
      room,
      p1,
      (v) => v.me.character.health === 'Близорукость (лёгкая) · телосложение: Атлетическое',
      'p1 health set'
    )
    await waitForView(
      room,
      p2,
      (v) => v.me.character.health === 'Аллергия на пыльцу (средняя) · телосложение: Худощавое',
      'p2 health set'
    )
    await callRaw(host, 'host_action', {
      type: 'swap_characteristic',
      payload: { playerIdA: ids.p1, playerIdB: ids.p2, key: 'телосложение' }
    })
    await waitForView(
      room,
      p1,
      (v) => v.me.character.health === 'Близорукость (лёгкая) · телосложение: Худощавое',
      'p1 build swapped'
    )
    await waitForView(
      room,
      p2,
      (v) => v.me.character.health === 'Аллергия на пыльцу (средняя) · телосложение: Атлетическое',
      'p2 build swapped'
    )
    console.log('  ok: обмен телосложения меняет только телосложение, диагнозы остаются')
  }

  // НОВОЕ: обмен степенью болезни — первый диагноз меняется у обоих, второй не тронут
  {
    await callRaw(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p1, key: 'health', value: 'Близорукость (лёгкая), Астма (средняя)' }
    })
    await callRaw(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: ids.p2, key: 'health', value: 'Аллергия на пыльцу (тяжелая)' }
    })
    await waitForView(
      room,
      p1,
      (v) =>
        v.me.character.health.includes('Близорукость (лёгкая)') && v.me.character.health.includes('Астма (средняя)'),
      'p1 two diagnoses'
    )
    await waitForView(
      room,
      p2,
      (v) => v.me.character.health.startsWith('Аллергия на пыльцу (тяжелая)'),
      'p2 one diagnosis'
    )
    await callRaw(host, 'host_action', {
      type: 'swap_characteristic',
      payload: { playerIdA: ids.p1, playerIdB: ids.p2, key: 'степень болезни' }
    })
    await waitForView(
      room,
      p1,
      (v) =>
        v.me.character.health.includes('Близорукость (тяжелая)') && v.me.character.health.includes('Астма (средняя)'),
      'p1 first severity swapped, second untouched'
    )
    await waitForView(
      room,
      p2,
      (v) => v.me.character.health.startsWith('Аллергия на пыльцу (лёгкая)'),
      'p2 first severity swapped'
    )
    console.log('  ok: обмен степенью болезни меняет первый диагноз у обоих, второй не тронут')
  }

  // ---------- НОВЫЕ КЕЙСЫ: сброс в лобби, выход, кик, закрытие комнаты ----------
  {
    await assertFail(
      callRaw(host, 'host_action', { type: 'reset_to_lobby', payload: {} }),
      'сброс до финиша заблокирован',
      'Сброс доступен только после завершения игры'
    )
    await toFinish(room)

    const spectator = connect()
    watch(spectator, room.states)
    const spectatorJoin = await call(spectator, 'join', { code: room.code, name: 'Наблюдатель' })
    room.sockets.set(spectator, { id: spectatorJoin.playerId, token: spectatorJoin.token, isHost: false })
    await waitForView(
      room,
      spectator,
      (v) => v.me.status === 'spectator' && v.me.character === null,
      'наблюдатель после финиша'
    )

    const code = room.code
    const hostId = id(room, host)
    const p1Token = room.sockets.get(p1).token
    const settingsBefore = JSON.stringify(hostView(room).settings)
    const bunkerBefore = JSON.stringify(hostView(room).bunker)

    await assertFail(
      callRaw(p1, 'host_action', { type: 'reset_to_lobby', payload: {} }),
      'сброс неведущим',
      'Только ведущий'
    )

    const beforeResetIds = new Set([
      hostView(room).me.id,
      ...hostView(room).players.map((p) => p.id),
      spectatorJoin.playerId
    ])
    await call(host, 'host_action', { type: 'reset_to_lobby', payload: {} })
    await waitForView(room, host, (v) => !v.started && !v.finished && !v.voting, 'сброс в лобби')

    const after = hostView(room)
    assert(after.code === code, 'код комнаты не изменился после сброса')
    assert(after.log.length === 1 && after.log[0].action === 'Новая игра', 'журнал очищен до одной записи')
    assert(JSON.stringify(after.settings) === settingsBefore, 'настройки сохранены после сброса')
    assert(JSON.stringify(after.bunker) !== bunkerBefore, 'бункер перегенерирован на сбросе')
    assert(after.seats === shared.seatsFor(aliveCount(room)), 'места по всем alive после сброса')
    const afterIds = new Set([after.me.id, ...after.players.map((p) => p.id)])
    assert(
      beforeResetIds.size === afterIds.size && [...beforeResetIds].every((x) => afterIds.has(x)),
      'нет потерь игроков после сброса'
    )
    for (const p of [after.me, ...after.players]) {
      assert(p.status === 'alive' && p.character === null && p.notes === '', 'сброс состояния игрока: ' + p.name)
    }

    const p1recon = connect()
    const r1 = await call(p1recon, 'reconnect', { token: p1Token })
    assert(r1.playerId === ids.p1 && r1.started === false, 'реконнект по старому токену после сброса')
    p1recon.disconnect()

    await waitForView(room, spectator, (v) => v.me.status === 'alive', 'наблюдатель повышен до игрока')

    // ---------- выход из лобби ----------
    const p2Token = room.sockets.get(p2).token
    const beforeLeave = hostView(room).players.length
    await call(p2, 'leave_room', {})
    await waitForView(room, host, (v) => !v.players.some((pl) => pl.id === ids.p2), 'вышедший удалён')
    assert(hostView(room).players.length === beforeLeave - 1, 'список уменьшился на одного')
    room.sockets.delete(p2)
    room.states.delete(p2)
    const p2recon = connect()
    await assertFail(
      callRaw(p2recon, 'reconnect', { token: p2Token }),
      'токен вышедшего недействителен',
      'Токен не найден'
    )
    p2recon.disconnect()
    await assertFail(callRaw(host, 'leave_room', {}), 'выход ведущего заблокирован', 'Ведущий не может выйти из лобби')

    // ---------- первый старт сохраняет лобби-бункер/катастрофу ----------
    await ensurePlayers(room, hostView(room).settings.minPlayers)
    await call(host, 'update_settings', { settings: { catastropheId: 'pandemic' } })
    await waitForView(room, host, (v) => v.settings.catastropheId === 'pandemic', 'катастрофа закреплена')
    const bunkerBeforeStart = JSON.stringify(hostView(room).bunker)
    const catBeforeStart = JSON.stringify(hostView(room).catastrophe)
    await call(host, 'start_game', {})
    await waitForView(room, host, (v) => v.started === true, 'повторный старт')
    assert(JSON.stringify(hostView(room).bunker) === bunkerBeforeStart, 'бункер НЕ перегенерирован на первом старте')
    assert(
      JSON.stringify(hostView(room).catastrophe) === catBeforeStart,
      'катастрофа НЕ перегенерирована на первом старте'
    )
    assert(hostView(room).catastrophe.id === 'pandemic', 'закреплённая катастрофа соблюдена')

    const leaveVictim = hostView(room).players.find((pl) => !pl.isHost)
    const leaveVictimSocket = await socketForPlayer(room, leaveVictim.id)
    await assertFail(
      callRaw(leaveVictimSocket, 'leave_room', {}),
      'выход после старта заблокирован',
      'Выйти можно только из лобби'
    )
    await ensureLobby(room)

    // ---------- кик ----------
    await startGame(room)
    const kickBlockedId = hostView(room).players.find((pl) => !pl.isHost).id
    await assertFail(
      callRaw(host, 'host_action', { type: 'kick_from_lobby', payload: { playerId: kickBlockedId } }),
      'кик после старта заблокирован',
      'Кик доступен только в лобби'
    )
    await ensureLobby(room)

    const kickTarget = hostView(room).players.find((pl) => !pl.isHost)
    const kickTargetSocket = await socketForPlayer(room, kickTarget.id)
    let kickedReason = null
    kickTargetSocket.on('kicked', (d) => {
      kickedReason = d.reason
    })
    await call(host, 'host_action', { type: 'kick_from_lobby', payload: { playerId: kickTarget.id } })
    await waitFor(() => kickedReason === 'Ведущий выгнал вас из лобби', 'кикнутый получил kicked')
    await waitForView(room, host, (v) => !v.players.some((pl) => pl.id === kickTarget.id), 'кикнутого нет в лобби')
    room.sockets.delete(kickTargetSocket)
    room.states.delete(kickTargetSocket)

    const nonHostSocket = await getLiveGuestSocket(room)
    await assertFail(
      callRaw(nonHostSocket, 'host_action', { type: 'kick_from_lobby', payload: { playerId: hostId } }),
      'неведущий не может кикать',
      'Только ведущий'
    )
    await assertFail(
      callRaw(host, 'host_action', { type: 'kick_from_lobby', payload: { playerId: hostId } }),
      'нельзя кикнуть себя',
      'Ведущего нельзя кикнуть'
    )
    await assertFail(
      callRaw(host, 'host_action', {
        type: 'kick_from_lobby',
        payload: { playerId: '00000000-0000-0000-0000-000000000000' }
      }),
      'неизвестная цель кика',
      'Игрок не найден'
    )

    // ---------- оффлайн на старте ----------
    await ensurePlayers(room, hostView(room).settings.minPlayers)
    const offSocket = await getLiveGuestSocket(room)
    const offId = room.sockets.get(offSocket).id
    const offToken = room.sockets.get(offSocket).token
    offSocket.disconnect() // запись оставляем как источник токена
    await waitForView(
      room,
      host,
      (v) => v.players.find((pl) => pl.id === offId)?.offline === true,
      'гость стал оффлайн'
    )
    assert(hostView(room).seats === shared.seatsFor(aliveCount(room)), 'места до старта от всех alive включая оффлайн')
    await call(host, 'start_game', {})
    await waitForView(room, host, (v) => v.started === true, 'старт с оффлайн')
    const fullChars = (await call(host, 'get_full_characters', {})).characters
    assert(
      fullChars.find((c) => c.id === offId),
      'оффлайн-игрок получил персонажа'
    )
    const offRecon = connect()
    watch(offRecon, room.states)
    await call(offRecon, 'reconnect', { token: offToken })
    await waitForView(
      room,
      offRecon,
      (v) => v.me.character !== null && v.me.status === 'alive',
      'оффлайн вернулся с персонажем'
    )
    offRecon.disconnect()
    await ensureLobby(room)

    // ---------- редактор бункера в лобби ----------
    const bunkerLobby = JSON.stringify(hostView(room).bunker)
    const catLobby = JSON.stringify(hostView(room).catastrophe)
    await startGame(room)
    assert(JSON.stringify(hostView(room).bunker) === bunkerLobby, 'бункер на старте совпадает с лобби')
    assert(JSON.stringify(hostView(room).catastrophe) === catLobby, 'катастрофа на старте совпадает с лобби')
    await ensureLobby(room)

    // ---------- reset с оффлайн: seats совпадают ----------
    await ensurePlayers(room, hostView(room).settings.minPlayers)
    const off2 = await getLiveGuestSocket(room)
    const off2Id = room.sockets.get(off2).id
    const off2Token = room.sockets.get(off2).token
    off2.disconnect()
    await waitForView(
      room,
      host,
      (v) => v.players.find((pl) => pl.id === off2Id)?.offline === true,
      'оффлайн перед сбросом'
    )
    const expectedSeats = shared.seatsFor(aliveCount(room))
    assert(hostView(room).seats === expectedSeats, 'превью лобби считает всех alive')
    await call(host, 'start_game', {})
    await waitForView(room, host, (v) => v.started === true, 'старт с оффлайн перед сбросом')
    await toFinish(room)
    await call(host, 'host_action', { type: 'reset_to_lobby', payload: {} })
    await waitForView(room, host, (v) => !v.started && !v.finished, 'сброс с оффлайн')
    assert(hostView(room).seats === expectedSeats, 'после сброса места по всем alive')
    await startGame(room)
    assert(hostView(room).seats === expectedSeats, 'после старта места совпадают с превью')
    const off2Recon = connect()
    watch(off2Recon, room.states)
    await call(off2Recon, 'reconnect', { token: off2Token })
    await waitForView(room, off2Recon, (v) => v.me.character !== null, 'оффлайн вернулся после сброса')
    off2Recon.disconnect()
    await ensureLobby(room)

    // ---------- kick оффлайн ----------
    await ensurePlayers(room, hostView(room).settings.minPlayers)
    const off3 = await getLiveGuestSocket(room)
    const off3Id = room.sockets.get(off3).id
    const off3Token = room.sockets.get(off3).token
    off3.disconnect()
    await waitForView(
      room,
      host,
      (v) => v.players.find((pl) => pl.id === off3Id)?.offline === true,
      'оффлайн перед киком'
    )
    const seatsBeforeKick = shared.seatsFor(aliveCount(room))
    assert(hostView(room).seats === seatsBeforeKick, 'места до кика по всем alive')
    await call(host, 'host_action', { type: 'kick_from_lobby', payload: { playerId: off3Id } })
    await waitForView(room, host, (v) => !v.players.some((pl) => pl.id === off3Id), 'оффлайн кикнут')
    assert(hostView(room).seats === shared.seatsFor(aliveCount(room)), 'после кика места по всем alive')
    const deadRecon = connect()
    await assertFail(
      callRaw(deadRecon, 'reconnect', { token: off3Token }),
      'токен кикнутого оффлайн не валиден',
      'Токен не найден'
    )
    deadRecon.disconnect()

    // ---------- закреплённая / откреплённая катастрофа ----------
    await call(host, 'update_settings', { settings: { catastropheId: 'pandemic' } })
    await waitForView(room, host, (v) => v.settings.catastropheId === 'pandemic', 'катастрофа закреплена')
    await startGame(room)
    assert(hostView(room).catastrophe.id === 'pandemic', 'pandemic на старте')
    await ensureLobby(room)
    assert(hostView(room).catastrophe.id === 'pandemic', 'pandemic сохранена на сбросе')
    await call(host, 'update_settings', { settings: { catastropheId: null } })
    await waitForView(room, host, (v) => v.settings.catastropheId === null, 'катастрофа откреплена')
    await startGame(room)
    assert(hostView(room).catastrophe && hostView(room).catastrophe.id, 'катастрофа валидна при null')
    await ensureLobby(room)

    // ---------- смена пака на mini ----------
    {
      await call(host, 'update_settings', { settings: { packId: 'mini' } })
      await waitForView(room, host, (v) => v.settings.packId === 'mini', 'packId=mini')
      const mini = shared.getPack('mini')
      const base = shared.BASE_PACK
      const miniProf = new Set(mini.professions.map((p) => p.id))
      const miniHobby = new Set(mini.hobbies.map((h) => h.name))
      const miniInv = new Set(mini.bigInventory.map((b) => b.name))
      const baseProf = new Set(base.professions.map((p) => p.id))
      const baseHobby = new Set(base.hobbies.map((h) => h.name))
      const baseInv = new Set(base.bigInventory.map((b) => b.name))
      assert(miniProf.size < baseProf.size, 'mini профессий меньше base')
      assert(miniHobby.size < baseHobby.size, 'mini хобби меньше base')
      assert(miniInv.size < baseInv.size, 'mini инвентаря меньше base')
      await startGame(room)
      await waitForView(room, host, (v) => v.started === true, 'старт с mini')
      const fullChars = (await call(host, 'get_full_characters', {})).characters
      const hv = hostView(room)
      const aliveIds = new Set([hv.me.id, ...hv.players.filter((p) => p.status === 'alive').map((p) => p.id)])
      const checked = fullChars.filter((c) => aliveIds.has(c.id))
      assert(checked.length >= 2, 'есть персонажи для проверки mini')
      for (const c of checked) {
        const ch = c.character
        assert(ch.professions.length > 0, 'профессии есть: ' + c.name)
        for (const e of ch.professions) {
          assert(miniProf.has(e.professionId), 'профессия из mini: ' + e.professionId)
          assert(!baseProf.has(e.professionId), 'профессия не из base: ' + e.professionId)
        }
        assert(typeof ch.hobby === 'string' && ch.hobby !== '', 'hobby не пуст: ' + c.name)
        for (const part of ch.hobby.split(', ')) {
          const hname = part.split(' (')[0]
          assert(miniHobby.has(hname), 'хобби из mini: ' + hname)
          assert(!baseHobby.has(hname), 'хобби не из base: ' + hname)
        }
        assert(typeof ch.bigInventory === 'string' && ch.bigInventory !== '', 'инвентарь не пуст: ' + c.name)
        assert(miniInv.has(ch.bigInventory), 'инвентарь из mini: ' + ch.bigInventory)
        assert(!baseInv.has(ch.bigInventory), 'инвентарь не из base: ' + ch.bigInventory)
      }
      // неизвестный packId
      await assertFail(
        call(host, 'update_settings', { settings: { packId: 'nope' } }),
        'неизвестный packId отвергается',
        'Пак не найден'
      )
      await waitForView(room, host, (v) => v.settings.packId === 'mini', 'packId остался mini')
      await toFinish(room)
      await ensureLobby(room)
    }

    // НОВОЕ: наблюдатель заходит после старта; финиш с character=null не падает; сброс повышает до alive
    {
      await ensureLobby(room)
      await ensurePlayers(room, hostView(room).settings.minPlayers)
      await call(host, 'start_game', {})
      await waitForView(room, host, (v) => v.started === true, 'старт')

      const spectator = connect()
      watch(spectator, room.states)
      const sJoin = await call(spectator, 'join', { code: room.code, name: 'Наблюдатель 2' })
      room.sockets.set(spectator, { id: sJoin.playerId, token: sJoin.token, isHost: false })
      await waitForView(
        room,
        spectator,
        (v) => v.me.status === 'spectator' && v.me.character === null && v.started === true,
        'наблюдатель после старта'
      )

      await toFinish(room)
      await waitForView(room, spectator, (v) => v.finished === true, 'наблюдатель видел финиш')

      await call(host, 'host_action', { type: 'reset_to_lobby', payload: {} })
      await waitForView(room, host, (v) => !v.started && !v.finished, 'сброс в лобби')
      await waitForView(room, spectator, (v) => v.me.status === 'alive', 'наблюдатель повышен до alive')

      await ensureLobby(room)
    }

    // ---------- регресс: секретность hobby/bigInventory ----------
    {
      await ensureLobby(room)
      await ensurePlayers(room, hostView(room).settings.minPlayers)
      await call(host, 'start_game', {})
      await waitForView(room, host, (v) => v.started === true, 'старт для секретности')

      const liveGuests = hostView(room).players.filter((p) => !p.isHost && p.status === 'alive' && !p.offline)
      assert(liveGuests.length >= 2, 'нужно минимум два живых онлайн-гостя')
      const observerId = liveGuests[0].id
      const targetId = liveGuests[1].id
      const guestSocket = await socketForPlayer(room, observerId)
      const targetSocket = await socketForPlayer(room, targetId)

      const fullChars = (await call(host, 'get_full_characters', {})).characters
      const full = fullChars.find((c) => c.id === targetId)
      assert(full, 'цель найдена в get_full_characters')
      assert(typeof full.character.hobby === 'string' && full.character.hobby !== '', 'hobby есть в полном view')
      assert(
        typeof full.character.bigInventory === 'string' && full.character.bigInventory !== '',
        'bigInventory есть в полном view'
      )

      // привести ключи к известному состоянию: скрыты у цели (терпимо к «и так скрыто»)
      await callRaw(targetSocket, 'hide_reveal', { keys: ['hobby', 'bigInventory'] })
      await waitForView(
        room,
        targetSocket,
        (v) => v.me.revealed.hobby === false && v.me.revealed.bigInventory === false,
        'цель: hobby и bigInventory скрыты'
      )

      const maskedByGuest = view(room, guestSocket).players.find((pl) => pl.id === targetId)
      assert(maskedByGuest, 'цель в гостевом виде')
      assert(maskedByGuest.character.hobby === null, 'hobby null в гостевом виде')
      assert(maskedByGuest.character.bigInventory === null, 'bigInventory null в гостевом виде')

      const maskedByHost = view(room, host).players.find((pl) => pl.id === targetId)
      assert(maskedByHost, 'цель в ведущем виде')
      assert(maskedByHost.character.hobby === null, 'hobby null в ведущем виде')
      assert(maskedByHost.character.bigInventory === null, 'bigInventory null в ведущем виде')

      await call(targetSocket, 'reveal', { keys: ['hobby', 'bigInventory'] })
      await waitForView(
        room,
        host,
        (v) => {
          const pl = v.players.find((p) => p.id === targetId)
          return Boolean(pl && pl.revealed && pl.revealed.hobby && pl.revealed.bigInventory)
        },
        'раскрытие цели'
      )

      const maskedByGuest2 = view(room, guestSocket).players.find((pl) => pl.id === targetId)
      assert(maskedByGuest2.character.hobby === full.character.hobby, 'hobby приходит после раскрытия (гость)')
      assert(
        maskedByGuest2.character.bigInventory === full.character.bigInventory,
        'bigInventory приходит после раскрытия (гость)'
      )

      const maskedByHost2 = view(room, host).players.find((pl) => pl.id === targetId)
      assert(maskedByHost2.character.hobby === full.character.hobby, 'hobby приходит после раскрытия (ведущий)')
      assert(
        maskedByHost2.character.bigInventory === full.character.bigInventory,
        'bigInventory приходит после раскрытия (ведущий)'
      )
      console.log('  ok: регресс секретности hobby/bigInventory')
    }

    // ---------- регресс: повторный finish_game ----------
    {
      await toFinish(room)
      await assertFail(call(room.host, 'finish_game', {}), 'повторный finish_game отклоняется', 'Игра уже завершена')
      await ensureLobby(room)
      console.log('  ok: регресс двойного финиша')
    }

    await testPayloadLeaks(room)

    await testVoteEventPrivacy(room)

    await testPrivatePeek()

    await testPackDelivery(room)

    await testDescriptionResolver(room)

    await testCatastrophePrompts(room)

    await testMiniE2e(room)

    await testManualSeatsAndNotes()

    // ---------- закрытие комнаты ----------
    const closed = new Map()
    const connectedSockets = [...room.sockets.keys()].filter((s) => s.connected)
    for (const s of connectedSockets) s.on('room_closed', (d) => closed.set(s, d.reason))
    await call(host, 'host_action', { type: 'close_room', payload: {} })
    await waitFor(() => closed.size === connectedSockets.length, 'все получили room_closed', 10000)
    for (const [, reason] of closed) assert(reason === 'Ведущий закрыл комнату', 'причина закрытия')
    for (const s of Array.from(room.sockets.keys())) {
      const t = room.sockets.get(s).token
      const recon = connect()
      await assertFail(
        callRaw(recon, 'reconnect', { token: t }),
        'токен после закрытия недействителен',
        'Токен не найден'
      )
      recon.disconnect()
    }
    room.sockets.clear()
    const joiner = connect()
    await assertFail(
      callRaw(joiner, 'join', { code, name: 'Заходник' }),
      'вход в удалённую комнату',
      'Комната не найдена'
    )
    joiner.disconnect()
  }

  await testPacksApi()

  console.log('\nROUND2_E2E_OK')
  process.exit(0)
}

async function testCatastrophePrompts(room) {
  console.log('\n-- catastrophe descriptions and prompts --')
  const pack = shared.getPack('base')
  const cats = pack.catastrophes
  const source = await import(pathToFileURL(path.resolve(__dirname, '../scripts/descriptions/catastrophes.mjs')).href)
  const sourceTexts = source.catastrophes
  assert(cats.length === Object.keys(sourceTexts).length, 'base catastrophes match source entries')
  for (const [id, text] of Object.entries(sourceTexts)) {
    const cat = cats.find((c) => c.id === id)
    assert(cat, `base catastrophe ${id} present`)
    assert(cat.description === text, `catastrophe ${id} text verbatim`)
  }
  const texts = cats.map((c) => c.description)
  for (const c of cats) {
    assert(typeof c.description === 'string' && c.description.length > 0, `catastrophe ${c.id} has description`)
    assert(c.description.length <= 900, `catastrophe ${c.id} <=900`)
    assert(!c.description.includes('\n'), `catastrophe ${c.id} no newline`)
    assert(!/[A-Za-z]/.test(c.description), `catastrophe ${c.id} no latin`)
  }
  assert(new Set(texts).size === texts.length, 'base catastrophe texts unique')
  const minLen = Math.min(...texts.map((t) => t.length))
  const maxLen = Math.max(...texts.map((t) => t.length))
  console.log(`  base catastrophes: ${cats.length}, min ${minLen}, max ${maxLen}`)

  const diag = pack.diagnoses.find((d) => d.description)
  const phobia = pack.phobias.find((p) => p.description)
  assert(diag && phobia, 'base has described diagnosis/phobia')
  const char = {
    gender: 'm',
    age: 34,
    height: 178,
    orientation: 'гетеро',
    professions: [{ professionId: 'hirurg', experienceMonths: 36 }],
    health: `${diag.name} (средняя)`,
    trait: pack.traits[0].name,
    hobby: `${pack.hobbies.find((h) => !h.description).name} (Опытный)`,
    phobia: `${phobia.name} (лёгкая)`,
    bigInventory: pack.bigInventory[0].name,
    backpack: pack.backpack[0].name,
    fact: 'Тестовый факт без описания'
  }
  const charText = shared.describeCharacter(char, pack)
  assert(!charText.includes('пояснение:'), 'describeCharacter: no character explanations')
  assert(
    charText.includes(`здоровье (диагноз, степень): ${diag.name} (средняя)`),
    'describeCharacter: diagnosis line plain'
  )
  assert(charText.includes(`фобия (степень): ${phobia.name} (лёгкая)`), 'describeCharacter: phobia line plain')
  assert(charText.includes(`дополнительно: ${char.fact}`), 'describeCharacter: fact line plain')
  const ability = shared.getProfessionAbility('hirurg', 36, pack)
  assert(ability, 'test fixture: ability exists')
  assert(!charText.includes(ability.description), 'describeCharacter: ability description not included')
  assert(!charText.includes(ability.name), 'describeCharacter: ability name not included')

  const loc = pack.bunker.locations.find((l) => l.description)
  assert(loc, 'base has location with description')
  const bunker = {
    year: 1990,
    location: loc.name,
    areaM2: 500,
    bedrooms: 3,
    stayDuration: '3-5 лет',
    food: 'x',
    foodNote: 'Еда'
  }
  const cat = cats[0]
  const prompt = shared.generateSurvivalPrompt(
    cat,
    bunker,
    [{ name: 'Tester', status: 'alive', character: char }],
    pack
  )
  assert(prompt.includes(`описание места: ${loc.description}`), 'generateSurvivalPrompt: location description')
  assert(
    prompt.includes(cat.description.replace(/\.+\s*$/, '')),
    'generateSurvivalPrompt: catastrophe description full'
  )
  assert(!prompt.includes('пояснение:'), 'generateSurvivalPrompt: no character explanations')
  assert(!prompt.includes(ability.description), 'generateSurvivalPrompt: ability description not included')
  assert(!prompt.includes(ability.name), 'generateSurvivalPrompt: ability name not included')

  const mini = shared.getPack('mini')
  const emptyLoc = mini.bunker.locations.find((l) => !l.description)
  assert(emptyLoc, 'mini has location without description')
  const miniPrompt = shared.generateSurvivalPrompt(
    mini.catastrophes[0],
    { ...bunker, location: emptyLoc.name },
    [{ name: 'MiniTester', status: 'alive', character: { gender: 'm', age: 30, health: 'Здоровый' } }],
    mini
  )
  assert(!miniPrompt.includes('описание места: '), 'generateSurvivalPrompt mini: no location description line')
  assert(miniPrompt.includes(`местоположение: ${emptyLoc.name}`), 'generateSurvivalPrompt mini: location line')

  const delivered = await callRaw(room.host, 'get_pack', { packId: 'base' })
  assert(delivered.ok, 'get_pack(base) ok')
  const deliveredCats = delivered.pack.catastrophes
  assert(deliveredCats.length === cats.length, 'get_pack(base) delivers all catastrophes')
  for (const c of deliveredCats) {
    const src = cats.find((x) => x.id === c.id)
    assert(src && c.description === src.description, `get_pack(base) catastrophe ${c.id} intact`)
  }
  const promptsTabSource = fs.readFileSync(
    path.resolve(__dirname, '../packages/client/src/components/PromptsTab.tsx'),
    'utf8'
  )
  assert(!promptsTabSource.includes('пояснение'), 'PromptsTab: no explanation text')
  assert(
    promptsTabSource.includes('describeCharacterShared'),
    'PromptsTab: delegates character text to shared describeCharacter'
  )
  console.log(
    '  ok: catastrophe texts verbatim, prompts include location/catastrophe and no character explanations, get_pack intact'
  )
}

async function testMiniE2e(room) {
  console.log('\n-- mini e2e tests --')
  const shared = require('@bunker/shared')
  const host = room.host
  const mini = shared.getPack('mini')
  const miniIds = {
    professions: new Set(mini.professions.map((p) => p.id)),
    hobbies: new Set(mini.hobbies.map((h) => h.name)),
    phobias: new Set(mini.phobias.map((p) => p.name)),
    diagnoses: new Set(mini.diagnoses.map((d) => d.name)),
    traits: new Set(mini.traits.map((t) => t.name)),
    bigInventory: new Set(mini.bigInventory.map((b) => b.name)),
    backpack: new Set(mini.backpack.map((b) => b.name)),
    facts: new Set(mini.facts.map((f) => f.name)),
    specialCards: new Set(mini.specialCards.map((c) => c.id))
  }
  const firstName = (s) => String(s || '').split(' (')[0]

  // переключаемся на mini и стартуем
  await call(host, 'update_settings', { settings: { packId: 'mini' } })
  await waitForView(room, host, (v) => v.settings.packId === 'mini', 'packId=mini')
  await startGame(room)

  const fullChars = (await call(host, 'get_full_characters', {})).characters
  const hv = hostView(room)
  const aliveIds = new Set([hv.me.id, ...hv.players.filter((p) => p.status === 'alive').map((p) => p.id)])
  const checked = fullChars.filter((c) => aliveIds.has(c.id))
  assert(checked.length >= 2, 'персонажи для проверки mini')
  for (const c of checked) {
    const ch = c.character
    assert(ch, 'персонаж есть: ' + c.name)
    for (const e of ch.professions || []) {
      assert(miniIds.professions.has(e.professionId), 'профессия из mini: ' + e.professionId)
    }
    assert(typeof ch.hobby === 'string' && ch.hobby !== '', 'hobby не пуст: ' + c.name)
    for (const part of ch.hobby.split(', ')) {
      const hname = firstName(part)
      assert(miniIds.hobbies.has(hname), 'хобби из mini: ' + hname)
    }
    assert(typeof ch.trait === 'string' && ch.trait !== '', 'черта не пуста: ' + c.name)
    assert(miniIds.traits.has(ch.trait), 'черта из mini: ' + ch.trait)
    const phobiaName = firstName(ch.phobia)
    assert(miniIds.phobias.has(phobiaName), 'фобия из mini: ' + phobiaName)
    const diagName = firstName((ch.health || '').split(' · ')[0])
    assert(miniIds.diagnoses.has(diagName) || diagName === 'Идеально здоров', 'диагноз из mini или здоров: ' + diagName)
    assert(miniIds.specialCards.has(ch.specialCardId), 'спецкарта из mini: ' + ch.specialCardId)
  }

  // бункер и катаклизм из mini
  assert(
    mini.catastrophes.some((c) => c.id === hv.catastrophe.id),
    'катастрофа из mini: ' + hv.catastrophe.id
  )
  assert(
    mini.bunker.locations.some((l) => l.name === hv.bunker.location),
    'бункер из mini: ' + hv.bunker.location
  )

  // НОВОЕ: reveal/hide professionAbility через mini-пак
  {
    const live = hostView(room).players.filter((p) => !p.isHost && p.status === 'alive' && !p.offline)
    assert(live.length >= 2, 'нужно минимум два живых онлайн-гостя')
    const targetSocket = await socketForPlayer(room, live[0].id)
    const observerSocket = await socketForPlayer(room, live[1].id)
    const targetId = room.sockets.get(targetSocket).id

    const fullChars = (await call(host, 'get_full_characters', {})).characters
    const full = fullChars.find((c) => c.id === targetId)
    assert(full, 'цель найдена в get_full_characters')
    assert((full.character.professions || []).length > 0, 'у цели есть профессия')

    await call(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: targetId, key: 'стаж', value: 'Профессионал', entryIndex: 0 }
    })
    await waitForView(
      room,
      targetSocket,
      (v) => {
        const ps = v.me.character?.professions || []
        return ps.length > 0 && shared.getProfessionAbility(ps[0].professionId, ps[0].experienceMonths, mini) !== null
      },
      'цель: стаж Профессионал, способность не пуста (mini)'
    )
    const profs = view(room, targetSocket).me.character.professions
    const e = profs[0]
    assert(
      shared.getProfessionAbility(e.professionId, e.experienceMonths, mini) !== null,
      'способность не пуста (mini)'
    )
    const key = 'professionAbility:' + e.entryId

    await call(targetSocket, 'reveal', { keys: [key] })
    await waitForView(room, targetSocket, (v) => v.me.revealed[key] === true, 'цель раскрыла способность')

    await waitForView(
      room,
      observerSocket,
      (v) => {
        const pl = v.players.find((p) => p.id === targetId)
        return Boolean(
          pl &&
          pl.character &&
          pl.character.professions &&
          pl.character.professions.some((ent) => ent.entryId === e.entryId && ent.ability && ent.ability.name)
        )
      },
      'наблюдатель видит способность цели в маске professions'
    )

    await call(targetSocket, 'hide_reveal', { keys: [key] })
    await waitForView(room, targetSocket, (v) => v.me.revealed[key] !== true, 'цель скрыла способность')

    await waitForView(
      room,
      observerSocket,
      (v) => {
        const pl = v.players.find((p) => p.id === targetId)
        return Boolean(
          !pl ||
          !pl.character ||
          !pl.character.professions ||
          !pl.character.professions.some((ent) => ent.entryId === e.entryId && ent.ability && ent.ability.name)
        )
      },
      'наблюдатель: способность скрыта'
    )
    console.log('  ok: mini reveal/hide professionAbility')
  }

  // НОВОЕ: редакторские операции и рандомизация из пака mini
  {
    const live = hostView(room).players.filter((p) => !p.isHost && p.status === 'alive' && !p.offline)
    assert(live.length >= 1, 'нужен минимум один живой онлайн-гость')
    const targetSocket = await socketForPlayer(room, live[0].id)
    const targetId = room.sockets.get(targetSocket).id

    const base = shared.BASE_PACK
    const baseHobbyNotInMini = base.hobbies.find((h) => !miniIds.hobbies.has(h.name))

    // A. рандомизация мульти из пака
    {
      for (const key of ['hobby', 'bigInventory', 'trait', 'backpack', 'fact', 'phobia']) {
        await call(host, 'host_action', {
          type: 'randomize_characteristic',
          payload: { playerId: targetId, key }
        })
        await waitForView(
          room,
          targetSocket,
          (v) => {
            const cur = typeof v.me.character?.[key] === 'string' ? v.me.character[key] : ''
            return cur !== ''
          },
          `randomize ${key} установлен`
        )
        const val = firstName(String(view(room, targetSocket).me.character[key] || ''))
        const poolMap = {
          hobby: 'hobbies',
          phobia: 'phobias',
          trait: 'traits',
          bigInventory: 'bigInventory',
          backpack: 'backpack',
          fact: 'facts'
        }
        assert(miniIds[poolMap[key]].has(val), `randomize ${key} из mini: ${val}`)
        if (key === 'hobby' || key === 'bigInventory')
          assert(val.startsWith('Mini '), `randomize ${key} префикс Mini: ${val}`)
      }
      await call(host, 'host_action', {
        type: 'randomize_characteristic',
        payload: { playerId: targetId, key: 'health' }
      })
      await waitForView(
        room,
        targetSocket,
        (v) => typeof v.me.character?.health === 'string' && v.me.character.health !== '',
        'randomize health установлен'
      )
      const diagName = firstName(String(view(room, targetSocket).me.character.health || '').split(' · ')[0])
      assert(miniIds.diagnoses.has(diagName) || diagName === 'Идеально здоров', 'randomize health из mini: ' + diagName)
    }
    console.log('  ok: mini randomize multi из пака')

    // B. ручной ввод справочника из пака
    {
      await call(host, 'host_action', {
        type: 'set_characteristic',
        payload: { playerId: targetId, key: 'hobby', value: `${mini.hobbies[0].name} (Любитель)` }
      })
      await waitForView(
        room,
        targetSocket,
        (v) => v.me.character.hobby.includes(mini.hobbies[0].name),
        'hobby установлен'
      )
      await call(host, 'host_action', {
        type: 'add_characteristic',
        payload: { playerId: targetId, key: 'hobby', value: `${mini.hobbies[1].name} (Опытный)` }
      })
      await waitForView(
        room,
        targetSocket,
        (v) => v.me.character.hobby.includes(mini.hobbies[1].name),
        'хобби добавлен'
      )
      await assertFail(
        call(host, 'host_action', {
          type: 'set_characteristic',
          payload: { playerId: targetId, key: 'hobby', value: baseHobbyNotInMini.name }
        }),
        'base хобби отклоняется в mini',
        'не найден'
      )
      await call(host, 'host_action', {
        type: 'set_characteristic',
        payload: { playerId: targetId, key: 'health', value: `${mini.diagnoses[0].name} (лёгкая)` }
      })
      await waitForView(
        room,
        targetSocket,
        (v) => v.me.character.health.includes(mini.diagnoses[0].name),
        'диагноз установлен'
      )
      await call(host, 'host_action', {
        type: 'set_characteristic',
        payload: { playerId: targetId, key: 'телосложение', value: mini.builds[0].name }
      })
      await waitForView(
        room,
        targetSocket,
        (v) => v.me.character.health.includes(mini.builds[0].name),
        'телосложение установлено'
      )
      const curSpecial = view(room, targetSocket).me.character
      const card1 = mini.specialCards.find((c) => c.id !== curSpecial.specialCardId2)
      assert(card1, 'в mini есть спецкарта, не занятая в specialCard2')
      await call(host, 'host_action', {
        type: 'set_characteristic',
        payload: { playerId: targetId, key: 'specialCard', value: card1.name }
      })
      await waitForView(room, targetSocket, (v) => v.me.character.specialCardId === card1.id, 'спецкарта установлена')
      assert(view(room, targetSocket).me.character.specialCardId === card1.id, 'specialCardId совпадает с mini')
    }
    console.log('  ok: mini ручной ввод справочника')

    // C. удаление профессии по имени в mini
    {
      const fullChars = (await call(host, 'get_full_characters', {})).characters
      const full = fullChars.find((c) => c.id === targetId)
      assert(full && (full.character.professions || []).length > 0, 'у цели есть профессия')
      const before = full.character.professions.length
      const profId = full.character.professions[0].professionId
      const profName = mini.professions.find((p) => p.id === profId).name
      await call(host, 'host_action', {
        type: 'remove_characteristic_value',
        payload: { playerId: targetId, key: 'profession', value: profName }
      })
      await waitForView(
        room,
        targetSocket,
        (v) => {
          const ps = v.me.character?.professions || []
          return ps.length === before - 1
        },
        'профессия удалена по имени (mini)'
      )
    }
    console.log('  ok: mini удаление профессии по имени')

    // D. случайное добавление хобби в mini
    {
      const beforeHobby = String(view(room, targetSocket).me.character?.hobby || '')
      await call(host, 'host_action', {
        type: 'add_characteristic',
        payload: { playerId: targetId, key: 'hobby', random: true }
      })
      await waitForView(
        room,
        targetSocket,
        (v) => String(v.me.character.hobby || '') !== beforeHobby,
        'добавлено случайное хобби mini'
      )
      const last = firstName(String(view(room, targetSocket).me.character.hobby).split(', ').pop())
      assert(miniIds.hobbies.has(last), 'случайное хобби из mini: ' + last)
      assert(last.startsWith('Mini '), 'случайное хобби с префиксом Mini: ' + last)
    }
    console.log('  ok: mini случайное добавление хобби')
  }

  // get_pack_list: манифесты без полей professions/hobbies/диагнозов, только counts
  const res = await callRaw(host, 'get_pack_list', {})
  assert(res.ok, 'get_pack_list ok: ' + (res.error ?? ''))
  assert(Array.isArray(res.packs), 'get_pack_list возвращает паки')
  const byId = Object.fromEntries(res.packs.map((m) => [m.id, m]))
  const miniManifest = byId['mini']
  const baseManifest = byId['base']
  assert(miniManifest, 'манифест mini есть')
  assert(baseManifest, 'манифест base есть')
  assert(
    Array.isArray(miniManifest.tags) && miniManifest.tags.includes('demo'),
    'mini.tags содержит demo: ' + JSON.stringify(miniManifest.tags)
  )
  assert(
    Array.isArray(baseManifest.tags) && baseManifest.tags.length === 0,
    'base.tags пуст: ' + JSON.stringify(baseManifest.tags)
  )
  for (const m of res.packs) {
    assert(m.counts && typeof m.counts.professions === 'number', 'манифест с counts: ' + m.id)
    assert(Array.isArray(m.tags), 'у манифеста есть массив tags: ' + m.id)
    assert(!('professions' in m) && !('hobbies' in m) && !('diagnoses' in m), 'манифест без полей контента: ' + m.id)
  }
  console.log('  ok: get_pack_list манифесты с tags, только counts')

  // НОВОЕ: уникальность рандомизации хобби/фобии (mini-пак, пул детерминированно до 2 свободных имён)
  {
    const live = hostView(room).players.filter((p) => !p.isHost && p.status === 'alive' && !p.offline)
    assert(live.length >= 1, 'нужен минимум один живой онлайн-гость')
    const guestSocket = await socketForPlayer(room, live[0].id)
    const guestId = room.sockets.get(guestSocket).id
    const others = hostView(room).players.filter((p) => p.id !== guestId && p.status === 'alive')

    // гостю ровно 2 слота хобби и 2 фобии — явные значения, без случайности
    const hobbyNames = mini.hobbies.slice(0, 2).map((h) => h.name)
    const phobiaNames = mini.phobias.slice(0, 2).map((p) => p.name)
    await call(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: guestId, key: 'hobby', value: hobbyNames.map((n) => `${n} (Новичок)`).join(', ') }
    })
    await waitForView(
      room,
      guestSocket,
      (v) => String(v.me.character?.hobby || '') === hobbyNames.map((n) => `${n} (Новичок)`).join(', '),
      'гость 2 хобби'
    )
    await call(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: guestId, key: 'phobia', value: phobiaNames.map((n) => `${n} (лёгкая)`).join(', ') }
    })
    await waitForView(
      room,
      guestSocket,
      (v) => String(v.me.character?.phobia || '') === phobiaNames.map((n) => `${n} (лёгкая)`).join(', '),
      'гость 2 фобии'
    )

    const hobbyPool = new Set(mini.hobbies.map((h) => h.name))
    const phobiaPool = new Set(mini.phobias.map((p) => p.name))

    const freeNames = async (key) => {
      const full = (await call(host, 'get_full_characters', {})).characters
      const pool = key === 'hobby' ? hobbyPool : phobiaPool
      const taken = new Set()
      for (const c of full) {
        for (const p of String(c.character?.[key] || '').split(', ')) {
          const n = p.split(' (')[0]
          if (n) taken.add(n)
        }
      }
      return [...pool].filter((n) => !taken.has(n))
    }

    // остальным добиваем явными значениями до состояния, когда свободных имён остаётся ровно 2
    for (const key of ['hobby', 'phobia']) {
      const level = key === 'hobby' ? 'Новичок' : 'лёгкая'
      let tries = 0
      while ((await freeNames(key)).length > 2 && tries++ < 300) {
        const free = (await freeNames(key))[0]
        const target = others[(tries - 1) % others.length]
        await call(host, 'host_action', {
          type: 'add_characteristic',
          payload: { playerId: target.id, key, value: `${free} (${level})` }
        })
        await sleep(40)
      }
      assert(
        (await freeNames(key)).length === 2,
        `не удалось оставить ровно 2 свободных ${key}: осталось ${(await freeNames(key)).length}`
      )
    }

    const checkUniqueness = async (key) => {
      const full = (await call(host, 'get_full_characters', {})).characters
      const byId = Object.fromEntries(full.map((c) => [c.id, c]))
      const g = byId[guestId]
      const parts = String(g.character[key] || '')
        .split(', ')
        .map((p) => p.split(' (')[0])
        .filter(Boolean)
      assert(new Set(parts).size === parts.length, `${key}: имена гостя дублируются: ${JSON.stringify(parts)}`)
      const othersNames = new Set()
      for (const c of full) {
        if (c.id === guestId) continue
        for (const p of String(c.character?.[key] || '').split(', ')) othersNames.add(p.split(' (')[0])
      }
      for (const name of parts) {
        assert(!othersNames.has(name), `${key}: имя гостя "${name}" пересекается с другими`)
      }
      return parts.length
    }

    for (let round = 0; round < 2; round++) {
      const beforeHobby = String(view(room, guestSocket).me.character?.hobby || '')
      await call(host, 'host_action', {
        type: 'randomize_characteristic',
        payload: { playerId: guestId, key: 'hobby' }
      })
      await waitForView(
        room,
        guestSocket,
        (v) => String(v.me.character?.hobby || '') !== beforeHobby,
        'randomize hobby'
      )
      assert((await checkUniqueness('hobby')) === 2, 'хобби слотов после рандомизации')

      const beforePhobia = String(view(room, guestSocket).me.character?.phobia || '')
      await call(host, 'host_action', {
        type: 'randomize_characteristic',
        payload: { playerId: guestId, key: 'phobia' }
      })
      await waitForView(
        room,
        guestSocket,
        (v) => String(v.me.character?.phobia || '') !== beforePhobia,
        'randomize phobia'
      )
      assert((await checkUniqueness('phobia')) === 2, 'фобии слотов после рандомизации')
    }
    console.log('  ok: рандомизация хобби/фобии уникальна между слотами и игроками (mini)')
  }

  // финиш, сброс сохраняет packId, повторный старт снова из mini
  await toFinish(room)
  await call(host, 'host_action', { type: 'reset_to_lobby', payload: {} })
  await waitForView(room, host, (v) => !v.started && !v.finished, 'сброс в лобби')
  assert(hostView(room).settings.packId === 'mini', 'packId сохранён после сброса')
  await startGame(room)
  const hv2 = hostView(room)
  assert(
    mini.catastrophes.some((c) => c.id === hv2.catastrophe.id),
    'катаклизм из mini после рестарта'
  )
  assert(
    mini.bunker.locations.some((l) => l.name === hv2.bunker.location),
    'бункер из mini после рестарта'
  )
  await ensureLobby(room)

  console.log('-- mini e2e tests done --')
}

async function testPackDelivery(room) {
  console.log('\n-- pack delivery tests --')
  const { BASE_PACK_ID } = require('@bunker/shared')

  // Reconnect host if needed (room may have been closed)
  const host = room.host
  if (!host.connected) {
    await call(host, 'join', { code: room.code, name: 'Host' })
    // Re-watch
    watch(host, room.states)
  }

  // 1. get_pack returns valid pack (default = room.settings.packId)
  {
    const res = await callRaw(host, 'get_pack', {})
    assert(res.ok, 'get_pack ok: ' + (res.error ?? 'no error'))
    assert(res.pack && res.pack.id, 'get_pack returns pack with id')
    assert(res.pack.id === (hostView(room).settings.packId || BASE_PACK_ID), 'get_pack returns room packId')
    console.log('  ok: get_pack returns valid pack')
  }

  // 2. get_pack with explicit packId
  {
    const res = await callRaw(host, 'get_pack', { packId: 'mini' })
    assert(res.ok, 'get_pack(mini) ok')
    assert(res.pack.id === 'mini', 'get_pack returns mini pack')
    console.log('  ok: get_pack with explicit packId')
  }

  // 3. get_pack with unknown packId returns error
  {
    const res = await callRaw(host, 'get_pack', { packId: 'нет-такого' })
    assert(!res.ok, 'get_pack(unknown) should fail')
    assert(String(res.error).includes('Пак не найден'), 'get_pack(unknown) error: ' + res.error)
    console.log('  ok: get_pack unknown packId rejected')
  }

  // НОВОЕ: фактическая доставка base-пака по get_pack не срезает новые поля
  {
    const res = await callRaw(host, 'get_pack', { packId: 'base' })
    assert(res.ok, 'get_pack(base) ok: ' + (res.error ?? ''))
    assert(res.pack && res.pack.id === 'base', 'get_pack(base) returns base')
    const prof = res.pack.professions.find((p) => p.id === 'hirurg')
    assert(prof, 'get_pack(base) has hirurg')
    assert(prof.skills && prof.skills.length > 0, 'get_pack(base) keeps profession skills')
    assert(
      Object.values(prof.abilities).every((ab) => typeof ab.effect === 'string' && ab.effect.length > 0),
      'get_pack(base) keeps ability effects'
    )
    const backpackItem = res.pack.backpack[0]
    assert(backpackItem && typeof backpackItem.skill === 'string', 'get_pack(base) keeps backpack skill')
    const hobby = res.pack.hobbies[0]
    assert(hobby && typeof hobby.skill === 'string', 'get_pack(base) keeps hobby skill')
    const content = res.pack.bunker.contents[0]
    assert(content && typeof content.skill === 'string', 'get_pack(base) keeps bunker content skill')
    console.log('  ok: get_pack(base) не срезает skills/effect')
  }

  // 4. packId preserved after reset_to_lobby
  {
    await call(host, 'update_settings', { settings: { packId: 'mini' } })
    await waitForView(room, host, (v) => v.settings.packId === 'mini', 'packId=mini')
    await startGame(room)
    await toFinish(room)
    await call(host, 'host_action', { type: 'reset_to_lobby', payload: {} })
    await waitForView(room, host, (v) => !v.started && !v.finished, 'reset to lobby')
    assert(hostView(room).settings.packId === 'mini', 'packId preserved after reset_to_lobby')
    console.log('  ok: packId preserved after reset_to_lobby')
  }

  console.log('-- pack delivery tests done --')
}

main().catch((e) => {
  console.error('E2E_FAIL:', e.message)
  process.exit(1)
})
