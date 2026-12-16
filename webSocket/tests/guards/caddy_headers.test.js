import { describe, it, expect } from 'vitest'
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')

// GUARD (OPS-004 AC-04): production responses carry the security headers,
// and the CSP allows exactly the inline script that client/index.html has.
const ROOT = path.resolve(__dirname, '../../..')
const caddy = fs.readFileSync(path.join(ROOT, 'Caddyfile'), 'utf8')

const block = (name) => {
  const start = caddy.indexOf(`\n${name} {`)
  if (start === -1) return ''
  let depth = 0
  for (let i = caddy.indexOf('{', start); i < caddy.length; i++) {
    if (caddy[i] === '{') depth++
    if (caddy[i] === '}' && --depth === 0) return caddy.slice(start, i + 1)
  }
  return ''
}

describe('GUARD: Caddy security headers', () => {
  const headers = block('(security_headers)')

  it.each([
    'Strict-Transport-Security "max-age=31536000"',
    'X-Content-Type-Options "nosniff"',
    'Referrer-Policy "strict-origin-when-cross-origin"',
    'X-Frame-Options "DENY"',
    '-X-Powered-By',
  ])('security_headers sets %s', (h) => {
    expect(headers).toContain(h)
  })

  it('keeps the microphone available to the page (voice chat)', () => {
    expect(headers).toMatch(/Permissions-Policy "[^"]*microphone=\(self\)/)
  })

  it.each(['yaypoker.com', 'www.yaypoker.com', 'yaypoker.com:8888, www.yaypoker.com:8888'])(
    '%s imports security_headers',
    (site) => {
      expect(block(site)).toContain('import security_headers')
    },
  )

  it('the page host sends the CSP (report-only)', () => {
    expect(block('yaypoker.com')).toContain('import csp_report_only')
  })

  it('the CSP hash matches every inline script in client/index.html', () => {
    const html = fs.readFileSync(path.join(ROOT, 'client/index.html'), 'utf8')
    const csp = block('(csp_report_only)')
    const inline = [...html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)].filter(
      (m) => !/\bsrc=|application\/ld\+json/.test(m[1] || ''),
    )
    expect(inline.length).toBeGreaterThan(0)
    for (const m of inline) {
      const hash = 'sha256-' + createHash('sha256').update(m[2]).digest('base64')
      expect(csp, `index.html inline script changed: update ${hash} in the Caddyfile`).toContain(`'${hash}'`)
    }
  })

  it('the CSP allows no third-party host besides Google Analytics', () => {
    const hosts = [...block('(csp_report_only)').matchAll(/https:\/\/([^\s;'"]+)/g)].map((m) => m[1])
    const foreign = hosts.filter(
      (h) => !/^(yaypoker\.com(:8888)?|www\.googletagmanager\.com|\*\.google-analytics\.com|\*\.analytics\.google\.com)$/.test(h),
    )
    expect(foreign).toEqual([])
  })
})
