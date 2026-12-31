import type { RADMap, RawTimelineData, TimelineAlert, WSResponse } from '~/shared/types/websocket'
import { MAX_ITEMS, WS_AUTH_RESPONSE, WS_TOKEN_ENDPOINT, WS_URL } from '~/config'
import { parseDataToItems } from '~/utils/parseDataToItems'
import { combineRADs } from '~/utils/radixUtils'

/**
 * WebSocket connection status
 */
type WSStatus = 'CLOSED' | 'OPEN' | 'CONNECTING'

// State management
const items = ref<TimelineAlert[]>([])
const newCount = ref(0)
const status = ref<WSStatus>('CLOSED')
const error = ref<Error | null>(null)

// Livep2000 authenticates connections with a short-lived guest JWT
let isAuthenticated = false

// Pending region data waiting for authentication
let pendingRegionData: RADMap[] | null = null

// WebSocket instance
let wsInstance: WebSocket | null = null
let reconnectAttempts = 0
let reconnectTimeout: ReturnType<typeof setTimeout> | null = null
let pingTimeout: ReturnType<typeof setTimeout> | null = null
let shouldReconnect = true
// Incremented on each connect/disconnect so an in-flight token request can be ignored
let connectionGeneration = 0

const MAX_RECONNECT_ATTEMPTS = 3
const RECONNECT_DELAY = 1000
const PING_INTERVAL = 5 * 60 * 1000

/**
 * Fetches a guest JWT from livep2000.nl through our server proxy
 * (the upstream endpoint rejects cross-origin requests).
 */
async function fetchToken(): Promise<string> {
  const response = await $fetch<{ token?: string }>(WS_TOKEN_ENDPOINT, { method: 'POST' })
  if (!response?.token) {
    throw new Error('No WebSocket token received')
  }
  return response.token
}

/**
 * Adds timeline data to the state
 */
function handleTimelineData(data: RawTimelineData[]) {
  newCount.value = data.length
  items.value.unshift(...parseDataToItems(data))

  // Keep only the most recent items
  if (items.value.length > MAX_ITEMS * 2) {
    items.value = items.value.slice(0, MAX_ITEMS * 2)
  }
}

/**
 * Parses and processes incoming WebSocket data
 */
function processIncomingData(data: string) {
  // "X" means the server has no messages for the current selection
  if (data === 'X') {
    return
  }

  try {
    const parsedData = JSON.parse(data) as RawTimelineData[] | WSResponse

    if (Array.isArray(parsedData)) {
      // Timeline data received
      handleTimelineData(parsedData)
    } else {
      // Handle WebSocket response messages
      handleWsResponse(parsedData)
    }
  } catch (err) {
    console.error('Failed to parse WebSocket data:', err)
    error.value = err instanceof Error ? err : new Error('Unknown error parsing WebSocket data')
  }
}

/**
 * Handles WebSocket response messages based on COM codes
 */
function handleWsResponse(response: WSResponse) {
  switch (response.COM) {
    case WS_AUTH_RESPONSE: {
      // CST 10 = member, 15 = guest. Anything else means the JWT was rejected
      if (response.CST !== undefined && response.CST !== 10 && response.CST !== 15) {
        error.value = new Error(`WebSocket authentication failed (state ${response.CST})`)
        wsInstance?.close()
        return
      }

      isAuthenticated = true
      reconnectAttempts = 0

      // Auth complete - send any pending region data
      if (pendingRegionData) {
        const data = pendingRegionData
        pendingRegionData = null
        sendRegionData(data)
      }
      break
    }
    case 13:
      // DATr: calls pushed in response to a data request
      if (Array.isArray(response.data)) {
        handleTimelineData(response.data)
      }
      break
    case 25:
      // GRAc: server is restarting, the connection will be closed by the server
      break
    case 29:
    case 39:
      // Keep-alive / ping response
      break
    case 40:
      // EMPc: no messages for the current selection
      break
    default:
      break
  }
}

/**
 * Sends a message through the WebSocket connection
 */
function sendWsMessage(message: object) {
  if (wsInstance && wsInstance.readyState === WebSocket.OPEN) {
    wsInstance.send(JSON.stringify(message))
  } else {
    console.warn('WebSocket is not open, unable to send message')
  }
}

/**
 * Clears the client-side timeline items
 */
function clearItems() {
  items.value = []
  newCount.value = 0
}

/**
 * Clears session data (call on logout)
 */
function clearSession() {
  isAuthenticated = false
  pendingRegionData = null
}

/**
 * Clears the keep-alive ping timer
 */
function clearPing() {
  if (pingTimeout) {
    clearTimeout(pingTimeout)
    pingTimeout = null
  }
}

/**
 * Sends a ping after a period of inactivity to keep the connection open
 */
function schedulePing() {
  clearPing()
  pingTimeout = setTimeout(() => {
    sendWsMessage({ COM: 38 })
    schedulePing()
  }, PING_INTERVAL)
}

/**
 * Schedules a reconnection attempt
 */
function scheduleReconnect() {
  if (!shouldReconnect) {
    return
  }

  if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    error.value = new Error('Max reconnection attempts reached')
    return
  }

  reconnectAttempts++
  reconnectTimeout = setTimeout(() => {
    reconnectTimeout = null
    connect()
  }, RECONNECT_DELAY)
}

/**
 * Establishes WebSocket connection with automatic reconnection
 */
async function connect() {
  if (wsInstance && (wsInstance.readyState === WebSocket.OPEN || wsInstance.readyState === WebSocket.CONNECTING)) {
    return
  }
  if (status.value === 'CONNECTING') {
    return
  }

  // Reset reconnect attempts if manually reconnecting after max attempts
  if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    reconnectAttempts = 0
  }

  shouldReconnect = true
  const generation = ++connectionGeneration
  status.value = 'CONNECTING'
  error.value = null

  let token: string
  try {
    token = await fetchToken()
  } catch (err) {
    if (generation !== connectionGeneration) {
      return
    }
    console.error('Failed to fetch WebSocket token:', err)
    status.value = 'CLOSED'
    error.value = err instanceof Error ? err : new Error('Failed to fetch WebSocket token')
    scheduleReconnect()
    return
  }

  if (generation !== connectionGeneration) {
    return
  }

  try {
    const ws = new WebSocket(WS_URL)
    wsInstance = ws

    ws.onopen = () => {
      if (ws !== wsInstance) {
        return
      }
      status.value = 'OPEN'
      isAuthenticated = false
      schedulePing()
      sendWsMessage({ COM: 6, TYP: 'JWT', JWT: token })
    }

    ws.onmessage = (event) => {
      if (ws !== wsInstance) {
        return
      }
      schedulePing()
      processIncomingData(String(event.data))
    }

    ws.onclose = () => {
      if (ws !== wsInstance) {
        return
      }
      wsInstance = null
      isAuthenticated = false
      clearPing()
      status.value = 'CLOSED'
      scheduleReconnect()
    }

    ws.onerror = (err) => {
      console.error('WebSocket error:', err)
      error.value = err instanceof Error ? err : new Error('WebSocket connection error')
      if (ws === wsInstance) {
        ws.close()
      }
    }
  } catch (err) {
    status.value = 'CLOSED'
    error.value = err instanceof Error ? err : new Error('Failed to create WebSocket connection')
    scheduleReconnect()
  }
}

/**
 * Closes WebSocket connection and resets reconnection attempts
 */
function disconnect() {
  shouldReconnect = false
  connectionGeneration++

  if (reconnectTimeout) {
    clearTimeout(reconnectTimeout)
    reconnectTimeout = null
  }
  clearPing()

  const ws = wsInstance
  wsInstance = null
  if (ws) {
    ws.close()
  }

  status.value = 'CLOSED'
  error.value = null
  reconnectAttempts = 0
  clearSession()
}

/**
 * Sends region data request (called after auth or directly if already authenticated)
 */
function sendRegionData(maps: RADMap[]) {
  if (maps.length === 0) {
    return
  }

  const combinedRad = combineRADs(maps)
  // SPI: 0 requests the current list from the server, newest first
  sendWsMessage({ COM: 12, RAD: combinedRad, SPI: 0 })
}

/**
 * Requests data for one or more regions
 * If not yet authenticated, queues the request until auth completes
 */
function requestRegionData(radData: RADMap | RADMap[]) {
  const maps = Array.isArray(radData) ? radData : [radData]

  if (isAuthenticated) {
    sendRegionData(maps)
  } else {
    // Queue for after authentication
    pendingRegionData = maps
  }
}

/**
 * WebSocket composable hook for P2000 live data
 *
 * @returns Object containing WebSocket state and control methods
 */
export function useSocket() {
  return {
    // State
    items,
    newCount,
    status,
    error,

    // Actions
    connect,
    disconnect,
    clearItems,
    clearSession,
    requestRegionData,
  }
}
