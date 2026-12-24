// Cloudflare Worker CORS relay for On Deck's personal Instapaper API v2 connection.
// Deploy at https://dash.cloudflare.com -> Workers & Pages -> Create Worker -> Edit code.
//
// Security properties:
// - Accepts requests only from explicitly allowed browser origins.
// - Forwards only /api/2/* paths to https://www.instapaper.com/api/2/*.
// - Never follows upstream redirects (so Authorization headers cannot leak).
// - Never stores, caches, or logs tokens or article content.

const INSTAPAPER_ORIGIN = 'https://www.instapaper.com';
const ALLOWED_ORIGINS = new Set([
  'https://erinschief.github.io',
]);
const ALLOWED_METHODS = new Set(['GET', 'POST', 'DELETE']);

function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  // Allow local development servers (http://localhost:* or http://127.0.0.1:*).
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function jsonError(status, message, origin) {
  return new Response(JSON.stringify({ error: { code: status, message } }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'Cache-Control': 'no-store',
      ...(origin ? corsHeaders(origin) : {}),
    },
  });
}

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '';
    if (!isAllowedOrigin(origin)) {
      return jsonError(403, 'Origin not allowed');
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (!ALLOWED_METHODS.has(request.method)) {
      return jsonError(405, 'Method not allowed', origin);
    }

    const incomingUrl = new URL(request.url);
    if (!incomingUrl.pathname.startsWith('/api/2/')) {
      return jsonError(404, 'Only /api/2/* Instapaper endpoints are relayed', origin);
    }

    const upstreamUrl = new URL(incomingUrl.pathname + incomingUrl.search, INSTAPAPER_ORIGIN);
    const upstreamHeaders = new Headers();
    for (const name of ['Authorization', 'Accept', 'Content-Type']) {
      const value = request.headers.get(name);
      if (value) upstreamHeaders.set(name, value);
    }

    const init = {
      method: request.method,
      headers: upstreamHeaders,
      redirect: 'manual',
    };
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      init.body = request.body;
    }

    let upstream;
    try {
      upstream = await fetch(upstreamUrl.href, init);
    } catch {
      return jsonError(502, 'Could not reach Instapaper', origin);
    }

    const responseHeaders = new Headers(corsHeaders(origin));
    const contentType = upstream.headers.get('Content-Type');
    if (contentType) responseHeaders.set('Content-Type', contentType);
    responseHeaders.set('Cache-Control', 'no-store');

    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  },
};
