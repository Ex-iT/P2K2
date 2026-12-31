import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WS_URL } from '~/config'

const { fetchMock } = vi.hoisted(() => ({
  fetchMock: vi.fn(),
}))

mockNuxtImport('$fetch', () => fetchMock)

const GUEST_RAD = [
  '1gp7nj3',
  '1ug4yd3',
  'ydb931',
  '1pv5ur3',
  '3',
  '13vwye8',
  '0',
  '0',
  '0',
  '0',
]

const RAW_ALERT = {
  SPI: 2612311056360302,
  DII: 2,
  LAT: null,
  LON: null,
  REI: 2,
  TXT: 'A1 testmelding',
  capcodes: [
    { CPI: 123, CTT: 'MKA Ambulance' },
  ],
}

class MockWebSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  static instances: MockWebSocket[] = []

  readonly url: string
  readyState = MockWebSocket.CONNECTING
  sent: string[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: ((event: unknown) => void) | null = null

  constructor(url: string) {
    this.url = url
    MockWebSocket.instances.push(this)
  }

  send(data: string) {
    if (this.readyState !== MockWebSocket.OPEN) {
      throw new Error('WebSocket is not open')
    }
    this.sent.push(data)
  }

  close() {
    this.readyState = MockWebSocket.CLOSED
    this.onclose?.()
  }

  open() {
    this.readyState = MockWebSocket.OPEN
    this.onopen?.()
  }

  receive(data: unknown) {
    this.onmessage?.({
      data: typeof data === 'string'
        ? data
        : JSON.stringify(data),
    })
  }

  sentMessages(): unknown[] {
    return this.sent.map(message => JSON.parse(message))
  }
}

async function loadSocket() {
  const { useSocket } = await import('./useSocket')
  return useSocket()
}

function authenticate(ws: MockWebSocket) {
  ws.receive({
    COM: 7,
    CST: 15,
    USN: 'gast',
    RAD: GUEST_RAD,
  })
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  MockWebSocket.instances = []
  fetchMock.mockReset()
  fetchMock.mockResolvedValue({ token: 'guest-jwt' })
  vi.stubGlobal('WebSocket', MockWebSocket)
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useSocket', () => {
  it('fetches a token and authenticates with it on open', async () => {
    const socket = await loadSocket()

    await socket.connect()

    expect(fetchMock).toHaveBeenCalledWith('/api/ws-token', { method: 'POST' })
    expect(MockWebSocket.instances).toHaveLength(1)

    const ws = MockWebSocket.instances[0]!
    expect(ws.url).toBe(WS_URL)
    expect(socket.status.value).toBe('CONNECTING')

    ws.open()

    expect(socket.status.value).toBe('OPEN')
    expect(ws.sentMessages()).toEqual([
      { COM: 6, TYP: 'JWT', JWT: 'guest-jwt' },
    ])
  })

  it('queues region requests until authentication and sends a full RAD with SPI 0', async () => {
    const socket = await loadSocket()
    socket.requestRegionData([
      { 0: '1gp7njy', 5: 'qug174' },
    ])

    await socket.connect()
    const ws = MockWebSocket.instances[0]!
    ws.open()

    expect(ws.sentMessages()).toEqual([
      { COM: 6, TYP: 'JWT', JWT: 'guest-jwt' },
    ])

    authenticate(ws)

    expect(ws.sentMessages()).toEqual([
      { COM: 6, TYP: 'JWT', JWT: 'guest-jwt' },
      {
        COM: 12,
        RAD: {
          0: '1gp7njy',
          1: '0',
          2: '0',
          3: '0',
          4: '0',
          5: 'qug174',
          6: '0',
          7: '0',
          8: '0',
          9: '0',
        },
        SPI: 0,
      },
    ])
  })

  it('sends region updates directly after authentication', async () => {
    const socket = await loadSocket()
    await socket.connect()
    const ws = MockWebSocket.instances[0]!
    ws.open()
    authenticate(ws)

    socket.requestRegionData({ 0: '1gp7obi', 5: 'qug17k' })

    expect(ws.sentMessages().at(-1)).toMatchObject({
      COM: 12,
      RAD: { 0: '1gp7obi', 5: 'qug17k' },
      SPI: 0,
    })
  })

  it('adds timeline arrays and COM 13 data to the items list', async () => {
    const socket = await loadSocket()
    await socket.connect()
    const ws = MockWebSocket.instances[0]!
    ws.open()
    authenticate(ws)

    ws.receive([RAW_ALERT])
    expect(socket.newCount.value).toBe(1)
    expect(socket.items.value).toHaveLength(1)
    expect(socket.items.value[0]).toMatchObject({
      title: 'A1 testmelding',
      description: 'MKA Ambulance',
      priority: 'p1',
      lat: null,
      lon: null,
    })

    ws.receive({
      COM: 13,
      data: [
        { ...RAW_ALERT, SPI: 2612311057000202, TXT: 'A2 tweede' },
      ],
    })
    expect(socket.newCount.value).toBe(1)
    expect(socket.items.value).toHaveLength(2)
    expect(socket.items.value[0]?.title).toBe('A2 tweede')
  })

  it('ignores no-result markers without setting an error', async () => {
    const socket = await loadSocket()
    await socket.connect()
    const ws = MockWebSocket.instances[0]!
    ws.open()
    authenticate(ws)

    ws.receive('X')
    ws.receive({ COM: 40 })
    ws.receive({ COM: 29 })

    expect(socket.items.value).toEqual([])
    expect(socket.error.value).toBeNull()
  })

  it('closes and reports an error when authentication is rejected', async () => {
    const socket = await loadSocket()
    await socket.connect()
    const ws = MockWebSocket.instances[0]!
    ws.open()

    ws.receive({ COM: 7, CST: 7 })

    expect(ws.readyState).toBe(MockWebSocket.CLOSED)
    expect(socket.error.value?.message).toBe('WebSocket authentication failed (state 7)')
  })

  it('reconnects with a fresh token after the connection closes', async () => {
    const socket = await loadSocket()
    await socket.connect()
    const first = MockWebSocket.instances[0]!
    first.open()
    authenticate(first)

    fetchMock.mockResolvedValue({ token: 'fresh-jwt' })
    first.close()
    expect(socket.status.value).toBe('CLOSED')

    await vi.advanceTimersByTimeAsync(1000)
    await flushPromises()

    expect(MockWebSocket.instances).toHaveLength(2)
    const second = MockWebSocket.instances[1]!
    second.open()
    expect(second.sentMessages()).toEqual([
      { COM: 6, TYP: 'JWT', JWT: 'fresh-jwt' },
    ])
  })

  it('reports an error when the token request fails', async () => {
    const socket = await loadSocket()
    fetchMock.mockRejectedValue(new Error('token unavailable'))

    await socket.connect()

    expect(socket.status.value).toBe('CLOSED')
    expect(socket.error.value?.message).toBe('token unavailable')
    expect(MockWebSocket.instances).toHaveLength(0)
  })

  it('does not reconnect after an explicit disconnect', async () => {
    const socket = await loadSocket()
    await socket.connect()
    const ws = MockWebSocket.instances[0]!
    ws.open()

    socket.disconnect()
    await vi.advanceTimersByTimeAsync(5000)

    expect(socket.status.value).toBe('CLOSED')
    expect(MockWebSocket.instances).toHaveLength(1)
  })
})
