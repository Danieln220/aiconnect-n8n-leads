# AI Connect + n8n: a lead chat for a small agency

A landing page for a fictional marketing agency, with an AI Connect chat that answers pricing questions, takes a quick look at the visitor's website, qualifies them as a lead, saves the lead and alerts the salesperson on Telegram.

The chat gets its four tools from a single n8n workflow, through n8n's MCP Server Trigger. AI Connect has an example for Mastra but not for n8n, and n8n is where a lot of small-business automation already runs, so I wanted to see how well the two fit.

## How it fits together

```
index.html
  <aiconnect-chat>  ── question ──▶  the visitor's own model (through AI Wallet)
        │
        │ tool calls (MCP over Streamable HTTP)
        ▼
  /api/mcp            server.js, same origin as the page
        │
        │ forwards
        ▼
  n8n  /mcp/agency-demo   (MCP Server Trigger)
        ├─ agency_info       read services, prices and FAQ from a data table
        ├─ check_website     safe download by server.js (port 4611) → findings
        ├─ save_lead         validate → attach findings → score → insert row → Telegram alert
        └─ book_intro_call   validate slot → update row → Telegram alert
```

The page holds the conversation and pays nothing per answer. n8n holds the facts and the side effects. Nothing about the agency is written into the prompt: prices come from a data table, so changing a price is a table edit.

## The tools

| Tool | Input | What n8n does |
|---|---|---|
| `agency_info` | none | Returns every row of the `ai_connect_demo_agency_info` table. The system prompt tells the model to quote prices only from this. |
| `check_website` | a website address | Asks a local helper (`safe-fetch.js`) for the home page. The helper refuses anything that is not a normal public website. The node then reports seven things: Meta pixel, Google Analytics, Tag Manager, mobile viewport tag, page title, meta description and download time. The result is also stored in `ai_connect_demo_site_checks`. |
| `save_lead` | name, business name, website (optional), what they sell, monthly ad budget (number), main goal, one contact, one-line summary | Checks types, lengths, contact format and website format. Saves a row in `ai_connect_demo_leads`, then sends the Telegram alert. Both carry the website findings, which n8n reads from its own table, not from the model, and a lead score. On bad input it saves nothing and tells the model which field to fix. |
| `book_intro_call` | the saved contact, a slot (optional) | Without a slot it returns the open slots. With a slot from that list it writes the slot on the lead's row and sends a second alert. |

`check_website`, `save_lead` and `book_intro_call` are "Call n8n Sub-Workflow Tool" nodes with typed inputs (`$fromAI`), so the model receives a real JSON schema and sends structured fields, not one text blob.

## Run it

You need Node.js, n8n 2.x (I built this on 2.35.7), a Telegram bot credential in n8n, and AI Wallet in your browser.

1. **Create the three data tables.** In n8n, go to Data tables and choose Create data table.
   - Import CSV: `data/agency_info.csv` as `ai_connect_demo_agency_info`
   - Import CSV: `data/leads_example.csv` as `ai_connect_demo_leads`. Check that `monthly_ad_budget` came in as a number column and the rest as text, then delete the example row.
   - From scratch: `ai_connect_demo_site_checks` with three columns, `host` (text), `reachable` (boolean) and `findings` (text).

   The names must match exactly, because the workflow finds the tables by name.
2. **Import the workflow.** Workflows, then Import from file, then `n8n-workflow.json`. On the two Telegram nodes, pick your own Telegram credential and replace `YOUR_TELEGRAM_CHAT_ID` with your chat id.
3. **Publish the workflow.** The address `/mcp/agency-demo` does not exist until you do.
4. **Start the page.**
   ```bash
   node server.js
   ```
   This also starts the download helper that `check_website` uses, on `127.0.0.1:4611`.
5. **Open http://localhost:4610** and talk to the chat. Ask what Google Ads management costs, then say you want help with your ads.

To check the four tools without the chat:

```bash
./test-tools.sh
```

It calls each tool through `/api/mcp` the way the chat does and prints PASS or FAIL for eleven cases. The two passing lead cases save a test lead and send two real Telegram alerts, and the website cases need internet access.

The site key in `index.html` is mine. It is public by design and works on `localhost`. For your own domain, create one with `npx @tensorpass/aiconnect site-key <domain>`.

## What I learned the hard way

**The MCP Server Trigger has to be `typeVersion: 2`.** With version 1, n8n only registers the older SSE layout, and a POST to `/mcp/<path>` returns 404 with "This webhook is not registered for POST requests". AI Connect speaks Streamable HTTP, which needs version 2.

**The workflow has to be published.** The production URL is only registered for a published workflow.

**A multi-step tool needs a sub-workflow, and it can be the same workflow.** Only tool nodes connect to the MCP trigger, so "validate, save, then alert" cannot hang off it directly. Both tools call their own workflow (`{{ $workflow.id }}`), an Execute Workflow Trigger starts the run, and a Switch routes by a fixed `action` value that each tool node sets itself. The result is one file to import, with no second workflow to link by id.

**Let n8n work out the weekday.** My first version returned slots as `2026-12-24 10:00` and left the wording to the model. The tool now returns "Thursday 24 December at 10:00" next to each slot code, so the model never has to calculate a date.

**A Code node cannot download a stranger's URL safely.** On my n8n the Code node runs in a sandbox with no `URL`, `fetch` or `AbortController`, and `this.helpers.httpRequest` reads the whole response before it returns (n8n sets axios `maxContentLength` to `Infinity`). So there is no way to cap a download, and no way to choose the IP address it connects to. My first version did the download in the Code node and had both gaps. Now the download lives in `safe-fetch.js`, about 170 lines of plain Node, and the page analysis stays in n8n.

**The chat element opens from page code with one attribute.** `chat.setAttribute('open', '')` is all the "Talk to us" buttons do.

## Can the page call n8n from another origin?

Short answer: not directly. n8n answers CORS, but it leaves out one header that a browser needs.

I tested n8n 2.35.7 with curl, sending an `Origin` header:

```bash
# Preflight
curl -i -X OPTIONS http://localhost:5678/mcp/agency-demo \
  -H "Origin: https://example.org" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: content-type, accept, mcp-session-id"

# The first MCP call
curl -i -X POST http://localhost:5678/mcp/agency-demo \
  -H "Origin: https://example.org" \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"cors-test","version":"0"}}}'
```

What came back:

- The preflight returns 204 with `Access-Control-Allow-Origin` set to the calling origin, `Access-Control-Allow-Methods: OPTIONS, DELETE, GET, POST`, and the requested headers allowed.
- The POST returns 200 with the same `Access-Control-Allow-Origin`, and the session id in an `Mcp-Session-Id` response header.
- There is no `Access-Control-Expose-Headers`. A browser hides `Mcp-Session-Id` from page code unless that header lists it.
- A follow-up call without the session id fails with 400, "Bad Request: Server not initialized".

I confirmed the third point in Chrome. A `fetch` from the page on port 4610 to n8n on port 5678 returned 200, but the only readable response headers were `cache-control`, `content-length` and `content-type`. The same call through `/api/mcp` could read the session id.

So a page on GitHub Pages with n8n on another host needs something in front of n8n: either a proxy on the page's own origin, which is what `server.js` does here, or a reverse proxy that adds `Access-Control-Expose-Headers: Mcp-Session-Id`. I have not run the AI Connect chat itself against n8n cross-origin; the above is what the headers and a plain `fetch` show.

## Lead score

Every saved lead gets a score, so the salesperson knows who to call first. It is the first line of the Telegram alert, with the reason, and it is saved in the `lead_score` column. The chat never sees it.

| What n8n knows | Points |
|---|---|
| Budget of 3,000 USD a month or more | 2 |
| Budget of 1,000 to 2,999 USD a month | 1 |
| The website opened when it was checked | 1 |
| The check found a Meta pixel, Google Analytics or Tag Manager | 1 |

Three points or more is hot. Under 1,000 USD a month is cold whatever else is true, because the agency's own FAQ says that is usually not a fit. Everything else is warm. The numbers are three constants at the top of the `Score lead and write alert` node.

```bash
node test-lead-score.js   # 7 checks of the rules, no n8n needed
```

## Letting a visitor point n8n at a URL

`check_website` downloads an address that a stranger typed, from a machine inside my network. Without checks a visitor could aim it at `localhost`, the router or an internal tool, and read the answer back through the chat.

The download is done by `safe-fetch.js`. `server.js` offers it to n8n on `127.0.0.1:4611`, a port bound to loopback, so only programs on the same machine can reach it. It applies three rules:

- **The address.** Only `http` or `https`, a real domain name, no port and no `user:password@`. Raw IP addresses in any spelling, and names like `localhost` or `wiki.internal`, stop here.
- **Where the name points.** The name is resolved once. If any of its addresses is private, loopback or link-local, IPv4 or IPv6, the request is refused.
- **The connection.** The socket connects to the address that was just checked, not to the name. A DNS server cannot give one answer to the check and another to the download (DNS rebinding). Reading stops at 2 MB by closing the connection, and the whole job gets 15 seconds.

Redirects are followed by hand, three at most, and every hop goes through all three rules. Only the home page is fetched, whatever path was typed.

```bash
node test-check-website.js            # 20 checks, no network and no n8n needed
node test-check-website.js --online   # plus 3 checks against real sites
```

The tests use real connections. A local server plays the hostile sites: one that redirects into the private network, one whose page never ends, one that sends a byte at a time, and a DNS answer that changes after the check. `--online` adds a real redirect to `127.0.0.1`, a real name that resolves to this machine, and a real 12 MB page. The second half of the file runs the node's code, taken from `n8n-workflow.json`, to check the page analysis.

What is left:

- **The helper has to run on the same machine as n8n.** The node calls `127.0.0.1:4611`. With n8n in Docker or in the cloud, the helper has to move next to it. If it is not running, the tool says the check is unavailable and the chat carries on.
- **Tags loaded by other scripts are invisible.** The findings come from the page source. That is why the tool says "not found in the page code" and the prompt forbids "your site has no pixel". The Meta pixel is recognised by its script, its tracking image, or the pixel setting a Shopify store embeds.
- **Pages are requested uncompressed and read as UTF-8.** A site that compresses anyway, or uses an old encoding, gives a wrong title.

## Visitor input is untrusted

Everything a visitor types reaches n8n only as tool arguments.

- Each field is checked for type and length. The contact must look like an email or a phone number, and the website like a normal web address.
- A slot is accepted only if it is exactly one of the slots n8n generated.
- The text is stored and sent to Telegram with `&`, `<` and `>` escaped. No model in n8n ever reads it, so there is nothing for an injected instruction to steer.
- The `action` that routes a call is set by the tool node, not by the model.
- A website's page title is somebody else's text too. It is stripped of tags, cut to 80 characters and escaped like the rest.

## Limits

- **n8n runs on my machine.** There is no live link, so this ships as a repo. A public version needs n8n on a public URL, behind a proxy for the reason above.
- **The MCP endpoint has no authentication.** Anyone who can reach it can call `save_lead`. That is fine on localhost. In public it needs rate limiting at the proxy, because a browser page cannot keep a secret.
- **There is no real calendar.** Slots are 10:00 and 15:00 on the next three working days, in the workflow's time zone. Two leads can pick the same slot, and public holidays are offered like any other day.
- **A booking finds its lead by contact.** If the same contact saved two leads, both rows get the slot.
- **Website findings are stored per domain and never expire.** A lead saved next month gets the findings from the first check of that domain.
- **Prices live in two places:** the data table the chat reads, and the pricing section of the page.
- **I tested the chat with my own Claude account** through AI Wallet. I have not run it on ChatGPT or Gemini.
- **I verified the import with the n8n command line** on an empty n8n, using a copy of `n8n-workflow.json` with an `id` field added, which that command requires. The file itself has no id, as the editor's Import from file expects.

## Files

| File | What it is |
|---|---|
| `index.html` | The page, the chat element and the system prompt. Plain HTML and CSS. |
| `server.js` | Serves the page, forwards `/api/mcp` to n8n, and offers `safe-fetch.js` to n8n on a loopback port. No dependencies. |
| `safe-fetch.js` | Downloads one page for `check_website`: address rules, pinned IP, 2 MB and 15 second limits. |
| `n8n-workflow.json` | The workflow export. Credentials by name only, chat id replaced with a placeholder. |
| `data/` | The contents of the agency and leads data tables, as CSV. |
| `test-tools.sh` | Eleven curl checks against the four tools, through the running page server. |
| `test-lead-score.js` | Seven checks of the scoring rules, run on the node's code from `n8n-workflow.json`. |
| `test-check-website.js` | Twenty checks of the download rules and the node's page analysis, on real local connections. |

Demo site. Neon Otter is a fictional company.
