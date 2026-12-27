import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';

const targetArg = process.argv[2] || 'http://komga:25600';
const listenPort = Number(process.argv[3] || 8082);
const targetBase = new URL(targetArg);
const clientLib = targetBase.protocol === 'https:' ? https : http;

function applyCorsHeaders(req, res) {
  const origin = req.headers.origin;
  res.setHeader('Access-Control-Allow-Origin', origin || '*');
  res.setHeader('Vary', 'Origin');
  res.setHeader(
    'Access-Control-Allow-Methods',
    'GET, POST, PUT, PATCH, DELETE, OPTIONS'
  );
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, X-API-Key, Content-Type, Accept'
  );
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Max-Age', '86400');
}

const server = http.createServer((req, res) => {
  applyCorsHeaders(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const upstreamUrl = new URL(req.url || '/', targetBase);
  const headers = { ...req.headers };
  headers.host = upstreamUrl.host;
  delete headers.origin;
  delete headers.referer;

  const proxyReq = clientLib.request(
    {
      protocol: upstreamUrl.protocol,
      hostname: upstreamUrl.hostname,
      port: upstreamUrl.port || (upstreamUrl.protocol === 'https:' ? 443 : 80),
      method: req.method,
      path: `${upstreamUrl.pathname}${upstreamUrl.search}`,
      headers,
    },
    (proxyRes) => {
      const responseHeaders = { ...proxyRes.headers };
      delete responseHeaders['access-control-allow-origin'];
      delete responseHeaders['access-control-allow-credentials'];
      delete responseHeaders['access-control-allow-headers'];
      delete responseHeaders['access-control-allow-methods'];

      for (const [key, value] of Object.entries(responseHeaders)) {
        if (value !== undefined) {
          res.setHeader(key, value);
        }
      }
      applyCorsHeaders(req, res);
      res.writeHead(proxyRes.statusCode || 502);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      applyCorsHeaders(req, res);
      res.writeHead(502, { 'Content-Type': 'application/json' });
    }
    res.end(
      JSON.stringify({
        error: 'Bad Gateway',
        message: `Proxy error connecting to ${targetArg}: ${err.message}`,
      })
    );
  });

  req.pipe(proxyReq);
});

server.listen(listenPort, '127.0.0.1', () => {
  console.log(
    `sivu dev CORS proxy listening at http://localhost:${listenPort} -> ${targetBase.origin}`
  );
});
