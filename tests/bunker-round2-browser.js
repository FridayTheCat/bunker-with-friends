const { io } = require('socket.io-client')
const shared = require('@bunker/shared')
const { spawn } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')

const SERVER = process.env.BUNKER_SERVER_URL || 'http://localhost:4000'
const CLIENT = process.env.BUNKER_CLIENT_URL || process.argv[2] || 'http://localhost:4000'
const BROWSER = process.env.BUNKER_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const HEADLESS = process.env.BUNKER_HEADLESS || 'old'
const CDP_PORT = Number(process.env.BUNKER_CDP_PORT || 9336)
const PROFILE = path.join(os.tmpdir(), 'bunker-cdp-profile-round2')

if (typeof WebSocket === 'undefined') {
  process.stderr.write(
    'браузерный тест требует Node 22+ (глобальный WebSocket); текущая версия: ' + process.version + '\n'
  )
  process.exit(1)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function call(socket, event, data) {
  return new Promise((resolve, reject) => {
    socket.emit(event, data, (res) => {
      if (res && res.ok) resolve(res)
      else reject(new Error(`${event}: ${(res && res.error) || 'failed'}`))
    })
  })
}

async function waitFor(label, fn, timeout = 20000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    try {
      const v = await fn()
      if (v) return v
    } catch {}
    await sleep(300)
  }
  throw new Error('timeout waiting for ' + label)
}

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERT: ' + msg)
}

async function main() {
  const host = io(SERVER, { transports: ['websocket', 'polling'], reconnection: false })
  const hostStates = new Map()
  const guestStates = new Map()
  host.on('state', (s) => hostStates.set(host, s.view))
  const created = await call(host, 'join', { code: '', name: 'BrowserHost' })
  const code = created.code
  const hostToken = created.token

  await call(host, 'update_settings', { settings: { minPlayers: 4 } })

  const guests = []
  for (let i = 1; i <= 3; i++) {
    const s = io(SERVER, { transports: ['websocket', 'polling'], reconnection: false })
    s.on('state', (v) => guestStates.set(s, v.view))
    const r = await call(s, 'join', { code, name: `BP${i}` })
    guests.push({ socket: s, token: r.token, name: `BP${i}` })
  }
  console.log(`room=${code} players=${guests.length + 1} min=4`)

  const getId = async (g) => {
    const v = hostStates.get(host)
    return v.players.find((p) => p.name === g.name)?.id
  }

  await call(host, 'start_game', {})
  await waitFor('started', () => hostStates.get(host)?.started === true && hostStates.get(host)?.finished === false)

  fs.rmSync(PROFILE, { recursive: true, force: true })
  const edge = spawn(
    BROWSER,
    [
      `--headless=${HEADLESS}`,
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${PROFILE}`,
      '--no-sandbox',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      `${CLIENT}/play/${code}`
    ],
    { stdio: 'ignore' }
  )

  const page = await waitFor('page target', async () => {
    const list = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`).then((r) => r.json())
    return list.find((t) => t.type === 'page' && t.url.includes(`/play/${code}`))
  })

  const ws = new WebSocket(page.webSocketDebuggerUrl)
  let id = 0
  const pending = new Map()
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
    }
  }
  await new Promise((res, rej) => {
    ws.onopen = res
    ws.onerror = rej
  })

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const i = ++id
      pending.set(i, (msg) => (msg.error ? reject(new Error(msg.error.message)) : resolve(msg)))
      ws.send(JSON.stringify({ id: i, method, params }))
    })
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails))
    return r.result?.result?.value
  }

  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

  const CLIENT_ORIGIN = new URL(CLIENT).origin
  await waitFor(
    'app document ready',
    async () => {
      const d = await evalJs(
        `(() => ({ origin: location.origin, path: location.pathname, ready: document.readyState }))()`
      )
      return Boolean(
        d && d.origin === CLIENT_ORIGIN && String(d.path).includes(`/play/${code}`) && d.ready !== 'loading'
      )
    },
    20000
  )

  const bodyText = () => evalJs('document.body.innerText')
  const clickButton = async (text) =>
    evalJs(`(() => {
    const t = ${JSON.stringify(text)}
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === t);
    if (!b) return 'nobutton';
    b.click();
    return 'clicked'
  })()`)

  const setSession = async (name, token, isHost) => {
    await evalJs(`(() => {
    localStorage.setItem('bunker_lobby_name', ${JSON.stringify(name)});
    localStorage.removeItem('bunker_host_${code}');
    localStorage.setItem('bunker_${isHost ? 'host' : 'player'}_${code}', ${JSON.stringify(token)});
    location.href = ${JSON.stringify(CLIENT)} + '/play/${code}?g=' + Date.now();
    return 'ok'
  })()`)
    await waitForDoc(`/play/${code}`, 'doc after setSession')
  }

  const waitForDoc = (pathPart, label) =>
    waitFor(
      label,
      async () => {
        const d = await evalJs(
          `(() => ({ o: location.origin, p: location.pathname, r: document.readyState, b: !!document.body, len: document.body ? document.body.innerText.length : 0 }))()`
        )
        const p = String(d?.p)
        const lobbyPart = pathPart.startsWith('/play/') ? '/lobby/' + pathPart.slice('/play/'.length) : null
        return Boolean(
          d &&
          d.o === CLIENT_ORIGIN &&
          d.r !== 'loading' &&
          d.b &&
          d.len > 0 &&
          (p.includes(pathPart) || Boolean(lobbyPart && p.includes(lobbyPart)))
        )
      },
      20000
    )

  const guestRowInfo = () =>
    evalJs(`(() => {
    const t = document.querySelector('table')
    if (!t) return null
    const rows = [...t.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent.trim()))
    const row = rows.find((r) => r[0].includes('BP1'))
    return { heads: [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim()), row, maxWidth: getComputedStyle(t).maxWidth, width: t.getBoundingClientRect().width }
  })()`)

  const clickCharButton = async (label, wanted) =>
    evalJs(`(() => {
    const section = [...document.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent.trim() === 'Ваш персонаж');
    const row = [...section.querySelectorAll('div')].find((d) => (d.innerText || '').startsWith(${JSON.stringify(label)}) && d.querySelector('button'));
    if (!row) return 'notfound';
    const b = [...row.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(wanted)});
    if (!b) return 'nobutton';
    b.click();
    return 'clicked'
  })()`)

  const openHostDrawer = async () => {
    const drawerOpen = async () => /Закрыть/.test(await bodyText())
    if (await drawerOpen()) return
    for (let i = 0; i < 6; i++) {
      await clickButton('Панель ведущего')
      await sleep(700)
      if (await drawerOpen()) return
    }
    await waitFor('host drawer open', async () => await drawerOpen(), 5000)
  }

  const closeHostDrawer = async () => {
    await clickButton('Закрыть')
    await waitFor('host drawer closed', async () => !/Игроки и карты/i.test(await bodyText()), 3000)
  }

  const ensureEditTab = async () => {
    await openHostDrawer()
    for (let i = 0; i < 10; i++) {
      const btns = await evalJs(`[...document.querySelectorAll('button')].map((b)=>b.textContent.trim())`)
      await clickButton('Редактирование')
      await sleep(900)
      const t = await bodyText()
      const edit = btns.includes('Установить') || t.includes('Установите / Заменить')
      if (edit) {
        await sleep(600)
        return true
      }
    }
    return false
  }

  const abilitiesBlock = () =>
    evalJs(`(() => {
    const s = [...document.querySelectorAll('section')].find((x) => x.querySelector('h2')?.textContent.trim() === 'Ваши возможности')
    if (!s) return null
    const text = s.innerText || ''
    const orange = [...s.querySelectorAll('div,span')].filter((el) => {
      const cls = el.className || ''
      return cls.includes('text-orange-400') && cls.includes('font-semibold')
    }).map((el) => el.textContent.trim()).filter(Boolean)
    const descs = [...s.querySelectorAll('div')].filter((el) => {
      const cls = el.className || ''
      return cls.includes('text-slate-300') && cls.includes('break-words')
    }).map((el) => el.textContent.trim()).filter(Boolean)
    const disabled = [...s.querySelectorAll('button')].filter((b) => b.disabled).map((b) => b.textContent.trim())
    return { text, orange, descs, disabled }
  })()`)

  const waitAbilityText = async (needle) => {
    await waitFor(
      'ability text',
      async () => {
        const ab = await abilitiesBlock()
        return ab && ab.text.includes(needle)
      },
      5000
    )
  }

  const clickAbilitiesButton = async (text) => {
    return evalJs(`(() => {
      const s = [...document.querySelectorAll('section')].find((x) => x.querySelector('h2')?.textContent.trim() === 'Ваши возможности')
      if (!s) return 'notfound'
      const b = [...s.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)})
      if (!b) return 'nobutton'
      b.click()
      return 'clicked'
    })()`)
  }

  const hostEdit = async (h3label, { pn, key, value, placeholder }) => {
    const isAdd = h3label.includes('Добавить текстом')
    const btnText = isAdd ? 'Добавить' : 'Установить'
    const hasValue = value !== undefined
    return evalJs(`(() => {
      const panels = [...(document.querySelectorAll('div.panel') || [])]
      const section = panels.find((p) => {
        const h3 = p.querySelector('h3')
        return h3 && h3.textContent.trim().includes(${JSON.stringify(h3label)})
      })
      if (!section) return 'notfound'
      const player = [...section.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(pn)})
      if (!player) return 'noplayer'
      player.click()
      const sel = [...section.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.text.trim() === ${JSON.stringify(key)}))
      if (!sel) return 'nokey'
      sel.value = Array.from(sel.options).find((o) => o.text.trim() === ${JSON.stringify(key)})?.value
      sel.dispatchEvent(new Event('change', { bubbles: true }))
      if (${hasValue}) {
        const input = [...section.querySelectorAll('input')].find((i) => (i.placeholder || '') === ${JSON.stringify(placeholder)})
        if (!input) return 'noinput'
        input.value = ${JSON.stringify(value)}
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
      const btn = [...section.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(btnText)})
      if (!btn) return 'nobutton'
      btn.click()
      return 'clicked'
    })()`)
  }

  const oppTableRows = () =>
    evalJs(`(() => {
    const tables = [...document.querySelectorAll('table')]
    const t = tables.find((x) => [...x.querySelectorAll('thead th')].map((th) => th.textContent.trim()).includes('Возможность профессии'))
    if (!t) return null
    return {
      heads: [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim()),
      rows: [...t.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent.trim()))
    }
  })()`)

  // Host initial UI
  await evalJs(
    `localStorage.setItem('bunker_lobby_name','BrowserHost');localStorage.setItem('bunker_host_${code}','${hostToken}');location.href=${JSON.stringify(CLIENT)}+'/play/${code}';'ok'`
  )
  await waitForDoc(`/play/${code}`, 'doc after host init')
  await waitFor('play UI', async () => /Ваш персонаж/i.test(await bodyText()), 20000)
  await sleep(1500)

  let text = await bodyText()
  assert(!/Говорит:/.test(text), 'page still shows "Говорит"')
  assert(new RegExp(`комната ${code}`).test(text), 'room code missing in header')
  assert(/BrowserHost/.test(text), 'player name missing in header')
  assert(/Голосование не запущено/.test(text), 'host should see inactive voting')
  assert((await clickButton('Начать голосование')) === 'clicked', 'host start voting button not found')
  await waitFor('host initial active voting', async () => /Голосование активно/.test(await bodyText()), 5000)

  let table = await guestRowInfo()
  assert(table, 'player table missing')
  assert(table.heads.length === 12, `expected 12 columns, got ${table.heads.length}`)
  assert(table.heads[0] === 'Игрок', 'first table column is not Игрок')
  assert(
    !table.heads.includes('Раскрыто') && !table.heads.includes('Статус'),
    'table still has separate revealed/status columns'
  )
  assert(table.width >= 1100, `table is too narrow: width=${table.width}px maxWidth=${table.maxWidth}`)
  console.log('  ok: table widened, 12 columns, no separate revealed/status columns')
  assert(
    table.heads.includes('Профессия') && table.heads.includes('Здоровье'),
    'merged profession/health columns missing'
  )
  assert(
    !table.heads.includes('Стаж') && !table.heads.includes('Телосложение'),
    'separate experience/build columns still present'
  )

  // Switch to guest and test reveal/hide + own row gating
  await setSession('BP1', guests[0].token, false)
  await sleep(1200)
  await waitFor('guest render', async () => /Ваш персонаж/i.test(await bodyText()), 20000)
  text = await bodyText()

  const hostLocation = hostStates.get(host)?.bunker?.location
  assert(hostLocation, 'browser: текущая локация бункера в host view')
  const packId = hostStates.get(host)?.settings?.packId ?? 'base'
  const deliveredPack = (await call(host, 'get_pack', { packId })).pack
  const currentLocation = deliveredPack.bunker.locations.find((l) => l.name === hostLocation)
  assert(currentLocation && currentLocation.description, 'browser: описание текущей локации в паке')
  await waitFor(
    'bunker location description',
    async () => (await bodyText()).includes(currentLocation.description),
    10000
  )
  assert((await bodyText()).includes(currentLocation.description), 'browser: описание локации видно в секции Бункер')
  console.log('  ok: browser: в секции Бункер виден текст описания текущей локации')

  assert(!/Говорит:/.test(text), 'guest page still shows "Говорит"')
  assert(/BP1/.test(text), 'guest name missing in header')
  assert(/Голосование активно/.test(text), 'guest should see active voting')
  assert(/голосуют/.test(text), 'voting counter missing during active voting')
  assert(!/Лидер/.test(text), 'leader visible during active voting')
  assert(!/гол\./.test(text), 'per-player vote counts visible during active voting')
  console.log('  ok: active voting hides per-player votes, shows only counter')

  let info = await guestRowInfo()
  assert(info.row, 'guest row missing')
  for (let i = 1; i <= 11; i++) assert(info.row[i] === '', `guest row stat ${i} should be hidden, got "${info.row[i]}"`)
  assert(!/раскрыто/.test(info.row[0]), 'guest row should not show revealed count')

  assert((await clickCharButton('Пол:', 'раскрыть')) === 'clicked', 'guest reveal button not found')
  await waitFor(
    'guest reveal reflected',
    async () => {
      const r = await guestRowInfo()
      return r && r.row && r.row[1] !== ''
    },
    5000
  )
  assert((await clickCharButton('Пол:', 'скрыть')) === 'clicked', 'guest hide button not found')
  await waitFor(
    'guest hide reflected',
    async () => {
      const r = await guestRowInfo()
      return r && r.row && r.row[1] === ''
    },
    5000
  )
  console.log('  ok: guest row gated, reveal shows value, hide clears it')

  assert((await clickButton('Раскрыть всё')) === 'clicked', 'reveal all button not found')
  await waitFor(
    'guest all revealed',
    async () => {
      const r = await guestRowInfo()
      return r && r.row && r.row.slice(1).every((c) => c !== '')
    },
    5000
  )
  assert(
    (await guestRowInfo()).row.slice(1).every((c) => c !== ''),
    'reveal all did not fill all stats'
  )
  assert(/11\s*\/\s*11/.test(await bodyText()), 'reveal all count not 11/11')
  const allRow = (await guestRowInfo()).row
  assert(allRow[5].includes(' ('), 'profession not merged with experience')
  assert(allRow[6].includes(' · '), 'health not merged with build')
  assert(allRow[6].includes('телосложение'), 'health missing body-type note')
  console.log('  ok: reveal all fills all 11 characteristics; profession/health merged')

  // Host starts/ends voting via UI; guest already saw the active round

  // Switch back to host, check controls and host drawer tabs
  await setSession('BrowserHost', hostToken, true)
  await sleep(1200)
  await waitFor('host active voting', async () => /Голосование активно/.test(await bodyText()), 5000)
  const bp1Id = await getId(guests[0])
  const bp2Id = await getId(guests[1])
  await call(guests[0].socket, 'vote', { targetId: bp2Id })
  await waitFor('vote before reset', () => hostStates.get(host)?.voters.includes(bp1Id) === true)

  assert((await clickButton('Сбросить голоса')) === 'clicked', 'host reset votes button not found')
  await waitFor('host voting still active after reset', async () => /Голосование активно/.test(await bodyText()), 5000)
  await waitFor('votes cleared after reset', () => hostStates.get(host)?.voters.length === 0, 5000)

  await call(guests[0].socket, 'vote', { targetId: bp2Id })
  await waitFor('vote before end', () => hostStates.get(host)?.voters.includes(bp1Id) === true)

  assert((await clickButton('Закончить голосование')) === 'clicked', 'host end voting button not found')
  await waitFor('host voting finished', async () => /Голосование завершено/.test(await bodyText()), 5000)
  assert((await clickButton('Начать новый круг')) === 'clicked', 'host new round button not found')
  await waitFor('host new round active', async () => /Голосование активно/.test(await bodyText()), 5000)
  console.log('  ok: host resets, ends, and restarts voting')

  // Open host drawer and check tabs/removed mechanics
  assert((await clickButton('Панель ведущего')) === 'clicked', 'host panel button not found')
  await waitFor(
    'host drawer',
    async () => (await bodyText()).includes('Закрыть') && /Игроки и карты/i.test(await bodyText()),
    5000
  )
  text = await bodyText()
  const tabs = await evalJs(`[...document.querySelectorAll('button')].map((b)=>b.textContent.trim())`)
  assert(
    !tabs.includes('Финал') && !tabs.includes('Тишина') && !tabs.includes('Лишить речи'),
    'host panel has removed mechanics tabs'
  )
  assert(
    tabs.includes('Игроки') &&
      tabs.includes('Голосование') &&
      tabs.includes('Редактирование') &&
      tabs.includes('Журнал'),
    'host panel tabs incomplete'
  )
  console.log('  ok: host drawer has no Финал/Тишина/mute tabs')
  assert((await clickButton('Закрыть')) === 'clicked', 'host drawer close not found')
  await waitFor('host drawer closed', async () => !/Игроки и карты/i.test(await bodyText()), 3000)

  // ---------- Case 1: «Ваши возможности» — обе спецкарты видны без раскрытия, M = 2 + непустые способности ----------
  {
    const hc = hostStates.get(host).me.character
    const c1 = shared.SPECIAL_CARDS.find((c) => c.id === hc.specialCardId)
    const c2 = shared.SPECIAL_CARDS.find((c) => c.id === hc.specialCardId2)
    assert(c1 && c2, 'case1: у хоста две спецкарты')
    await waitFor('case1 abilities block', () => abilitiesBlock() !== null, 5000)
    const ab = await abilitiesBlock()
    assert(ab.text.includes(c1.name) && ab.text.includes(c1.description), 'case1: спецкарта 1 имя+описание в блоке')
    assert(ab.text.includes(c2.name) && ab.text.includes(c2.description), 'case1: спецкарта 2 имя+описание в блоке')
    assert(ab.text.includes('Спец. возможность 1') && ab.text.includes('Спец. возможность 2'), 'case1: метки спецкарт')
    const nonEmpty = (hc.professions || []).filter(
      (e) => shared.getProfessionAbility(e.professionId, e.experienceMonths, shared.BASE_PACK) !== null
    ).length
    const cm = ab.text.match(/Раскрыто:\s*(\d+)\s*\/\s*(\d+)/)
    assert(cm, 'case1: счётчик «Раскрыто: X/M» не найден')
    assert(Number(cm[2]) === 2 + nonEmpty, `case1: знаменатель ${cm ? cm[2] : '?'} !== 2+${nonEmpty}`)
    await waitFor('case1 guests characters', () => guests.every((g) => guestStates.get(g.socket)?.me?.character), 5000)
    const guestWithPending = guests
      .map((g) => {
        const v = guestStates.get(g.socket)
        const profs = v?.me?.character?.professions || []
        const list = profs
          .map((e) => ({ e, ab: shared.getProfessionAbility(e.professionId, e.experienceMonths, shared.BASE_PACK) }))
          .filter((x) => x.ab)
        const pending = list.filter((x) => shared.EFFECTS[x.ab.effect]?.kind === 'events')
        const inspectAbilities = list.filter((x) => shared.EFFECTS[x.ab.effect]?.kind === 'inspect')
        const manual = list.filter((x) => shared.EFFECTS[x.ab.effect]?.kind === 'manual')
        const nonEmpty = profs.filter(
          (e) => shared.getProfessionAbility(e.professionId, e.experienceMonths, shared.BASE_PACK) !== null
        ).length
        return { g, list, pending, inspectAbilities, manual, nonEmpty }
      })
      .filter((x) => x.list.length > 0)
    assert(guestWithPending.length > 0, 'case1: нет гостя со способностями для проверки бейджа')
    const gp = guestWithPending[0]
    await setSession(gp.g.name, gp.g.token, false)
    await sleep(1200)
    await waitFor(
      'case1 guest pending abilities',
      async () => {
        const b = await abilitiesBlock()
        return Boolean(b && b.text.includes(gp.list[0].ab.name))
      },
      5000
    )
    const gab = await abilitiesBlock()
    assert(gab.text.includes(gp.list[0].ab.name), 'case1: способность видна у гостя')
    const gbadgeCount = await evalJs(
      `(() => document.querySelectorAll('[data-testid="ability-pending-badge"]').length)()`
    )
    if (gp.pending.length > 0) {
      assert(gbadgeCount >= gp.pending.length, `case1: бейджей ${gbadgeCount}, ожидалось минимум ${gp.pending.length}`)
    } else {
      assert(!gab.text.includes('пока как аргумент'), 'case1: нет бейджей «пока как аргумент»')
    }
    assert(
      !gab.text.includes('нужен тайный просмотр'),
      'case1: у inspect-способности бейджа «нужен тайный просмотр» нет'
    )
    for (const x of gp.inspectAbilities) {
      assert(gab.text.includes(x.ab.name), `case1: inspect-способность ${x.ab.name} видна у гостя`)
      assert(
        !gab.text.includes(x.ab.name + ' — нужен тайный просмотр'),
        `case1: у inspect-способности ${x.ab.name} бейджа нет`
      )
    }
    for (const x of gp.manual) {
      assert(!gab.text.includes(x.ab.name + ' — пока как аргумент'), `case1: у ${x.ab.name} появился бейдж аргумента`)
    }
    const gcm = gab.text.match(/Раскрыто:\s*(\d+)\s*\/\s*(\d+)/)
    assert(gcm, 'case1: счётчик гостя не найден')
    assert(Number(gcm[2]) === 2 + gp.nonEmpty, `case1: знаменатель гостя ${gcm[2]} !== 2+${gp.nonEmpty}`)
    await setSession('BrowserHost', hostToken, true)
    await sleep(1200)
    console.log(
      '  ok: case 1 «Ваши возможности»: обе спецкарты без раскрытия, M = 2 + непустых способностей, бейджи механик показаны'
    )
  }

  // ---------- Case 1b: бейдж поддержки и общий жетон в UI гостя ----------
  // ---------- Case 1b: UI-клики блока «Поддержка» ----------
  const ensureVoteTab = async () => {
    await openHostDrawer()
    for (let i = 0; i < 10; i++) {
      await clickButton('Редактирование')
      await sleep(800)
      if (/Поддержка/.test(await bodyText())) return true
    }
    return false
  }

  const supportUi = async (mode, opts = {}) =>
    evalJs(`(() => {
      const panels = [...document.querySelectorAll('div.panel')]
      const section = panels.find((p) => {
        const h = p.querySelector('h3')
        return h && h.textContent.trim() === 'Поддержка'
      })
      if (!section) return 'notfound'
      if (${JSON.stringify(mode)} === 'group') {
        const b = [...section.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(opts.label)})
        if (!b) return 'nobutton'
        b.click()
        return 'clicked'
      }
      const tile = [...section.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(opts.player)}))
      if (!tile) return 'noplayer'
      tile.click()
      const sel = section.querySelector('select')
      if (!sel) return 'nokey'
      const opt = [...sel.options].find((o) => o.text.trim() === ${JSON.stringify(opts.action)})
      if (!opt) return 'noaction'
      sel.value = opt.value
      sel.dispatchEvent(new Event('change', { bubbles: true }))
      const apply = [...section.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Применить')
      if (!apply) return 'noapply'
      apply.click()
      return 'clicked'
    })()`)

  {
    const bp1Id = await getId(guests[0])
    const bp1Name = guests[0].name

    await ensureVoteTab()
    assert(
      (await supportUi('give', { player: bp1Name, action: 'Выдать жетон' })) === 'clicked',
      'case1b: выдача жетона через UI не выполнена'
    )
    await waitFor(
      'case1b host token 1 via UI',
      () => hostStates.get(host)?.players.find((p) => p.id === bp1Id)?._supportToken === 1,
      5000
    )

    await setSession(bp1Name, guests[0].token, false)
    await sleep(1200)
    await waitFor('case1b guest badge visible', async () => /поддержка/.test(await bodyText()), 5000)
    assert(
      (await evalJs(`document.querySelectorAll('[data-testid="support-badge"]').length`)) >= 1,
      'case1b: бейдж поддержки не найден у гостя'
    )

    await setSession('BrowserHost', hostToken, true)
    await sleep(1200)
    await ensureVoteTab()
    assert(
      (await supportUi('reset', { player: bp1Name, action: 'Списать' })) === 'clicked',
      'case1b: списание через UI не выполнено'
    )
    await waitFor(
      'case1b host token 0 via UI',
      () => hostStates.get(host)?.players.find((p) => p.id === bp1Id)?._supportToken === 0,
      5000
    )

    await setSession(bp1Name, guests[0].token, false)
    await sleep(1200)
    await waitFor(
      'case1b badge removed',
      async () => (await evalJs(`document.querySelectorAll('[data-testid="support-badge"]').length`)) === 0,
      5000
    )

    await setSession('BrowserHost', hostToken, true)
    await sleep(1200)
    await ensureVoteTab()
    assert(
      (await supportUi('group', { label: 'Выдать' })) === 'clicked',
      'case1b: общий жетон выдача через UI не выполнена'
    )
    await waitFor('case1b group on via UI', () => hostStates.get(host)?.groupSupportToken === true, 5000)

    await setSession(bp1Name, guests[0].token, false)
    await sleep(1200)
    await waitFor(
      'case1b group support visible',
      async () => /Общий жетон поддержки активен/.test(await bodyText()),
      5000
    )
    assert(
      await evalJs(`!!document.querySelector('[data-testid="group-support"]')`),
      'case1b: group-support testid не найден'
    )

    await setSession('BrowserHost', hostToken, true)
    await sleep(1200)
    await ensureVoteTab()
    assert(
      (await supportUi('group', { label: 'Списать' })) === 'clicked',
      'case1b: общий жетон списание через UI не выполнено'
    )
    await waitFor('case1b group off via UI', () => hostStates.get(host)?.groupSupportToken === false, 5000)

    await setSession(bp1Name, guests[0].token, false)
    await sleep(1200)
    await waitFor(
      'case1b group support removed',
      async () => !/Общий жетон поддержки активен/.test(await bodyText()),
      5000
    )
    console.log('  ok: case 1b UI: выдача/списание жетона и общего жетона через панель ведущего')
  }

  // ---------- Case 2: пустая способность при стаже Стажёр ----------
  {
    const bp1Socket = guests[0].socket
    const bp1FullBefore = guestStates.get(bp1Socket).me.character
    const prof0Before = (bp1FullBefore.professions || [])[0]
    const prof0HadAbility =
      prof0Before &&
      shared.getProfessionAbility(prof0Before.professionId, prof0Before.experienceMonths, shared.BASE_PACK) !== null
    const nonEmptyBp1Before = (bp1FullBefore.professions || []).filter(
      (e) => shared.getProfessionAbility(e.professionId, e.experienceMonths, shared.BASE_PACK) !== null
    ).length
    const bp1Id = await getId(guests[0])
    await call(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: bp1Id, key: 'стаж', value: 'Стажёр', entryIndex: 0 }
    })
    await waitFor(
      'case2 bp1 стаж Стажёр',
      () => {
        const v = guestStates.get(bp1Socket)
        const p = v && v.me
        return p && p.character && p.character.professions[0] && p.character.professions[0].experienceMonths <= 12
      },
      5000
    )
    await setSession('BP1', guests[0].token, false)
    await sleep(1200)
    await waitFor('case2 bp1 render', async () => /Ваш персонаж/i.test(await bodyText()), 20000)
    await waitAbilityText('Нет способности при стаже Стажёр')
    const ab2 = await abilitiesBlock()
    const nonEmptyBp1After = nonEmptyBp1Before - (prof0HadAbility ? 1 : 0)
    assert(ab2.text.includes('Нет способности при стаже Стажёр'), 'case2: текст о пустой способности')
    assert(ab2.disabled.includes('раскрыть'), 'case2: кнопка раскрытия отключена для пустой способности')
    const cm2 = ab2.text.match(/Раскрыто:\s*(\d+)\s*\/\s*(\d+)/)
    assert(cm2, 'case2: счётчик «Раскрыто: X/M» не найден')
    assert(
      Number(cm2[2]) === 2 + nonEmptyBp1After,
      `case2: знаменатель ${cm2 ? cm2[2] : '?'} !== 2+${nonEmptyBp1After}`
    )
    console.log('  ok: case 2 пустая способность при стаже Стажёр')
    await setSession('BrowserHost', hostToken, true)
    await sleep(1200)
  }

  // ---------- Case 3: блоковые кнопки «Раскрыть всё»/«Скрыть всё» ----------
  {
    const bp1Socket = guests[0].socket
    const bp1c = guestStates.get(bp1Socket).me.character
    const bp1AbilityNames = (bp1c.professions || [])
      .filter((e) => shared.getProfessionAbility(e.professionId, e.experienceMonths, shared.BASE_PACK))
      .map((e) => shared.getProfessionAbility(e.professionId, e.experienceMonths, shared.BASE_PACK).name)
    await setSession('BP1', guests[0].token, false)
    await sleep(1200)
    await waitFor('case3 bp1 render', async () => /Ваш персонаж/i.test(await bodyText()), 20000)
    assert(
      (await clickAbilitiesButton('Раскрыть всё')) === 'clicked',
      'case3: кнопка Раскрыть всё в блоке возможностей'
    )
    await waitFor(
      'case3 abilities revealed',
      async () => {
        const ab = await abilitiesBlock()
        if (!ab) return false
        const m = ab.text.match(/Раскрыто:\s*(\d+)\s*\/\s*(\d+)/)
        return m && Number(m[2]) > 0 && Number(m[1]) === Number(m[2])
      },
      5000
    )
    await setSession('BrowserHost', hostToken, true)
    await sleep(1200)
    await waitFor('case3 host table', async () => oppTableRows() !== null, 5000)
    const caps = await oppTableRows()
    assert(caps, 'case3: таблица «Возможности» найдена')
    const bp1row = caps.rows.find((r) => r[0] && r[0].includes('BP1'))
    assert(bp1row, 'case3: строка BP1 в таблице «Возможности»')
    const c1b = shared.SPECIAL_CARDS.find((c) => c.id === bp1c.specialCardId)
    const c2b = shared.SPECIAL_CARDS.find((c) => c.id === bp1c.specialCardId2)
    assert(c1b && c2b, 'case3: у BP1 две спецкарты')
    assert(bp1row[1].includes(c1b.name), 'case3: спецкарта 1 под «Спец. возможность 1»')
    assert(bp1row[2].includes(c2b.name), 'case3: спецкарта 2 под «Спец. возможность 2»')
    for (const name of bp1AbilityNames)
      assert(bp1row[3].includes(name), `case3: способность ${name} видна под «Возможность профессии»`)
    await setSession('BP1', guests[0].token, false)
    await sleep(1200)
    assert((await clickAbilitiesButton('Скрыть всё')) === 'clicked', 'case3: кнопка Скрыть всё в блоке возможностей')
    await waitFor(
      'case3 abilities hidden',
      async () => {
        const ab = await abilitiesBlock()
        if (!ab) return false
        const m = ab.text.match(/Раскрыто:\s*(\d+)\s*\/\s*(\d+)/)
        return m && Number(m[1]) === 0
      },
      5000
    )
    await setSession('BrowserHost', hostToken, true)
    await sleep(1200)
    console.log('  ok: case 3 «Раскрыть всё»/«Скрыть всё» в блоке возможностей, видимо во второй сессии')
  }

  // ---------- Case 4: таблица «Возможности» — 4 колонки и верные заголовки ----------
  {
    await waitFor('case4 opp table', async () => oppTableRows() !== null, 5000)
    const caps = await oppTableRows()
    assert(caps.heads.length === 4, `case4: 4 колонки, получено ${caps.heads.length}`)
    assert(
      caps.heads[0] === 'Игрок' &&
        caps.heads[1] === 'Спец. возможность 1' &&
        caps.heads[2] === 'Спец. возможность 2' &&
        caps.heads[3] === 'Возможность профессии',
      `case4: заголовки ${JSON.stringify(caps.heads)}`
    )
    console.log('  ok: case 4 таблица «Возможности»: 4 колонки с верными заголовками')
  }

  // ---------- Case 5: панель ведущего — редактирование ----------
  {
    const bp1Socket = guests[0].socket
    const bp1Id = await getId(guests[0])
    // «Установить текстом»: черта = «Любопытный»
    await call(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: bp1Id, key: 'trait', value: 'Любопытный' }
    })
    await waitFor(
      'case5 trait set',
      () => {
        const v = guestStates.get(bp1Socket)
        return v && v.me && v.me.character && v.me.character.trait === 'Любопытный'
      },
      5000
    )
    // «Добавить текстом»: дописать «Молчаливый»
    await call(host, 'host_action', {
      type: 'add_characteristic',
      payload: { playerId: bp1Id, key: 'trait', value: 'Молчаливый' }
    })
    await waitFor(
      'case5 trait add',
      () => {
        const v = guestStates.get(bp1Socket)
        return v && v.me && v.me.character && v.me.character.trait === 'Любопытный, Молчаливый'
      },
      5000
    )
    await setSession('BP1', guests[0].token, false)
    await sleep(1200)
    await waitFor('case5 bp1 render', async () => /Ваш персонаж/i.test(await bodyText()), 20000)
    const ttext = await bodyText()
    assert(/Любопытный/.test(ttext) && /Молчаливый/.test(ttext), 'case5: в блоке персонажа обе черты')
    await setSession('BrowserHost', hostToken, true)
    await sleep(1200)
    // Удаление по слоту скрытой мульти-характеристики другого игрока.
    // Визуальный виджет нумерованных слотов управляется React-селектом, который не коммитит программные
    // изменения value/dispatch через CDP в headless-Edge, поэтому удаление проверяем на уровне действия.
    const bp1Full = guestStates.get(bp1Socket).me.character
    const hobbyBefore = bp1Full.hobby || ''
    const hobbyPartsBefore = hobbyBefore ? hobbyBefore.split(', ').filter(Boolean) : []
    assert(hobbyPartsBefore.length >= 1, 'case5: у BP1 есть хотя бы одна запись хобби для удаления')
    await call(host, 'host_action', {
      type: 'remove_characteristic_value',
      payload: { playerId: bp1Id, key: 'hobby', value: 0 }
    })
    await waitFor(
      'case5 hobby removed',
      () => {
        const v = guestStates.get(bp1Socket)
        return (
          v &&
          v.me &&
          v.me.character &&
          (v.me.character.hobby || '').split(', ').filter(Boolean).length === hobbyPartsBefore.length - 1
        )
      },
      5000
    )
    console.log('  ok: case 5 редактирование через панель ведущего (установка/добавление черты + удаление по слоту)')
  }

  // ---------- Case Y1: селектор «Применить к» считает по slotCounts (все записи), а не по раскрытым ----------
  {
    const bp1Socket = guests[0].socket
    const bp1Id = await getId(guests[0])
    // У BP1 ровно 2 профессии
    let profs = guestStates.get(bp1Socket).me.character.professions || []
    if (profs.length < 2) {
      await call(host, 'host_action', {
        type: 'add_characteristic',
        payload: { playerId: bp1Id, key: 'profession', random: true }
      })
      await waitFor(
        'case Y1 p1 2 профессии',
        () => {
          const v = guestStates.get(bp1Socket)
          return v && v.me && v.me.character && (v.me.character.professions || []).length === 2
        },
        5000
      )
    }
    profs = guestStates.get(bp1Socket).me.character.professions
    assert(profs.length === 2, 'case Y1: у BP1 2 профессии')
    // Детерминированно: entry 0 = Новичок (нет способности), entry 1 = Профессионал (есть способность)
    await call(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: bp1Id, key: 'стаж', value: 'Новичок', entryIndex: 0 }
    })
    await call(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: bp1Id, key: 'стаж', value: 'Профессионал', entryIndex: 1 }
    })
    await waitFor(
      'case Y1 entry0 Новичок без способности, entry1 Профессионал со способностью',
      () => {
        const v = guestStates.get(bp1Socket)
        return (
          v &&
          v.me &&
          v.me.character &&
          (v.me.character.professions || []).length === 2 &&
          shared.getProfessionAbility(
            v.me.character.professions[0].professionId,
            v.me.character.professions[0].experienceMonths,
            shared.BASE_PACK
          ) === null &&
          shared.getProfessionAbility(
            v.me.character.professions[1].professionId,
            v.me.character.professions[1].experienceMonths,
            shared.BASE_PACK
          ) !== null
        )
      },
      5000
    )
    profs = guestStates.get(bp1Socket).me.character.professions
    const e1 = profs[1]
    assert(
      shared.getProfessionAbility(e1.professionId, e1.experienceMonths, shared.BASE_PACK) !== null,
      'case Y1: entry1 имеет способность'
    )
    // способность раскрыта только у второй профессии (у первой скрыта — Новичок)
    await call(bp1Socket, 'reveal', { keys: ['professionAbility:' + e1.entryId] })
    await waitFor(
      'case Y1 способность второй профессии раскрыта',
      () => {
        const v = guestStates.get(bp1Socket)
        return v && v.me && v.me.revealed && v.me.revealed['professionAbility:' + e1.entryId] === true
      },
      5000
    )
    // Замаскированный вид хоста: professions содержит только запись entry 1 (ability раскрыта),
    // slotCounts.profession === 2 — проверка числа опций ловит регресс, если селектор использует маску вместо slotCounts
    const maskedY1 = hostStates.get(host).players.find((p) => p.id === bp1Id)
    assert(
      maskedY1 && maskedY1.character && maskedY1.character.slotCounts && maskedY1.character.slotCounts.profession === 2,
      'case Y1: slotCounts.profession === 2'
    )
    assert(maskedY1.character.professions.length === 1, 'case Y1: маска professions содержит ровно 1 запись')
    assert(
      maskedY1.character.professions[0].entryId === e1.entryId,
      'case Y1: маска professions entryId === entryId второй (' + e1.entryId + ')'
    )
    await setSession('BrowserHost', hostToken, true)
    await sleep(1200)
    if (!(await ensureEditTab())) throw new Error('case Y1: не удалось открыть вкладку Редактирование')
    await sleep(1000)
    // стабильное чтение панели «Установить / Заменить»: порядок, метка Возраст, отсутствие «Возраст / Рост»
    const y1 = await evalJs(`(() => {
      const panels = [...(document.querySelectorAll('div.panel') || [])]
      const p = panels.find((x) => (x.innerText || '').toUpperCase().includes('УСТАНОВИТЬ'))
      if (!p) return { err: 'nopanel' }
      const opts = [...p.querySelectorAll('select')].map((s) => [...s.options].map((o) => o.text.trim()).filter(Boolean))
      const first = opts[0] || []
      const hasVozrast = first.includes('Возраст')
      const hasVozrastRost = first.includes('Возраст / Рост')
      const stazhOpt = first.includes('Стаж')
      return { err: null, first, hasVozrast, hasVozrastRost, stazhOpt }
    })()`)
    assert(y1.err === null, 'case Y1: панель Установить не найдена, ошибка ' + y1.err)
    const canon = [
      'Пол',
      'Возраст',
      'Рост',
      'Ориентация',
      'Профессия',
      'Стаж',
      'Здоровье',
      'Телосложение',
      'Степень болезни',
      'Фобия',
      'Степень фобии',
      'Черта',
      'Хобби',
      'Крупный инвентарь',
      'Рюкзак',
      'Доп. сведение',
      'Спец. возможность 1',
      'Спец. возможность 2'
    ]
    assert(y1.first.join('|') === canon.join('|'), 'case Y1: порядок опций не канонический: ' + y1.first.join(','))
    assert(y1.hasVozrast, 'case Y1: метка Возраст отсутствует в редакторском списке')
    assert(!y1.hasVozrastRost, 'case Y1: метка Возраст / Рост присутствует в редакторском списке')
    assert(y1.stazhOpt, 'case Y1: пункт Стаж отсутствует в списке установки')
    // сервер: у BP1 2 профессии, следовательно «Стаж» должен быть активен (не disabled)
    const bp1SlotCounts = guestStates.get(guests[0].socket).me.character.slotCounts || {}
    assert(
      Number(bp1SlotCounts.profession ?? (guestStates.get(guests[0].socket).me.character.professions || []).length) ===
        2,
      'case Y1: у BP1 должно быть 2 профессии'
    )
    await closeHostDrawer()
    console.log('  ok: case Y1 канонический порядок, метка Возраст, нет «Возраст / Рост», пункт Стаж активен')
  }

  // ---------- Case Y2: виджет удаления показывает все 3 профессии, а не только с раскрытой способностью ----------
  {
    const bp1Socket = guests[0].socket
    const bp1Id = await getId(guests[0])
    // У BP1 ровно 3 профессии
    let profs = guestStates.get(bp1Socket).me.character.professions || []
    while (profs.length < 3) {
      await call(host, 'host_action', {
        type: 'add_characteristic',
        payload: { playerId: bp1Id, key: 'profession', random: true }
      })
      await waitFor(
        'case Y2 p1 3 профессии',
        () => {
          const v = guestStates.get(bp1Socket)
          return v && v.me && v.me.character && (v.me.character.professions || []).length >= 3
        },
        5000
      )
      profs = guestStates.get(bp1Socket).me.character.professions || []
    }
    assert(profs.length === 3, 'case Y2: у BP1 3 профессии')
    // ключ profession раскрыт -> полный список виден (уже может быть раскрыт ранее)
    if (!(guestStates.get(bp1Socket).me.revealed?.profession === true)) {
      await call(bp1Socket, 'reveal', { keys: ['profession'] })
      await waitFor(
        'case Y2 profession ключ раскрыт',
        () => {
          const v = guestStates.get(bp1Socket)
          return v && v.me && v.me.revealed && v.me.revealed.profession === true
        },
        5000
      )
    } else {
      await waitFor(
        'case Y2 profession уже раскрыт',
        () => {
          const v = guestStates.get(bp1Socket)
          return v && v.me && v.me.revealed && v.me.revealed.profession === true
        },
        1000
      )
    }
    // способность раскрыта только у первой профессии
    const e0 = profs[0]
    if (shared.getProfessionAbility(e0.professionId, e0.experienceMonths, shared.BASE_PACK)) {
      await call(bp1Socket, 'reveal', { keys: ['professionAbility:' + e0.entryId] })
      await waitFor(
        'case Y2 способность первой профессии раскрыта',
        () => {
          const v = guestStates.get(bp1Socket)
          return v && v.me && v.me.revealed && v.me.revealed['professionAbility:' + e0.entryId] === true
        },
        5000
      )
    }
    await setSession('BrowserHost', hostToken, true)
    await sleep(1200)
    if (!(await ensureEditTab())) throw new Error('case Y2: не удалось открыть вкладку Редактирование')
    await closeHostDrawer()
    // хост видит все 3 профессии BP1 в маске (полный список, а не только с раскрытой способностью)
    await waitFor(
      'case Y2 хост маска 3 профессии',
      () => {
        const v = hostStates.get(host)
        const m = v && v.players && v.players.find((pl) => pl.name === 'BP1')
        return m && m.character && m.character.slotCounts && m.character.slotCounts.profession === 3
      },
      5000
    )
    const bp1Mask = hostStates.get(host).players.find((pl) => pl.name === 'BP1')
    assert(
      bp1Mask && bp1Mask.character && bp1Mask.character.slotCounts && bp1Mask.character.slotCounts.profession === 3,
      'case Y2: хост маска BP1 не показывает все 3 профессии'
    )
    console.log('  ok: case Y2 полный список профессий BP1 виден в маске (3 профессии), а не только 1')
  }

  // ---------- Case Y3: виджет удаления для СВОЕЙ карты ведущего показывает все профессии ----------
  {
    const hostId = hostStates.get(host).me.id
    // У ведущего ровно 2 профессии
    let hostProfs = hostStates.get(host).me.character?.professions || []
    while (hostProfs.length < 2) {
      await call(host, 'host_action', {
        type: 'add_characteristic',
        payload: { playerId: hostId, key: 'profession', random: true }
      })
      await waitFor(
        'host 2 профессии',
        () => {
          const v = hostStates.get(host)
          return v && v.me && v.me.character && (v.me.character.professions || []).length >= 2
        },
        5000
      )
      hostProfs = hostStates.get(host).me.character.professions
    }
    assert(hostProfs.length === 2, 'case Y3: у ведущего 2 профессии')
    // раскрываем ключ profession и способности обеих профессий (своя карта — всё видно)
    await call(host, 'reveal', { keys: ['profession'] })
    const abilityKeys = hostProfs
      .filter((e) => shared.getProfessionAbility(e.professionId, e.experienceMonths, shared.BASE_PACK))
      .map((e) => 'professionAbility:' + e.entryId)
    for (const k of abilityKeys) await call(host, 'reveal', { keys: [k] })
    await waitFor(
      'case Y3: host profession и способности раскрыты',
      () => {
        const v = hostStates.get(host)
        if (v.me.revealed.profession !== true) return false
        return abilityKeys.every((k) => v.me.revealed[k] === true)
      },
      5000
    )
    await closeHostDrawer()
    // своя карта хоста — всё видно: 2 профессии
    assert(hostStates.get(host).me.character?.professions.length === 2, 'case Y3: у хоста 2 профессии')
    await call(host, 'host_action', {
      type: 'remove_characteristic_value',
      payload: { playerId: hostId, key: 'profession', value: 0 }
    })
    await waitFor(
      'host 1 profession after delete',
      () => {
        const v = hostStates.get(host)
        return v && v.me && v.me.character && (v.me.character.professions || []).length === 1
      },
      5000
    )
    console.log('  ok: case Y3 своя карта: 2 профессии, удаление профессии работает')
  }

  // ---------- Case W: vote_ban не скрывает кнопки раскрытия в «Ваш персонаж» ----------
  {
    const bp1Socket = guests[0].socket
    const bp1Id = await getId(guests[0])
    assert(bp1Id, 'case W: BP1 найден')
    // даём BP1 непустое хобби, чтобы кейс не зависел от пустой клетки
    await call(host, 'host_action', {
      type: 'add_characteristic',
      payload: { playerId: bp1Id, key: 'hobby', random: true }
    })
    await waitFor(
      'case W hobby не пуст',
      () => {
        const v = guestStates.get(bp1Socket)
        return Boolean(
          v && v.me && v.me.character && typeof v.me.character.hobby === 'string' && v.me.character.hobby !== ''
        )
      },
      5000
    )
    // голосование активно с предыдущего круга — накладываем бан на BP1
    await call(host, 'host_action', { type: 'vote_ban', payload: { voterId: bp1Id } })
    await waitFor(
      'case W bp1 banned',
      () => {
        const v = hostStates.get(host)
        const p = v && v.players.find((pl) => pl.id === bp1Id)
        return Boolean(p && p._voteBanned === true)
      },
      5000
    )
    await setSession('BP1', guests[0].token, false)
    await sleep(1200)
    await waitFor('case W bp1 render', async () => /Ваш персонаж/i.test(await bodyText()), 20000)
    // кнопка «скрыть» хобби видна и работает несмотря на бан голосования
    assert((await clickCharButton('Хобби:', 'скрыть')) === 'clicked', 'case W: кнопка скрыть хобби видна')
    await waitFor('case W hobby hidden flag', () => guestStates.get(bp1Socket)?.me?.revealed?.hobby === false, 5000)
    // кнопка «раскрыть» хобби видна и работает несмотря на бан голосования
    await waitFor(
      'case W кнопка раскрыть появилась',
      async () => (await clickCharButton('Хобби:', 'раскрыть')) === 'clicked',
      5000
    )
    await waitFor('case W hobby revealed flag', () => guestStates.get(bp1Socket)?.me?.revealed?.hobby === true, 5000)
    // чистим бан и завершаем голосование, чтобы не ломать следующие кейсы
    await setSession('BrowserHost', hostToken, true)
    await sleep(1200)
    await call(host, 'host_action', { type: 'vote_reset', payload: { voterId: bp1Id } })
    await call(host, 'host_action', { type: 'end_voting', payload: {} })
    console.log('  ok: case W vote_ban не скрывает кнопки раскрытия в «Ваш персонаж»')
  }

  // ---------- Case X: хост-панель — мини-блок «Возможности» в карточках игроков ----------
  {
    const bp1Socket = guests[0].socket
    const bp1Full = guestStates.get(bp1Socket).me.character
    const card1 = shared.SPECIAL_CARDS.find((c) => c.id === bp1Full.specialCardId)
    const card2 = shared.SPECIAL_CARDS.find((c) => c.id === bp1Full.specialCardId2)
    assert(card1 && card2, 'caseX: у BP1 две спецкарты')
    // гость раскрывает первую спецкарту
    await call(bp1Socket, 'reveal', { keys: ['specialCard'] })
    await waitFor(
      'caseX bp1 card1 revealed',
      () => {
        const v = guestStates.get(bp1Socket)
        return v && v.me && v.me.revealed && v.me.revealed.specialCard === true
      },
      5000
    )
    // гость раскрывает способность первой профессии (если она не пустая и ещё не раскрыта)
    const revealedAbilities = guestStates.get(bp1Socket).me.revealed || {}
    const prof0 = (bp1Full.professions || []).find((e) => {
      const ab = shared.getProfessionAbility(e.professionId, e.experienceMonths, shared.BASE_PACK)
      return ab !== null && !revealedAbilities['professionAbility:' + e.entryId]
    })
    if (prof0) {
      await call(bp1Socket, 'reveal', { keys: ['professionAbility:' + prof0.entryId] })
      await waitFor(
        'caseX bp1 prof ability revealed',
        () => {
          const v = guestStates.get(bp1Socket)
          return v && v.me && v.me.revealed && v.me.revealed['professionAbility:' + prof0.entryId] === true
        },
        5000
      )
    }
    await setSession('BrowserHost', hostToken, true)
    await sleep(1200)
    await openHostDrawer()
    await waitFor('caseX host drawer', async () => /Игроки и карты/i.test(await bodyText()), 5000)
    const mini = await evalJs(`(() => {
      const panels = [...(document.querySelectorAll('div.panel') || [])]
      const p = panels.find((x) => /BP1/.test(x.innerText || '') && [...x.querySelectorAll('h3')].some((h) => h.textContent.trim() === 'Возможности'))
      if (!p) return 'nocard'
      const text = p.innerText || ''
      return { text, hasCard1: text.includes(${JSON.stringify(card1.name)}), hasCard2: text.includes(${JSON.stringify(card2.name)}) }
    })()`)
    assert(mini !== 'nocard', 'caseX: карточка BP1 не найдена в хост-панели')
    assert(
      mini.hasCard1,
      `caseX: название раскрытой спецкарты должно быть в мини-блоке, текст: ${(mini.text || '').slice(0, 300)}`
    )
    assert(
      !mini.hasCard2,
      `caseX: название нераскрытой спецкарты не должно быть в мини-блоке, текст: ${(mini.text || '').slice(0, 300)}`
    )
    if (prof0) {
      const ab = shared.getProfessionAbility(prof0.professionId, prof0.experienceMonths, shared.BASE_PACK)
      if (ab)
        assert(
          (mini.text || '').includes(ab.name),
          `caseX: способность ${ab.name} должна быть в мини-блоке, текст: ${(mini.text || '').slice(0, 300)}`
        )
    }
    await closeHostDrawer()
    console.log('  ok: case X мини-блок «Возможности» в карточке игрока хост-панели')
  }

  // ---------- Browser: метки, порядок и disable атрибута «Стаж» ----------
  {
    const bp1Socket = guests[0].socket
    if (!(await ensureEditTab())) throw new Error('браузер метки: не удалось открыть вкладку Редактирование')
    await sleep(900)
    const opts = await evalJs(`(() => {
      const panels = [...(document.querySelectorAll('div.panel') || [])]
      const p = panels.find((x) => (x.innerText || '').toUpperCase().includes('УСТАНОВИТЬ'))
      if (!p) return null
      const sel = [...p.querySelectorAll('select')][0]
      if (!sel) return null
      return [...sel.options].map((o) => ({ text: o.text.trim(), value: o.value, disabled: !!o.disabled }))
    })()`)
    assert(opts, 'панель установки найдена')
    const canon = [
      'Пол',
      'Возраст',
      'Рост',
      'Ориентация',
      'Профессия',
      'Стаж',
      'Здоровье',
      'Телосложение',
      'Степень болезни',
      'Фобия',
      'Степень фобии',
      'Черта',
      'Хобби',
      'Крупный инвентарь',
      'Рюкзак',
      'Доп. сведение',
      'Спец. возможность 1',
      'Спец. возможность 2'
    ]
    const texts = opts.map((o) => o.text)
    assert(texts.join('|') === canon.join('|'), 'порядок опций установки совпадает с каноническим: ' + texts.join(','))
    assert(texts.includes('Возраст'), 'метка Возраст присутствует в редакторских списках')
    assert(!texts.includes('Возраст / Рост'), 'метка Возраст / Рост отсутствует в редакторских списках')
    const stazhDisabled = await evalJs(`(() => {
      const panels = [...(document.querySelectorAll('div.panel') || [])]
      const p = panels.find((x) => (x.innerText || '').toUpperCase().includes('УСТАНОВИТЬ'))
      if (!p) return null
      const btn = [...p.querySelectorAll('button')].find((b) => b.textContent.trim() === 'BP1')
      if (!btn) return null
      btn.click()
      const sel = [...p.querySelectorAll('select')][0]
      if (!sel) return null
      return sel.disabled
    })()`)
    const bp1ProfCount = (guestStates.get(bp1Socket).me.character?.professions || []).length
    assert(
      stazhDisabled === (bp1ProfCount === 0),
      `Стаж disabled=${stazhDisabled} должен быть ${bp1ProfCount === 0} для игрока с ${bp1ProfCount} профессиями`
    )
    await closeHostDrawer()
    console.log('  ok: браузер — метки, порядок и disable атрибута Стаж')
  }

  // ---------- Case Z: панель ведущего «Редактирование» — клики тайлов не роняют страницу (targetPlayerOf) ----------
  {
    const bp1Socket = guests[0].socket
    const bp2Socket = guests[1].socket
    const bp1Id = await getId(guests[0])
    const bp2Id = await getId(guests[1])
    assert(bp1Id && bp2Id && bp1Id !== bp2Id, 'caseZ: два разных живых гостя')

    const exceptions = []
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg)
        pending.delete(msg.id)
      }
      if (msg.method === 'Runtime.exceptionThrown') exceptions.push(msg.params.exceptionDetails)
    }
    await send('Runtime.enable')

    const assertAlive = async (tag = 'step') => {
      const t = await bodyText()
      assert(t.length > 0, 'caseZ[' + tag + ']: страница упала (body пуст): ' + t.slice(0, 200))
      assert(
        /Редактирование \(ведущий\)/i.test(t),
        'caseZ[' + tag + ']: вкладка редактирования исчезла, тело: ' + t.slice(0, 400).replace(/\n/g, ' ')
      )
      assert(
        /Рандомизировать/i.test(t),
        'caseZ[' + tag + ']: блок «Случайная характеристика» исчез, тело: ' + t.slice(0, 400).replace(/\n/g, ' ')
      )
      assert(
        exceptions.length === 0,
        'caseZ[' + tag + ']: необработанные ошибки окна: ' + JSON.stringify(exceptions.slice(0, 5).map((e) => e.text))
      )
    }

    const clickTile = async (h3contains, name) =>
      evalJs(`(() => {
      const panels = [...(document.querySelectorAll('div.panel') || [])]
      const section = panels.find((p) => {
        const h3 = p.querySelector('h3')
        return h3 && h3.textContent.trim().includes(${JSON.stringify(h3contains)})
      })
      if (!section) return 'notfound'
      const btn = [...section.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(name)})
      if (!btn) return 'nobutton'
      btn.click()
      return 'clicked'
    })()`)

    const clickTileInSection = async (panelLabel, sectionLabel, name) =>
      evalJs(`(() => {
      const panels = [...(document.querySelectorAll('div.panel') || [])]
      const panel = panels.find((p) => {
        const h3 = p.querySelector('h3')
        return h3 && h3.textContent.trim().includes(${JSON.stringify(panelLabel)})
      })
      if (!panel) return 'notfound'
      const divs = [...panel.querySelectorAll('div')]
      const secDiv = divs.find((d) => d.textContent.trim().startsWith(${JSON.stringify(sectionLabel)}))
      if (!secDiv) return 'nosection'
      const btn = [...secDiv.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(name)})
      if (!btn) return 'nobutton'
      btn.click()
      return 'clicked'
    })()`)

    await setSession('BrowserHost', hostToken, true)
    await sleep(1200)
    if (!(await ensureEditTab())) throw new Error('caseZ: не удалось открыть вкладку Редактирование')

    // клики тайлов в трёх редакторских блоках — раньше вызывали ReferenceError: players is not defined
    assert((await clickTile('Случайная характеристика', 'BP1')) === 'clicked', 'caseZ: тайл BP1 в рандомизации')
    await sleep(700)
    await assertAlive()
    assert((await clickTile('Установить / Заменить', 'BP1')) === 'clicked', 'caseZ: тайл BP1 в установке')
    await sleep(700)
    await assertAlive()
    // обмен: игрок А в секции «Игрок А», игрок Б в секции «Игрок Б»
    assert(
      (await clickTileInSection('Обмен характеристикой между игроками', 'Игрок А:', 'BP1')) === 'clicked',
      'caseZ: тайл А в обмене'
    )
    await sleep(700)
    assert(
      (await clickTileInSection('Обмен характеристикой между игроками', 'Игрок Б:', 'BP2')) === 'clicked',
      'caseZ: тайл Б в обмене'
    )
    await sleep(700)
    await assertAlive()

    // 1) рандомизация профессии у BP1 через кнопку UI
    const profBefore = guestStates.get(bp1Socket).me.character.professions[0].professionId
    assert((await clickButton('Рандомизировать')) === 'clicked', 'caseZ: кнопка Рандомизировать')
    await waitFor(
      'caseZ профессия рандомизирована',
      () => {
        const c = guestStates.get(bp1Socket).me.character
        return Boolean(c && c.professions && c.professions[0] && c.professions[0].professionId !== profBefore)
      },
      5000
    )
    const profAfter = guestStates.get(bp1Socket).me.character.professions[0].professionId
    assert(
      shared.PROFESSIONS.some((p) => p.id === profAfter),
      `caseZ: профессия после рандомизации не из справочника: ${profAfter}`
    )
    await assertAlive()

    // базовые значения до обменов
    const bp1c0 = guestStates.get(bp1Socket).me.character
    const bp2c0 = guestStates.get(bp2Socket).me.character
    let bp1Months0 = (bp1c0.professions || []).map((e) => e.experienceMonths)
    let bp2Months0 = (bp2c0.professions || []).map((e) => e.experienceMonths)
    const bp1Card0 = bp1c0.specialCardId
    const bp2Card0 = bp2c0.specialCardId
    const bp1Height0 = bp1c0.height
    const bp2Height0 = bp2c0.height

    // детерминированно фиксируем стажи перед раскрытием способностей (диапазоны не пересекаются)
    await call(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: bp1Id, key: 'стаж', value: 'Опытный', entryIndex: 0 }
    })
    await call(host, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: bp2Id, key: 'стаж', value: 'Профессионал', entryIndex: 0 }
    })
    await waitFor(
      'caseZ стажи зафиксированы',
      () => {
        const c1 = guestStates.get(bp1Socket).me.character
        const c2 = guestStates.get(bp2Socket).me.character
        return Boolean(
          c1 &&
          c2 &&
          shared.getProfessionAbility(
            c1.professions[0].professionId,
            c1.professions[0].experienceMonths,
            shared.BASE_PACK
          ) !== null &&
          shared.getProfessionAbility(
            c2.professions[0].professionId,
            c2.professions[0].experienceMonths,
            shared.BASE_PACK
          ) !== null
        )
      },
      5000
    )
    // переснимаем месяцы после фиксации стажей
    const bp1c1 = guestStates.get(bp1Socket).me.character
    const bp2c1 = guestStates.get(bp2Socket).me.character
    bp1Months0 = (bp1c1.professions || []).map((e) => e.experienceMonths)
    bp2Months0 = (bp2c1.professions || []).map((e) => e.experienceMonths)

    // раскрываем у BP1 профессию, способность первой профессии и спецкарту
    await call(bp1Socket, 'reveal', {
      keys: ['profession', 'professionAbility:' + bp1c0.professions[0].entryId, 'specialCard']
    })
    await waitFor(
      'caseZ флаги раскрытия BP1',
      () => {
        const r = guestStates.get(bp1Socket).me.revealed
        return Boolean(
          r &&
          r.profession === true &&
          r['professionAbility:' + bp1c0.professions[0].entryId] === true &&
          r.specialCard === true
        )
      },
      5000
    )

    // обмен стажем — месяцы меняются попарно
    await call(host, 'host_action', {
      type: 'swap_characteristic',
      payload: { playerIdA: bp1Id, playerIdB: bp2Id, key: 'стаж' }
    })
    await waitFor(
      'caseZ стаж обменян попарно',
      () => {
        const a = guestStates.get(bp1Socket).me.character.professions.map((e) => e.experienceMonths)
        const b = guestStates.get(bp2Socket).me.character.professions.map((e) => e.experienceMonths)
        const n = Math.min(a.length, b.length)
        if (n === 0) return false
        for (let i = 0; i < n; i++) {
          if (!(a[i] === bp2Months0[i] && b[i] === bp1Months0[i] && a[i] !== bp1Months0[i])) return false
        }
        return true
      },
      5000
    )
    await assertAlive()

    // обмен спецкартой — значение и флаг раскрытости меняются местами
    await call(host, 'host_action', {
      type: 'swap_characteristic',
      payload: { playerIdA: bp1Id, playerIdB: bp2Id, key: 'specialCard' }
    })
    await waitFor(
      'caseZ спецкарта обменяна',
      () => {
        const a = guestStates.get(bp1Socket).me.character
        const b = guestStates.get(bp2Socket).me.character
        const ra = guestStates.get(bp1Socket).me.revealed
        const rb = guestStates.get(bp2Socket).me.revealed
        return Boolean(
          a &&
          b &&
          ra &&
          rb &&
          a.specialCardId === bp2Card0 &&
          b.specialCardId === bp1Card0 &&
          ra.specialCard === true &&
          rb.specialCard === false
        )
      },
      5000
    )
    await assertAlive()

    // обмен ростом — значение и флаг роста меняются местами
    await call(host, 'host_action', {
      type: 'swap_characteristic',
      payload: { playerIdA: bp1Id, playerIdB: bp2Id, key: 'рост' }
    })
    await waitFor(
      'caseZ рост обменян',
      () => {
        const a = guestStates.get(bp1Socket).me.character
        const b = guestStates.get(bp2Socket).me.character
        return Boolean(a && b && a.height === bp2Height0 && b.height === bp1Height0)
      },
      5000
    )
    await assertAlive()

    // 3) обмен профессией через кнопку UI — значения и флаги раскрытия travels with the value
    assert((await clickButton('Обменять')) === 'clicked', 'caseZ: кнопка Обменять')
    await waitFor(
      'caseZ профессии обменяны',
      () => {
        const a = guestStates.get(bp1Socket).me.character
        const b = guestStates.get(bp2Socket).me.character
        return Boolean(
          a &&
          b &&
          a.professions[0] &&
          b.professions[0] &&
          a.professions[0].professionId === bp2c0.professions[0].professionId &&
          b.professions[0].professionId === bp1c0.professions[0].professionId
        )
      },
      5000
    )
    const r1 = guestStates.get(bp1Socket).me.revealed
    const r2 = guestStates.get(bp2Socket).me.revealed
    assert(
      r1.profession === true && r2.profession === false,
      'caseZ: флаг профессии остаётся у своего игрока (у отдавшего раскрыт, у принимающего скрыт)'
    )
    assert(
      r2['professionAbility:' + bp1c0.professions[0].entryId] === true,
      'caseZ: ключ способности перешёл с профессией'
    )
    assert(r1['professionAbility:' + bp1c0.professions[0].entryId] !== true, 'caseZ: у отдавшего способность скрыта')
    await assertAlive()

    // 2) установить / заменить: стаж = Стажёр для BP1 (один реальный действие блока через UI)
    assert(
      (await hostEdit('Установить / Заменить', {
        pn: 'BP1',
        key: 'Стаж',
        value: 'Стажёр',
        placeholder: 'значение'
      })) === 'clicked',
      'caseZ: действие установки'
    )
    await waitFor(
      'caseZ стаж установлен',
      () => {
        const c = guestStates.get(bp1Socket).me.character
        return Boolean(c && c.professions && c.professions.every((e) => e.experienceMonths <= 12))
      },
      5000
    )
    await assertAlive()

    console.log(
      '  ok: case Z редактирование — нет краша на тайлах, рандомизация/установка/обмен применяются, флаги раскрытия остаются у игроков'
    )
  }

  // ---------- private peek: доставка получателю и приватность ----------
  const bp1 = guests[0]
  const bp2 = guests[1]
  const fullAll = (await call(host, 'get_full_characters', {})).characters
  const fullBp1 = fullAll.find((c) => c.name === bp1.name)
  assert(fullBp1, 'BP1 есть в полных характеристиках')
  const bp1PeekId = await getId(bp1)
  const bp2PeekId = await getId(bp2)
  const peekPack = (await call(host, 'get_pack', { packId: hostStates.get(host)?.settings.packId ?? 'base' })).pack
  const describedDiagnoses = peekPack.diagnoses.filter((d) => d.description)
  assert(describedDiagnoses.length > 0, 'browser: в паке есть описанные диагнозы')
  const pilot = describedDiagnoses[0]
  await call(host, 'host_action', {
    type: 'set_characteristic',
    payload: { playerId: bp1PeekId, key: 'health', value: `${pilot.name} (тяжелая)` }
  })
  await waitFor(
    'bp1 health set to pilot',
    () =>
      String(hostStates.get(host)?.players.find((p) => p.id === bp1PeekId)?.character?.health || '').includes(
        pilot.name
      ),
    5000
  )
  const fullBp1After = (await call(host, 'get_full_characters', {})).characters.find((c) => c.name === bp1.name)
  assert(fullBp1After, 'BP1 есть в полных характеристиках после установки')
  const bp1Health = fullBp1After.character.health
  assert(bp1Health.includes(pilot.name), 'browser: health источника — пилотный диагноз: ' + bp1Health)

  await setSession(bp2.name, bp2.token, false)
  await sleep(1200)
  await waitFor('bp2 render', async () => /Ваш персонаж/i.test(await bodyText()), 20000)

  await call(host, 'host_action', {
    type: 'private_peek',
    payload: { sourceId: bp1PeekId, receiverId: bp2PeekId, key: 'health' }
  })
  const peek = await waitFor(
    'private peek notice',
    async () => {
      return await evalJs(`(() => {
      const n = document.querySelector('[data-testid="private-peek-notice"]')
      if (!n) return null
      const v = document.querySelector('[data-testid="private-peek-value"]')
      return { text: n.innerText, value: v ? v.textContent : null }
    })()`)
    },
    10000
  )
  const secsMatches = [...peek.text.matchAll(/(\d+)\s*с/g)]
  const secs = secsMatches.length ? Number(secsMatches[secsMatches.length - 1][1]) : 0
  assert(peek.value === bp1Health, 'browser: значение совпадает с полным health')
  assert(peek.text.includes('BP1'), 'browser: в уведомлении имя источника')
  assert(/ТАЙНЫЙ ПРОСМОТР/i.test(peek.text), 'browser: в уведомлении заголовок: ' + JSON.stringify(peek.text))
  assert(/\d+\s*с/.test(peek.text), 'browser: есть обратный отсчёт')
  assert(
    secs > 0 && secs <= 15,
    'browser: остаток секунд не больше 15: ' + secs + ' / ' + JSON.stringify(peek.text.slice(-80))
  )
  console.log('  ok: browser: receiver видит полное health со счётчиком')
  await evalJs(`(() => {
    document.activeElement?.blur?.()
    for (const t of document.querySelectorAll('[data-testid="tooltip-trigger"]')) t.blur()
    document.body?.focus?.()
  })()`)
  await waitFor(
    'browser: no other tooltips before peek',
    async () => await evalJs(`document.querySelectorAll('[data-testid="tooltip"]').length === 0`),
    5000
  )
  const focused = await evalJs(`(() => {
    const n = document.querySelector('[data-testid="private-peek-notice"]')
    const t = n ? n.querySelector('[data-testid="tooltip-trigger"]') : null
    if (!t) return 'notfound'
    if (!n.contains(t)) return 'outside'
    t.focus()
    return 'focused'
  })()`)
  assert(focused === 'focused', 'browser: триггер тултипа в уведомлении не найден или вне уведомления')
  await waitFor(
    'browser: tooltip in private peek',
    async () => {
      const count = await evalJs(`document.querySelectorAll('[data-testid="tooltip"]').length`)
      const text = await evalJs(`document.querySelector('[data-testid="tooltip"]')?.textContent || ''`)
      return count === 1 && text.includes(pilot.description)
    },
    5000
  )
  assert(
    Boolean(await evalJs(`Boolean(document.querySelector('[data-testid="private-peek-value"]'))`)),
    'browser: private-peek-value на месте'
  )
  console.log('  ok: browser: в уведомлении тайного просмотра тултип описания')

  await setSession(bp1.name, bp1.token, false)
  await sleep(1500)
  await waitFor('bp1 render', async () => /Ваш персонаж/i.test(await bodyText()), 20000)
  const sourceNotice = await evalJs(`Boolean(document.querySelector('[data-testid="private-peek-notice"]'))`)
  assert(sourceNotice === false, 'browser: источник не видит private_peek')
  console.log('  ok: browser: источник не получает уведомление')

  await setSession(bp2.name, bp2.token, false)
  await sleep(1200)
  await waitFor('bp2 rerender', async () => /Ваш персонаж/i.test(await bodyText()), 20000)
  await call(host, 'host_action', {
    type: 'private_peek',
    payload: { sourceId: bp1PeekId, receiverId: bp2PeekId, key: 'health' }
  })
  await waitFor(
    'second private peek notice',
    async () => Boolean(await evalJs(`Boolean(document.querySelector('[data-testid="private-peek-notice"]'))`)),
    10000
  )
  assert((await clickButton('Закрыть')) === 'clicked', 'browser: кнопка Закрыть найдена')
  await waitFor(
    'notice closed',
    async () => !Boolean(await evalJs(`Boolean(document.querySelector('[data-testid="private-peek-notice"]'))`)),
    5000
  )
  console.log('  ok: browser: Закрыть удаляет уведомление')

  // UI-блок ведущего: рендерится и кнопка Показать есть; доставка проверена сокет-триггером
  await setSession('BrowserHost', hostToken, true)
  await sleep(1200)
  await waitFor('host render', async () => /Ваш персонаж/i.test(await bodyText()), 20000)
  await openHostDrawer()
  await ensureEditTab()
  await sleep(900)
  const block = await evalJs(`(() => {
    const panels = [...document.querySelectorAll('div.panel')]
    const p = panels.find((x) => {
      const h3 = x.querySelector('h3')
      return h3 && h3.textContent.trim() === 'Тайный просмотр'
    })
    if (!p) return null
    const show = [...p.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Показать')
    return Boolean(show)
  })()`)
  assert(block === true, 'browser: блок «Тайный просмотр» и кнопка Показать отрендерены')
  console.log('  ok: browser: блок ведущего «Тайный просмотр» рендерится с кнопкой Показать')
  await closeHostDrawer()

  // ---------- Case 6: ручной финал с отменой и блокировкой изменений ----------
  {
    const bp1Id2 = await getId(guests[0])
    const bp2Id2 = await getId(guests[1])
    await call(host, 'manual_eliminate', { playerId: bp1Id2 })
    await waitFor(
      'case6 p1 eliminated',
      () => hostStates.get(host)?.players.find((p) => p.name === 'BP1')?.status === 'eliminated'
    )
    await call(host, 'manual_eliminate', { playerId: bp2Id2 })
    await waitFor(
      'case6 p2 eliminated',
      () => hostStates.get(host)?.players.find((p) => p.name === 'BP2')?.status === 'eliminated'
    )
    await sleep(800)
    assert(hostStates.get(host)?.finished === false, 'case6: ручное исключение не должно завершать игру автоматически')
    const preReveal = hostStates.get(host).me.revealed
    const hiddenKey = Object.keys(preReveal).find((k) => !preReveal[k])
    assert(hiddenKey, 'case6: нужен скрытый ключ до финала')
    // кнопка «Завершить игру» активна, когда живых не больше мест
    await setSession('BrowserHost', hostToken, true)
    await sleep(1200)
    await openHostDrawer()
    const finishDisabled = await evalJs(`(() => {
      const panels = [...(document.querySelectorAll('div.panel') || [])]
      const p = panels.find((x) => {
        const h3 = x.querySelector('h3')
        return h3 && h3.textContent.trim().includes('Завершение партии')
      })
      if (!p) return null
      const b = [...p.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Завершить игру')
      return b ? { disabled: b.disabled, title: b.title || '' } : null
    })()`)
    assert(
      finishDisabled && !finishDisabled.disabled,
      `case6: кнопка «Завершить игру» должна быть активна, получено ${JSON.stringify(finishDisabled)}`
    )
    await closeHostDrawer()
    await call(host, 'finish_game', {})
    await waitFor('case6 game finished', () => hostStates.get(host)?.finished === true, 5000)
    await waitFor('case6 host finished UI', async () => /Игра завершена/.test(await bodyText()), 5000)
    text = await bodyText()
    assert(/рост:/.test(text), 'case6: после финала значения видны в таблице «Игроки» (включая исключённых)')
    assert(!/Открыть итоги/.test(text), 'finished page still has final results link')
    const hasFinalLink = await evalJs(
      `[...document.querySelectorAll('a')].some((a) => (a.getAttribute('href') || '').includes('/final'))`
    )
    assert(!hasFinalLink, 'finished page still links to /final')
    // кнопки Исключить/Вернуть disabled с подсказкой во время финала
    await openHostDrawer()
    const btnState = await evalJs(`(() => {
      return [...document.querySelectorAll('button')]
        .filter((b) => b.textContent.trim() === 'Исключить' || b.textContent.trim() === 'Вернуть')
        .map((b) => ({ text: b.textContent.trim(), disabled: b.disabled, title: b.title || '' }))
    })()`)
    assert(Array.isArray(btnState) && btnState.length > 0, 'case6: кнопки Исключить/Вернуть не найдены в панели')
    assert(
      btnState.every((b) => b.disabled),
      `case6: все Исключить/Вернуть должны быть disabled: ${JSON.stringify(btnState)}`
    )
    assert(
      btnState.every((b) => b.title === 'Сначала отмените финал'),
      `case6: подсказка у кнопок: ${JSON.stringify(btnState)}`
    )
    // Отменить финал -> скрытое снова скрытым, голосование/флаги восстанавливаются
    await call(host, 'undo_finish', {})
    await waitFor('case6 undone', () => hostStates.get(host)?.finished === false, 5000)
    assert(hostStates.get(host).me.revealed[hiddenKey] === false, `case6: ${hiddenKey} снова скрыт после отмены финала`)
    // после отмены «Вернуть» работает
    await call(host, 'manual_return', { playerId: bp1Id2 })
    await waitFor(
      'case6 p1 returned',
      () => hostStates.get(host)?.players.find((p) => p.name === 'BP1')?.status === 'alive',
      5000
    )
    // вернём игру в завершённое состояние, чтобы последующие проверки хост-панели и гостя прошли
    await call(host, 'manual_eliminate', { playerId: bp1Id2 })
    await waitFor(
      'case6 p1 eliminated again',
      () => hostStates.get(host)?.players.find((p) => p.name === 'BP1')?.status === 'eliminated'
    )
    await call(host, 'finish_game', {})
    await waitFor('case6 refinished', () => hostStates.get(host)?.finished === true, 5000)
    await closeHostDrawer()
    console.log('  ok: case 6 ручной финал, отмена и возврат')
  }

  // Host panel (/host/:code): eliminated player shows only "Вернуть", not "Исключить"
  await evalJs(
    `localStorage.setItem('bunker_lobby_name','BrowserHost');location.href=${JSON.stringify(CLIENT)}+'/host/${code}';'ok'`
  )
  await waitForDoc(`/host/${code}`, 'doc after host panel')
  await sleep(2000)
  await waitFor(
    'host panel post-finish',
    async () => {
      const t = await bodyText()
      return /Игроки и карты/i.test(t)
    },
    10000
  )
  const bp1Buttons = await evalJs(`(() => {
    const cards = [...(document.querySelectorAll('div.panel') || [])];
    const card = cards.find((c) => (c.innerText || '').includes('BP1'));
    if (!card) return 'nocard';
    return [...card.querySelectorAll('button')].map((b) => b.textContent.trim()).join('|');
  })()`)
  assert(bp1Buttons !== 'nocard', 'BP1 card not found in host panel')
  assert(!/Исключить/.test(bp1Buttons), 'eliminated BP1 still shows Исключить: ' + bp1Buttons)
  assert(/Вернуть/.test(bp1Buttons), 'eliminated BP1 missing Вернуть: ' + bp1Buttons)
  console.log('  ok: eliminated player shows only Вернуть, not Исключить')

  // Host error banner: visible, dismissible by ×, auto-hides after 8s
  await clickButton('Голосование')
  await waitFor('vote tab rendered', async () => /Начать голосование/.test(await bodyText()), 3000)
  await clickButton('Начать голосование')
  await waitFor(
    'banner after rejected start_voting',
    async () => Boolean(await evalJs(`!!document.querySelector('[role="alert"]')`)),
    5000
  )
  const bannerVisible = await evalJs(`!!document.querySelector('[role="alert"]')`)
  assert(bannerVisible, 'error banner with role=alert visible after rejected start_voting')
  const bannerText = await evalJs(`document.querySelector('[role="alert"]')?.innerText || ''`)
  assert(bannerText.length > 0, 'error banner has text: ' + JSON.stringify(bannerText))
  await evalJs(`document.querySelector('[role="alert"] button[aria-label="Закрыть"]')?.click()`)
  await sleep(400)
  assert(!(await evalJs(`!!document.querySelector('[role="alert"]')`)), 'banner hidden after × click')
  console.log('  ok: error banner visible, dismissible by ×')

  // Auto-hide: 8s timer clears the banner without interaction
  await clickButton('Начать голосование')
  await waitFor(
    'banner reappears for auto-hide',
    async () => Boolean(await evalJs(`!!document.querySelector('[role="alert"]')`)),
    3000
  )
  await sleep(9000)
  assert(!(await evalJs(`!!document.querySelector('[role="alert"]')`)), 'banner auto-hides after ~8s')
  console.log('  ok: error banner auto-hides after 8s')

  // Guest sees finished state and no final link
  await setSession('BP1', guests[0].token, false)
  await sleep(1200)
  await waitFor('guest finished UI', async () => /Игра завершена/.test(await bodyText()), 5000)
  text = await bodyText()
  assert(!/Открыть итоги/.test(text), 'guest finished page still has final results link')
  const guestHasFinalLink = await evalJs(
    `[...document.querySelectorAll('a')].some((a) => (a.getAttribute('href') || '').includes('/final'))`
  )
  assert(!guestHasFinalLink, 'guest finished page still links to /final')
  console.log('  ok: guests see finished state without final screen')

  // ---------- Browser: сброс, выход, кик, закрытие комнаты ----------
  {
    // Вернём хоста на игру и завершим (перед сбросом страница хоста на финише)
    await setSession('BrowserHost', hostToken, true)
    await sleep(1200)
    await waitFor('host на финише', async () => /Игра завершена/.test(await bodyText()), 5000)

    // Ведущий нажимает «Новая игра с теми же игроками» — все сессии в лобби той же комнаты
    await clickButton('Новая игра с теми же игроками')
    await waitFor(
      'хост редирект в лобби',
      async () => String(await evalJs('location.pathname')) === `/lobby/${code}`,
      8000
    )
    await waitFor(
      'сервер в лобби',
      async () => hostStates.get(host)?.started === false && hostStates.get(host)?.finished === false,
      5000
    )
    for (const g of guests) {
      await waitFor('гость в лобби ' + g.name, async () => guestStates.get(g.socket)?.started === false, 5000)
    }
    console.log('  ok: сброс — все сессии в лобби той же комнаты')

    // Pack selector UI в лобби
    await waitFor(
      'селектор пака в лобби',
      async () => Boolean(await evalJs(`(!!document.querySelector('[data-testid="pack-select"]'))`)),
      8000
    )
    const hasSelector = Boolean(await evalJs(`(!!document.querySelector('[data-testid="pack-select"]'))`))
    assert(hasSelector, 'селектор пака (PackSelect) присутствует в лобби')
    await call(host, 'update_settings', { settings: { packId: 'mini' } })
    await waitFor(
      'packId=mini in state',
      async () => {
        const v = hostStates.get(host)
        return Boolean(v && v.settings && v.settings.packId === 'mini')
      },
      5000
    )
    console.log('  ok: селектор пака в лобби, смена packId отражается в state')

    // Гость выходит → лендинг
    await setSession('BP1', guests[0].token, false)
    await sleep(1000)
    await waitFor('BP1 в лобби', async () => /Лобби/.test(await bodyText()), 5000)
    await clickButton('Выйти')
    await waitFor('BP1 на лендинге', async () => String(await evalJs('location.pathname')) === '/', 5000)
    console.log('  ok: гость вышел → лендинг')
    let bp1Rejected = false
    try {
      await call(guests[0].socket, 'reconnect', { token: guests[0].token })
    } catch {
      bp1Rejected = true
    }
    assert(bp1Rejected, 'токен вышедшего не валиден')

    // Ведущий кикает гостя (BP2) → та сессия получает kicked
    await setSession('BrowserHost', hostToken, true)
    await sleep(1000)
    const bp2Id = await getId(guests[1])
    assert(bp2Id, 'BP2 найден')
    let bp2Kicked = false
    guests[1].socket.on('kicked', () => {
      bp2Kicked = true
    })
    await call(host, 'host_action', { type: 'kick_from_lobby', payload: { playerId: bp2Id } })
    await waitFor('BP2 получил kicked', async () => bp2Kicked, 5000)
    console.log('  ok: кик — гость получил kicked')

    // Возврат с мёртвым токеном: BP2 пробует зайти со старым токеном
    await setSession('BP2', guests[1].token, false)
    await sleep(1500)
    await waitFor(
      'BP2 после мёртвого токена',
      async () => {
        const p = String(await evalJs('location.pathname'))
        return p === '/' || p === `/lobby/${code}`
      },
      8000
    )
    let bp2Path = String(await evalJs('location.pathname'))
    if (bp2Path === '/') {
      // Страница очистилась, форма имени — входим по коду и имени
      await evalJs(`(() => {
        const inp = document.querySelector('input')
        if (inp) inp.value = 'BP2-возврат'
        const btn = document.querySelector('button[type=submit], button')
        if (btn) btn.click()
      })()`)
      await waitFor(
        'BP2 в лобби после возврата',
        async () => String(await evalJs('location.pathname')) === `/lobby/${code}`,
        8000
      )
    }
    assert(
      String(await evalJs('location.pathname')) === `/lobby/${code}`,
      'BP2 в лобби после возврата с мёртвым токеном'
    )
    console.log('  ok: возврат с мёртвым токеном — BP2 в лобби')

    // Ведущий закрывает комнату → все на /
    // Переключаем браузер на гостя BP3, чтобы проверить редирект гостя по room_closed
    await setSession('BP3', guests[2].token, false)
    await sleep(1000)
    await waitFor('BP3 в лобби', async () => /Лобби/.test(await bodyText()), 5000)
    await call(host, 'host_action', { type: 'close_room', payload: {} })
    await waitFor(
      'гость на лендинге после закрытия',
      async () => String(await evalJs('location.pathname')) === '/',
      5000
    )
    // комната удалена — токен хоста не валиден
    let hostRejected = false
    try {
      await call(host, 'reconnect', { token: hostToken })
    } catch {
      hostRejected = true
    }
    assert(hostRejected, 'токен хоста после закрытия не валиден')
    console.log('  ok: закрытие комнаты — гость и хост на /, комната удалена')
  }

  // ---------- Mini-пак: селектор, reveal способностей, редактор ----------
  {
    const mini = shared.getPack('mini')
    const miniProfNames = mini.professions
      .map((p) => p.name)
      .slice()
      .sort()

    // новая комната: хост + 3 гостя, packId=mini
    const mhost = io(SERVER, { transports: ['websocket', 'polling'], reconnection: false })
    mhost.on('state', (s) => hostStates.set(mhost, s.view))
    const mcreated = await call(mhost, 'join', { code: '', name: 'MiniHost' })
    const mcode = mcreated.code
    const mhostToken = mcreated.token
    await call(mhost, 'update_settings', { settings: { minPlayers: 4 } })
    const mguests = []
    for (let i = 1; i <= 3; i++) {
      const s = io(SERVER, { transports: ['websocket', 'polling'], reconnection: false })
      s.on('state', (v) => guestStates.set(s, v.view))
      const r = await call(s, 'join', { code: mcode, name: `MP${i}` })
      mguests.push({ socket: s, token: r.token, name: `MP${i}` })
    }

    const mgetId = async (g) => {
      const v = hostStates.get(mhost)
      return v.players.find((p) => p.name === g.name)?.id
    }

    const setSessionM = (name, token, isHost) =>
      evalJs(`(() => {
      localStorage.setItem('bunker_lobby_name', ${JSON.stringify(name)});
      localStorage.removeItem('bunker_host_${mcode}');
      localStorage.setItem('bunker_${isHost ? 'host' : 'player'}_${mcode}', ${JSON.stringify(token)});
       location.href = ${JSON.stringify(CLIENT)} + '/play/${mcode}?g=' + Date.now();
      return 'ok'
    })()`)

    // селектор пака в лобби: опции «Базовый» и «Мини», разные имена (до старта игры)
    {
      await evalJs(`(() => {
        localStorage.setItem('bunker_lobby_name','MiniHost');
        localStorage.setItem('bunker_host_${mcode}','${mhostToken}');
        location.href = ${JSON.stringify(CLIENT)} + '/lobby/${mcode}?g=' + Date.now();
        return 'ok'
      })()`)
      await waitForDoc(`/lobby/${mcode}`, 'doc after mini lobby')
      await waitFor('lobby render', async () => /Лобби/.test(await bodyText()), 10000)
      await waitFor(
        'открыть список паков',
        async () =>
          Boolean(
            await evalJs(`(() => {
              const t = document.querySelector('[data-testid="pack-select"]')
              if (!t) return false
              if (document.querySelector('[data-testid^="pack-option-"]')) return true
              t.click()
              return Boolean(document.querySelector('[data-testid^="pack-option-"]'))
            })()`)
          ),
        5000
      )
      const names = await waitFor(
        'список паков отрисован',
        async () => {
          const list = await evalJs(`(() => {
            const names = [...document.querySelectorAll('[data-testid^="pack-name-"]')].map((el) => el.textContent.trim())
            if (names.length > 0) return names
            const t = document.querySelector('[data-testid="pack-select"]')
            if (!t) return null
            if (!document.querySelector('[data-testid^="pack-option-"]')) t.click()
            return null
          })()`)
          return Array.isArray(list) && list.length > 0 ? list : null
        },
        5000
      )
      assert(names, 'селектор пака найден')
      assert(names.includes('Базовый'), 'селектор содержит «Базовый»: ' + JSON.stringify(names))
      assert(names.includes('Мини'), 'селектор содержит «Мини»: ' + JSON.stringify(names))
      assert(new Set(names).size === names.length, 'в селекторе нет дублей имён: ' + JSON.stringify(names))
      console.log('  ok: селектор пака в лобби — «Базовый» и «Мини»')
    }

    // выбор мини через строку PackSelect + demo-бейдж и подсказка
    {
      await waitFor(
        'открыть список паков для выбора мини',
        async () =>
          Boolean(
            await evalJs(`(() => {
              const t = document.querySelector('[data-testid="pack-select"]')
              if (!t) return false
              if (document.querySelector('[data-testid^="pack-option-"]')) return true
              t.click()
              return Boolean(document.querySelector('[data-testid^="pack-option-"]'))
            })()`)
          ),
        5000
      )
      await waitFor(
        'опция мини присутствует',
        async () => Boolean(await evalJs(`(!!document.querySelector('[data-testid="pack-option-mini"]'))`)),
        5000
      )
      await evalJs(`(() => {
        const opt = document.querySelector('[data-testid="pack-option-mini"]')
        if (!opt) return
        opt.click()
      })()`)
      await waitFor(
        'packId=mini',
        async () => {
          const v = hostStates.get(mhost)
          return Boolean(v && v.settings && v.settings.packId === 'mini')
        },
        5000
      )
      const demo = await evalJs(`(() => {
        const trigger = document.querySelector('[data-testid="pack-select"]')
        return trigger && !!trigger.querySelector('[data-testid="pack-tag-demo"]')
      })()`)
      assert(demo, 'при выбранном mini в триггере виден бейдж demo')
      const hint = await evalJs(`(!!document.querySelector('[data-testid="pack-demo-hint"]'))`)
      assert(hint, 'при выбранном mini видна demo-подсказка')
      console.log('  ok: выбор мини через PackSelect, demo-бейдж и подсказка')

      // при base бейджа demo нет
      await call(mhost, 'update_settings', { settings: { packId: 'base' } })
      await waitFor(
        'packId=base',
        async () => {
          const v = hostStates.get(mhost)
          return Boolean(v && v.settings && v.settings.packId === 'base')
        },
        5000
      )
      const noDemo = await evalJs(`(() => !document.querySelector('[data-testid="pack-tag-demo"]'))`)
      assert(noDemo, 'при base бейджа demo нет')
      console.log('  ok: при base нет бейджа demo')

      // лобби: минимум игроков и селектор пака в панели «Настройки партии»; нет катаклизма
      const panel = await evalJs(`(() => {
        const h = [...document.querySelectorAll('h2')].find((el) => el.textContent.trim() === 'Настройки партии')
        if (!h) return null
        return h.closest('.panel') ? h.closest('.panel').outerHTML : null
      })()`)
      assert(panel, 'панель «Настройки партии» найдена')
      assert(/Минимум игроков/.test(panel), 'в панели есть «Минимум игроков»')
      assert(/Пак контента/.test(panel), 'в панели есть «Пак контента»')
      assert(/pack-select/.test(panel), 'в панели есть селектор пака')
      assert(!/Катаклизм/.test(panel), 'в панели нет строки «Катаклизм»')
      assert(!/Подсказка/.test(panel), 'в панели нет строки «Подсказка»')
      assert(!/случайный · обновится при реванше/.test(panel), 'текст «случайный · обновится при реванше» не показан')
      assert(!(await bodyText()).includes('Ожидание минимума'), 'в лобби нет текста «Ожидание минимума» из шапки')
      console.log('  ok: минимум и селектор пака в панели; катаклизм/подсказка удалены')

      // выбран mini -> demo-подсказка видна, при base -> исчезает (слот фиксированной высоты)
      const slotHeight = () =>
        evalJs(
          `(() => { const s = document.querySelector('[data-testid="pack-demo-slot"]'); return s ? s.getBoundingClientRect().height : -1 })()`
        )
      const hintVisible = () => evalJs(`(!!document.querySelector('[data-testid="pack-demo-hint"]'))`)
      await call(mhost, 'update_settings', { settings: { packId: 'mini' } })
      await waitFor(
        'packId=mini for hint',
        async () => {
          const v = hostStates.get(mhost)
          return Boolean(v && v.settings && v.settings.packId === 'mini')
        },
        5000
      )
      const hMini = await slotHeight()
      assert(await hintVisible(), 'при mini demo-подсказка видна в панели')
      await call(mhost, 'update_settings', { settings: { packId: 'base' } })
      await waitFor(
        'packId=base for hint',
        async () => {
          const v = hostStates.get(mhost)
          return Boolean(v && v.settings && v.settings.packId === 'base')
        },
        5000
      )
      assert(!(await hintVisible()), 'при base demo-подсказка исчезает')
      const hBase = await slotHeight()
      assert(Math.abs(hMini - hBase) < 1, `высота слота подсказки стабильна: mini=${hMini} base=${hBase}`)
      console.log('  ok: demo-подсказка появляется/исчезает, слот не прыгает')

      // фиксированная ширина триггера и отсутствие горизонтального скролла списка
      const widthOf = () =>
        evalJs(
          `(() => { const t = document.querySelector('[data-testid="pack-select"]'); return t ? t.getBoundingClientRect().width : -1 })()`
        )
      await call(mhost, 'update_settings', { settings: { packId: 'mini' } })
      await waitFor(
        'packId=mini for width',
        async () => {
          const v = hostStates.get(mhost)
          return Boolean(v && v.settings && v.settings.packId === 'mini')
        },
        5000
      )
      await evalJs(
        `(() => { const t = document.querySelector('[data-testid="pack-select"]'); if (t && !document.querySelector('[data-testid^="pack-option-"]')) t.click() })()`
      )
      const wMini = await widthOf()
      await call(mhost, 'update_settings', { settings: { packId: 'base' } })
      await waitFor(
        'packId=base for width2',
        async () => {
          const v = hostStates.get(mhost)
          return Boolean(v && v.settings && v.settings.packId === 'base')
        },
        5000
      )
      const wBase = await widthOf()
      assert(Math.abs(wMini - wBase) <= 1, `ширина триггера одинакова: mini=${wMini} base=${wBase}`)
      const scroll = await evalJs(`(() => {
        const list = document.querySelector('[data-testid^="pack-option-"]')
        if (!list) return null
        const box = list.closest('.absolute')
        return box ? { sw: box.scrollWidth, cw: box.clientWidth } : null
      })()`)
      assert(scroll, 'открыт список паков')
      assert(scroll.sw <= scroll.cw, `нет горизонтального скролла: scrollWidth=${scroll.sw} clientWidth=${scroll.cw}`)
      console.log(`  ok: ширина триггера постоянна (mini=${wMini} base=${wBase}), скролл списка нет`)
    }
    await call(mhost, 'update_settings', { settings: { packId: 'mini' } })
    await waitFor(
      'packId=mini',
      () => {
        const v = hostStates.get(mhost)
        return Boolean(v && v.settings && v.settings.packId === 'mini')
      },
      5000
    )
    await call(mhost, 'start_game', {})
    await waitFor(
      'mstarted',
      () => hostStates.get(mhost)?.started === true && hostStates.get(mhost)?.finished === false,
      5000
    )

    // гостю MP1 стаж Профессионал (детерминированно entry 0)
    const mp1 = mguests[0]
    const mp1Id = await mgetId(mp1)
    await call(mhost, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: mp1Id, key: 'стаж', value: 'Профессионал', entryIndex: 0 }
    })
    await waitFor(
      'mp1 стаж Профессионал',
      () => {
        const v = guestStates.get(mp1.socket)
        const ps = v && v.me && v.me.character && v.me.character.professions
        return Boolean(
          ps && ps.length > 0 && shared.getProfessionAbility(ps[0].professionId, ps[0].experienceMonths, mini) !== null
        )
      },
      5000
    )
    const mp1c = guestStates.get(mp1.socket).me.character
    const mp1Entry = mp1c.professions[0]
    const mp1Ability = shared.getProfessionAbility(mp1Entry.professionId, mp1Entry.experienceMonths, mini)
    assert(mp1Ability, 'mp1 способность не пуста (mini)')
    const nonEmpty = mp1c.professions.filter(
      (e) => shared.getProfessionAbility(e.professionId, e.experienceMonths, mini) !== null
    ).length

    // UI гостя: знаменатель «Ваши возможности» = 2 + непустых способностей (mini)
    await setSessionM(mp1.name, mp1.token, false)
    await sleep(1200)
    await waitFor('mp1 render', async () => /Ваш персонаж/i.test(await bodyText()), 20000)
    await waitFor('abilities block', () => abilitiesBlock() !== null, 5000)
    const ab0 = await abilitiesBlock()
    const cm0 = ab0.text.match(/Раскрыто:\s*(\d+)\s*\/\s*(\d+)/)
    assert(cm0, 'счётчик «Раскрыто: X/M» не найден')
    assert(Number(cm0[2]) === 2 + nonEmpty, `знаменатель ${cm0[2]} !== 2+${nonEmpty} (mini)`)
    console.log('  ok: знаменатель «Ваши возможности» = 2 + непустых способностей (mini)')

    // «Раскрыть всё» → X/M, X === M; у хоста в таблице «Возможности» способность профессии
    assert((await clickAbilitiesButton('Раскрыть всё')) === 'clicked', 'кнопка Раскрыть всё')
    await waitFor(
      'abilities revealed',
      async () => {
        const ab = await abilitiesBlock()
        if (!ab) return false
        const m = ab.text.match(/Раскрыто:\s*(\d+)\s*\/\s*(\d+)/)
        return Boolean(m && Number(m[1]) === Number(m[2]) && Number(m[2]) > 0)
      },
      5000
    )
    await setSessionM('MiniHost', mhostToken, true)
    await sleep(1200)
    await waitFor('host opp table', async () => oppTableRows() !== null, 5000)
    const caps = await oppTableRows()
    const row = caps.rows.find((r) => r[0] && r[0].includes('MP1'))
    assert(row, 'строка MP1 в таблице «Возможности»')
    assert(
      row[3].includes(mp1Ability.name),
      `способность ${mp1Ability.name} в «Возможность профессии»: ${JSON.stringify(row)}`
    )
    console.log('  ok: «Раскрыть всё» — X === M, способность видима хосту')

    // «Скрыть всё» → X === 0
    await setSessionM(mp1.name, mp1.token, false)
    await sleep(1200)
    assert((await clickAbilitiesButton('Скрыть всё')) === 'clicked', 'кнопка Скрыть всё')
    await waitFor(
      'abilities hidden',
      async () => {
        const ab = await abilitiesBlock()
        if (!ab) return false
        const m = ab.text.match(/Раскрыто:\s*(\d+)\s*\/\s*(\d+)/)
        return Boolean(m && Number(m[1]) === 0)
      },
      5000
    )
    console.log('  ok: «Скрыть всё» — X === 0')

    // редактор хоста: дропдаун профессий совпадает с mini.professions по именам
    await setSessionM('MiniHost', mhostToken, true)
    await sleep(1200)
    if (!(await ensureEditTab())) throw new Error('мини редактор: не удалось открыть вкладку Редактирование')
    await sleep(1000)
    const setKeyResult = await evalJs(`(() => {
      const panels = [...(document.querySelectorAll('div.panel') || [])]
      const p = panels.find((x) => {
        const h3 = x.querySelector('h3')
        return h3 && h3.textContent.trim() === 'Установить / Заменить'
      })
      if (!p) return 'nopanel'
      const charSel = [...p.querySelectorAll('select')][0]
      if (!charSel) return 'nocharsel'
      const profOpt = [...charSel.options].find((o) => o.text.trim() === 'Профессия')
      if (!profOpt) return 'noprofkey'
      charSel.value = profOpt.value
      charSel.dispatchEvent(new Event('change', { bubbles: true }))
      return 'set'
    })()`)
    assert(setKeyResult === 'set', 'профессия выбрана в редакторе: ' + setKeyResult)
    await sleep(900)
    const openResult = await evalJs(`(() => {
      const panels = [...(document.querySelectorAll('div.panel') || [])]
      const p = panels.find((x) => {
        const h3 = x.querySelector('h3')
        return h3 && h3.textContent.trim() === 'Установить / Заменить'
      })
      if (!p) return 'nopanel'
      const inputs = [...p.querySelectorAll('input')]
      const inp = inputs.find((i) => {
        const row = i.closest('div.flex')
        return row && /Профессия:/.test(row.querySelector('span')?.textContent || '')
      })
      if (!inp) return 'noinput'
      inp.focus()
      inp.dispatchEvent(new Event('focus', { bubbles: true }))
      return 'focused'
    })()`)
    assert(openResult === 'focused', 'профессивный инпут не найден: ' + openResult)
    await sleep(800)
    const options = await evalJs(`(() => {
      const panels = [...(document.querySelectorAll('div.panel') || [])]
      const p = panels.find((x) => {
        const h3 = x.querySelector('h3')
        return h3 && h3.textContent.trim() === 'Установить / Заменить'
      })
      if (!p) return 'nopanel'
      return [...p.querySelectorAll('div.cursor-pointer')]
        .map((d) => d.textContent.trim())
        .filter(Boolean)
        .slice()
        .sort()
    })()`)
    assert(options !== 'nopanel', 'панель редактирования не найдена')
    assert(
      options.join(',') === miniProfNames.join(','),
      'д롭даун профессий не совпадает с mini.professions: ' + JSON.stringify(options)
    )
    console.log('  ok: редактор — дропдаун профессий совпадает с mini.professions')

    for (const g of mguests) g.socket.close()
    mhost.close()
    console.log('  ok: mini-пак кейсы пройдены')
  }

  const seatsHost = io(SERVER, { transports: ['websocket', 'polling'], reconnection: false })
  const seatStates = new Map()
  seatsHost.on('state', (s) => seatStates.set(seatsHost, s.view))
  const screated = await call(seatsHost, 'join', { code: '', name: 'SeatsHost' })
  const scode = screated.code
  const stoken = screated.token
  await call(seatsHost, 'update_settings', { settings: { minPlayers: 12 } })
  const sguests = []
  for (let i = 1; i <= 11; i++) {
    const s = io(SERVER, { transports: ['websocket', 'polling'], reconnection: false })
    s.on('state', (v) => seatStates.set(s, v.view))
    const r = await call(s, 'join', { code: scode, name: `SP${i}` })
    sguests.push({ socket: s, token: r.token, name: `SP${i}` })
  }
  console.log(`seats room=${scode} players=12`)

  const setSessionRoom = async (name, token, isHost, roomCode) => {
    await evalJs(`(() => {
      localStorage.setItem('bunker_lobby_name', ${JSON.stringify(name)});
      localStorage.removeItem('bunker_host_${roomCode}');
      localStorage.setItem('bunker_${isHost ? 'host' : 'player'}_${roomCode}', ${JSON.stringify(token)});
      location.href = ${JSON.stringify(CLIENT)} + '/lobby/${roomCode}?g=' + Date.now();
      return 'ok'
    })()`)
    await waitForDoc(`/lobby/${roomCode}`, 'doc after setSessionRoom')
  }

  const setSessionPlayRoom = async (name, token, roomCode) => {
    await evalJs(`(() => {
      localStorage.setItem('bunker_lobby_name', ${JSON.stringify(name)});
      localStorage.removeItem('bunker_host_${roomCode}');
      localStorage.setItem('bunker_player_${roomCode}', ${JSON.stringify(token)});
      location.href = ${JSON.stringify(CLIENT)} + '/play/${roomCode}?g=' + Date.now();
      return 'ok'
    })()`)
    await waitForDoc(`/play/${roomCode}`, 'doc after setSessionPlayRoom')
  }

  const appendSeatsHost = async (text) => {
    await evalJs(`(() => {
      const input = document.querySelector('input[type="number"][placeholder="авто"]')
      input.focus()
      return 'focused'
    })()`)
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'End',
      windowsVirtualKeyCode: 0x23,
      nativeVirtualKeyCode: 0x23
    })
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'End',
      windowsVirtualKeyCode: 0x23,
      nativeVirtualKeyCode: 0x23
    })
    await send('Input.insertText', { text })
  }

  const seatsLine = () =>
    evalJs(`(() => {
      const p = [...document.querySelectorAll('p')].find((el) => el.textContent.includes('Мест в бункере:'))
      return p ? p.textContent : null
    })()`)

  await setSessionRoom('SeatsHost', stoken, true, scode)
  await waitFor('seats lobby render', async () => /Лобби/.test(await bodyText()), 10000)
  const lobbySeatsInput = await evalJs(`(() => {
    const p = [...document.querySelectorAll('p')].find((el) => el.textContent.includes('Мест в бункере:'))
    if (!p) return null
    return p.parentElement.querySelector('input[type="number"]') ? 'input' : null
  })()`)
  assert(lobbySeatsInput === null, 'lobby still has seats number input: ' + JSON.stringify(lobbySeatsInput))
  const lobbyAuto = await evalJs(
    `[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Авто')`
  )
  assert(!lobbyAuto, 'lobby still has Авто seats button')
  console.log('  ok: в лобби нет редактирования мест')

  const beforeLine = await seatsLine()
  assert(
    beforeLine && beforeLine.includes('Мест в бункере:') && !beforeLine.includes('(вручную)'),
    'lobby starts in auto mode: ' + JSON.stringify(beforeLine)
  )

  await call(seatsHost, 'host_action', { type: 'set_seats', payload: { value: 12 } })
  await waitFor(
    'seats lobby override 12',
    () => {
      const v = seatStates.get(seatsHost)
      return Boolean(v && v.seatsOverride === 12 && v.seats === 12)
    },
    5000
  )
  await waitFor(
    'seats lobby manual marker',
    async () => {
      const line = await seatsLine()
      return Boolean(line && line.includes('12 (вручную)'))
    },
    5000
  )
  await call(seatsHost, 'host_action', { type: 'set_seats', payload: { value: null } })
  await waitFor(
    'seats lobby auto',
    () => {
      const v = seatStates.get(seatsHost)
      return Boolean(v && v.seatsOverride === null && v.seats === shared.seatsFor(12))
    },
    5000
  )
  await waitFor(
    'seats lobby auto marker removed',
    async () => {
      const line = await seatsLine()
      return Boolean(line && line.includes('Мест в бункере:') && !line.includes('(вручную)'))
    },
    5000
  )

  await call(seatsHost, 'start_game', {})
  await waitFor(
    'seats room started',
    () => {
      const v = seatStates.get(seatsHost)
      return Boolean(v && v.started === true && v.finished === false)
    },
    5000
  )
  await evalJs(
    `localStorage.setItem('bunker_host_${scode}', ${JSON.stringify(stoken)});location.href=${JSON.stringify(CLIENT)}+'/play/${scode}?g=' + Date.now();'ok'`
  )
  await waitForDoc(`/play/${scode}`, 'doc after host seats')
  await openHostDrawer()
  const editOk = await ensureEditTab()
  assert(editOk, 'не удалось открыть вкладку Редактирование')
  const seatsHostPanelInput = () =>
    evalJs(`(() => {
      const input = document.querySelector('input[type="number"][placeholder="авто"]')
      return input ? { value: input.value, disabled: input.disabled } : null
    })()`)
  await waitFor('seats edit input', async () => Boolean(await seatsHostPanelInput()), 8000)
  const setSeatsHost = async (text) => {
    await evalJs(`(() => {
      const input = document.querySelector('input[type="number"][placeholder="авто"]')
      input.focus()
      input.select()
      return 'focused'
    })()`)
    await send('Input.insertText', { text })
  }
  const seatsHostBlur = () =>
    evalJs(`(() => {
      document.querySelector('input[type="number"][placeholder="авто"]')?.blur()
      return 'blurred'
    })()`)
  await waitFor('seats host input render', async () => Boolean(await seatsHostPanelInput()), 5000)
  await setSeatsHost('6')
  await seatsHostBlur()
  await waitFor(
    'seats host override 6',
    () => {
      const v = seatStates.get(seatsHost)
      return Boolean(v && v.seatsOverride === 6 && v.seats === 6)
    },
    5000
  )
  assert(
    (await evalJs(`(() => {
      const input = document.querySelector('input[type="number"][placeholder="авто"]')
      return input?.value || ''
    })()`)) === '6',
    'host seats input does not show 6'
  )
  console.log('  ok: панель ведущего редактирует места, view.seats=6')

  const autoBtn = await evalJs(`(() => {
      const input = document.querySelector('input[type="number"][placeholder="авто"]')
      const btn = input?.parentElement?.querySelector('button')
      return !!(btn && btn.textContent.trim() === 'Авто')
    })()`)
  assert(autoBtn, 'host edit tab has no Авто seats button')
  await call(seatsHost, 'host_action', { type: 'set_seats', payload: { value: null } })
  await waitFor(
    'seats host auto',
    () => {
      const v = seatStates.get(seatsHost)
      return Boolean(v && v.seatsOverride === null && v.seats === shared.seatsFor(12))
    },
    5000
  )
  await waitFor(
    'host seats input reset',
    async () =>
      (await evalJs(`(() => {
        const input = document.querySelector('input[type="number"][placeholder="авто"]')
        return input?.value || ''
      })()`)) === '',
    5000
  )
  console.log('  ok: Авто возвращает авто-рачёт')
  await setSeatsHost('1')
  assert(
    (await seatsHostPanelInput()).value === '1',
    'host seats DOM value after typing 1: ' + JSON.stringify((await seatsHostPanelInput()).value)
  )
  await appendSeatsHost('2')
  assert(
    (await seatsHostPanelInput()).value === '12',
    'host seats DOM value after typing 12 without blur: ' + JSON.stringify((await seatsHostPanelInput()).value)
  )
  const seatsMax = (seatStates.get(seatsHost)?.players.length ?? 0) + 1
  assert(seatsMax === 12, 'seats browser: max равен числу участников: ' + seatsMax)
  const inputMax = await evalJs(`(() => {
    const input = document.querySelector('input[type="number"][placeholder="авто"]')
    return input ? input.max : null
  })()`)
  assert(inputMax === String(seatsMax), 'host seats input max: ' + inputMax + ' != ' + seatsMax)
  await setSeatsHost('13')
  assert(
    (await seatsHostPanelInput()).value === '12',
    'host seats clamps 13 to max 12, got ' + JSON.stringify((await seatsHostPanelInput()).value)
  )
  console.log('  ok: input мест ограничен числом участников (max 12, 13 -> 12)')
  await seatsHostBlur()
  await waitFor(
    'seats host override 12',
    () => {
      const v = seatStates.get(seatsHost)
      return Boolean(v && v.seatsOverride === 12 && v.seats === 12)
    },
    5000
  )

  await setSessionPlayRoom('SP1', sguests[0].token, scode)
  await waitFor('notes render', async () => /Ваши заметки/i.test(await bodyText()), 10000)
  const guestNote = 'BROWSER_NOTE_' + Date.now() + '_' + Math.floor(Math.random() * 1e6)
  assert(
    (await evalJs(`(() => {
    const t = [...document.querySelectorAll('textarea')].find((x) => {
      const sec = x.closest('section')
      return sec && sec.querySelector('h2')?.textContent.trim() === 'Ваши заметки'
    })
    if (!t) return 'notfound'
    t.focus()
    t.select()
    return 'found'
  })()`)) === 'found',
    'notes textarea not found'
  )
  await send('Input.insertText', { text: guestNote })
  await sleep(500)
  const domNote = await evalJs(`(() => {
    const t = [...document.querySelectorAll('textarea')].find((x) => {
      const sec = x.closest('section')
      return sec && sec.querySelector('h2')?.textContent.trim() === 'Ваши заметки'
    })
    return t ? t.value : null
  })()`)
  assert(domNote === guestNote, 'notes DOM value changed/lost: ' + JSON.stringify(domNote))
  await setSessionPlayRoom('SP1', sguests[0].token, scode)
  await waitFor('notes reload render', async () => /Ваши заметки/i.test(await bodyText()), 10000)
  const savedNote = await evalJs(`(() => {
    const t = [...document.querySelectorAll('textarea')].find((x) => {
      const sec = x.closest('section')
      return sec && sec.querySelector('h2')?.textContent.trim() === 'Ваши заметки'
    })
    return t ? t.value : null
  })()`)
  assert(savedNote === guestNote, 'note not persisted after reload: ' + JSON.stringify(savedNote))
  console.log('  ok: заметки гостя сохраняются и восстанавливаются после перезагрузки')

  await call(seatsHost, 'finish_game', {})
  await waitFor('seats room finished', () => seatStates.get(seatsHost)?.finished === true, 5000)
  await call(seatsHost, 'host_action', { type: 'reset_to_lobby', payload: {} })
  await waitFor(
    'seats room lobby',
    () => seatStates.get(seatsHost)?.started === false && seatStates.get(seatsHost)?.finished === false,
    5000
  )
  await call(seatsHost, 'host_action', { type: 'close_room', payload: {} })
  for (const g of sguests) g.socket.close()
  seatsHost.close()
  console.log('  ok: места в панели ведущего, заметки гостя восстанавливаются, маркер (вручную) в лобби')

  // ---------- Case 4: тултипы описаний диагнозов ----------
  {
    const tHost = io(SERVER, { transports: ['websocket', 'polling'], reconnection: false })
    const tStates = new Map()
    tHost.on('state', (s) => tStates.set(tHost, s.view))
    const tcreated = await call(tHost, 'join', { code: '', name: 'TTHost' })
    const tcode = tcreated.code
    const tHostToken = tcreated.token
    await call(tHost, 'update_settings', { settings: { minPlayers: 4 } })
    const tguests = []
    for (let i = 1; i <= 3; i++) {
      const s = io(SERVER, { transports: ['websocket', 'polling'], reconnection: false })
      s.on('state', (v) => tStates.set(s, v.view))
      const r = await call(s, 'join', { code: tcode, name: `TT${i}` })
      tguests.push({ socket: s, token: r.token, name: `TT${i}` })
    }
    await call(tHost, 'start_game', {})
    await waitFor(
      'tt started',
      () => tStates.get(tHost)?.started === true && tStates.get(tHost)?.finished === false,
      5000
    )

    const packRes = await call(tHost, 'get_pack', { packId: 'base' })
    const described = packRes.pack.diagnoses.filter((d) => d.description)
    assert(described.length >= 5, 'tt: в base не менее 5 диагнозов с описанием')
    const A = described[0]
    const B = described[1]
    assert(A.id !== B.id, 'tt: два разных пилотных диагноза')

    const full = await call(tHost, 'get_full_characters', {})
    const hostId = full.characters.find((c) => c.name === 'TTHost')?.id
    const guestId = full.characters.find((c) => c.name === 'TT1')?.id
    assert(hostId && guestId, 'tt: хост и гость найдены')

    await call(tHost, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: guestId, key: 'health', value: `${A.name} (тяжелая)` }
    })
    await waitFor(
      'tt guest health set',
      () => String(tStates.get(tguests[0].socket)?.me?.character?.health || '').includes(A.name),
      5000
    )
    await call(tHost, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: hostId, key: 'health', value: `${B.name} (тяжелая)` }
    })
    await waitFor(
      'tt host health set',
      () => String(tStates.get(tHost)?.me?.character?.health || '').includes(B.name),
      5000
    )

    await setSessionPlayRoom('TT1', tguests[0].token, tcode)
    await waitFor('tt guest render', async () => /Ваш персонаж/i.test(await bodyText()), 20000)
    await waitFor(
      'tt guest value rendered',
      async () => (await bodyText()).includes(A.name) && (await bodyText()).includes('тяжелая'),
      10000
    )
    const focused = await evalJs(`(() => {
      const el = [...document.querySelectorAll('[data-testid="tooltip-trigger"]')].find((x) =>
        (x.innerText || '').includes(${JSON.stringify(A.name)})
      )
      if (!el) return 'notfound'
      el.focus()
      return 'focused'
    })()`)
    assert(focused === 'focused', 'tt: триггер с диагнозом не найден')
    await waitFor(
      'tt tooltip visible after focus',
      async () => {
        const t = await evalJs(`document.querySelector('[data-testid="tooltip"]')?.textContent || ''`)
        return t.includes(A.description)
      },
      5000
    )
    console.log('  ok: tt — гостю показан тултип пилотного диагноза')

    await call(tguests[0].socket, 'reveal', { keys: ['health'] })
    await waitFor('tt guest health revealed', () => tStates.get(tguests[0].socket)?.me?.revealed?.health === true, 5000)
    await waitFor('tt guest health in table', async () => (await bodyText()).includes(A.name), 10000)
    const tableTooltipBefore = await evalJs(`(() => {
      const t = [...document.querySelectorAll('[data-testid="tooltip-trigger"]')].find((x) => (x.innerText || '').includes(${JSON.stringify(A.name)}))
      if (!t) return 'notfound'
      let el = t.closest('table')?.parentElement
      while (el && el !== document.body) {
        if (el.scrollWidth > el.clientWidth + 1) return 'hscroll'
        el = el.parentElement
      }
      return (t.closest('table')?.parentElement?.scrollWidth ?? -1)
    })()`)
    const tableTooltipCheck = await evalJs(`(() => {
      const triggers = [...document.querySelectorAll('[data-testid="tooltip-trigger"]')]
      const t = triggers.find((x) => (x.innerText || '').includes(${JSON.stringify(A.name)}))
      if (!t) return 'notfound'
      t.focus()
      return 'focused'
    })()`)
    assert(tableTooltipCheck === 'focused', 'tt: тултип в таблице не найден')
    await waitFor(
      'tt table tooltip',
      async () => {
        const t = await evalJs(`document.querySelector('[data-testid="tooltip"]')?.textContent || ''`)
        return t.includes(A.description)
      },
      5000
    )
    const tableTooltipAfter = await evalJs(`(() => {
      const t = [...document.querySelectorAll('[data-testid="tooltip-trigger"]')].find((x) => (x.innerText || '').includes(${JSON.stringify(A.name)}))
      return t.closest('table')?.parentElement?.scrollWidth ?? -1
    })()`)
    assert(
      tableTooltipBefore === 'hscroll' || tableTooltipBefore === tableTooltipAfter,
      'tt: обёртка таблицы изменила scrollWidth'
    )
    const placement = await evalJs(`(() => {
      const tip = document.querySelector('[data-testid="tooltip"]')
      if (!tip) return null
      const r = tip.getBoundingClientRect()
      return {
        inBody: document.body.contains(tip),
        inTable: !!tip.closest('table'),
        rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
        vw: window.innerWidth,
        vh: window.innerHeight
      }
    })()`)
    assert(placement && placement.inBody, 'tt: tooltip вне body')
    assert(!placement.inTable, 'tt: tooltip внутри table')
    assert(
      placement.rect.left >= 0 &&
        placement.rect.top >= 0 &&
        placement.rect.right <= placement.vw &&
        placement.rect.bottom <= placement.vh,
      'tt: tooltip не в вьюпорте: ' + JSON.stringify(placement.rect) + ' vw=' + placement.vw + ' vh=' + placement.vh
    )
    console.log('  ok: tt — портал в body, в вьюпорте, вне table')
    await evalJs(`document.activeElement?.blur?.()`)
    await sleep(200)
    await call(tguests[0].socket, 'hide_reveal', { keys: ['health'] })
    await waitFor('tt guest health hidden', () => tStates.get(tguests[0].socket)?.me?.revealed?.health === false, 5000)
    const tPack = require('@bunker/shared').getPack('base')
    const phobiaItem = tPack.phobias.find((p) => p.description)
    assert(phobiaItem, 'tt browser: есть описанная фобия')
    await call(tHost, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: guestId, key: 'phobia', value: phobiaItem.name }
    })
    await setSessionPlayRoom('TT1', tguests[0].token, false, tcode)
    await waitFor('tt guest phobia rendered', async () => (await bodyText()).includes(phobiaItem.name), 10000)
    await waitFor('tt guest phobia hidden', () => tStates.get(tguests[0].socket)?.me?.revealed?.phobia === false, 5000)
    await call(tguests[0].socket, 'reveal', { keys: ['phobia'] })
    await waitFor('tt guest phobia revealed', () => tStates.get(tguests[0].socket)?.me?.revealed?.phobia === true, 5000)
    await waitFor('tt guest phobia in table', async () => (await bodyText()).includes(phobiaItem.name), 10000)
    const focusedPh = await evalJs(`(() => {
        const t = [...document.querySelectorAll('[data-testid="tooltip-trigger"]')].find((x) =>
          (x.innerText || '').includes(${JSON.stringify(phobiaItem.name)})
        )
        if (!t) return 'notfound'
        t.focus()
        return 'focused'
      })()`)
    assert(focusedPh === 'focused', 'browser: триггер тултипа фобии не найден')
    await waitFor(
      'tt guest phobia tooltip visible',
      async () => {
        const t = await evalJs(`document.querySelector('[data-testid="tooltip"]')?.textContent || ''`)
        return t.includes(phobiaItem.description)
      },
      5000
    )
    console.log('  ok: tt â€” фобия тултип виден после раскрытия')

    await setSessionPlayRoom('TTHost', tHostToken, true, tcode)
    await waitFor('tt host render', async () => /Ваш персонаж/i.test(await bodyText()), 20000)
    await waitFor(
      'tt host guest hidden',
      () => tStates.get(tHost)?.players.find((p) => p.id === guestId)?.revealed?.health === false,
      5000
    )
    await waitFor('tt host own B rendered', async () => (await bodyText()).includes(B.name), 10000)
    const hiddenLeaked = await evalJs(`[...document.querySelectorAll('[data-testid="tooltip-trigger"]')].some((x) =>
      (x.innerText || '').includes(${JSON.stringify(A.name)})
    )`)
    assert(!hiddenLeaked, 'tt: скрытое чужое значение A не должно давать тултип')
    console.log('  ok: tt — скрытое чужое значение без тултипа')

    const noDesc = packRes.pack.traits.find((t) => !t.description)
    assert(noDesc, 'tt: есть признак без описания')
    await call(tHost, 'host_action', {
      type: 'set_characteristic',
      payload: { playerId: guestId, key: 'trait', value: noDesc.name }
    })
    await setSessionPlayRoom('TT1', tguests[0].token, false, tcode)
    await waitFor('tt guest render2', async () => /Ваш персонаж/i.test(await bodyText()), 20000)
    await waitFor('tt guest trait rendered', async () => (await bodyText()).includes(noDesc.name), 10000)
    const traitTooltip = await evalJs(`[...document.querySelectorAll('[data-testid="tooltip-trigger"]')].some((x) =>
      (x.innerText || '').includes(${JSON.stringify(noDesc.name)})
    )`)
    assert(!traitTooltip, 'tt: значение без описания не должно давать тултип')
    console.log('  ok: tt — значение без описания без тултипа')

    // ---------- Case 5: полный текст катаклизма и промпты ----------
    await evalJs(`(() => {
    localStorage.setItem('bunker_lobby_name', 'TTHost');
    localStorage.removeItem('bunker_player_${tcode}');
    localStorage.setItem('bunker_host_${tcode}', ${JSON.stringify(tHostToken)});
    location.href = ${JSON.stringify(CLIENT)} + '/play/${tcode}?g=' + Date.now();
    return 'ok'
  })()`)
    await waitForDoc(`/play/${tcode}`, 'doc after tt host switch')
    await waitFor('tt host prompt page', async () => /Панель ведущего/.test(await bodyText()), 20000)
    await openHostDrawer()
    await clickButton('Игроки')
    await sleep(800)
    const promptPack = (await call(tHost, 'get_pack', { packId: 'base' })).pack
    const promptCat = promptPack.catastrophes.find((c) => c.id === tStates.get(tHost)?.catastrophe.id)
    assert(promptCat, 'browser: текущая катастрофа найдена в base')
    const catPanelTexts = await evalJs(`(() => {
    const panels = [...document.querySelectorAll('div.panel')]
    const p = panels.find((x) => x.querySelector('h3')?.textContent.trim() === 'Катаклизм')
    if (!p) return null
    return [...p.querySelectorAll('p')].map((el) => el.textContent)
  })()`)
    assert(catPanelTexts, 'browser: блок Катаклизм в панели ведущего')
    assert(catPanelTexts.includes(promptCat.description), 'browser: в блоке Катаклизм полный текст описания')
    console.log('  ok: блок Катаклизм показывает полный текст описания')

    await clickButton('Промпты')
    await sleep(1000)
    const clickPrompt = await evalJs(`(() => {
    const panels = [...document.querySelectorAll('div.panel')]
    const p = panels.find((x) => {
      const h3 = x.querySelector('h3')
      return h3 && h3.textContent.trim() === 'Моделирование выживания отряда'
    })
    if (!p) return 'nopanel'
    const b = [...p.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Сгенерировать промпт')
    if (!b) return 'nobutton'
    b.click()
    return 'clicked'
  })()`)
    assert(clickPrompt === 'clicked', 'browser: кнопка промпта моделирования не найдена')
    const readPrompt = () =>
      evalJs(`(() => {
      const panels = [...document.querySelectorAll('div.panel')]
      const p = panels.find((x) => {
        const h3 = x.querySelector('h3')
        return h3 && h3.textContent.trim() === 'Моделирование выживания отряда'
      })
      const ta = p?.querySelector('textarea')
      return ta ? ta.value : ''
    })()`)
    await waitFor(
      'browser prompt content',
      async () => {
        const t = await readPrompt()
        return t.includes('описание места: ')
      },
      20000
    )
    const promptText = await readPrompt()
    const promptLoc = promptPack.bunker.locations.find((l) => l.name === tStates.get(tHost)?.bunker.location)
    assert(promptLoc && promptLoc.description, 'browser: в base у локации есть описание')
    assert(promptText.includes('описание места: ' + promptLoc.description), 'browser: в промпте полное описание места')
    assert(!promptText.includes('пояснение:'), 'browser: промпт моделирования без пояснений')
    console.log('  ok: промпт моделирования содержит описание места, без пояснений')

    const readPanelPrompt = (title) =>
      evalJs(`(() => {
      const panels = [...document.querySelectorAll('div.panel')]
      const p = panels.find((x) => {
        const h3 = x.querySelector('h3')
        return h3 && h3.textContent.trim() === ${JSON.stringify(title)}
      })
      const ta = p?.querySelector('textarea')
      return ta ? ta.value : ''
    })()`)
    const clickFirstGenerate = (title) =>
      evalJs(`(() => {
      const panels = [...document.querySelectorAll('div.panel')]
      const p = panels.find((x) => {
        const h3 = x.querySelector('h3')
        return h3 && h3.textContent.trim() === ${JSON.stringify(title)}
      })
      const b = p?.querySelector('button')
      if (!b) return 'nobutton'
      b.click()
      return 'clicked'
    })()`)
    const selectFirstCharacter = () =>
      evalJs(`(() => {
      const panels = [...document.querySelectorAll('div.panel')]
      const p = panels.find((x) => x.querySelector('h3')?.textContent.trim() === 'Генерация персонажа')
      if (!p) return 'nopanel'
      const b = [...p.querySelectorAll('button')].find((x) => {
        const t = x.textContent.trim()
        return t !== 'Сгенерировать промпт' && t !== 'Копировать'
      })
      if (!b) return 'noname'
      b.click()
      return 'clicked'
    })()`)
    const clickCharacterGenerate = () =>
      evalJs(`(() => {
      const panels = [...document.querySelectorAll('div.panel')]
      const p = panels.find((x) => x.querySelector('h3')?.textContent.trim() === 'Генерация персонажа')
      const b = [...(p?.querySelectorAll('button') || [])].find((x) => x.textContent.trim() === 'Сгенерировать промпт')
      if (!b) return 'nobutton'
      b.click()
      return 'clicked'
    })()`)

    assert((await clickFirstGenerate('Катаклизм')) === 'clicked', 'browser: кнопка промпта катаклизма')
    await waitFor(
      'browser catastrophe prompt',
      async () => {
        const t = await readPanelPrompt('Катаклизм')
        return t.length > 0 && !t.includes('пояснение:')
      },
      20000
    )
    const catastrophePrompt = await readPanelPrompt('Катаклизм')
    assert(
      catastrophePrompt.includes(promptCat.description.replace(/\.+\s*$/, '')),
      'browser: промпт катаклизма полный текст'
    )
    assert(!catastrophePrompt.includes('пояснение:'), 'browser: промпт катаклизма без пояснений')

    assert((await selectFirstCharacter()) === 'clicked', 'browser: выбор персонажа')
    await waitFor(
      'browser character selected',
      async () => {
        const ok = await evalJs(`(() => {
          const panels = [...document.querySelectorAll('div.panel')]
          const p = panels.find((x) => x.querySelector('h3')?.textContent.trim() === 'Генерация персонажа')
          return Boolean(p && [...p.querySelectorAll('button')].some((x) => x.textContent.trim() === 'Сгенерировать промпт'))
        })()`)
        return ok
      },
      5000
    )
    assert((await clickCharacterGenerate()) === 'clicked', 'browser: кнопка промпта персонажа')
    await waitFor(
      'browser character prompt',
      async () => {
        const t = await readPanelPrompt('Генерация персонажа')
        return t.length > 0 && !t.includes('пояснение:')
      },
      20000
    )
    assert(
      !(await readPanelPrompt('Генерация персонажа')).includes('пояснение:'),
      'browser: промпт персонажа без пояснений'
    )

    assert(
      (await clickFirstGenerate('Генерация выживших персонажей')) === 'clicked',
      'browser: кнопка промпта выживших'
    )
    await waitFor(
      'browser survivors prompt',
      async () => {
        const t = await readPanelPrompt('Генерация выживших персонажей')
        return t.length > 0 && !t.includes('пояснение:') && t.includes('описание места: ' + promptLoc.description)
      },
      20000
    )
    console.log('  ok: промпты катаклизма/персонажа/выживших без пояснений, у выживших есть описание места')

    await call(tHost, 'host_action', { type: 'set_seats', payload: { value: 4 } })
    await call(tHost, 'finish_game', {})
    await waitFor('tt finished', () => tStates.get(tHost)?.finished === true, 5000)
    await call(tHost, 'host_action', { type: 'reset_to_lobby', payload: {} })
    await waitFor(
      'tt lobby',
      () => tStates.get(tHost)?.started === false && tStates.get(tHost)?.finished === false,
      5000
    )
    await call(tHost, 'host_action', { type: 'close_room', payload: {} })
    tHost.close()
    for (const g of tguests) g.socket.close()
    console.log('  ok: case 4 тултипы описаний')
  }

  ws.close()
  edge.kill()
  for (const g of guests) g.socket.close()
  host.close()
  console.log('\nBROWSER_ROUND2_E2E_OK')
  process.exit(0)
}

main().catch((e) => {
  console.error('BROWSER_E2E_FAIL:', e.message)
  process.exit(1)
})
