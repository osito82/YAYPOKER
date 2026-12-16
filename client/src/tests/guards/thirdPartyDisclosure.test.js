import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import en from '../../locales/en.json'
import es from '../../locales/es.json'

// GUARD (P0-5): every third-party service the browser is made to contact
// (scripts, stylesheets, fonts, images) must be disclosed in the privacy
// policy in both languages, and the policy must not deny analytics while an
// analytics script is loaded. A new external resource fails this test until
// it is added to KNOWN_SERVICES and to the policy text.
const ROOT = resolve(__dirname, '../../..') // client/
const OWN_HOSTS = ['yaypoker.com', 'www.yaypoker.com']

// host -> the words the policy must contain to disclose it
const KNOWN_SERVICES = {
  'www.googletagmanager.com': { name: 'Google Analytics', analytics: true },
  'www.google-analytics.com': { name: 'Google Analytics', analytics: true },
  'fonts.googleapis.com': { name: 'Google Fonts' },
  'fonts.gstatic.com': { name: 'Google Fonts' },
  'www.transparenttextures.com': { name: 'transparenttextures.com' },
}

const files = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return f === 'tests' ? [] : files(p)
    return /\.(vue|js|css|html)$/.test(f) ? [p] : []
  })

// Resource loads only, not navigation links (<a href>, canonical, og:url).
const RESOURCE_PATTERNS = [
  /script\.src\s*=\s*['"`]https:\/\/([^/'"`]+)/g,
  /<script[^>]+src=["']https:\/\/([^/"']+)/g,
  /<link[^>]+rel=["'](?:stylesheet|preconnect|preload)["'][^>]+href=["']https:\/\/([^/"']+)/g,
  /<img[^>]+src=["']https:\/\/([^/"']+)/g,
  /url\(\s*['"]?https:\/\/([^/'")]+)/g,
]

const externalHosts = () => {
  const found = new Map()
  for (const f of [...files(join(ROOT, 'src')), join(ROOT, 'index.html')]) {
    const text = readFileSync(f, 'utf8')
    for (const re of RESOURCE_PATTERNS)
      for (const m of text.matchAll(re))
        if (!OWN_HOSTS.includes(m[1])) found.set(m[1], f.replace(ROOT + '/', ''))
  }
  return found
}

const policyText = (dict) => JSON.stringify(dict.pages?.privacy ?? {}).toLowerCase()
const DENIES_ANALYTICS =
  /(does not use|no utiliza|no usa)[^.]*(analytic|anal[ií]tica|an[aá]lisis de terceros)/i

describe('GUARD: third-party resources are disclosed in the privacy policy', () => {
  const hosts = externalHosts()

  it('every external host is a known, reviewed service', () => {
    const unknown = [...hosts].filter(([h]) => !KNOWN_SERVICES[h]).map(([h, f]) => `${h} (${f})`)
    expect(unknown).toEqual([])
  })

  for (const [lang, dict] of [['en', en], ['es', es]]) {
    it(`[${lang}] the policy names every service the page loads`, () => {
      const text = policyText(dict)
      const undisclosed = [...hosts.keys()]
        .map((h) => KNOWN_SERVICES[h]?.name ?? h)
        .filter((name) => !text.includes(name.toLowerCase()))
      expect([...new Set(undisclosed)]).toEqual([])
    })

    it(`[${lang}] the policy does not deny analytics while an analytics script loads`, () => {
      const loadsAnalytics = [...hosts.keys()].some((h) => KNOWN_SERVICES[h]?.analytics)
      if (!loadsAnalytics) return
      const denials = Object.values(dict.pages?.privacy ?? {}).filter(
        (t) => typeof t === 'string' && DENIES_ANALYTICS.test(t),
      )
      expect(denials).toEqual([])
    })
  }
})
