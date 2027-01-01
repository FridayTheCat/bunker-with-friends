import { spawn, spawnSync } from 'node:child_process'
import { openSync, readFileSync, writeSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const root = process.cwd()
const startedAt = Date.now()
const port = Number(process.env.PORT || 4000)
const baseUrl = process.env.BUNKER_SERVER_URL || `http://127.0.0.1:${port}`
const logPath = path.join(root, 'server-ci.log')

const isWin = process.platform === 'win32'
const npmBin = isWin ? 'npm.cmd' : 'npm'

const logFd = openSync(logPath, 'w')
const writeLog = (chunk) => {
  try {
    writeSync(logFd, chunk)
  } catch {
    // logging must never break the run
  }
}

const makeLogger = (tag) => {
  let buffer = ''
  return (chunk) => {
    buffer += chunk.toString()
    const newline = buffer.lastIndexOf('\n')
    if (newline === -1) {
      return
    }
    const lines = buffer.slice(0, newline).split(/\r?\n/)
    buffer = buffer.slice(newline + 1)
    for (const line of lines) {
      process.stdout.write(`${tag} ${line}\n`)
    }
  }
}

const serverStdout = makeLogger('[server]')
const serverStderr = makeLogger('[server]')

const readLogTail = (size = 4000) => {
  try {
    return readFileSync(logPath, 'utf8').slice(-size)
  } catch {
    return ''
  }
}

let serverChild = null
let shuttingDown = false

const killServer = () => {
  if (!serverChild || serverChild.exitCode !== null || shuttingDown) {
    return
  }
  shuttingDown = true
  if (isWin) {
    spawnSync('taskkill', ['/PID', String(serverChild.pid), '/T', '/F'], {
      stdio: 'ignore'
    })
  } else {
    try {
      process.kill(-serverChild.pid, 'SIGTERM')
    } catch {
      try {
        process.kill(serverChild.pid, 'SIGKILL')
      } catch {
        // already gone
      }
    }
  }
}

const onSignal = (signal) => {
  console.error(`получен ${signal}, останавливаю сервер`)
  killServer()
  process.exit(signal === 'SIGINT' ? 130 : 143)
}

process.on('SIGINT', () => onSignal('SIGINT'))
process.on('SIGTERM', () => onSignal('SIGTERM'))

const waitForServer = () =>
  new Promise((resolve, reject) => {
    const started = Date.now()
    const deadline = started + 60_000

    const attempt = async () => {
      if (serverChild.exitCode !== null) {
        reject(new Error(`сервер завершился с кодом ${serverChild.exitCode} до готовности\n${readLogTail()}`))
        return
      }
      try {
        await fetch(baseUrl, { method: 'GET' })
        resolve()
        return
      } catch {
        // not listening yet
      }
      if (Date.now() >= deadline) {
        reject(new Error(`сервер не ответил за 60с (${baseUrl})\n${readLogTail()}`))
        return
      }
      setTimeout(attempt, 500)
    }

    attempt()
  })

const runScript = (name) =>
  new Promise((resolve) => {
    const child = spawn(npmBin, ['run', name], {
      cwd: root,
      env: process.env,
      stdio: 'inherit',
      shell: true
    })
    child.on('exit', (code) => resolve(code === null ? 1 : code))
    child.on('error', (error) => {
      console.error(`не удалось запустить npm run ${name}: ${error.message}`)
      resolve(1)
    })
  })

const main = async () => {
  const scriptNames = process.argv.slice(2)
  if (scriptNames.length === 0) {
    console.error('использование: node scripts/with-server.mjs <script> [<script> ...]')
    process.exit(2)
  }

  serverChild = spawn(npmBin, ['start'], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: !isWin,
    shell: isWin
  })

  serverChild.stdout.on('data', (chunk) => {
    writeLog(chunk)
    serverStdout(chunk)
  })
  serverChild.stderr.on('data', (chunk) => {
    writeLog(chunk)
    serverStderr(chunk)
  })
  serverChild.on('error', (error) => {
    console.error(`не удалось запустить сервер: ${error.message}`)
    process.exit(1)
  })

  try {
    await waitForServer()
    console.log(`сервер поднят: ${baseUrl} (${Date.now() - startedAt} мс)`)
  } catch (error) {
    killServer()
    console.error(error.message)
    const code = serverChild?.exitCode
    process.exit(code !== null && code !== undefined && code !== 0 ? code : 1)
  }

  let firstFailure = 0
  try {
    for (const name of scriptNames) {
      console.log(`\n=== npm run ${name} ===`)
      const code = await runScript(name)
      if (code !== 0) {
        if (firstFailure === 0) {
          firstFailure = code
        }
        console.log(`скрипт ${name} упал с кодом ${code}`)
      }
    }
  } finally {
    killServer()
  }

  process.exit(firstFailure)
}

main()
