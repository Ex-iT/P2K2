const TOKEN_URL = 'https://www.livep2000.nl/monitor-sessie/token'

/**
 * Proxies guest JWT requests for the livep2000.nl WebSocket.
 * The upstream token endpoint only accepts requests from its own origin,
 * so browsers cannot call it directly.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')

  let response: Response
  try {
    response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': 'https://www.livep2000.nl',
        'Referer': 'https://www.livep2000.nl/monitor/',
      },
      body: '{}',
    })
  } catch {
    throw createError({ statusCode: 502, statusMessage: 'Unable to request WebSocket token' })
  }

  if (!response.ok) {
    throw createError({
      statusCode: 502,
      statusMessage: `WebSocket token endpoint responded with ${response.status}`,
    })
  }

  const data = (await response.json()) as { token?: string }
  if (!data.token) {
    throw createError({ statusCode: 502, statusMessage: 'WebSocket token missing from response' })
  }

  return { token: data.token }
})
