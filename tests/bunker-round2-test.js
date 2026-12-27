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
  await waitForView(room, host, (v) => (v.voteCounts[ids.p3] ?? 0) > 0, 'vote counted while active')
  console.log('  ok: voting starts on host command and accepts votes')

  // 3. host ends voting; votes locked, can start a new round
  await callRaw(host, 'host_action', { type: 'end_voting', payload: {} })
  await assertFail(callRaw(p3, 'vote', { targetId: ids.p4 }), 'vote rejected after host ends', 'Голосование не активно')
  await callRaw(host, 'host_action', { type: 'start_voting', payload: {} })
  await waitForView(room, host, (v) => v.voting === true && v.votedCount === 0, 'new voting round started and cleared')
  await call(p3, 'vote', { targetId: ids.p4 })
  await waitForView(room, host, (v) => (v.voteCounts[ids.p4] ?? 0) > 0, 'vote in new round')
  console.log('  ok: host ends voting and starts a new round')

  // 4. host can reset votes inside active voting
  await call(host, 'clear_votes', {})
  await waitForView(
    room,
    host,
    (v) => v.voting === true && Object.values(v.voteCounts).every((c) => c === 0),
    'votes reset inside active voting'
  )
  await call(p4, 'vote', { targetId: ids.p5 })
  await waitForView(room, host, (v) => (v.voteCounts[ids.p5] ?? 0) > 0, 'vote after reset')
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
    for (const e of p.character?.professions || []) {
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
          shared.getProfessionAbility(ps[0].professionId, ps[0].experienceMonths) === null &&
          shared.getProfessionAbility(ps[1].professionId, ps[1].experienceMonths) !== null
        )
      },
      'p1 entry0 Новичок без способности, entry1 Профессионал со способностью'
    )
    const profs = view(room, p1).me.character.professions
    assert(profs.length === 2, 'p1 has 2 professions')
    const e0 = profs[0],
      e1 = profs[1]
    assert(
      shared.getProfessionAbility(e0.professionId, e0.experienceMonths) === null,
      'entry0 has no ability (Новичок)'
    )
    assert(
      shared.getProfessionAbility(e1.professionId, e1.experienceMonths) !== null,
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
          shared.getProfessionAbility(ps[0].professionId, ps[0].experienceMonths) === null &&
          shared.getProfessionAbility(ps[1].professionId, ps[1].experienceMonths) !== null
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

    const p0Name = shared.getProfessionById(p1Profs[0].professionId).name
    const p1Name = shared.getProfessionById(p1Profs[1].professionId).name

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

  // НОВОЕ: обмен профессией — видимость следует за флагом revealed.profession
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

    // у P1 раскрыт ключ profession, у P2 нет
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

    // профессии видны у P2 (флаг перешёл к нему) и не видны у P1
    const afterMaskP1 = view(room, host).players.find((pl) => pl.id === ids.p1).character
    const afterMaskP2 = view(room, host).players.find((pl) => pl.id === ids.p2).character
    assert(afterMaskP1.profession === null, 'after: p1 profession not visible in host mask')
    assert(afterMaskP2.profession && afterMaskP2.profession.length === 2, 'after: p2 profession visible in host mask')
    assert(view(room, p2).me.revealed.profession === true, 'after: p2 own flag revealed.profession === true')
    assert(view(room, p1).me.revealed.profession !== true, 'after: p1 own flag revealed.profession not true')
    console.log('  ok: swap moves profession visibility with the revealed flag')
  }

  // НОВОЕ: сброс эффекта голосования vote_reset возвращает забаненному игроку право голосовать
  {
    await callRaw(host, 'host_action', { type: 'start_voting', payload: {} })
    await waitForView(room, host, (v) => v.voting === true, 'voting started')
    await callRaw(host, 'host_action', { type: 'vote_ban', payload: { voterId: ids.p1 } })
    await waitForView(room, host, (v) => v.players.find((pl) => pl.id === ids.p1)?._voteBanned === true, 'p1 banned')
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
    assert(view(room, p1).me._voteBanned === false && view(room, p1).me._voteWeight === 1, 'p1 sees own reset')
    await call(p1, 'vote', { targetId: ids.p5 })
    await waitForView(room, host, (v) => (v.voteCounts[ids.p5] ?? 0) > 0, 'p1 vote counted after reset')
    console.log('  ok: vote_reset unbans player and they can vote again')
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

  // НОВОЕ: обмен спецкартой — значения и флаг revealed перемещаются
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
    assert(hP1.revealed.specialCard !== true, 'отдавший: спецкарта скрыта')
    assert(hP2.revealed.specialCard === true, 'принявший: спецкарта раскрыта')
    assert(hP1.character.specialCard === null, 'отдавший: спецкарта не видна хосту')
    assert(hP2.character.specialCard === cardA.id, 'принявший: спецкарта видна хосту')
    console.log('  ok: обмен спецкартой переносит значения и флаг revealed')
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
    // сброс до финиша заблокирован
    await assertFail(
      callRaw(host, 'host_action', { type: 'reset_to_lobby', payload: {} }),
      'сброс до финиша заблокирован',
      'Сброс доступен только после завершения игры'
    )

    // доведём до финиша: исключим гостей до мест (finished уже false)
    let tried = 0
    while (tried++ < 25) {
      const v = view(room, host)
      if (!v || v.players.filter((pl) => pl.status === 'alive' && !pl.isHost).length === 0) break
      const victim = v.players.find((pl) => pl.status === 'alive' && !pl.isHost)
      if (!victim) break
      await call(host, 'manual_eliminate', { playerId: victim.id })
      await sleep(200)
    }
    await waitForView(
      room,
      host,
      (v) => v.players.filter((pl) => pl.status === 'alive').length <= v.seats,
      'живых не больше мест'
    )
    await call(host, 'finish_game', {})
    await waitForView(room, host, (v) => v.finished === true, 'финиш')

    // новый сокет заходит как наблюдатель после финиша
    const spectator = connect()
    watch(spectator, room.states)
    const spectatorJoin = await call(spectator, 'join', { code: room.code, name: 'Наблюдатель' })
    room.sockets.set(spectator, { id: spectatorJoin.playerId, token: spectatorJoin.token, isHost: false })
    await waitFor(() => Boolean(room.states.get(spectator)), 'состояние наблюдателя получено')
    const spectatorId = spectatorJoin.playerId
    await waitForView(
      room,
      spectator,
      (v) => Boolean(v.me && v.me.name === 'Наблюдатель' && v.me.status === 'spectator' && v.me.character === null),
      'наблюдатель после финиша: статус и отсутствие персонажа'
    )

    const code = room.code
    const hostId = id(room, host)
    const p1Token = room.sockets.get(p1).token
    const settingsBefore = JSON.stringify(view(room, host).settings)
    const bunkerBefore = JSON.stringify(view(room, host).bunker)

    // неведущий не может сбросить
    await assertFail(
      callRaw(p1, 'host_action', { type: 'reset_to_lobby', payload: {} }),
      'сброс неведущим',
      'Только ведущий'
    )

    const beforeResetIds = new Set([view(room, host).me.id, ...view(room, host).players.map((p) => p.id), spectatorId])
    await call(host, 'host_action', { type: 'reset_to_lobby', payload: {} })
    await waitForView(
      room,
      host,
      (v) => v.started === false && v.finished === false && v.voting === false,
      'сброс в лобби'
    )

    const after = view(room, host)
    assert(after.code === code, 'код комнаты не изменился после сброса')
    assert(after.log.length === 1, 'журнал содержит одну запись после сброса')
    assert(after.log[0].action === 'Новая игра', 'запись журнала — Новая игра')
    assert(after.log[0].actorName === 'Host', 'актор сброса — ведущий')
    assert(JSON.stringify(after.settings) === settingsBefore, 'настройки сохранены после сброса')
    assert(JSON.stringify(after.bunker) === bunkerBefore, 'бункер сохранён после сброса')
    const onlineAll = [after.me, ...after.players].filter((p) => !p.offline).length
    assert(after.seats === shared.seatsFor(onlineAll), 'места по всем живым онлайн, включая ведущего')

    const allAfter = [after.me, ...after.players]
    const afterIds = new Set(allAfter.map((p) => p.id))
    assert(
      beforeResetIds.size === afterIds.size && [...beforeResetIds].every((id) => afterIds.has(id)),
      'нет потерь и нет новых игроков после сброса'
    )
    for (const p of allAfter) {
      assert(p.status === 'alive', `все живы после сброса: ${p.name}`)
      assert(p.character === null, `персонаж очищен: ${p.name}`)
      assert(p.voteTarget === null, `голос очищен: ${p.name}`)
      assert(p.cardsUsed.length === 0, `карты очищены: ${p.name}`)
      assert(p.notes === '', `заметки очищены: ${p.name}`)
      assert(p._voteWeight === 1, `вес голоса сброшен: ${p.name}`)
      assert(p._voteBanned === false, `бан голоса снят: ${p.name}`)
      for (const k of shared.REVEAL_KEYS) assert(p.revealed[k] !== true, `раскрытие очищено: ${p.name}`)
      assert(p.revealed.height !== true, `рост очищен: ${p.name}`)
    }

    // токены валидны после сброса, реконнект по токену работает
    const p1recon = connect()
    const r = await call(p1recon, 'reconnect', { token: p1Token })
    assert(r.playerId === id(room, p1), 'реконнект по старому токену после сброса')
    assert(r.started === false, 'реконнект в лобби после сброса')
    p1recon.disconnect()

    // наблюдатель повышен до игрока после сброса
    await waitForView(
      room,
      spectator,
      (v) => Boolean(v.me && v.me.status === 'alive' && v.me.character === null),
      'наблюдатель стал живым после сброса, персонаж пуст'
    )
    const spectatorAfterReset = view(room, host).players.find((pl) => pl.name === 'Наблюдатель')
    assert(spectatorAfterReset, 'наблюдатель в списке лобби после сброса')

    // ---------- выход из лобби ----------
    const p2Token = room.sockets.get(p2).token
    const p2Id = id(room, p2)
    const beforeLeave = view(room, host).players.length
    await call(p2, 'leave_room', {})
    await waitForView(room, host, (v) => !v.players.some((pl) => pl.id === p2Id), 'вышедший удалён из лобби')
    assert(view(room, host).players.length === beforeLeave - 1, 'вышедший удалён из списка')

    const p2recon = connect()
    await assertFail(
      callRaw(p2recon, 'reconnect', { token: p2Token }),
      'токен вышедшего недействителен',
      'Токен не найден'
    )
    p2recon.disconnect()
    room.sockets.delete(p2)

    await assertFail(callRaw(host, 'leave_room', {}), 'выход ведущего заблокирован', 'Ведущий не может выйти из лобби')

    // повторный старт — новые персонажи, те же места
    // p1recon.disconnect() пометил p1 оффлайн — переподключим, чтобы убрать оффлайн-флаг
    // (оффлайн теперь тоже получает персонажа на старте, но без реконнекта нельзя действовать)
    await call(p1, 'reconnect', { token: p1Token })
    // закреплённая катастрофа и новый бункер на партию
    await call(host, 'update_settings', { settings: { catastropheId: 'pandemic' } })
    await waitForView(room, host, (v) => v.settings.catastropheId === 'pandemic', 'настройки обновлены: catastropheId')
    const bunkerBeforeStart = JSON.stringify(view(room, host).bunker)
    await call(host, 'start_game', {})
    await waitForView(room, host, (v) => v.started === true, 'повторный старт')
    const s = view(room, host)
    assert(s.catastrophe.id === 'pandemic', 'закреплённая катастрофа соблюдена на новом старте')
    assert(JSON.stringify(s.bunker) !== bunkerBeforeStart, 'бункер перегенерирован на новом старте')
    const started = view(room, host)
    assert(started.seats >= 2 && started.seats <= 7, 'места пересчитаны после повторного старта')
    for (const s of room.sockets.keys()) {
      if (s === p2) continue
      await waitForView(
        room,
        s,
        (v) => Boolean(v.me && v.me.character !== null),
        'персонаж выдан после сброса+старта: ' + view(room, s).me.name
      )
    }

    // при started=true выход заблокирован
    const leaveVictim = view(room, host).players.find((pl) => !pl.isHost)
    assert(leaveVictim, 'есть гость для проверки выхода после старта')
    const leaveVictimSocket = Array.from(room.sockets.keys()).find((s) => view(room, s).me.id === leaveVictim.id)
    assert(leaveVictimSocket, 'сокет гостя для проверки выхода найден')
    await assertFail(
      callRaw(leaveVictimSocket, 'leave_room', {}),
      'выход после старта заблокирован',
      'Выйти можно только из лобби'
    )

    // вернуть комнату в лобби: исключим гостей до мест и сбросим
    tried = 0
    while (view(room, host).players.filter((pl) => pl.status === 'alive' && !pl.isHost).length > 0 && tried++ < 25) {
      const v = view(room, host)
      const victim = v.players.find((pl) => pl.status === 'alive' && !pl.isHost)
      if (!victim) break
      await call(host, 'manual_eliminate', { playerId: victim.id })
      await sleep(200)
    }
    await waitForView(
      room,
      host,
      (v) => v.players.filter((pl) => pl.status === 'alive').length <= v.seats,
      'живых не больше мест'
    )
    await call(host, 'finish_game', {})
    await waitForView(room, host, (v) => v.finished === true, 'финиш перед сбросом')
    await call(host, 'host_action', { type: 'reset_to_lobby', payload: {} })
    await waitForView(
      room,
      host,
      (v) => v.started === false && v.finished === false,
      'комната снова в лобби после сброса'
    )

    // ---------- кик из лобби ----------
    await call(host, 'start_game', {})
    await waitForView(room, host, (v) => v.started === true, 'старт для проверки запрета кика')
    const kickTargetId = view(room, host).players.find((pl) => !pl.isHost)?.id
    await assertFail(
      callRaw(host, 'host_action', { type: 'kick_from_lobby', payload: { playerId: kickTargetId } }),
      'кик после старта заблокирован',
      'Кик доступен только в лобби'
    )

    // снова в лобби для кика
    tried = 0
    while (view(room, host).players.filter((pl) => pl.status === 'alive' && !pl.isHost).length > 0 && tried++ < 25) {
      const v = view(room, host)
      const victim = v.players.find((pl) => pl.status === 'alive' && !pl.isHost)
      if (!victim) break
      await call(host, 'manual_eliminate', { playerId: victim.id })
      await sleep(200)
    }
    await waitForView(
      room,
      host,
      (v) => v.players.filter((pl) => pl.status === 'alive').length <= v.seats,
      'живых не больше мест перед киком'
    )
    await call(host, 'finish_game', {})
    await waitForView(room, host, (v) => v.finished === true, 'финиш перед киком')
    await call(host, 'host_action', { type: 'reset_to_lobby', payload: {} })
    await waitForView(room, host, (v) => v.started === false && v.finished === false, 'комната в лобби для кика')

    let kickedReason = null
    const kickTarget = view(room, host).players.find((pl) => !pl.isHost)
    assert(kickTarget, 'есть цель для кика')
    const kickTargetSocket = Array.from(room.sockets.keys()).find((s) => view(room, s).me.id === kickTarget.id)
    assert(kickTargetSocket, 'сокет цели кика найден')
    kickTargetSocket.on('kicked', (data) => {
      kickedReason = data.reason
    })
    await call(host, 'host_action', { type: 'kick_from_lobby', payload: { playerId: kickTarget.id } })
    await waitFor(() => kickedReason === 'Ведущий выгнал вас из лобби', 'кикнутый получил kicked')
    assert(kickedReason === 'Ведущий выгнал вас из лобби', 'причина кика')
    await waitForView(room, host, (v) => !v.players.some((pl) => pl.id === kickTarget.id), 'кикнутого нет в лобби')
    room.sockets.delete(kickTargetSocket)

    const nonHostSocket = Array.from(room.sockets.keys()).find((s) => !view(room, s).me.isHost)
    if (nonHostSocket) {
      await assertFail(
        callRaw(nonHostSocket, 'host_action', { type: 'kick_from_lobby', payload: { playerId: hostId } }),
        'неведущий не может кикать',
        'Только ведущий'
      )
    }
    await assertFail(
      callRaw(host, 'host_action', { type: 'kick_from_lobby', payload: { playerId: hostId } }),
      'нельзя кикнуть себя (ведущий)',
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
    {
      // Находим гостя для отключения (онлайн, живой)
      const offlineSocket = Array.from(room.sockets.keys()).find(
        (s) => !view(room, s).me.isHost && view(room, s).me.status === 'alive'
      )
      assert(offlineSocket, 'есть онлайн-гость для отключения')
      const offlinePlayerId = room.sockets.get(offlineSocket).id
      const offlineToken = room.sockets.get(offlineSocket).token

      // Отключаем сокет — игрок становится оффлайн
      offlineSocket.disconnect()
      await waitForView(
        room,
        host,
        (v) => Boolean(v.players.find((pl) => pl.id === offlinePlayerId && pl.offline === true)),
        'гость стал оффлайн'
      )

      // places считаются от всех alive включая оффлайн
      const beforeStart = view(room, host)
      const totalAlive = 1 + beforeStart.players.filter((p) => p.status === 'alive').length // + хост (me)
      assert(beforeStart.seats === shared.seatsFor(totalAlive), 'места до старта от всех alive включая оффлайн')

      // Старт игры
      await call(host, 'start_game', {})
      await waitForView(room, host, (v) => v.started === true, 'старт с оффлайн-игроком')

      // Оффлайн-игрок получил персонажа (проверяем через get_full_characters)
      const fullCharsRes = await call(host, 'get_full_characters', {})
      const fullChars = fullCharsRes.characters
      const offlineChar = fullChars.find((c) => c.id === offlinePlayerId)
      assert(offlineChar, 'оффлайн-игрок в списке розданных персонажей')

      // Никто из alive не имеет character === null (нет зомби-стейта)
      const afterStart = view(room, host)
      const allPlayersStart = [afterStart.me, ...afterStart.players]
      for (const p of allPlayersStart) {
        if (p.status === 'alive') assert(p.character !== null, `у ${p.name} есть персонаж после старта`)
      }

      // Реконнект оффлайн-игрока — у него есть персонаж, статус alive
      const offlineRecon = connect()
      watch(offlineRecon, room.states)
      const r = await call(offlineRecon, 'reconnect', { token: offlineToken })
      assert(r.started === true, 'реконнект в Started комнату')
      await waitForView(
        room,
        offlineRecon,
        (v) => Boolean(v && v.me && v.me.character !== null && v.me.status === 'alive'),
        'персонаж и статус alive у реконнектившегося оффлайн'
      )
      assert(view(room, offlineRecon).me.character !== null, 'персонаж у реконнектившегося оффлайн')
      assert(view(room, offlineRecon).me.status === 'alive', 'статус alive после реконнекта оффлайн')
      offlineRecon.disconnect()

      // Сбрасываем в лобби для кика: исключаем до мест, финиш, сброс
      let tried = 0
      while (tried++ < 25) {
        const v = view(room, host)
        if (!v) {
          await sleep(200)
          continue
        }
        const totalAlive = v.players.filter((pl) => pl.status === 'alive').length + 1 // + хост (me)
        if (totalAlive <= v.seats) break
        const victim = v.players.find((pl) => pl.status === 'alive')
        if (!victim) break
        await callRaw(host, 'manual_eliminate', { playerId: victim.id })
        await sleep(200)
      }
      await callRaw(host, 'finish_game', {})
      await waitForView(room, host, (v) => v.finished === true, 'финиш')
      await call(host, 'host_action', { type: 'reset_to_lobby', payload: {} })
      await waitForView(room, host, (v) => v.started === false && v.finished === false, 'сброс в лобби после старта')

      // Кик оффлайн-игрока (в лобби, оффлайн, токен мёртвый)
      await call(host, 'host_action', { type: 'kick_from_lobby', payload: { playerId: offlinePlayerId } })
      await waitForView(
        room,
        host,
        (v) => !v.players.some((pl) => pl.id === offlinePlayerId),
        'оффлайн-игрок кикнут из лобби'
      )

      // Токен невалиден (reconnect → 'Токен не найден')
      const deadRecon = connect()
      await assertFail(
        callRaw(deadRecon, 'reconnect', { token: offlineToken }),
        'токен кикнутого оффлайн не валиден',
        'Токен не найден'
      )
      deadRecon.disconnect()

      // Вернуть оффлайн-игрока по коду и имени (кик — не бан)
      const rejoiner = connect()
      watch(rejoiner, room.states)
      const jr = await call(rejoiner, 'join', { code: room.code, name: 'Вернулся' })
      assert(jr.ok, 'join по коду и имени после кика оффлайн')
      room.sockets.set(rejoiner, { id: jr.playerId, token: jr.token, isHost: false })
      await waitForView(room, rejoiner, (v) => Boolean(v && v.me && v.me.name === 'Вернулся'), 'вернувшийся в лобби')
      rejoiner.disconnect()
      room.sockets.delete(rejoiner)
    }

    // ---------- открепление катастрофы ----------
    {
      // Закрепляем катастрофу
      await call(host, 'update_settings', { settings: { catastropheId: 'pandemic' } })
      await waitForView(room, host, (v) => v.settings.catastropheId === 'pandemic', 'катастрофа закреплена')
      await call(host, 'start_game', {})
      await waitForView(room, host, (v) => v.started === true, 'старт с pandemic')
      const withCat = view(room, host)
      assert(withCat.catastrophe.id === 'pandemic', 'катастрофа pandemic на старте')
      // Сбрасываем в лобби: исключаем до мест, финиш, сброс
      await waitFor(() => Boolean(view(room, host)), 'состояние хоста доступно перед сбросом')
      let tried = 0
      while (tried++ < 25) {
        const v = view(room, host)
        if (!v) {
          await sleep(200)
          continue
        }
        const totalAlive = v.players.filter((pl) => pl.status === 'alive').length + 1 // + хост (me)
        if (totalAlive <= v.seats) break
        const victim = v.players.find((pl) => pl.status === 'alive')
        if (!victim) break
        await callRaw(host, 'manual_eliminate', { playerId: victim.id })
        await sleep(200)
      }
      await callRaw(host, 'finish_game', {})
      await waitForView(room, host, (v) => v.finished === true, 'финиш')
      await call(host, 'host_action', { type: 'reset_to_lobby', payload: {} })
      await waitForView(room, host, (v) => v.started === false && v.finished === false, 'сброс в лобби')

      // Открепляем катастрофу (null → случайная)
      await call(host, 'update_settings', { settings: { catastropheId: null } })
      await waitForView(room, host, (v) => v.settings.catastropheId === null, 'катастрофа откреплена (null)')

      // Новый старт — катастрофа валидна, settings.catastropheId === null
      await call(host, 'start_game', {})
      await waitForView(room, host, (v) => v.started === true, 'старт после открепления катастрофы')
      const afterDetach = view(room, host)
      assert(afterDetach.settings.catastropheId === null, 'settings.catastropheId === null после открепления')
      assert(afterDetach.catastrophe && afterDetach.catastrophe.id, 'катастрофа валидна после отключения закрепления')
      assert(
        typeof afterDetach.catastrophe.id === 'string' && afterDetach.catastrophe.id.length > 0,
        'id катастрофы не пуст'
      )
      // Вернуть комнату в лобби перед закрытием
      let tried2 = 0
      while (tried2++ < 25) {
        const v = view(room, host)
        if (!v) {
          await sleep(200)
          continue
        }
        const totalAlive = v.players.filter((pl) => pl.status === 'alive').length + 1
        if (totalAlive <= v.seats) break
        const victim = v.players.find((pl) => pl.status === 'alive')
        if (!victim) break
        await callRaw(host, 'manual_eliminate', { playerId: victim.id })
        await sleep(200)
      }
      await callRaw(host, 'finish_game', {})
      await waitForView(room, host, (v) => v.finished === true, 'финиш')
      await call(host, 'host_action', { type: 'reset_to_lobby', payload: {} })
      await waitForView(room, host, (v) => v.started === false && v.finished === false, 'сброс в лобби перед закрытием')
    }

    // ---------- закрытие комнаты ----------
    const closed = new Map()
    const connectedSockets = [...room.sockets.keys()].filter((s) => s.connected)
    for (const s of connectedSockets) {
      s.on('room_closed', (data) => closed.set(s, data.reason))
    }
    await call(host, 'host_action', { type: 'close_room', payload: {} })
    await waitFor(() => closed.size === connectedSockets.length, 'все получили room_closed', 10000)
    for (const [s, reason] of closed) {
      assert(reason === 'Ведущий закрыл комнату', 'причина закрытия комнаты: ' + reason)
    }

    // комната удалена — токены недействительны, вход невозможен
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
      'Комната не найден'
    )
    joiner.disconnect()
  }

  console.log('\nROUND2_E2E_OK')
  process.exit(0)
}

main().catch((e) => {
  console.error('E2E_FAIL:', e.message)
  process.exit(1)
})
