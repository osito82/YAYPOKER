import { describe, it, expect, vi, afterEach } from 'vitest'
const WinnerCertificate = require('../winnerCertificate')

// The certificate record must not keep the winner's PIN: the verification
// code is derived once at registration and stored instead.
describe('certificate records do not store the PIN', () => {
  afterEach(() => vi.restoreAllMocks())

  it('registerWinner stores no winnerSecret and returns no PIN', () => {
    const saved = []
    vi.spyOn(WinnerCertificate, 'saveCertificate').mockImplementation((c) => saved.push(c))
    const cert = WinnerCertificate.registerWinner('T1', { name: 'Ana', id: 'id-1', secretCode: '0427', amount: 3000 }, 4)
    expect(saved).toHaveLength(1)
    expect(saved[0]).not.toHaveProperty('winnerSecret')
    expect(JSON.stringify(saved[0])).not.toContain('0427')
    expect(cert).not.toHaveProperty('winnerSecret')
    expect(cert.code).toBe(WinnerCertificate.generateMagicCode('T1', '0427'))
  })

  it('verifies a new record by its stored code', () => {
    const code = WinnerCertificate.generateMagicCode('T2', '1111')
    vi.spyOn(WinnerCertificate, 'loadCertificates').mockReturnValue([
      { torneoId: 'T2', winnerName: 'Bo', date: 'd', totalPlayers: 3, chipsWon: 10, verified: true, code },
    ])
    expect(WinnerCertificate.verifyCertificate('T2', code).valid).toBe(true)
    expect(WinnerCertificate.verifyCertificate('T2', code === '0000' ? '0001' : '0000').valid).toBe(false)
  })

  it('still verifies a legacy record that only has winnerSecret', () => {
    vi.spyOn(WinnerCertificate, 'loadCertificates').mockReturnValue([
      { torneoId: 'T3', winnerName: 'Cy', date: 'd', totalPlayers: 2, chipsWon: 5, verified: true, winnerSecret: '2222' },
    ])
    const code = WinnerCertificate.generateMagicCode('T3', '2222')
    expect(WinnerCertificate.verifyCertificate('T3', code).valid).toBe(true)
  })

  it('a record without code or secret never verifies (no undefined match)', () => {
    vi.spyOn(WinnerCertificate, 'loadCertificates').mockReturnValue([{ torneoId: 'T4' }])
    expect(WinnerCertificate.verifyCertificate('T4', undefined).valid).toBe(false)
    expect(WinnerCertificate.verifyCertificate('T4', '0000').valid).toBe(false)
  })
})
