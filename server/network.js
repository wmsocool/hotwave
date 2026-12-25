import http from 'node:http'
import https from 'node:https'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

export function isPublicAddress(ip) {
  if (isIP(ip) === 4) {
    const [a, b, c] = ip.split('.').map(Number)
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && ((b === 0 && c === 0) || b === 168))
      || (a === 100 && b >= 64 && b <= 127) || (a === 198 && [18, 19].includes(b)))
  }
  // Only globally routable unicast IPv6, excluding documentation addresses.
  return isIP(ip) === 6 && /^[23]/i.test(ip) && !ip.toLowerCase().startsWith('2001:db8:')
}

export async function fetchText(input, { hosts, token, signal, timeout = 15000, maxBytes = 5_000_000, redirects = 0 } = {}) {
  const url = new URL(input)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
    || !hosts?.includes(url.hostname) || (url.port && !['80', '443'].includes(url.port))) throw new Error('URL not permitted')
  const address = await lookup(url.hostname, { family: 4 })
  if (!isPublicAddress(address.address)) throw new Error('Private network addresses are not permitted')
  return new Promise((resolve, reject) => {
    let settled = false
    const fail = (error) => { if (!settled) { settled = true; reject(error) } }
    const request = (url.protocol === 'https:' ? https : http).get(url, {
      signal,
      agent: false,
      // Pin the validated address to prevent a second DNS resolution/rebinding.
      lookup: (_host, options, callback) => options.all
        ? callback(null, [address]) : callback(null, address.address, address.family),
      headers: {
        'User-Agent': 'HotwaveCollector/1.0 (public-feed aggregator)',
        Accept: 'application/json, application/rss+xml, application/xml, text/html;q=0.8',
        'Accept-Encoding': 'identity',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    }, (response) => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
        response.resume()
        if (!response.headers.location || redirects >= 3) return fail(new Error('Redirect limit reached'))
        const next = new URL(response.headers.location, url)
        if (url.protocol === 'https:' && next.protocol !== 'https:') return fail(new Error('HTTPS downgrade rejected'))
        fetchText(next, { hosts, token: next.origin === url.origin ? token : undefined, signal, timeout, maxBytes, redirects: redirects + 1 }).then(resolve, fail)
        return
      }
      if (response.statusCode !== 200) { response.resume(); fail(new Error(`HTTP ${response.statusCode}`)); return }
      const chunks = []
      let length = 0
      response.on('data', (chunk) => {
        length += chunk.length
        if (length > maxBytes) { fail(new Error('Response exceeds byte limit')); request.destroy(); return }
        chunks.push(chunk)
      })
      response.on('error', fail)
      response.on('end', () => {
        if (settled) return
        settled = true
        const bytes = Buffer.concat(chunks)
        const encoding = /charset\s*=\s*["']?([\w-]+)/i.exec(response.headers['content-type'] || '')?.[1] || 'utf-8'
        try { resolve(new TextDecoder(encoding).decode(bytes)) } catch (error) { reject(error) }
      })
    })
    const timer = setTimeout(() => request.destroy(new Error('Request timeout')), timeout)
    request.on('close', () => clearTimeout(timer))
    request.on('error', fail)
  })
}

export async function fetchWithRetry(url, options) {
  try { return await fetchText(url, options) } catch (error) {
    if (options?.signal?.aborted || /HTTP (401|403|404|429)/.test(error.message)) throw error
    return fetchText(url, options)
  }
}
