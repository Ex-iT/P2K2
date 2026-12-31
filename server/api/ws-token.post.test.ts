import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchMock = vi.fn()
const setResponseHeader = vi.fn()

let handler: (event: unknown) => Promise<{ token: string }>

beforeAll(async () => {
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('setResponseHeader', setResponseHeader)
  vi.stubGlobal('createError', (options: { statusCode: number, statusMessage: string }) => {
    const error = new Error(options.statusMessage) as Error & { statusCode: number }
    error.statusCode = options.statusCode
    return error
  })

  const mod = await import('./ws-token.post')
  handler = mod.default as unknown as (event: unknown) => Promise<{ token: string }>
})

beforeEach(() => {
  fetchMock.mockReset()
  setResponseHeader.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('setResponseHeader', setResponseHeader)
  vi.stubGlobal('createError', (options: { statusCode: number, statusMessage: string }) => {
    const error = new Error(options.statusMessage) as Error & { statusCode: number }
    error.statusCode = options.statusCode
    return error
  })
})

function mockResponse(body: unknown, init: { ok?: boolean, status?: number } = {}) {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => body,
  } as Response
}

describe('ws-token.post', () => {
  it('requests a token with the livep2000 origin and returns it uncached', async () => {
    fetchMock.mockResolvedValue(mockResponse({ token: 'guest-jwt' }))
    const event = {}

    await expect(handler(event)).resolves.toEqual({ token: 'guest-jwt' })

    expect(setResponseHeader).toHaveBeenCalledWith(event, 'Cache-Control', 'no-store')
    expect(fetchMock).toHaveBeenCalledWith('https://www.livep2000.nl/monitor-sessie/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': 'https://www.livep2000.nl',
        'Referer': 'https://www.livep2000.nl/monitor/',
      },
      body: '{}',
    })
  })

  it('throws when the upstream endpoint responds with an error', async () => {
    fetchMock.mockResolvedValue(mockResponse({}, { ok: false, status: 403 }))

    await expect(handler({})).rejects.toMatchObject({
      statusCode: 502,
      message: 'WebSocket token endpoint responded with 403',
    })
  })

  it('throws when the upstream response has no token', async () => {
    fetchMock.mockResolvedValue(mockResponse({}))

    await expect(handler({})).rejects.toMatchObject({
      statusCode: 502,
      message: 'WebSocket token missing from response',
    })
  })

  it('throws when the upstream request fails', async () => {
    fetchMock.mockRejectedValue(new Error('network down'))

    await expect(handler({})).rejects.toMatchObject({
      statusCode: 502,
      message: 'Unable to request WebSocket token',
    })
  })
})
