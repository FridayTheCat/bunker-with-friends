import { spawn } from 'child_process'

const isWin = process.platform === 'win32'
const npmBin = isWin ? 'npm.cmd' : 'npm'

function runScript(scriptName) {
  return new Promise((resolve, reject) => {
    const child = spawn(npmBin, ['run', scriptName], {
      stdio: 'inherit',
      shell: true
    })
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`npm run ${scriptName} exited with code ${code}`))
    })
    child.on('error', (err) => {
      reject(new Error(`Failed to run npm run ${scriptName}: ${err.message}`))
    })
  })
}

async function main() {
  await runScript('lint')
  await runScript('format:check')
  await runScript('content:validate')
  await runScript('build')
}

main().catch((err) => {
  console.error(err.message)
  process.exit(1)
})
