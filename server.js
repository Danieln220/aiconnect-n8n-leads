// server.js - a tiny local web server for the demo. No packages to install.
// Start it with:  node server.js
// Or without n8n: node server.js --mock   (see "Mock mode" just below)
// It does four jobs:
//   1) Serves index.html at http://localhost:4610
//   2) Forwards /api/mcp to the n8n workflow (the MCP server)
//   3) Forwards the contact form (/api/lead) to the "Contact form" webhook of the same workflow
//   4) Downloads a visitor's website for n8n's check_website tool, through a private door
//      on port 4611 that only programs on this computer can reach (see safe-fetch.js)
//
// Mock mode: with --mock this server answers the chat's tools and the contact form itself,
// from mock-tools.js. No n8n is needed, nothing is saved and no alert is sent. The page shows
// a strip at the top that says so.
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
const N8N_FORM_PATH = '/webhook/agency-demo-lead';   // the path set in the "Contact form" Webhook node
const FORM_MAX_BYTES = 10000;              // a real form is a few hundred bytes. Anything far bigger is not a form.
const FETCH_PORT = 4611;                   // the private door. The "Check website" node in n8n calls this port.

const MOCK = process.argv.includes('--mock');          // true when started as: node server.js --mock
const mock = MOCK ? require('./mock-tools') : null;    // the stand-in for n8n, only loaded in mock mode
const MOCK_NOTE = 'Mock mode. No n8n, nothing is saved, no alert is sent.';

const server = http.createServer((req, res) => {
  // ---- Job 2: forward anything under /api/mcp to n8n ----
  if (req.url.startsWith('/api/mcp')) {
    if (MOCK) return mock.handleMcp(req, res);   // mock mode: answer here, never call n8n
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

  // ---- Job 3: forward the contact form to n8n ----
  // server.js only passes the form on. All the real checks (types, lengths, contact format)
  // happen in n8n, in the same "Validate lead" node the chat uses.
  if (req.url === '/api/lead') {
    // Only a POST that says it carries JSON gets through. A form on some other website cannot
    // send JSON here without the browser asking this server for permission first, and this
    // server never gives it. So only our own page can post a lead from a visitor's browser.
    if (req.method !== 'POST' || !String(req.headers['content-type']).startsWith('application/json')) {
      res.writeHead(415, { 'content-type': 'application/json' });
      return res.end('{"ok":false,"error":"Send the form as JSON with POST."}');
    }
    let body = '';
    req.on('data', (piece) => {
      body += piece;
      if (body.length > FORM_MAX_BYTES) {   // too big: answer once and stop listening
        res.writeHead(413, { 'content-type': 'application/json', connection: 'close' });
        res.end('{"ok":false,"error":"The form is too big."}');
        req.destroy();
      }
    });
    req.on('end', async () => {
      if (MOCK) {   // mock mode: the same checks as n8n, run here. Nothing is saved.
        try {
          const reply = await mock.formLead(JSON.parse(body));
          console.log(`POST /api/lead -> mock answered ok ${reply.ok}`);
          res.writeHead(200, { 'content-type': 'application/json' });
          return res.end(JSON.stringify(reply));
        } catch (error) {   // broken JSON, or a bug in the mock: the same plain line as in full mode
          console.log(`POST /api/lead -> mock error: ${error.message}`);
          res.writeHead(502, { 'content-type': 'application/json' });
          return res.end('{"ok":false,"error":"The form could not be saved."}');
        }
      }
      const upstream = http.request(
        { host: N8N_HOST, port: N8N_PORT, path: N8N_FORM_PATH, method: 'POST',
          headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } },
        (n8nRes) => {
          console.log(`POST /api/lead -> n8n answered ${n8nRes.statusCode}`);
          // When something breaks, n8n answers with technical details (file paths, a stack trace).
          // A visitor should never see those, so anything but a normal answer becomes one plain line.
          if (n8nRes.statusCode !== 200) {
            n8nRes.resume();   // read and throw away n8n's answer
            res.writeHead(502, { 'content-type': 'application/json' });
            return res.end('{"ok":false,"error":"The form could not be saved."}');
          }
          res.writeHead(200, { 'content-type': 'application/json' });
          n8nRes.pipe(res);   // n8n answers { ok: true } or { ok: false, error: "what to fix" }
        }
      );
      upstream.on('error', (err) => {
        console.log(`POST /api/lead -> could not reach n8n: ${err.message}`);
        res.writeHead(502, { 'content-type': 'application/json' });
        res.end('{"ok":false,"error":"Could not reach n8n."}');
      });
      upstream.end(body);
    });
    return;
  }

  // ---- Job 1: serve the page ----
  const page = req.url.split('?')[0];   // the address without anything after "?" (so /?utm=x still works)
  if (page === '/' || page === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    if (MOCK) {   // mock mode: the same page, with an honest strip added at the very top
      const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
      const strip = `<p role="note" style="margin:0;padding:10px 16px;background:#fff3bf;color:#1a1a1a;`
        + `font:600 15px/1.4 system-ui,sans-serif;text-align:center">${MOCK_NOTE}</p>`;
      return res.end(html.replace('<body>', '<body>\n' + strip));
    }
    fs.createReadStream(path.join(__dirname, 'index.html')).pipe(res);
    return;
  }

  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('Not found');
});

server.listen(PORT, () => {
  console.log(`Demo page:  http://localhost:${PORT}`);
  if (MOCK) return console.log(MOCK_NOTE + ' The tools and the form are answered by mock-tools.js.');
  console.log(`Forwarding: /api/mcp -> http://${N8N_HOST}:${N8N_PORT}${N8N_MCP_PATH}`);
  console.log(`Forwarding: /api/lead -> http://${N8N_HOST}:${N8N_PORT}${N8N_FORM_PATH}`);
});

// ---- Job 4: the private door for n8n's check_website tool ----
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

// In mock mode there is no n8n to knock on this door, so it stays shut.
if (!MOCK) {
  fetchDoor.listen(FETCH_PORT, '127.0.0.1', () => {
    console.log(`Site check: http://127.0.0.1:${FETCH_PORT} (private, for n8n only)`);
  });
}
