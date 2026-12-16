import { describe, it, expect } from 'vitest'
const fs = require('node:fs')
const path = require('node:path')

// GUARD (P0-6, confirmed in production 2026-12-16): a Dockerfile that does `COPY . .` bakes every file of its
// build context into the image unless .dockerignore excludes it.
// Contexts come from docker-compose-prod.yml. Secret files are only
// stat-ed here, never read.
const ROOT = path.resolve(__dirname, '../../..')
const CONTEXTS = ['webSocket', 'bot', 'client']
const SECRET_PATTERNS = [/^\.env$/, /^\.env\..+/, /key.*\.json$/i]
const isExample = (f) => /\.example$/.test(f)

const ignoreRules = (ctx) => {
  const f = path.join(ROOT, ctx, '.dockerignore')
  if (!fs.existsSync(f)) return null
  return fs.readFileSync(f, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
}

// Minimal .dockerignore matcher for top-level names (enough for .env files).
const ignored = (rules, name) => {
  let out = false
  for (const r of rules) {
    const neg = r.startsWith('!')
    const pat = (neg ? r.slice(1) : r).replace(/^\.?\//, '').replace(/\/$/, '')
    const re = new RegExp('^' + pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*') + '$')
    if (re.test(name)) out = !neg
  }
  return out
}

describe('GUARD: secret files stay out of Docker images', () => {
  for (const ctx of CONTEXTS) {
    const dockerfile = path.join(ROOT, ctx, 'Dockerfile')
    if (!fs.existsSync(dockerfile)) continue
    const copiesAll = /^\s*COPY\s+\.\s+\.?/m.test(fs.readFileSync(dockerfile, 'utf8'))

    it(`[${ctx}] every secret-looking file in the build context is excluded`, () => {
      const secrets = fs.readdirSync(path.join(ROOT, ctx))
        .filter((f) => SECRET_PATTERNS.some((p) => p.test(f)) && !isExample(f))
      const rules = ignoreRules(ctx) || []
      const baked = copiesAll ? secrets.filter((f) => !ignored(rules, f)) : []
      expect(baked, `would be copied into the ${ctx} image`).toEqual([])
    })

    it(`[${ctx}] has a .dockerignore when the Dockerfile copies the whole context`, () => {
      if (copiesAll) expect(ignoreRules(ctx), `${ctx}/.dockerignore missing`).not.toBeNull()
    })
  }
})

// GUARD: once .env stops being baked into the image, every variable the code
// reads must reach the container at runtime through docker-compose-prod.yml
// (`environment:` or `env_file:`); otherwise mail/bots silently break.
const SOURCES = {
  websocket: ['webSocket/app.js', 'webSocket/mailer.js', 'webSocket/constants.js', 'webSocket/match.js'],
  bot: ['bot/bot.js'],
}
const envReads = (files) => {
  const names = new Set()
  for (const f of files) {
    const full = path.join(ROOT, f)
    if (!fs.existsSync(full)) continue
    for (const m of fs.readFileSync(full, 'utf8').matchAll(/process\.env\.([A-Z0-9_]+)/g)) names.add(m[1])
  }
  return [...names].sort()
}
// Text block of one service in the compose file (2-space indented YAML).
const serviceBlock = (yml, name) => {
  const lines = yml.split('\n')
  const start = lines.findIndex((l) => l === `  ${name}:`)
  if (start === -1) return ''
  const end = lines.findIndex((l, i) => i > start && /^ {2}\S/.test(l))
  return lines.slice(start, end === -1 ? undefined : end).join('\n')
}

describe('GUARD: production containers get their configuration at runtime', () => {
  const yml = fs.readFileSync(path.join(ROOT, 'docker-compose-prod.yml'), 'utf8')
  for (const [service, files] of Object.entries(SOURCES)) {
    it(`[${service}] every process.env variable the code reads is provided by compose`, () => {
      const block = serviceBlock(yml, service)
      expect(block, `service ${service} not found`).not.toBe('')
      if (/^\s+env_file:/m.test(block)) return
      const missing = envReads(files).filter((n) => !new RegExp(`^\\s+-\\s*${n}=`, 'm').test(block))
      expect(missing, `${service} relies on a baked .env for these`).toEqual([])
    })
  }
})
