// server.js - a tiny local web server for the demo. No packages to install.
// Start it with:  node server.js
// It does three jobs:
//   1) Serves index.html at http://localhost:4610
//   2) Forwards /api/mcp to the n8n workflow (the MCP server)
//   3) Downloads a visitor's website for n8n's check_website tool, through a private door
//      on port 4611 that only programs on this computer can reach (see safe-fetch.js)
//
// Why forward instead of calling n8n directly from the page?
// The page runs on port 4610 and n8n on port 5678. Browsers block a page from
// calling a different address unless that server allows it (this is called CORS).
// By forwarding, the browser only ever talks to port 4610, so nothing is blocked.

const http = require('http');
const fs = require('fs');
const path = require('path');
const { safeFetch } = require('./safe-fetch');

const PORT = process.env.PORT || 4610;     // where the page lives (PORT=4611 node server.js uses another port)
const N8N_HOST = '127.0.0.1';              // n8n runs on this Mac
const N8N_PORT = 5678;                     // n8n's port
const N8N_MCP_PATH = '/mcp/agency-demo';   // the path set in the MCP Server Trigger node
const FETCH_PORT = 4611;                   // the private door. The "Check website" node in n8n calls this port.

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

// ---- Job 3: the private door for n8n's check_website tool ----
// n8n calls  http://127.0.0.1:4611/?url=example.com  and gets the page back as JSON.
// '127.0.0.1' as the second argument of listen() is what makes it private: the door only
// opens for programs running on this same computer, never for the network or the internet.
const fetchDoor = http.createServer(async (req, res) => {
  // A web page open in a browser on this computer could also try to knock on this door.
  // The Host check stops a page that pretends its own name points here.
  if (req.headers.host !== `127.0.0.1:${FETCH_PORT}` && req.headers.host !== `localhost:${FETCH_PORT}`) {
    res.writeHead(403, { 'content-type': 'text/plain' });
    return res.end('Forbidden');
  }
  const address = new URL(req.url, 'http://local').searchParams.get('url');
  const result = await safeFetch(address);
  console.log(`check_website ${address} -> ${result.ok ? 'page read' : result.refused ? 'refused' : result.why}`);
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(result));
});

fetchDoor.listen(FETCH_PORT, '127.0.0.1', () => {
  console.log(`Site check: http://127.0.0.1:${FETCH_PORT} (private, for n8n only)`);
});
