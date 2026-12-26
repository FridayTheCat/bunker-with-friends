const { io } = require('socket.io-client')
const shared = require('@bunker/shared')

const URL = 'http://localhost:4000'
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
      if (needle && !String(res.error ?? '').includes(needle)) throw new Error('ASSERT (wrong error): ' + msg + ' -> ' + res.error)
      console.log('  ok (rejected): ' + msg)
    },
    (err) => {
      if (needle && !String(err.message).includes(needle)) throw new Error('ASSERT (wrong error): ' + msg + ' -> ' + err.message)
      console.log('  ok (rejected): ' + msg)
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
  return room
}

function id(room, socket) {
  return room.states.get(socket).me.id
}

function view(room, socket) {
  return room.states.get(socket)
}

async function waitForView(room, socket, predicate, label) {
  await waitFor(() => predicate(room.states.get(socket)), label)
}

async function main() {
  const room = await createRoom(7, 6)
  const host = room.host
  const guests = Array.from(room.sockets.entries()).filter(([s]) => s !== host)
  const p1 = guests[0][0], p2 = guests[1][0], p3 = guests[2][0], p4 = guests[3][0], p5 = guests[4][0], p6 = guests[5][0]
  const ids = { p1: id(room, p1), p2: id(room, p2), p3: id(room, p3), p4: id(room, p4), p5: id(room, p5), p6: id(room, p6), host: id(room, host) }
  console.log('room', room.code, 'ids', ids)

  const v0 = view(room, host)
  assert(v0.started === true, 'game started')
  assert(v0.finished === false, 'game not finished')
  assert(v0.phase === undefined, 'no phase in view')
  assert(v0.round === undefined, 'no round in view')
  assert(v0.voting === false, 'voting starts inactive')
  assert(v0.me.muted === undefined, 'muted field removed')
  assert(v0.silenced === undefined, 'silenced field removed')
  assert(v0.players.every((p) => p.muted === undefined), 'muted removed from players')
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
  await assertFail(callRaw(p2, 'vote', { targetId: ids.p3 }), 'vote rejected before host starts', 'Голосование не активно')
  await callRaw(host, 'host_action', { type: 'start_voting', payload: {} })
  await waitForView(room, host, (v) => v.voting === true && v.votedCount === 0, 'voting started')
  await call(p2, 'vote', { targetId: ids.p3 })
  await waitForView(room, host, (v) => (v.voteCounts[ids.p3] ?? 0) > 0, 'vote counted while active')
  console.log('  ok: voting starts on host command and accepts votes')

  // 3. host ends voting; votes locked, can start a new round
  await callRaw(host, 'host_action', { type: 'end_voting', payload: {} })
  await waitForView(room, host, (v) => v.voting === false && (v.voteCounts[ids.p3] ?? 0) > 0, 'voting ended with results')
  await assertFail(callRaw(p3, 'vote', { targetId: ids.p4 }), 'vote rejected after host ends', 'Голосование не активно')
  await callRaw(host, 'host_action', { type: 'start_voting', payload: {} })
  await waitForView(room, host, (v) => v.voting === true && v.votedCount === 0, 'new voting round started and cleared')
  await call(p3, 'vote', { targetId: ids.p4 })
  await waitForView(room, host, (v) => (v.voteCounts[ids.p4] ?? 0) > 0, 'vote in new round')
  console.log('  ok: host ends voting and starts a new round')

  // 4. host can reset votes inside active voting
  await call(host, 'clear_votes', {})
  await waitForView(room, host, (v) => v.voting === true && Object.values(v.voteCounts).every((c) => c === 0), 'votes reset inside active voting')
  await call(p4, 'vote', { targetId: ids.p5 })
  await waitForView(room, host, (v) => (v.voteCounts[ids.p5] ?? 0) > 0, 'vote after reset')
  console.log('  ok: host resets votes while voting is active')


  // 6. old phase action rejected
  await assertFail(callRaw(host, 'host_action', { type: 'finish_round', payload: {} }), 'finish_round rejected', 'Неизвестное действие ведущего')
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
        assert(e.experienceMonths === null, `foreign profession ${e.entryId} experienceMonths not null when profession hidden`)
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
    for (const e of (p.character?.professions || [])) {
      const key = 'professionAbility:' + e.entryId
      const ability = shared.getProfessionAbility(e.professionId, e.experienceMonths)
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
    for (const e of (p.character?.professions || [])) {
      const key = 'professionAbility:' + e.entryId
      const ability = shared.getProfessionAbility(e.professionId, e.experienceMonths)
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
  await assertFail(callRaw(host, 'manual_return', { playerId: ids.p1 }), 'return after finish rejected', 'Сначала отмените финал')
  assert(view(room, host).finished === true, 'still finished after rejected return')
  console.log('  ok: actions rejected after finish')

  await call(host, 'undo_finish', {})
  await waitForView(room, host, (v) => v.finished === false && v.voting === false, 'un-finished after undo')
  assert(view(room, host).me.revealed.gender !== true, 'gender hidden again after undo')
  console.log('  ok: undo_finish rolls back reveals')

  await call(host, 'manual_return', { playerId: ids.p1 })
  await waitForView(room, host, (v) => v.finished === false && v.players.find((p) => p.id === ids.p1)?.status === 'alive', 'returned after undo')
  console.log('  ok: manual return works after undo')

  // Desync regression: host slot index must align with server array index, not reveal order
  {
    // clear P1 professions
    for (let i = 0; i < 4; i++) {
      await call(host, 'host_action', { type: 'remove_characteristic_value', payload: { playerId: ids.p1, key: 'profession', value: 0 } })
      await sleep(120)
    }
    await waitForView(room, p1, (v) => (v.me.character?.professions || []).length === 0, 'p1 zero professions')
    await call(host, 'host_action', { type: 'add_characteristic', payload: { playerId: ids.p1, key: 'profession', random: true } })
    await call(host, 'host_action', { type: 'add_characteristic', payload: { playerId: ids.p1, key: 'profession', random: true } })
    await waitForView(room, p1, (v) => (v.me.character?.professions || []).length === 2, 'p1 two professions')
    // Детерминированно: entry 0 = Новичок (нет способности), entry 1 = Профессионал (есть способность)
    await call(host, 'host_action', { type: 'set_characteristic', payload: { playerId: ids.p1, key: 'стаж', value: 'Новичок', entryIndex: 0 } })
    await call(host, 'host_action', { type: 'set_characteristic', payload: { playerId: ids.p1, key: 'стаж', value: 'Профессионал', entryIndex: 1 } })
    await waitForView(room, p1, (v) => {
      const ps = v.me.character?.professions || []
      return ps.length === 2 &&
        shared.getProfessionAbility(ps[0].professionId, ps[0].experienceMonths) === null &&
        shared.getProfessionAbility(ps[1].professionId, ps[1].experienceMonths) !== null
    }, 'p1 entry0 Новичок без способности, entry1 Профессионал со способностью')
    const profs = view(room, p1).me.character.professions
    assert(profs.length === 2, 'p1 has 2 professions')
    const e0 = profs[0], e1 = profs[1]
    assert(shared.getProfessionAbility(e0.professionId, e0.experienceMonths) === null, 'entry0 has no ability (Новичок)')
    assert(shared.getProfessionAbility(e1.professionId, e1.experienceMonths) !== null, 'entry1 has ability (Профессионал)')
    // host's masked view of P1: slotCounts.profession === 2 total, independent of reveal
    const masked = view(room, host).players.find((p) => p.id === ids.p1)
    assert(masked && masked.character && masked.character.slotCounts && masked.character.slotCounts.profession === 2, 'slotCounts.profession === 2 total')
    // раскрытие обязательно: только у второй записи
    await call(p1, 'reveal', { keys: ['professionAbility:' + e1.entryId] })
    await waitForView(room, p1, (v) => v.me.revealed['professionAbility:' + e1.entryId] === true, 'p1 entry1 ability revealed')
    // замаскированный вид хоста: professions содержит ровно одну запись, её entryId = entryId второй, slotCounts.profession === 2
    const maskedAfter = view(room, host).players.find((p) => p.id === ids.p1)
    assert(maskedAfter && maskedAfter.character && maskedAfter.character.professions.length === 1, 'masked professions has exactly 1 entry')
    assert(maskedAfter.character.professions[0].entryId === e1.entryId, 'masked entryId === entryId второй (' + e1.entryId + ')')
    assert(maskedAfter.character.professions[0].ability && maskedAfter.character.professions[0].ability.name, 'masked entry has ability name')
    // host sets стаж по слоту 1 (entryIndex 0) -> серверный индекс 0 = e0 (Новичок), вторая (e1) не меняется
    const before0 = e0.experienceMonths
    const before1 = e1.experienceMonths
    await call(host, 'host_action', { type: 'set_characteristic', payload: { playerId: ids.p1, key: 'стаж', value: 'Эксперт', entryIndex: 0 } })
    await waitForView(room, p1, (v) => {
      const ps = v.me.character?.professions || []
      return ps.length === 2 &&
        ps.find((e) => e.entryId === e0.entryId)?.experienceMonths !== before0 &&
        ps.find((e) => e.entryId === e1.entryId)?.experienceMonths === before1
    }, 'p1 server index 0 changed, index 1 unchanged')
    const after2 = view(room, p1).me.character.professions
    const a0 = after2.find((e) => e.entryId === e0.entryId)
    const a1 = after2.find((e) => e.entryId === e1.entryId)
    assert(a0 && a0.experienceMonths !== before0, 'server index 0 profession changed (' + e0.entryId + ')')
    assert(a1 && a1.experienceMonths === before1, 'server index 1 profession unchanged (' + e1.entryId + ')')
    console.log('  ok: host slot index aligns with server array index (desync fixed)')
  }

  console.log('\nROUND2_E2E_OK')
  process.exit(0)
}

main().catch((e) => {
  console.error('E2E_FAIL:', e.message)
  process.exit(1)
})
