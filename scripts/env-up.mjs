import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = fs.realpathSync(path.resolve(__dirname, '..'))
const STATE_DIR = path.join(ROOT, '.balcao')
const LOGS_DIR = path.join(STATE_DIR, 'logs')
const UPLOAD_DIR = path.join(STATE_DIR, 'uploads')
const STATE_FILE = path.join(STATE_DIR, 'state.json')
const API_DIR = path.join(ROOT, 'api')
const WEB_DIR = path.join(ROOT, 'web')

function computeInstanceMeta() {
  const slug =
    path
      .basename(ROOT)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 16) || 'balcao'
  const hash = crypto.createHash('sha256').update(ROOT).digest('hex').slice(0, 6)
  const instanceId = `${slug}_${hash}`
  const composeProject = `balcao-${instanceId.replace(/_/g, '-')}`
  const dbName = `balcao_${instanceId}`
  return { instanceId, composeProject, dbName }
}

function localBin(pkgDir, name) {
  const ext = process.platform === 'win32' ? '.cmd' : ''
  return path.join(pkgDir, 'node_modules', '.bin', `${name}${ext}`)
}

function runChecked(command, args, opts = {}) {
  const isCmd = process.platform === 'win32' && command.toLowerCase().endsWith('.cmd')
  const res = spawnSync(command, args, {
    stdio: 'inherit',
    shell: isCmd,
    ...opts,
  })
  if (res.error) {
    throw new Error(`Falha ao executar ${command}: ${res.error.message}`)
  }
  if (res.status !== 0) {
    throw new Error(`Comando falhou (${res.status}): ${command} ${args.join(' ')}`)
  }
}

function runQuiet(command, args, opts = {}) {
  const isCmd = process.platform === 'win32' && command.toLowerCase().endsWith('.cmd')
  return spawnSync(command, args, {
    encoding: 'utf8',
    shell: isCmd,
    ...opts,
  })
}

function checkPortOnHost(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.unref()
    server.once('error', (err) => {
      if ((host === '::' || host === '::1') && (err.code === 'EADDRNOTAVAIL' || err.code === 'EAFNOSUPPORT')) {
        resolve(true)
        return
      }
      resolve(false)
    })
    server.listen({ port, host, exclusive: true }, () => {
      server.close(() => resolve(true))
    })
  })
}

async function isPortFree(port) {
  for (const host of ['::', '0.0.0.0', '127.0.0.1', '::1']) {
    if (!(await checkPortOnHost(port, host))) {
      return false
    }
  }
  return true
}

async function findFreePort(startPort, exclude = new Set()) {
  for (let port = startPort; port < startPort + 500; port++) {
    if (exclude.has(port)) continue
    if (await isPortFree(port)) return port
  }
  throw new Error(`Nenhuma porta livre encontrada a partir de ${startPort}`)
}

function isProcessAlive(pid) {
  if (!pid || typeof pid !== 'number') return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function stopProcess(pid) {
  if (!isProcessAlive(pid)) return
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function checkHttp(url) {
  try {
    const res = await fetch(url)
    return res.ok
  } catch {
    return false
  }
}

async function waitForHttp(url, timeoutMs, pid, logFile, label) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (pid && !isProcessAlive(pid)) {
      const tail = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').slice(-2000) : ''
      throw new Error(`${label} encerrou antes de ficar pronto.\n${tail}`)
    }
    if (await checkHttp(url)) {
      if (!pid || isProcessAlive(pid)) return
    }
    await sleep(400)
  }
  const tail = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').slice(-2000) : ''
  throw new Error(`Timeout aguardando ${label} em ${url}.\n${tail}`)
}

function spawnBackground(command, args, cwd, logFile, extraEnv = {}) {
  const fd = fs.openSync(logFile, 'a')
  const isCmd = process.platform === 'win32' && command.toLowerCase().endsWith('.cmd')
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...extraEnv },
    detached: true,
    stdio: ['ignore', fd, fd],
    shell: isCmd,
  })
  fs.closeSync(fd)
  child.unref()
  return child.pid
}

function readState() {
  if (!fs.existsSync(STATE_FILE)) return null
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
  } catch {
    return null
  }
}

function saveState(state) {
  fs.mkdirSync(STATE_DIR, { recursive: true })
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n', 'utf8')
}

function setupGitHooks() {
  const hookFile = path.join(ROOT, '.githooks', 'pre-commit')
  if (fs.existsSync(hookFile) && process.platform !== 'win32') {
    fs.chmodSync(hookFile, 0o755)
  }
  const res = runQuiet('git', ['config', 'core.hooksPath', '.githooks'], { cwd: ROOT })
  if (res.status !== 0) {
    console.warn('Aviso: não foi possível configurar core.hooksPath automaticamente.')
  }
}

function needsPrismaGenerate() {
  const generatedClient = path.join(API_DIR, 'node_modules', '.prisma', 'client', 'index.d.ts')
  const generatedSchema = path.join(API_DIR, 'node_modules', '.prisma', 'client', 'schema.prisma')
  if (!fs.existsSync(generatedClient) || !fs.existsSync(generatedSchema)) {
    return true
  }
  const sourceSchema = path.join(API_DIR, 'prisma', 'schema.prisma')
  if (!fs.existsSync(sourceSchema)) return false
  const normalize = (s) => s.replace(/\r\n/g, '\n')
  return normalize(fs.readFileSync(sourceSchema, 'utf8')) !== normalize(fs.readFileSync(generatedSchema, 'utf8'))
}

function ensureDependencies() {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  if (!fs.existsSync(path.join(ROOT, 'node_modules'))) {
    console.log('Instalando dependências do harness (raiz)...')
    runChecked(npmCmd, ['ci'], { cwd: ROOT })
  }
  if (!fs.existsSync(path.join(API_DIR, 'node_modules'))) {
    console.log('Instalando dependências da API...')
    runChecked(npmCmd, ['ci'], { cwd: API_DIR })
  }
  if (!fs.existsSync(path.join(WEB_DIR, 'node_modules'))) {
    console.log('Instalando dependências do front...')
    runChecked(npmCmd, ['ci'], { cwd: WEB_DIR })
  }
  if (needsPrismaGenerate()) {
    runChecked(localBin(API_DIR, 'prisma'), ['generate'], { cwd: API_DIR })
  }
}

function isComposeDbRunning(composeProject, envVars) {
  const res = runQuiet('docker', ['compose', '-p', composeProject, 'ps', '--status', 'running', '--services'], {
    cwd: ROOT,
    env: { ...process.env, ...envVars },
  })
  if (res.status !== 0) return false
  return res.stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .includes('db')
}

async function waitForPostgres(composeProject, dbName, envVars, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const res = runQuiet(
      'docker',
      ['compose', '-p', composeProject, 'exec', '-T', 'db', 'pg_isready', '-h', '127.0.0.1', '-U', 'balcao', '-d', dbName],
      { cwd: ROOT, env: { ...process.env, ...envVars } },
    )
    if (res.status === 0) return
    await sleep(1000)
  }
  throw new Error(`Timeout aguardando Postgres do projeto ${composeProject}.`)
}

async function main() {
  fs.mkdirSync(LOGS_DIR, { recursive: true })
  fs.mkdirSync(UPLOAD_DIR, { recursive: true })

  setupGitHooks()
  ensureDependencies()

  const { instanceId, composeProject, dbName } = computeInstanceMeta()
  const prev = readState()

  const usedPorts = new Set()

  // 1. Postgres isolado da cópia
  let pgPort = prev?.pgPort
  const composeEnvBase = { POSTGRES_DB: dbName, POSTGRES_PORT: String(pgPort || 5432) }
  let dbRunning = Boolean(pgPort && isComposeDbRunning(composeProject, composeEnvBase))

  if (!dbRunning) {
    pgPort = await findFreePort(5432, usedPorts)
  }
  usedPorts.add(pgPort)

  const composeEnv = {
    POSTGRES_DB: dbName,
    POSTGRES_PORT: String(pgPort),
  }

  if (!dbRunning) {
    console.log(`Subindo Postgres isolado (${composeProject}, porta ${pgPort}, banco ${dbName})...`)
    runChecked('docker', ['compose', '-p', composeProject, 'up', '-d'], {
      cwd: ROOT,
      env: { ...process.env, ...composeEnv },
    })
  }
  await waitForPostgres(composeProject, dbName, composeEnv)

  // 2. Verificar portas e processos de API, Worker e Front
  const pgChanged = Boolean(prev && prev.pgPort !== pgPort)

  let apiPort = prev?.apiPort
  let apiRunning =
    !pgChanged &&
    Boolean(apiPort && isProcessAlive(prev?.pids?.api) && (await checkHttp(`http://localhost:${apiPort}/api/health`)))

  if (!apiRunning) {
    if (prev?.pids?.api) await stopProcess(prev.pids.api)
    apiPort = await findFreePort(4000, usedPorts)
  }
  usedPorts.add(apiPort)

  const apiChanged = Boolean(prev && prev.apiPort !== apiPort)

  let webPort = prev?.webPort
  let webRunning =
    !apiChanged &&
    Boolean(webPort && isProcessAlive(prev?.pids?.web) && (await checkHttp(`http://localhost:${webPort}/`)))

  if (!webRunning) {
    if (prev?.pids?.web) await stopProcess(prev.pids.web)
    webPort = await findFreePort(5173, usedPorts)
  }
  usedPorts.add(webPort)

  const webChanged = Boolean(prev && prev.webPort !== webPort)
  if (webChanged && apiRunning) {
    await stopProcess(prev.pids.api)
    apiRunning = false
  }

  let workerRunning = !pgChanged && Boolean(isProcessAlive(prev?.pids?.worker))
  if (!workerRunning && prev?.pids?.worker) {
    await stopProcess(prev.pids.worker)
  }

  // 3. Escrever arquivos .env da cópia
  const databaseUrl = `postgresql://balcao:balcao@127.0.0.1:${pgPort}/${dbName}`
  const databaseUrlTest = `postgresql://balcao:balcao@127.0.0.1:${pgPort}/${dbName}_test`
  const apiUrl = `http://localhost:${apiPort}`
  const webUrl = `http://localhost:${webPort}`

  const apiRuntimeEnv = {
    DATABASE_URL: databaseUrl,
    DATABASE_URL_TEST: databaseUrlTest,
    JWT_SECRET: `dev-secret-${instanceId}`,
    AI_MODE: 'fake',
    OPENAI_API_KEY: '',
    UPLOAD_DIR: UPLOAD_DIR,
    PORT: String(apiPort),
    CORS_ORIGIN: webUrl,
    TRIAGE_INTERVAL_MS: '2000',
  }

  const apiEnvContent =
    Object.entries(apiRuntimeEnv)
      .map(([k, v]) => `${k}=${v}`)
      .join('\n') + '\n'
  fs.writeFileSync(path.join(API_DIR, '.env'), apiEnvContent, 'utf8')

  const webEnvContent = [`VITE_API_URL=${apiUrl}`, `VITE_PORT=${webPort}`, ''].join('\n')
  fs.writeFileSync(path.join(WEB_DIR, '.env.local'), webEnvContent, 'utf8')

  // 4. Migrations e seed idempotente
  console.log('Aplicando migrations e seed...')
  runChecked(localBin(API_DIR, 'prisma'), ['migrate', 'deploy'], {
    cwd: API_DIR,
    env: { ...process.env, ...apiRuntimeEnv },
  })
  runChecked(localBin(API_DIR, 'tsx'), ['--env-file=.env', 'prisma/seed.ts'], {
    cwd: API_DIR,
    env: { ...process.env, ...apiRuntimeEnv },
  })

  // 5. Subir serviços em background
  const apiLog = path.join(LOGS_DIR, 'api.log')
  const workerLog = path.join(LOGS_DIR, 'worker.log')
  const webLog = path.join(LOGS_DIR, 'web.log')

  let apiPid = apiRunning ? prev.pids.api : null
  let workerPid = workerRunning ? prev.pids.worker : null
  let webPid = webRunning ? prev.pids.web : null

  if (!apiRunning) {
    console.log(`Subindo API em ${apiUrl}...`)
    apiPid = spawnBackground(
      localBin(API_DIR, 'tsx'),
      ['--env-file=.env', 'src/main.ts'],
      API_DIR,
      apiLog,
      apiRuntimeEnv,
    )
  }

  if (!workerRunning) {
    console.log('Subindo worker de triagem...')
    workerPid = spawnBackground(
      localBin(API_DIR, 'tsx'),
      ['--env-file=.env', 'src/jobs/triage-worker.ts'],
      API_DIR,
      workerLog,
      apiRuntimeEnv,
    )
  }

  if (!webRunning) {
    console.log(`Subindo front em ${webUrl}...`)
    webPid = spawnBackground(
      localBin(WEB_DIR, 'vite'),
      ['--port', String(webPort), '--strictPort', '--host', 'localhost'],
      WEB_DIR,
      webLog,
      { VITE_API_URL: apiUrl, VITE_PORT: String(webPort) },
    )
  }

  saveState({
    instanceId,
    composeProject,
    dbName,
    pgPort,
    apiPort,
    webPort,
    uploadDir: UPLOAD_DIR,
    pids: { api: apiPid, worker: workerPid, web: webPid },
  })

  await waitForHttp(`${apiUrl}/api/health`, 30000, apiPid, apiLog, 'API')
  await waitForHttp(`${webUrl}/`, 30000, webPid, webLog, 'Front')
  await sleep(500)
  if (!isProcessAlive(workerPid)) {
    const tail = fs.existsSync(workerLog) ? fs.readFileSync(workerLog, 'utf8').slice(-2000) : ''
    throw new Error(`Worker encerrou inesperadamente.\n${tail}`)
  }

  console.log('')
  console.log('Balcão no ar!')
  console.log(`  API:    ${apiUrl}`)
  console.log(`  Front:  ${webUrl}`)
  console.log(`  Banco:  ${databaseUrl} (banco: ${dbName}, porta: ${pgPort})`)
  console.log(`  Anexos: ${UPLOAD_DIR}`)
}

main().catch((err) => {
  console.error(`Erro na subida: ${err instanceof Error ? err.message : String(err)}`)
  process.exit(1)
})

