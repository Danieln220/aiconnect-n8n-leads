// safe-fetch.js - downloads one web page for the check_website tool, safely. No packages to install.
//
// The danger: the address comes from a stranger. This computer sits inside our own network, so
// without checks a visitor could aim us at localhost, the router or an internal tool, and read
// the answer back through the chat. So every address is checked before anything is opened.
//
// Why this is plain Node.js and not code inside n8n: an n8n Code node can ask for a page, but it
// cannot (1) cut a download off part way, or (2) choose which IP address it connects to.
// Safe downloading needs both, and Node.js can do both. server.js opens a private door to this
// file that only programs on this computer (n8n) can use.
const dns = require('dns');
const http = require('http');
const https = require('https');
const net = require('net');

const MAX_BYTES = 2000000;   // stop reading a page after 2 MB, whatever the site says
const MAX_REDIRECTS = 3;     // how many times a site may send us somewhere else
const TOTAL_MS = 15000;      // the whole job, redirects included, gets 15 seconds

// Every address range that is NOT the public internet: this machine, home and office networks,
// link-local (where cloud servers keep their secrets), and the ranges that can hide one of those.
const PRIVATE = new net.BlockList();
for (const [start, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
]) PRIVATE.addSubnet(start, bits, 'ipv4');
for (const [start, bits] of [
  ['::', 127], ['64:ff9b::', 96], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
]) PRIVATE.addSubnet(start, bits, 'ipv6');
// (An IPv4 address written inside an IPv6 one, like ::ffff:127.0.0.1, is matched by the IPv4 list.)
const isPrivate = (ip, family) => PRIVATE.check(ip, family === 6 ? 'ipv6' : 'ipv4');

// ---- Rule 1: the address itself ----
// Returns the parsed address, or null when it is not allowed.
function publicUrl(text) {
  let url;
  try { url = new URL(text); } catch (e) { return null; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;  // no file:, ftp:, javascript: ...
  if (url.username || url.password) return null;                            // no user:password@ tricks
  if (url.port) return null;                                                // only the normal web ports, 80 and 443
  // Must be a real domain name that ends in letters. This refuses every raw IP address, in every
  // spelling (127.0.0.1, 2130706433, 0x7f.0.0.1, [::1]), and bare names like localhost.
  if (!/^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(url.hostname)) return null;
  // Names that only exist inside private networks.
  if (/\.(localhost|local|internal|intranet|lan|home|corp|arpa)$/.test(url.hostname)) return null;
  return url;
}

// ---- Rule 3: connect to the address we checked, and stop at 2 MB ----
// Opens ONE address, without following redirects. "ip" is the address that passed rule 2.
function getOnce(url, ip, family, msLeft, port) {
  return new Promise((resolve, reject) => {
    const options = {
      // Node would normally look the name up again here. A hostile DNS server could answer
      // differently the second time (this trick is called DNS rebinding). So we do not ask
      // again: we hand Node the address we already checked.
      lookup: (name, o, done) => (o.all ? done(null, [{ address: ip, family }]) : done(null, ip, family)),
      headers: {
        'User-Agent': 'NeonOtterSiteCheck/1.0 (demo website checker)',
        'Accept': 'text/html',
        // ponytail: asks for the page uncompressed, so 2 MB means 2 MB of page. A site that
        // compresses anyway would give unreadable text; add zlib here if that ever shows up.
        'Accept-Encoding': 'identity',
      },
      signal: AbortSignal.timeout(msLeft),   // hard stop when the time is up, even mid download
      agent: false,                          // a fresh connection every time, never a reused one
    };
    if (port) options.port = port;           // tests only
    const started = Date.now();

    const request = (url.protocol === 'https:' ? https : http).get(url, options, (response) => {
      const head = {
        status: response.statusCode,
        location: response.headers.location,
        type: String(response.headers['content-type'] || ''),
      };
      // Only a real web page gets downloaded. A redirect, an error or a zip file is dropped here.
      if (head.status !== 200 || !head.type.includes('html')) {
        response.destroy();
        return resolve({ ...head, body: '', cut: false, ms: Date.now() - started });
      }
      const chunks = [];
      let size = 0;
      let cut = false;
      response.on('data', (chunk) => {
        if (cut) return;
        size += chunk.length;
        if (size > MAX_BYTES) {              // too big: keep what fits, then hang up
          cut = true;
          chunks.push(chunk.subarray(0, chunk.length - (size - MAX_BYTES)));
          response.destroy();
        } else {
          chunks.push(chunk);
        }
      });
      response.on('error', reject);
      // ponytail: reads every page as UTF-8. The tags we look for are plain ASCII, so only a
      // title in an old encoding would come out garbled.
      response.on('close', () => resolve({ ...head, body: Buffer.concat(chunks).toString('utf8'), cut, ms: Date.now() - started }));
    });
    request.on('error', reject);
  });
}

// safeFetch(address): the whole job. Always answers with an object, never throws.
//   { ok: true,  host, website, html, cut, ms }   the page (cut = the page was bigger than 2 MB)
//   { ok: false, refused: true }                  the address is not allowed, nothing was opened
//   { ok: false, refused: false, host, why }      allowed, but the site gave us no page
// "test" is used only by test-check-website.js, to stand local test servers in for public sites.
// server.js never passes it.
async function safeFetch(address, test = {}) {
  const lookup = test.lookup || dns.promises.lookup;
  const blocked = test.isPrivate || isPrivate;
  const deadline = Date.now() + (test.totalMs || TOTAL_MS);
  const refused = { ok: false, refused: true };
  const failed = (host, why) => ({ ok: false, refused: false, host, why });

  // Tidy what the visitor typed.
  let text = typeof address === 'string' ? address.trim() : '';
  if (!text || text.length > 200) return refused;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = 'https://' + text;   // example.com -> https://example.com
  let url = publicUrl(text);
  if (!url) return refused;
  const host = url.hostname.replace(/^www\./, '');    // the name the result is saved under
  if (!test.anyPath) url = new URL(url.origin);        // home page only, whatever path was typed

  // Follow redirects by hand, so every stop on the way goes through all the rules again.
  for (let hop = 0; ; hop++) {
    const msLeft = deadline - Date.now();
    if (msLeft <= 0) return failed(host, 'it took too long');

    // ---- Rule 2: where the name really points ----
    // A normal looking name can still point at a private address. Look it up ONCE, and refuse
    // if any of its addresses is private.
    let addresses;
    try {
      const tooSlow = new Promise((_, reject) => setTimeout(reject, msLeft).unref());
      addresses = await Promise.race([lookup(url.hostname, { all: true }), tooSlow]);
    } catch (e) {
      return failed(host, 'the address does not exist');
    }
    if (!addresses || addresses.length === 0) return failed(host, 'the address does not exist');
    if (addresses.some((a) => blocked(a.address, a.family))) return refused;
    const target = addresses.find((a) => a.family === 4) || addresses[0];   // IPv4 works everywhere

    let page;
    try {
      page = await getOnce(url, target.address, target.family, deadline - Date.now(), test.port);
    } catch (e) {
      const slow = e && (e.name === 'AbortError' || e.name === 'TimeoutError');
      return failed(host, slow ? 'it took too long' : 'no answer');
    }

    if (page.status >= 300 && page.status < 400 && page.location) {
      if (hop >= MAX_REDIRECTS) return failed(host, 'too many redirects');
      let next = null;
      try { next = publicUrl(new URL(page.location, url).href); } catch (e) { /* not an address at all */ }
      if (!next) return failed(host, 'it redirects to an address that is not allowed');
      url = next;
      continue;
    }
    if (page.status !== 200) return failed(host, 'the site answered with error ' + page.status);
    if (!page.type.includes('html')) return failed(host, 'the address is not a web page');
    return { ok: true, host, website: url.origin, html: page.body, cut: page.cut, ms: page.ms };
  }
}

module.exports = { safeFetch, isPrivate, MAX_BYTES };
