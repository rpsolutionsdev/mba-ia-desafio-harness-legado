import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

const onlyArg = process.argv.find((a) => a.startsWith('--only='))
const enabledGates = onlyArg
  ? new Set(onlyArg.slice('--only='.length).split(',').map((s) => s.trim()))
  : null

function isEnabled(id) {
  return !enabledGates || enabledGates.has(id)
}

function toRel(filePath, baseDir = ROOT) {
  const abs = path.isAbsolute(filePath) ? filePath : path.resolve(baseDir, filePath)
  return path.relative(ROOT, abs).split(path.sep).join('/')
}

function localBin(pkgDir, binName) {
  const ext = process.platform === 'win32' ? '.cmd' : ''
  return path.join(pkgDir, 'node_modules', '.bin', `${binName}${ext}`)
}

function runCmd(command, args, cwd = ROOT) {
  const isCmd = process.platform === 'win32' && command.toLowerCase().endsWith('.cmd')
  return spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
    shell: isCmd,
  })
}

function walkTsFiles(dir) {
  const files = []
  if (!fs.existsSync(dir)) return files
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...walkTsFiles(full))
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      files.push(full)
    }
  }
  return files
}

const violations = []
function addViolation(id, target, detail = '') {
  const line = detail ? `${id} ${target} ${detail}` : `${id} ${target}`
  if (!violations.includes(line)) {
    violations.push(line)
  }
}

// G1: TypeScript typecheck em api/ e web/
function checkG1() {
  for (const dirName of ['api', 'web']) {
    const pkgDir = path.join(ROOT, dirName)
    const tscBin = localBin(pkgDir, 'tsc')
    const res = runCmd(tscBin, ['--noEmit', '-p', 'tsconfig.json', '--pretty', 'false'], pkgDir)
    if (res.status !== 0) {
      const output = `${res.stdout || ''}\n${res.stderr || ''}`
      let found = false
      for (const line of output.split(/\r?\n/)) {
        const m = line.match(/^([^\s(][^(]*?\.(?:ts|tsx|mts|cts))\(\d+,\d+\):\s*error\s+TS\d+:/i)
        if (m) {
          found = true
          addViolation('G1', toRel(m[1], pkgDir))
        }
      }
      if (!found) {
        addViolation('G1', `${dirName}/tsconfig.json`, '(typecheck falhou)')
      }
    }
  }
}

// G2 + G5: ESLint (lint + env restriction via AST)
function checkG2AndG5() {
  const eslintBin = localBin(ROOT, 'eslint')
  const res = runCmd(eslintBin, ['--format', 'json', '--max-warnings', '0', 'api/src', 'web/src'], ROOT)
  let parsed = null
  try {
    const out = (res.stdout || '').trim()
    const jsonStart = out.indexOf('[')
    if (jsonStart !== -1) {
      parsed = JSON.parse(out.slice(jsonStart))
    }
  } catch {
    parsed = null
  }

  if (Array.isArray(parsed)) {
    for (const fileResult of parsed) {
      const rel = toRel(fileResult.filePath)
      for (const msg of fileResult.messages || []) {
        if (typeof msg.message === 'string' && msg.message.startsWith('[G5]')) {
          if (isEnabled('G5')) addViolation('G5', rel)
        } else if (msg.severity >= 1) {
          if (isEnabled('G2')) addViolation('G2', rel)
        }
      }
    }
  } else if (res.status !== 0) {
    if (isEnabled('G2')) addViolation('G2', 'eslint.config.mjs', '(falha ao executar eslint)')
  }
}

// G3: Testes unitários da API (api/src/**/*.test.ts)
function checkG3() {
  const apiDir = path.join(ROOT, 'api')
  const vitestBin = localBin(apiDir, 'vitest')
  const tmpReport = path.join(os.tmpdir(), `balcao-vitest-${process.pid}-${Date.now()}.json`)
  try {
    const res = runCmd(vitestBin, ['run', '--reporter=json', `--outputFile=${tmpReport}`], apiDir)
    if (res.status !== 0) {
      let found = false
      try {
        if (fs.existsSync(tmpReport)) {
          const report = JSON.parse(fs.readFileSync(tmpReport, 'utf8'))
          for (const suite of report.testResults || []) {
            if (suite.status === 'failed') {
              found = true
              addViolation('G3', toRel(suite.name, apiDir))
            }
          }
        }
      } catch {
        // fallback abaixo
      }
      if (!found) {
        const combined = `${res.stdout || ''}\n${res.stderr || ''}`
        const regex = /((?:api\/)?src\/[^\s:'")]+?\.test\.ts)/g
        let match
        while ((match = regex.exec(combined)) !== null) {
          found = true
          const p = match[1].startsWith('api/') ? match[1] : `api/${match[1]}`
          addViolation('G3', p)
        }
      }
      if (!found) {
        addViolation('G3', 'api/src', '(testes unitários falharam)')
      }
    }
  } finally {
    fs.rmSync(tmpReport, { force: true })
  }
}

// G4, G6, G7, G8, G9: dependency-cruiser
function checkDepCruiser() {
  const depBin = localBin(ROOT, 'depcruise')
  const res = runCmd(
    depBin,
    ['--config', '.dependency-cruiser.cjs', '--output-type', 'json', 'api/src', 'web/src'],
    ROOT,
  )
  let report = null
  try {
    const out = (res.stdout || '').trim()
    const jsonStart = out.indexOf('{')
    if (jsonStart !== -1) {
      report = JSON.parse(out.slice(jsonStart))
    }
  } catch {
    report = null
  }

  if (report?.summary?.violations) {
    for (const v of report.summary.violations) {
      const ruleId = v.rule?.name
      if (!ruleId || !isEnabled(ruleId)) continue
      const fromRel = toRel(v.from)
      addViolation(ruleId, fromRel)
      if (ruleId === 'G9' && Array.isArray(v.cycle)) {
        for (const step of v.cycle) {
          const stepName = typeof step === 'string' ? step : step?.name
          if (stepName) addViolation('G9', toRel(stepName))
        }
      }
    }
  } else if (res.status !== 0) {
    addViolation('G4', '.dependency-cruiser.cjs', '(falha ao executar dependency-cruiser)')
  }
}

// G10: Knip (arquivos, exports e dependências sem uso em api/ e web/)
function checkG10() {
  const knipBin = localBin(ROOT, 'knip')
  const res = runCmd(knipBin, ['--config', 'knip.json', '--reporter', 'json'], ROOT)
  let report = null
  try {
    const out = (res.stdout || '').trim()
    const jsonStart = out.indexOf('{')
    if (jsonStart !== -1) {
      report = JSON.parse(out.slice(jsonStart))
    }
  } catch {
    report = null
  }

  if (report) {
    for (const unusedFile of report.files || []) {
      const rel = toRel(unusedFile)
      if (rel.startsWith('api/') || rel.startsWith('web/')) {
        addViolation('G10', rel)
      }
    }
    for (const issue of report.issues || []) {
      const rel = toRel(issue.file)
      if (!rel.startsWith('api/') && !rel.startsWith('web/')) continue

      for (const dep of issue.dependencies || []) {
        addViolation('G10', rel, dep.name)
      }
      for (const dep of issue.devDependencies || []) {
        addViolation('G10', rel, dep.name)
      }
      for (const dep of issue.optionalPeerDependencies || []) {
        addViolation('G10', rel, dep.name)
      }
      for (const dep of issue.unlisted || []) {
        addViolation('G10', rel, dep.name)
      }
      for (const exp of issue.exports || []) {
        addViolation('G10', rel, exp.name)
      }
      for (const exp of issue.types || []) {
        addViolation('G10', rel, exp.name)
      }
      for (const exp of issue.nsExports || []) {
        addViolation('G10', rel, exp.name)
      }
      for (const exp of issue.nsTypes || []) {
        addViolation('G10', rel, exp.name)
      }
      for (const exp of issue.duplicates || []) {
        addViolation('G10', rel, Array.isArray(exp) ? exp.map((e) => e.name).join(',') : exp.name)
      }
    }
  } else if (res.status !== 0) {
    addViolation('G10', 'knip.json', '(falha ao executar knip)')
  }
}

// G11 (regra própria): Sem URLs locais fixas (localhost:<porta> / 127.0.0.1:<porta>) nem /tmp/balcao fora de config/
function checkG11() {
  const pattern = /(?:https?:\/\/(?:localhost|127\.0\.0\.1):\d+|\/tmp\/balcao)/
  const dirs = [path.join(ROOT, 'api', 'src'), path.join(ROOT, 'web', 'src')]
  for (const dir of dirs) {
    for (const file of walkTsFiles(dir)) {
      const rel = toRel(file)
      if (rel.startsWith('api/src/config/') || rel.startsWith('web/src/config/')) continue
      const content = fs.readFileSync(file, 'utf8')
      if (pattern.test(content)) {
        addViolation('G11', rel)
      }
    }
  }
}

// G12 (regra própria): Proibido comentários de supressão (eslint-disable, @ts-ignore, @ts-expect-error, @ts-nocheck)
function checkG12() {
  const pattern = /(?:eslint-disable|@ts-ignore|@ts-expect-error|@ts-nocheck)/
  const dirs = [path.join(ROOT, 'api', 'src'), path.join(ROOT, 'web', 'src')]
  for (const dir of dirs) {
    for (const file of walkTsFiles(dir)) {
      const rel = toRel(file)
      const content = fs.readFileSync(file, 'utf8')
      if (pattern.test(content)) {
        addViolation('G12', rel)
      }
    }
  }
}

if (isEnabled('G1')) checkG1()
if (isEnabled('G2') || isEnabled('G5')) checkG2AndG5()
if (isEnabled('G3')) checkG3()
if (['G4', 'G6', 'G7', 'G8', 'G9'].some(isEnabled)) checkDepCruiser()
if (isEnabled('G10')) checkG10()
if (isEnabled('G11')) checkG11()
if (isEnabled('G12')) checkG12()

if (violations.length > 0) {
  console.log('Violações encontradas:')
  for (const v of violations) {
    console.log(v)
  }
  process.exit(1)
}

console.log('Todos os gates passaram.')
process.exit(0)

