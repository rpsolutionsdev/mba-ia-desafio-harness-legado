import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = fs.realpathSync(path.resolve(__dirname, '..'))
const STATE_FILE = path.join(ROOT, '.balcao', 'state.json')

function isProcessAlive(pid) {
  if (!pid || typeof pid !== 'number') return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function stopProcess(pid, label) {
  if (!isProcessAlive(pid)) return
  console.log(`Encerrando ${label} (PID ${pid})...`)
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
    return
  }
  const send = (sig) => {
    try {
      process.kill(-pid, sig)
    } catch {
      try {
        process.kill(pid, sig)
      } catch {
        // ignore
      }
    }
  }
  send('SIGTERM')
  const deadline = Date.now() + 3000
  while (Date.now() < deadline && isProcessAlive(pid)) {
    await sleep(150)
  }
  if (isProcessAlive(pid)) {
    send('SIGKILL')
  }
}

async function main() {
  if (!fs.existsSync(STATE_FILE)) {
    console.log('Nenhuma instância ativa registrada para esta cópia.')
    return
  }

  const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))

  await stopProcess(state.pids?.web, 'front')
  await stopProcess(state.pids?.worker, 'worker')
  await stopProcess(state.pids?.api, 'API')

  if (state.composeProject) {
    console.log(`Derrubando Postgres isolado (${state.composeProject})...`)
    const res = spawnSync('docker', ['compose', '-p', state.composeProject, 'down'], {
      cwd: ROOT,
      stdio: 'inherit',
      env: {
        ...process.env,
        POSTGRES_DB: state.dbName || 'balcao',
        POSTGRES_PORT: String(state.pgPort || 5432),
      },
    })
    if (res.status !== 0) {
      throw new Error(`Falha ao derrubar container ${state.composeProject}`)
    }
  }

  fs.unlinkSync(STATE_FILE)
  console.log('Cópia do Balcão derrubada com sucesso.')
}

main().catch((err) => {
  console.error(`Erro ao derrubar: ${err instanceof Error ? err.message : String(err)}`)
  process.exit(1)
})

