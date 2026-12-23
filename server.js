// server.js - a tiny local web server for the demo. No packages to install.
// Start it with:  node server.js
// It does two jobs:
//   1) Serves index.html at http://localhost:4610
//   2) Forwards /api/mcp to the n8n workflow (the MCP server)
//
// Why forward instead of calling n8n directly from the page?
// The page runs on port 4610 and n8n on port 5678. Browsers block a page from
// calling a different address unless that server allows it (this is called CORS).
// By forwarding, the browser only ever talks to port 4610, so nothing is blocked.

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 4610;     // where the page lives (PORT=4611 node server.js uses another port)
const N8N_HOST = '127.0.0.1';              // n8n runs on this Mac
const N8N_PORT = 5678;                     // n8n's port
const N8N_MCP_PATH = '/mcp/agency-demo';   // the path set in the MCP Server Trigger node

const server = http.createServer((req, res) => {
  // ---- Job 2: forward anything under /api/mcp to n8n ----
  if (req.url.startsWith('/api/mcp')) {
    // Keep whatever comes after /api/mcp (for example ?sessionId=...)
    const rest = req.url.slice('/api/mcp'.length);
    const headers = { ...req.headers, host: `${N8N_HOST}:${N8N_PORT}` };

    const upstream = http.request(
      { host: N8N_HOST, port: N8N_PORT, path: N8N_MCP_PATH + rest, method: req.method, headers },
      (n8nRes) => {
        // Print one line per call so you can watch the chat talk to n8n
        console.log(`${req.method} ${req.url} -> n8n answered ${n8nRes.statusCode}`);
        res.writeHead(n8nRes.statusCode, n8nRes.headers);
        n8nRes.pipe(res);   // pass n8n's answer back piece by piece (it can be a stream)
      }
    );

    upstream.on('error', (err) => {
      console.log(`${req.method} ${req.url} -> could not reach n8n: ${err.message}`);
      res.writeHead(502, { 'content-type': 'text/plain' });
      res.end('Could not reach n8n. Is it running, and is the workflow published?');
    });

    req.pipe(upstream);     // pass the chat's request body on to n8n
    return;
  }

  // ---- Job 1: serve the page ----
  const page = req.url.split('?')[0];   // the address without anything after "?" (so /?utm=x still works)
  if (page === '/' || page === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    fs.createReadStream(path.join(__dirname, 'index.html')).pipe(res);
    return;
  }

  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('Not found');
});

server.listen(PORT, () => {
  console.log(`Demo page:  http://localhost:${PORT}`);
  console.log(`Forwarding: /api/mcp -> http://${N8N_HOST}:${N8N_PORT}${N8N_MCP_PATH}`);
});
