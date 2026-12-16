import { describe, it, expect, beforeAll, afterAll } from 'vitest'
const { server } = require('../app')
import { listen } from './helpers/tableClient'

// OPS-004 AC-05: the API does not advertise its framework.
describe('OPS-004 HTTP response headers', () => {
  let instance
  beforeAll(async () => {
    instance = await listen(server)
  })
  afterAll(() => new Promise((resolve) => instance.close(resolve)))

  it('sends no X-Powered-By header', async () => {
    const res = await fetch(`http://localhost:${instance.address().port}/health`)
    expect(res.status).toBeLessThan(500)
    expect(res.headers.get('x-powered-by')).toBeNull()
  })
})
