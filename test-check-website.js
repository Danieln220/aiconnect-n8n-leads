// test-check-website.js - checks the safety rules of the check_website tool.
//
// How to use:
//   node test-check-website.js            all the tests below, no internet and no n8n needed
//   node test-check-website.js --online   the same, plus three checks against real websites
//
// Part 1 tests safe-fetch.js with REAL connections. A small web server started by this file
// plays the public websites, including hostile ones: a site that redirects into our network,
// a page that never ends, a site whose address changes between the check and the download.
// Part 2 tests the code of the "Check website" node, taken straight out of n8n-workflow.json.
const fs = require('fs');
const http = require('http');
const assert = require('assert');
const { safeFetch, isPrivate, MAX_BYTES } = require('./safe-fetch');

// ---------- the pretend internet ----------
// One local server plays every website. "routes" says what each site name answers,
// "seen" records every request that really arrived, "lookups" every DNS question.
let routes = {};
let seen = [];
let lookups = [];
const site = http.createServer((req, res) => {
  const name = req.headers.host.split(':')[0];
  seen.push(name + req.url);
  if (routes[name]) return routes[name](req, res);
  res.writeHead(404); res.end();
});
const page = (html, type = 'text/html; charset=utf-8') => (req, res) => { res.writeHead(200, { 'content-type': type }); res.end(html); };
const redirect = (to) => (req, res) => { res.writeHead(302, { location: to }); res.end(); };
const status = (code) => (req, res) => { res.writeHead(code, { 'content-type': 'text/html' }); res.end('nope'); };

// world(dns): the test options for safeFetch.
//   dns says which IP addresses each name has. In this pretend internet the address 127.0.0.1
//   (where our test server listens) plays "a public address". Every other address is still
//   judged by the real private-address list from safe-fetch.js.
const HERE = ['127.0.0.1'];
const world = (dns, extra = {}) => ({
  port: site.address().port,
  isPrivate: (ip, family) => ip !== '127.0.0.1' && isPrivate(ip, family),
  lookup: async (name) => {
    lookups.push(name);
    const ips = typeof dns[name] === 'function' ? dns[name]() : dns[name];
    if (!ips) throw new Error('no such name');
    return ips.map((ip) => ({ address: ip, family: ip.includes(':') ? 6 : 4 }));
  },
  ...extra,
});
const shop = { 'shop.example.com': HERE };

// ---------- the "Check website" node, out of the workflow file ----------
const workflow = JSON.parse(fs.readFileSync(__dirname + '/n8n-workflow.json', 'utf8'));
const code = workflow.nodes.find((node) => node.name === 'Check website').parameters.jsCode;
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const nodeCode = new AsyncFunction('$input', code);
// runNode(website, helper): runs the node once. "helper" plays the answer of the site check helper.
async function runNode(website, helper) {
  const httpRequest = async (options) => helper(options);
  const items = await nodeCode.call({ helpers: { httpRequest } }, { first: () => ({ json: { website } }) });
  return items[0].json;
}
const helperSays = (answer) => () => answer;
const goodPage = (html, extra = {}) => helperSays({ ok: true, host: 'shop.example.com', website: 'https://shop.example.com', html, cut: false, ms: 250, ...extra });

const tests = {
  // ===================== Part 1: safe-fetch.js, real connections =====================
  'addresses that are refused before anything is looked up or opened': async () => {
    const bad = [
      'http://localhost:5678', 'localhost', 'http://127.0.0.1/', '192.168.1.1', 'http://[::1]/',
      'http://2130706433/', 'http://0x7f.0.0.1/', 'http://017700000001/', 'example.com:8080',
      'http://user:pw@example.com/', 'http://example.com@127.0.0.1/', 'file:///etc/passwd',
      'ftp://example.com', 'javascript:alert(1)', 'printer.local', 'wiki.internal', 'intranet.corp',
      'example.com.', 'exa mple.com', '', 12345, null, 'a'.repeat(300) + '.com',
    ];
    for (const address of bad) {
      const r = await safeFetch(address, world({}));
      assert.deepStrictEqual(r, { ok: false, refused: true }, 'should refuse: ' + address);
    }
    assert.deepStrictEqual(lookups, [], 'no DNS question was asked');
    assert.deepStrictEqual(seen, [], 'nothing was opened');
  },

  'a normal name that points to a private address is refused': async () => {
    for (const ip of ['10.0.0.5', '172.16.0.9', '192.168.0.10', '169.254.169.254', '100.64.0.1', '0.0.0.0', '127.0.0.2', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) {
      const r = await safeFetch('shop.example.com', world({ 'shop.example.com': [ip] }));
      assert.strictEqual(r.refused, true, 'should refuse ' + ip);
    }
    assert.deepStrictEqual(seen, []);
  },

  'one public address and one private address is still refused': async () => {
    const r = await safeFetch('shop.example.com', world({ 'shop.example.com': ['127.0.0.1', '192.168.0.10'] }));
    assert.strictEqual(r.refused, true);
    assert.deepStrictEqual(seen, []);
  },

  'a redirect into our own network is not followed': async () => {
    const targets = ['http://127.0.0.1/admin', 'http://169.254.169.254/latest/meta-data/', '//localhost/', 'http://localhost:5678/', 'https://shop.example.com:8443/', 'file:///etc/passwd', 'http://[::1]/'];
    for (const target of targets) {
      seen = [];
      routes = { 'shop.example.com': redirect(target) };
      const r = await safeFetch('http://shop.example.com', world(shop));
      assert.strictEqual(r.ok, false, 'should not follow ' + target);
      assert.deepStrictEqual(seen, ['shop.example.com/'], 'only the first page was opened for ' + target);
    }
  },

  'a redirect to a normal looking name that points to a private address is not followed': async () => {
    routes = { 'shop.example.com': redirect('http://inside.example.org/secret') };
    const r = await safeFetch('http://shop.example.com', world({ ...shop, 'inside.example.org': ['10.0.0.5'] }));
    assert.strictEqual(r.refused, true);
    assert.deepStrictEqual(seen, ['shop.example.com/']);
  },

  'a redirect loop stops after three redirects': async () => {
    routes = { 'shop.example.com': redirect('http://www.example.com/'), 'www.example.com': redirect('http://shop.example.com/') };
    const r = await safeFetch('http://shop.example.com', world({ ...shop, 'www.example.com': HERE }));
    assert.match(r.why, /too many redirects/);
    assert.strictEqual(seen.length, 4);   // the first page plus three redirects
  },

  'a normal redirect is followed, and only the home page is asked for': async () => {
    routes = { 'shop.example.com': (req, res) => (req.url === '/' ? redirect('/en/')(req, res) : page('<title>Shop</title>')(req, res)) };
    const r = await safeFetch('http://shop.example.com/some/deep/page?x=1', world(shop));
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.host, 'shop.example.com');
    assert.strictEqual(r.html, '<title>Shop</title>');
    assert.deepStrictEqual(seen, ['shop.example.com/', 'shop.example.com/en/']);
  },

  'DNS rebinding: the download goes to the address that was checked': async () => {
    // A hostile DNS server: a good address for the first question, a private one ever after.
    let asked = 0;
    const hostileDns = { 'rebind.example.com': () => (asked++ === 0 ? HERE : ['10.0.0.5']) };
    routes = { 'rebind.example.com': page('<title>Fine</title>') };
    const r = await safeFetch('http://rebind.example.com', world(hostileDns));
    assert.strictEqual(r.ok, true);                              // it reached the checked address
    assert.deepStrictEqual(lookups, ['rebind.example.com']);     // and the name was looked up once only
  },

  'a page bigger than 2 MB is cut off, and the connection is closed early': async () => {
    const TOTAL = 8 * 1024 * 1024;
    let sent = 0;
    routes = { 'shop.example.com': (req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      const chunk = Buffer.alloc(64 * 1024, 'x');
      const pump = () => {
        while (sent < TOTAL && !res.destroyed) { sent += chunk.length; if (!res.write(chunk)) return res.once('drain', pump); }
        res.end();
      };
      pump();
    } };
    const r = await safeFetch('http://shop.example.com', world(shop));
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.cut, true);
    assert.strictEqual(r.html.length, MAX_BYTES);
    assert.ok(sent < TOTAL, 'the site could not finish sending: ' + sent + ' of ' + TOTAL + ' bytes');
  },

  'a page that never ends is cut off too': async () => {
    routes = { 'shop.example.com': (req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      const timer = setInterval(() => res.write(Buffer.alloc(64 * 1024, 'x')), 2);
      res.on('close', () => clearInterval(timer));
    } };
    const started = Date.now();
    const r = await safeFetch('http://shop.example.com', world(shop));
    assert.strictEqual(r.cut, true);
    assert.strictEqual(r.html.length, MAX_BYTES);
    assert.ok(Date.now() - started < 5000);
  },

  'a site that sends one letter at a time runs out of time': async () => {
    routes = { 'shop.example.com': (req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      const timer = setInterval(() => res.write('x'), 100);
      res.on('close', () => clearInterval(timer));
    } };
    const started = Date.now();
    const r = await safeFetch('http://shop.example.com', world(shop, { totalMs: 1000 }));
    assert.match(r.why, /took too long/);
    assert.ok(Date.now() - started < 3000);
  },

  'a file that is not a web page is not downloaded': async () => {
    routes = { 'shop.example.com': page('PK' + 'x'.repeat(100000), 'application/zip') };
    const r = await safeFetch('http://shop.example.com', world(shop));
    assert.match(r.why, /not a web page/);
  },

  'a site that answers with an error, or not at all, gives a clear reason': async () => {
    routes = { 'shop.example.com': status(403) };
    assert.match((await safeFetch('http://shop.example.com', world(shop))).why, /error 403/);
    assert.match((await safeFetch('http://nobody.example.com', world(shop))).why, /does not exist/);
    assert.match((await safeFetch('http://shop.example.com', world(shop, { port: 1 }))).why, /no answer/);   // nothing listens on port 1
  },

  // ===================== Part 2: the n8n node =====================
  'the node finds the tags in a page': async () => {
    const html = `<html><head><title>Shoes &amp; Bags &ndash; Shop</title>
      <meta name="viewport" content="width=device-width">
      <meta name="description" content="Twenty characters ok">
      <script>fbq('init', '123');</script>
      <script async src="https://www.googletagmanager.com/gtag/js?id=G-TEST"></script>
      <script>(function(){var j='https://www.googletagmanager.com/gtm.js?id=GTM-TEST'})()</script>
      </head><body>hello</body></html>`;
    const r = await runNode('shop.example.com', goodPage(html));
    assert.strictEqual(r.store, true);
    assert.strictEqual(r.host, 'shop.example.com');
    const text = r.reply.findings.join('\n');
    assert.match(text, /Meta pixel: found/);
    assert.match(text, /Google Analytics: found/);
    assert.match(text, /Google Tag Manager: found/);
    assert.match(text, /Mobile viewport tag: found/);
    assert.match(text, /Page title: Shoes & Bags - Shop/);
    assert.match(text, /Meta description: found, 20 characters/);
    assert.match(text, /download time: 0\.3 seconds/);
  },

  'the node finds the Meta pixel the way Shopify stores carry it': async () => {
    const html = String.raw`<script>{"configuration":"{\"pixel_id\":\"123456\",\"pixel_type\":\"facebook_pixel\"}"}</script>`;
    const r = await runNode('shop.example.com', goodPage(html));
    assert.match(r.reply.findings.join('\n'), /Meta pixel: found/);
  },

  'a page with no tags says so, without claiming too much': async () => {
    const r = await runNode('shop.example.com', goodPage('<html><body>hi</body></html>'));
    const text = r.reply.findings.join('\n');
    assert.match(text, /Meta pixel: not found in the page code/);
    assert.match(text, /Mobile viewport tag: missing/);
    assert.match(text, /Page title: missing/);
    assert.match(text, /Meta description: missing/);
  },

  'a tag inside the page title cannot become a finding or a script': async () => {
    const r = await runNode('shop.example.com', goodPage('<title>Hi <script>x</script>\n\tthere</title>'));
    assert.match(r.reply.findings.join('\n'), /Page title: Hi x there/);
  },

  'a page that was cut is reported as cut': async () => {
    const r = await runNode('shop.example.com', goodPage('<title>Big</title>', { cut: true }));
    assert.match(r.reply.findings.join('\n'), /Large page: only the first 2 MB was read/);
    assert.ok(r.findings.length < 600, 'the saved findings stay short');
  },

  'the node passes on a refusal, a failure, and a helper that is not running': async () => {
    const refusedByHelper = await runNode('localhost', helperSays({ ok: false, refused: true }));
    assert.strictEqual(refusedByHelper.store, false);
    assert.match(refusedByHelper.reply.message, /cannot be checked/);

    const siteDown = await runNode('shop.example.com', helperSays({ ok: false, refused: false, host: 'shop.example.com', why: 'no answer' }));
    assert.strictEqual(siteDown.store, true);
    assert.strictEqual(siteDown.reachable, false);
    assert.match(siteDown.reply.message, /Could not open the site \(no answer\)/);

    const helperDown = await runNode('shop.example.com', () => { throw new Error('connect ECONNREFUSED'); });
    assert.strictEqual(helperDown.store, false);
    assert.match(helperDown.reply.message, /not available/);

    const junk = await runNode('shop.example.com', helperSays('<html>some other program</html>'));
    assert.match(junk.reply.message, /not available/);

    let asked = false;
    const notText = await runNode(12345, () => { asked = true; });
    assert.strictEqual(asked, false, 'the helper is not even asked');
    assert.match(notText.reply.message, /cannot be checked/);
  },

  'the node and the helper fit together': async () => {
    routes = { 'shop.example.com': page('<title>Together</title><meta name="viewport" content="x">') };
    // The node asks the "helper", which here is the real safeFetch talking to the test server.
    const r = await runNode('http://shop.example.com', (options) => safeFetch(options.qs.url, world(shop)));
    assert.match(r.reply.findings.join('\n'), /Page title: Together/);
    assert.strictEqual(r.reply.website, 'http://shop.example.com');
  },
};

// Three checks against real websites. They need the internet, and those sites to stay as they are.
const online = {
  'ONLINE a real site that redirects to 127.0.0.1 is not followed': async () => {
    const r = await safeFetch('https://postman-echo.com/redirect-to?url=http%3A%2F%2F127.0.0.1%3A5678%2F', { anyPath: true });
    assert.match(r.why, /redirects to an address that is not allowed/);
  },
  'ONLINE a real name that points to this machine is refused (localtest.me)': async () => {
    assert.deepStrictEqual(await safeFetch('localtest.me'), { ok: false, refused: true });
  },
  'ONLINE a real 12 MB page is cut at 2 MB (html.spec.whatwg.org)': async () => {
    const r = await safeFetch('html.spec.whatwg.org');
    assert.strictEqual(r.cut, true);
    assert.ok(Buffer.byteLength(r.html) <= MAX_BYTES + 3);
  },
};

site.listen(0, '127.0.0.1', async () => {
  const all = process.argv.includes('--online') ? { ...tests, ...online } : tests;
  let failed = 0;
  for (const [name, test] of Object.entries(all)) {
    routes = {}; seen = []; lookups = [];
    try { await test(); console.log('PASS  ' + name); }
    catch (error) { failed++; console.log('FAIL  ' + name + '\n      ' + error.message); }
  }
  console.log(failed ? failed + ' test(s) failed.' : 'All website safety checks pass.');
  process.exit(failed ? 1 : 0);
});
