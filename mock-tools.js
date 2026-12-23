// mock-tools.js - stands in for n8n when you start the demo with:  node server.js --mock
//
// MOCK MODE. No n8n, nothing is saved, no alert is sent.
//
// The chat finds the same four tools here, with the same names and inputs, and gets the same
// kind of answers. To stay honest about "same", this file does not re-write the tools' logic.
// It opens n8n-workflow.json and runs the workflow's own Code nodes (the checks, the scoring,
// the call slots, the website analysis), the same way test-lead-score.js does.
//
// What is real here: the checks on every field, the lead score, and check_website, which
// really opens the visitor's site through safe-fetch.js with all its safety rules.
// What is not: leads live in this program's memory until you stop it, nothing reaches a data
// table, and the Slack message is only printed in this terminal.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { safeFetch } = require('./safe-fetch');

const workflow = JSON.parse(fs.readFileSync(path.join(__dirname, 'n8n-workflow.json'), 'utf8'));
const node = (name) => workflow.nodes.find((n) => n.name === name);

// ---- The mock's memory. It is empty again every time the server starts. ----
const leads = [];               // leads "saved" in this run
const siteChecks = new Map();   // website name -> what check_website found

// ---- The agency's services and prices, from the same CSV that fills the real data table ----
// ponytail: this reads a 3-column CSV where only the last column has commas or quotes.
// A CSV with quotes inside a cell needs a real CSV parser.
const agencyRows = fs.readFileSync(path.join(__dirname, 'data', 'agency_info.csv'), 'utf8')
  .trim().split('\n').slice(1)   // slice(1) skips the header line
  .map((line, i) => {
    const [section, item, ...rest] = line.split(',');
    return { section, item, details: rest.join(',').replace(/^"|"\r?$/g, '').trim(), id: i + 1 };
  });

// ---- Running pieces of the n8n workflow outside n8n ----

// today(): the few date helpers the "Validate booking" node uses from n8n's $now.
// The mock uses this computer's time zone. n8n uses the workflow's time zone.
function today(date = new Date()) {
  const at = (days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  const two = (n) => String(n).padStart(2, '0');
  return {
    startOf: () => today(at(0)),
    plus: ({ days }) => today(at(days)),
    weekday: date.getDay() || 7,   // Monday is 1 and Sunday is 7, as in n8n
    zoneName: Intl.DateTimeFormat().resolvedOptions().timeZone,
    toFormat: (format) => {
      if (format === 'yyyy-MM-dd') return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
      if (format === 'cccc d LLLL') {
        const name = (part) => date.toLocaleDateString('en-US', part);
        return `${name({ weekday: 'long' })} ${date.getDate()} ${name({ month: 'long' })}`;
      }
      throw new Error('mock-tools.js does not know the date format ' + format);
    },
  };
}

// from(): what a node sees when it asks for another node's data, as in $('Validate lead').first().json
const from = (others) => (name) => ({ first: () => ({ json: others[name] }), item: { json: others[name] } });

// runCode(): runs one Code node of the workflow. "input" is the data arriving at the node,
// "others" is the data of earlier nodes it may look up by name.
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
async function runCode(name, input, others = {}) {
  const code = new AsyncFunction('$input', '$', '$now', node(name).parameters.jsCode);
  // In n8n the "Check website" node asks server.js for the page over a private port.
  // Here we are inside server.js already, so it calls safe-fetch.js directly. Same rules.
  const n8n = { helpers: { httpRequest: ({ qs }) => safeFetch(qs.url) } };
  const items = await code.call(n8n, { first: () => ({ json: input }) }, from(others), today());
  return items[0].json;
}

// expression(): works out an n8n expression such as ={{ $json.reply }}. Plain values pass through.
// It only ever runs text from our own n8n-workflow.json, never anything a visitor sent.
function expression(value, $json, others = {}) {
  if (typeof value !== 'string' || !value.startsWith('={{')) return value;
  const code = value.slice(3, value.lastIndexOf('}}'));
  return new Function('$json', '$', 'return (' + code + ')')($json, from(others));
}

// runSet(): the output of one "Edit Fields" node of the workflow (the Return ... nodes).
function runSet(name, $json = {}, others = {}) {
  const p = node(name).parameters;
  if (p.mode === 'raw') return expression(p.jsonOutput, $json, others);
  return Object.fromEntries(p.assignments.assignments.map((a) => [a.name, expression(a.value, $json, others)]));
}

// wouldAlert(): n8n would post this text to Slack. The mock only prints it here.
function wouldAlert(text) {
  console.log('\n--- Mock mode: n8n would post this to Slack. Nothing is sent. ---\n' + text + '\n---\n');
}

// ---- The four tools. Each follows the same row of nodes as the workflow. ----

async function agencyInfo() {
  return agencyRows;
}

async function checkWebsite(args) {
  const result = await runCode('Check website', args);
  if (result.store) siteChecks.set(result.host, { id: 1, reachable: result.reachable, findings: result.findings });
  return result.reply;
}

// "arriving" is what reaches the Validate lead node: the tool's inputs from the chat,
// or { body: ... } from the contact form.
async function saveLead(arriving) {
  const checked = await runCode('Validate lead', arriving);
  if (!checked.ok) return runSet('Return invalid input', checked);
  const siteCheck = siteChecks.get(checked.website_host) || {};
  const withSite = await runCode('Add site check', siteCheck, { 'Validate lead': checked });
  const scored = await runCode('Score lead and write alert', withSite);
  leads.push(scored.lead);   // memory only
  wouldAlert(scored.alert_text);
  return runSet('Return lead saved', {}, { 'Validate lead': checked });
}

async function bookIntroCall(args) {
  const booking = await runCode('Validate booking', args);
  if (!booking.book) return runSet('Return booking reply', booking);
  const found = leads.filter((lead) => lead.preferred_contact === booking.contact);
  if (found.length === 0) return runSet('Return lead not found');
  for (const lead of found) lead.intro_call_slot = booking.slot;
  const others = { 'Validate booking': booking };
  wouldAlert(expression(node('Send booking alert').parameters.text, found[0], others));
  return runSet('Return call booked', found[0], others);
}

// What the chat is told about each tool: its name, its description and its inputs.
// All of it is read from n8n-workflow.json, so the model sees the same thing in both modes.
// In the workflow, an input the model fills in is written like this:
//   ={{ $fromAI('slot', 'what the input is', 'string', '') }}
// The 4th part is a default and is optional. An input without a default is required.
const FROM_AI = /^=\{\{ \$fromAI\('(\w+)', '([^']*)', '(\w+)'(, '([^']*)')?\) \}\}$/;
function inputSchema(toolName) {
  const properties = {};
  const required = [];
  const inputs = node(toolName).parameters.workflowInputs?.value || {};   // agency_info takes no inputs
  for (const value of Object.values(inputs)) {
    const [, name, description, type, hasDefault, fallback] = FROM_AI.exec(value) || [];
    if (!name) {
      // A fixed value such as action "save_lead": n8n fills it in, the model never sees it.
      if (String(value).includes('$fromAI')) throw new Error(`mock-tools.js cannot read this input of ${toolName}: ${value}`);
      continue;
    }
    properties[name] = { type, description, ...(hasDefault ? { default: fallback } : {}) };
    if (!hasDefault) required.push(name);
  }
  return {
    type: 'object', properties, ...(required.length ? { required } : {}),
    additionalProperties: true, $schema: 'http://json-schema.org/draft-07/schema#',
  };
}

const RUN = {
  agency_info: agencyInfo,
  check_website: checkWebsite,
  // "action" is added after the visitor's inputs, so nothing they send can change it.
  save_lead: (args) => saveLead({ ...args, action: 'save_lead' }),
  book_intro_call: bookIntroCall,
};
const TOOLS = Object.keys(RUN).map((name) => ({
  name,
  description: node(name).parameters.description || node(name).parameters.toolDescription,
  inputSchema: inputSchema(name),
  run: RUN[name],
}));

// ---- Speaking MCP: the small part of the protocol the chat uses ----
// The chat sends JSON-RPC messages by POST: "initialize" once, then "tools/list" and "tools/call".
// The answers have the same form n8n uses: one "message" event carrying JSON.

const KNOWN_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
const MAX_BYTES = 100000;   // far more than any tool call needs

async function answer(message) {
  const { method, params = {} } = message;
  if (method === 'initialize') {
    const asked = params.protocolVersion;
    return {
      protocolVersion: KNOWN_VERSIONS.includes(asked) ? asked : KNOWN_VERSIONS[0],
      capabilities: { tools: {} },
      serverInfo: { name: 'neon-otter-mock', version: '0.1.0' },
    };
  }
  if (method === 'ping') return {};
  if (method === 'tools/list') {
    return { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) };
  }
  if (method === 'tools/call') {
    const tool = TOOLS.find((t) => t.name === params.name);
    if (!tool) return { isError: true, content: [{ type: 'text', text: 'Unknown tool ' + String(params.name).slice(0, 80) }] };
    const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    const reply = await tool.run(args);
    console.log(`mock ${tool.name} -> ${JSON.stringify(reply).slice(0, 110)}`);
    // n8n sends table rows as they are, and a workflow tool's answer as a one-item list.
    const body = tool.name === 'agency_info' ? JSON.stringify(reply) : JSON.stringify([reply], null, 2);
    return { content: [{ type: 'text', text: body }] };
  }
  return undefined;   // not a method this server has
}

// handleMcp(): server.js calls this for /api/mcp in mock mode.
function handleMcp(req, res) {
  const json = (status, body, headers = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(body ? JSON.stringify(body) : '');
  };
  const problem = (status, code, message, id = null) => json(status, { jsonrpc: '2.0', error: { code, message }, id });

  // Only our own page may call the tools from a browser. Without this check, any website open
  // in a browser on this computer could quietly send tool calls to localhost.
  const { origin, host } = req.headers;
  if (origin && !['http://' + host, 'https://' + host].includes(origin)) {
    res.writeHead(403);
    return res.end();
  }
  // The chat also tries GET (to listen for news from the server) and DELETE (to say goodbye).
  // This server has neither, and says so. The chat carries on without them.
  if (req.method !== 'POST') {
    res.writeHead(405, { allow: 'POST' });
    return res.end();
  }

  let body = '';
  req.on('data', (piece) => {
    body += piece;
    if (body.length > MAX_BYTES) {
      problem(413, -32600, 'Request too large');
      req.destroy();
    }
  });
  req.on('end', async () => {
    let message;
    try { message = JSON.parse(body); } catch (e) { return problem(400, -32700, 'Parse error'); }
    if (!message || Array.isArray(message) || typeof message.method !== 'string') {
      return problem(400, -32600, 'Invalid request');
    }
    // n8n hands out a session id when a chat says "initialize", and refuses every other message
    // that comes without one. The mock does the same, with the same words. The chat's first
    // message is a question only newer MCP servers understand, and this refusal is how it
    // learns to start with "initialize" instead.
    // ponytail: the id is not remembered or checked. One memory is shared by every visitor.
    if (message.method !== 'initialize' && !req.headers['mcp-session-id']) {
      return problem(400, -32000, 'Bad Request: Server not initialized');
    }
    if (message.id === undefined) {   // a notification: the chat expects no answer, only "received"
      res.writeHead(202);
      return res.end();
    }
    try {
      const result = await answer(message);
      const session = message.method === 'initialize' ? { 'mcp-session-id': crypto.randomUUID() } : {};
      const reply = result === undefined
        ? { error: { code: -32601, message: 'Method not found' } }   // a method this server does not have
        : { result };
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', ...session });
      res.end('event: message\ndata: ' + JSON.stringify({ ...reply, jsonrpc: '2.0', id: message.id }) + '\n\n');
    } catch (error) {
      console.log('mock error: ' + error.message);
      problem(500, -32603, 'Internal error', message.id);   // the details stay in this terminal
    }
  });
}

// formLead(): the contact form in mock mode. "sent" is what the page posted, already parsed.
// The form enters the workflow at the same node as the chat's save_lead, as { body: ... }.
function formLead(sent) {
  return saveLead({ body: sent });
}

module.exports = { handleMcp, formLead };
