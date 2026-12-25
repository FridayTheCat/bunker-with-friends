const { io } = require('socket.io-client')
const { spawn } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')

const SERVER = 'http://localhost:4000'
const CLIENT = process.argv[2] || 'http://localhost:4000'
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const CDP_PORT = 9336
const PROFILE = path.join(os.tmpdir(), 'bunker-cdp-profile-round2')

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
    try { const v = await fn(); if (v) return v } catch {}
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
  host.on('state', (s) => hostStates.set(host, s.view))
  const created = await call(host, 'join', { code: '', name: 'BrowserHost' })
  const code = created.code
  const hostToken = created.token

  await call(host, 'update_settings', { settings: { minPlayers: 4 } })

  const guests = []
  for (let i = 1; i <= 3; i++) {
    const s = io(SERVER, { transports: ['websocket', 'polling'], reconnection: false })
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
  const edge = spawn(EDGE, [
    '--headless=old',
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${PROFILE}`,
    '--no-sandbox',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `${CLIENT}/play/${code}`
  ], { stdio: 'ignore' })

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
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const i = ++id
    pending.set(i, (msg) => msg.error ? reject(new Error(msg.error.message)) : resolve(msg))
    ws.send(JSON.stringify({ id: i, method, params }))
  })
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails))
    return r.result?.result?.value
  }

  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

  const bodyText = () => evalJs('document.body.innerText')
  const clickButton = async (text) => evalJs(`(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)})
    if (!b) return 'notfound'
    b.click()
    return 'clicked'
  })()`)

  const setSession = (name, token, isHost) => evalJs(`(() => {
    localStorage.setItem('bunker_lobby_name', ${JSON.stringify(name)});
    localStorage.removeItem('bunker_host_${code}');
    localStorage.setItem('bunker_${isHost ? 'host' : 'player'}_${code}', ${JSON.stringify(token)});
    location.href = '/play/${code}?g=' + Date.now();
    return 'ok'
  })()`)

  const guestRowInfo = () => evalJs(`(() => {
    const t = document.querySelector('table')
    if (!t) return null
    const rows = [...t.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent.trim()))
    const row = rows.find((r) => r[0].includes('BP1'))
    return { heads: [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim()), row, maxWidth: getComputedStyle(t).maxWidth, width: t.getBoundingClientRect().width }
  })()`)

  const hostRowInfo = () => evalJs(`(() => {
    const t = document.querySelector('table')
    if (!t) return null
    const rows = [...t.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent.trim()))
    const row = rows.find((r) => r[0].includes('BrowserHost'))
    return { row, maxWidth: getComputedStyle(t).maxWidth, width: t.getBoundingClientRect().width }
  })()`)

  const clickCharButton = async (label, wanted) => evalJs(`(() => {
    const section = [...document.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent.trim() === 'Ваш персонаж');
    const row = [...section.querySelectorAll('div')].find((d) => (d.innerText || '').startsWith(${JSON.stringify(label)}) && d.querySelector('button'));
    if (!row) return 'notfound';
    const b = [...row.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(wanted)});
    if (!b) return 'nobutton';
    b.click();
    return 'clicked'
  })()`)

  // Host initial UI
  await evalJs(`localStorage.setItem('bunker_lobby_name','BrowserHost');localStorage.setItem('bunker_host_${code}','${hostToken}');location.href='/play/${code}';'ok'`)
  await waitFor('play UI', async () => /Ваш персонаж/i.test(await bodyText()), 20000)
  await sleep(1500)

  let text = await bodyText()
  assert(!/Говорит:/.test(text), 'page still shows "Говорит"')
  assert(new RegExp(`комната ${code}`).test(text), 'room code missing in header')
  assert(/BrowserHost/.test(text), 'player name missing in header')
  assert(/Голосование не запущено/.test(text), 'host should see inactive voting')
  assert(await clickButton('Начать голосование') === 'clicked', 'host start voting button not found')
  await waitFor('host initial active voting', async () => /Голосование активно/.test(await bodyText()), 5000)

  let table = await guestRowInfo()
  assert(table, 'player table missing')
  assert(table.heads.length === 12, `expected 12 columns, got ${table.heads.length}`)
  assert(table.heads[0] === 'Игрок', 'first table column is not Игрок')
  assert(!table.heads.includes('Раскрыто') && !table.heads.includes('Статус'), 'table still has separate revealed/status columns')
  assert(table.width >= 1100, `table is too narrow: width=${table.width}px maxWidth=${table.maxWidth}`)
  console.log('  ok: table widened, 12 columns, no separate revealed/status columns')
  assert(table.heads.includes('Профессия') && table.heads.includes('Здоровье'), 'merged profession/health columns missing')
  assert(!table.heads.includes('Стаж') && !table.heads.includes('Телосложение'), 'separate experience/build columns still present')

  // Switch to guest and test reveal/hide + own row gating
  await setSession('BP1', guests[0].token, false)
  await sleep(1200)
  await waitFor('guest render', async () => /Ваш персонаж/i.test(await bodyText()), 20000)
  text = await bodyText()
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
  await waitFor('guest reveal reflected', async () => {
    const r = await guestRowInfo()
    return r && r.row && r.row[1] !== ''
  }, 5000)
  assert((await clickCharButton('Пол:', 'скрыть')) === 'clicked', 'guest hide button not found')
  await waitFor('guest hide reflected', async () => {
    const r = await guestRowInfo()
    return r && r.row && r.row[1] === ''
  }, 5000)
  console.log('  ok: guest row gated, reveal shows value, hide clears it')

  assert((await clickButton('Раскрыть всё')) === 'clicked', 'reveal all button not found')
  await waitFor('guest all revealed', async () => {
    const r = await guestRowInfo()
    return r && r.row && r.row.slice(1).every((c) => c !== '')
  }, 5000)
  assert((await guestRowInfo()).row.slice(1).every((c) => c !== ''), 'reveal all did not fill all stats')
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
  await waitFor('vote before reset', () => (hostStates.get(host)?.voteCounts[bp2Id] ?? 0) > 0)

  assert((await clickButton('Сбросить голоса')) === 'clicked', 'host reset votes button not found')
  await waitFor('host voting still active after reset', async () => /Голосование активно/.test(await bodyText()), 5000)
  await waitFor('votes cleared after reset', () => Object.values(hostStates.get(host).voteCounts).every((c) => c === 0), 5000)

  await call(guests[0].socket, 'vote', { targetId: bp2Id })
  await waitFor('vote before end', () => (hostStates.get(host)?.voteCounts[bp2Id] ?? 0) > 0)

  assert((await clickButton('Закончить голосование')) === 'clicked', 'host end voting button not found')
  await waitFor('host voting finished', async () => /Голосование завершено/.test(await bodyText()), 5000)
  assert((await clickButton('Начать новый круг')) === 'clicked', 'host new round button not found')
  await waitFor('host new round active', async () => /Голосование активно/.test(await bodyText()), 5000)
  console.log('  ok: host resets, ends, and restarts voting')

  // Open host drawer and check tabs/removed mechanics
  assert((await clickButton('Панель ведущего')) === 'clicked', 'host panel button not found')
  await waitFor('host drawer', async () => (await bodyText()).includes('Закрыть') && /Игроки и карты/i.test(await bodyText()), 5000)
  text = await bodyText()
  assert(!/Финал/.test(text), 'host panel still has Финал')
  assert(!/Тишина/.test(text), 'host panel still has Тишина')
  assert(!/Лишить речи/.test(text), 'host panel still has mute')
  assert(/Игроки/.test(text) && /Голосование/.test(text) && /Журнал/.test(text), 'host panel tabs incomplete')
  console.log('  ok: host drawer has no Финал/Тишина/mute tabs')
  assert((await clickButton('Закрыть')) === 'clicked', 'host drawer close not found')
  await waitFor('host drawer closed', async () => !/Игроки и карты/i.test(await bodyText()), 3000)

  // Finish the game by eliminating down to seats, then finish_game (manual elimination alone no longer finishes)
  const bp1Id2 = await getId(guests[0])
  const bp2Id2 = await getId(guests[1])
  await call(host, 'manual_eliminate', { playerId: bp1Id2 })
  await waitFor('p1 eliminated', () => hostStates.get(host)?.players.find((p) => p.name === 'BP1')?.status === 'eliminated')
  await call(host, 'manual_eliminate', { playerId: bp2Id2 })
  await waitFor('p2 eliminated', () => hostStates.get(host)?.players.find((p) => p.name === 'BP2')?.status === 'eliminated')
  await waitFor('not finished at seats until finish_game', () => hostStates.get(host)?.finished === false, 5000)
  await call(host, 'finish_game', {})
  await waitFor('game finished', () => hostStates.get(host)?.finished === true, 5000)
  await waitFor('host finished UI', async () => /Игра завершена/.test(await bodyText()), 5000)
  text = await bodyText()
  assert(!/Открыть итоги/.test(text), 'finished page still has final results link')
  const hasFinalLink = await evalJs(`[...document.querySelectorAll('a')].some((a) => (a.getAttribute('href') || '').includes('/final'))`)
  assert(!hasFinalLink, 'finished page still links to /final')
  console.log('  ok: game finishes without final screen/link')

  // Host panel (/host/:code): eliminated player shows only "Вернуть", not "Исключить"
  await evalJs(`localStorage.setItem('bunker_lobby_name','BrowserHost');location.href='/host/${code}';'ok'`)
  await sleep(2000)
  console.log('DEBUG /host url:', await evalJs('location.href'), 'body:', (await bodyText()).slice(0, 400))
  await waitFor('host panel post-finish', async () => {
    const t = await bodyText()
    if (!/Игроки и карты/i.test(t)) console.log('  host panel poll miss:', t.slice(0, 120).replace(/\n/g, ' '))
    return /Игроки и карты/i.test(t)
  }, 10000)
  const bp1Buttons = await evalJs(`(() => {
    const cards = [...document.querySelectorAll('div.panel')];
    const card = cards.find((c) => (c.innerText || '').includes('BP1'));
    if (!card) return 'nocard';
    return [...card.querySelectorAll('button')].map((b) => b.textContent.trim()).join('|');
  })()`)
  assert(bp1Buttons !== 'nocard', 'BP1 card not found in host panel')
  assert(!/Исключить/.test(bp1Buttons), 'eliminated BP1 still shows Исключить: ' + bp1Buttons)
  assert(/Вернуть/.test(bp1Buttons), 'eliminated BP1 missing Вернуть: ' + bp1Buttons)
  console.log('  ok: eliminated player shows only Вернуть, not Исключить')

  // Guest sees finished state and no final link
  await setSession('BP1', guests[0].token, false)
  await sleep(1200)
  await waitFor('guest finished UI', async () => /Игра завершена/.test(await bodyText()), 5000)
  text = await bodyText()
  assert(!/Открыть итоги/.test(text), 'guest finished page still has final results link')
  const guestHasFinalLink = await evalJs(`[...document.querySelectorAll('a')].some((a) => (a.getAttribute('href') || '').includes('/final'))`)
  assert(!guestHasFinalLink, 'guest finished page still links to /final')
  console.log('  ok: guests see finished state without final screen')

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