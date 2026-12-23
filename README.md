# AI Connect + n8n: a lead chat for a small agency

n8n serves the tools, the page holds the conversation.

- A landing page for a fictional marketing agency, with an `<aiconnect-chat>` that answers pricing questions, takes a quick look at the visitor's website, qualifies them as a lead and books an intro call.
- The chat gets its four tools from one n8n workflow, through n8n's MCP Server Trigger. n8n checks every field, saves the lead, scores it and alerts the sales team in Slack.
- A plain contact form sends the same lead down the same path, for visitors who do not use the chat.

**Video walkthrough:** _link to be added_

**Two ways to run it**

| | Command | What you need |
|---|---|---|
| Mock mode | `node server.js --mock` | Node.js. No n8n, nothing is saved, no alert is sent. See [Try it without n8n](#try-it-without-n8n). |
| Full mode | `node server.js` | Node.js and n8n with the workflow imported. See [Run it with n8n](#run-it-with-n8n). |

Either way, open http://localhost:4610 and talk to the chat.

**Why n8n.** The AI Connect repo has one example today, `examples/web-components`. A Mastra example is an open pull request ([#899](https://github.com/tensorpass/aiconnect/pull/899)) that is not merged yet, and nothing covers n8n. n8n is where a lot of small-business automation already runs, so I wanted to see how well the two fit.

## How this maps to the Solutions Engineer role

From the [job post](https://tensorpass.app/careers/solutions-engineer), in my words. Only the lines this project can honestly show.

| The role asks for | Where it is in this repo |
|---|---|
| Having written an MCP server or a tool for a model | Four tools in `n8n-workflow.json`, served by n8n's MCP Server Trigger. `mock-tools.js` is a small MCP server written by hand. |
| Delivering AI features on a custom stack | `index.html` and `server.js`: plain HTML and Node, no framework, with `<aiconnect-chat>` wired to the tools. It runs on localhost for a made-up agency, not on a customer's live site. |
| Helping others deliver on their own | Mock mode in one command, import steps, Slack setup steps and a sanitized export, so someone else can repeat this without me. |
| Using coding agents in daily work | Built with Claude Code. I wrote the brief and the rules, approved each stage, made every commit, and can explain how it works. |

Not in this repo, but part of my work: I talk with small business owners every day about their stores and ad campaigns in my sales job at a marketing agency, and I built my own Shopify store to learn the platform. Not shown anywhere yet: delivering AI Connect on a real customer's live site.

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
        ├─ save_lead         validate → attach findings → score → insert row → Slack alert
        └─ book_intro_call   validate slot → update row → Slack alert

  contact form  ──▶  /api/lead (server.js)  ──▶  n8n /webhook/agency-demo-lead
                                                   └─ joins save_lead at "validate"
```

The page holds the conversation and pays nothing per answer. n8n holds the facts and the side effects. Nothing about the agency is written into the prompt: prices come from a data table, so changing a price is a table edit.

## The tools

| Tool | Input | What n8n does |
|---|---|---|
| `agency_info` | none | Returns every row of the `ai_connect_demo_agency_info` table. The system prompt tells the model to quote prices only from this. |
| `check_website` | a website address | Asks a local helper (`safe-fetch.js`) for the home page. The helper refuses anything that is not a normal public website. The node then reports seven things: Meta pixel, Google Analytics, Tag Manager, mobile viewport tag, page title, meta description and download time. The result is also stored in `ai_connect_demo_site_checks`. |
| `save_lead` | name, business name, website (optional), what they sell, monthly ad budget (number), main goal, one contact, one-line summary | Checks types, lengths, contact format and website format. Saves a row in `ai_connect_demo_leads`, then sends the Slack alert. Both carry the website findings, which n8n reads from its own table, not from the model, and a lead score. On bad input it saves nothing and tells the model which field to fix. |
| `book_intro_call` | the saved contact, a slot (optional) | Without a slot it returns the open slots. With a slot from that list it writes the slot on the lead's row and sends a second alert. |

`check_website`, `save_lead` and `book_intro_call` are "Call n8n Sub-Workflow Tool" nodes with typed inputs (`$fromAI`), so the model receives a real JSON schema and sends structured fields, not one text blob.

## Try it without n8n

```bash
node server.js --mock
```

Then open http://localhost:4610. **Mock mode. No n8n, nothing is saved, no alert is sent.** The page shows the same sentence in a strip at the top.

In mock mode `server.js` answers `/api/mcp` and the contact form itself, from `mock-tools.js`. The chat finds the same four tools and gets the same answers, because the mock does not re-write the tools. It reads their names, descriptions and inputs from `n8n-workflow.json` and runs that file's Code nodes: the field checks, the lead score, the call slots and the website analysis.

What is real in mock mode and what is not:

- `check_website` really downloads the home page, through `safe-fetch.js` with all its rules.
- Leads live in memory until the server stops. That is enough to save a lead and then book a call for it.
- The Slack message is printed in the terminal instead of sent.
- Call slots use this computer's time zone. n8n uses the workflow's.
- The data table, Switch and IF nodes are not run. `mock-tools.js` stands in for them with about twenty lines, and those are the lines where the mock could drift from the workflow.

The mock replaces n8n, not the model, so the chat still needs AI Wallet or the free answers. `./test-tools.sh` passes the same fourteen checks against the mock. I also connected to it with `@modelcontextprotocol/client`, the MCP client AI Connect is built on, and the tool list it received was identical to the one n8n sends. Then I ran a whole conversation against the mock in Chrome with my Claude account: a price question, the website check, saving the lead and booking a call.

## Run it with n8n

You need Node.js, n8n 2.x (I built this on 2.35.7) and AI Wallet in your browser. Slack is optional.

1. **Create the three data tables.** In n8n, go to Data tables and choose Create data table.
   - Import CSV: `data/agency_info.csv` as `ai_connect_demo_agency_info`
   - Import CSV: `data/leads_example.csv` as `ai_connect_demo_leads`. Check that `monthly_ad_budget` came in as a number column and the rest as text, then delete the example row.
   - From scratch: `ai_connect_demo_site_checks` with three columns, `host` (text), `reachable` (boolean) and `findings` (text).

   The names must match exactly, because the workflow finds the tables by name.
2. **Import the workflow.** Workflows, then Import from file, then `n8n-workflow.json`. The two Slack nodes arrive switched off, so everything works without Slack: leads are saved and no alert is sent. To get the alerts, see [Slack alerts](#slack-alerts-optional).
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

It calls each tool through `/api/mcp` the way the chat does, posts to the contact form address, and prints PASS or FAIL for fourteen cases. The passing cases save two test leads, and post three messages to Slack if the Slack nodes are on. The website cases need internet access.

The site key in `index.html` is mine. It is public by design and works on `localhost`. For your own domain, create one with `npx @tensorpass/aiconnect site-key <domain>`.

## Slack alerts (optional)

A saved lead and a booked call each post one message to `#new-leads`: the score and the reason on top, then the lead's details and the website findings. The lead is saved before the alert is sent, and both Slack nodes continue on error, so a Slack problem never loses a lead.

The alert is off until you turn it on. n8n will not publish a workflow that has a Slack node without a credential, so the export ships both Slack nodes switched off, and a switched-off node passes the lead straight through.

To turn it on:

1. In Slack, create a channel called `new-leads`.
2. At https://api.slack.com/apps choose Create New App, then From scratch. Pick a name and your workspace.
3. Under OAuth & Permissions, add two Bot Token Scopes: `chat:write` and `chat:write.public`. The second lets the bot post to a public channel without being invited to it.
4. Choose Install to Workspace and copy the Bot User OAuth Token. It starts with `xoxb-`.
5. In n8n, create a credential of type Slack API and paste the token into Access Token. The token stays in n8n's credential store and never appears in the workflow.
6. Open `Send lead alert` and `Send booking alert`, pick that credential on each, and switch each node on (select it and press D). Publish.

In a real setup the saved lead would also go to the team's CRM. In n8n that is one node swapped: the `Save lead row` data table node becomes a HubSpot, Pipedrive or monday.com node.

## No wallet, no lost lead

AI Connect answers with the visitor's own AI account. A visitor with no wallet and no account gets three free answers in 24 hours on a site with a site key, then a step that asks them to install AI Wallet or sign in. Qualifying a lead takes about eight answers, so that visitor cannot finish in the chat.

The page therefore has a contact form under the chat button, always visible, with the same fields. It posts JSON to `/api/lead`, `server.js` forwards it to a Webhook node in the same workflow, and that node feeds the `Validate lead` node the chat uses. From there nothing differs: same checks, same website findings, same score, same row, same Slack alert. The row and the alert say `form` where the chat's say `chat`.

Three things the form path does on its own:

- `server.js` takes only a POST with `Content-Type: application/json`, of 10 KB at most. A form on another site cannot send JSON here without a CORS preflight, which this server never answers.
- The form has no summary field. n8n writes the summary and ignores one that was sent, and it sets `source` itself.
- If n8n answers with an error, the visitor gets one plain line. n8n's own error carries file paths and a stack trace.

## Lead score

Every saved lead gets a score, so the salesperson knows who to call first. It is the first line of the Slack alert, with the reason, and it is saved in the `lead_score` column. The chat never sees it.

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

## Visitor input is untrusted

Everything a visitor types reaches n8n only as tool arguments, or as the fields of the contact form, which go through the same checks.

- Each field is checked for type and length. The contact must look like an email or a phone number, and the website like a normal web address.
- A slot is accepted only if it is exactly one of the slots n8n generated.
- The text is stored and sent to Slack with `&`, `<` and `>` escaped. In Slack those characters are commands: `<!channel>` pings everyone and `<address|words>` hides where a link goes. No model in n8n ever reads the text, so there is nothing for an injected instruction to steer.
- The `action` that routes a call is set by the tool node, not by the model.
- A website's page title is somebody else's text too. It is stripped of tags, cut to 80 characters and escaped like the rest.

## Limits

- **n8n runs on my machine.** There is no live link, so this ships as a repo. A public version needs n8n on a public URL, behind a proxy, for the reason in [Can the page call n8n from another origin?](#can-the-page-call-n8n-from-another-origin).
- **The MCP endpoint has no authentication.** Anyone who can reach it can call `save_lead`. That is fine on localhost. In public it needs rate limiting at the proxy, because a browser page cannot keep a secret.
- **The contact form has no spam protection.** Like the MCP endpoint, anyone who can reach `/api/lead` can save a lead and trigger an alert. In public it needs the same rate limiting.
- **The form does not check the website.** It reuses findings when the chat already checked that domain. Otherwise the lead is saved with "Website was not checked" and earns no website points, so that lead can be warm at most.
- **There is no real calendar.** Slots are 10:00 and 15:00 on the next three working days, in the workflow's time zone. Two leads can pick the same slot, and public holidays are offered like any other day.
- **A booking finds its lead by contact.** If the same contact saved two leads, both rows get the slot.
- **Website findings are stored per domain and never expire.** A lead saved next month gets the findings from the first check of that domain.
- **Prices live in two places:** the data table the chat reads, and the pricing section of the page.
- **I tested the chat with my own Claude account** through AI Wallet. I have not run it on ChatGPT or Gemini.
- **I verified the import on an empty n8n with the command line,** not through the editor. All 30 nodes and their connections arrive, the workflow publishes with no Slack credential, and the tools answer at `/mcp/agency-demo`. With no data tables created there, the six checks in `test-tools.sh` that need no table pass and the other five fail with "Data table not found", as they should. That command needs an `id` field, so I used a copy of `n8n-workflow.json` with one added. The file itself has none, as the editor's Import from file expects.

## Files

| File | What it is |
|---|---|
| `index.html` | The page, the chat element, the system prompt and the contact form. Plain HTML and CSS, and a few lines of JavaScript. |
| `server.js` | Serves the page, forwards `/api/mcp` and the contact form to n8n, and offers `safe-fetch.js` to n8n on a loopback port. With `--mock` it answers both itself. No dependencies. |
| `mock-tools.js` | Mock mode: the four tools and the form without n8n, by running the Code nodes from `n8n-workflow.json`. |
| `safe-fetch.js` | Downloads one page for `check_website`: address rules, pinned IP, 2 MB and 15 second limits. |
| `n8n-workflow.json` | The workflow export. Credentials by name only, the two Slack nodes switched off. |
| `data/` | The contents of the agency and leads data tables, as CSV. |
| `test-tools.sh` | Fourteen curl checks against the four tools and the contact form, through the running page server, in either mode. |
| `test-lead-score.js` | Seven checks of the scoring rules, run on the node's code from `n8n-workflow.json`. |
| `test-check-website.js` | Twenty checks of the download rules and the node's page analysis, on real local connections. |

---

The three sections below are the longer notes: what broke along the way, the CORS test, and how the website check is kept safe.

## What I learned the hard way

**The MCP Server Trigger has to be `typeVersion: 2`.** With version 1, n8n only registers the older SSE layout, and a POST to `/mcp/<path>` returns 404 with "This webhook is not registered for POST requests". AI Connect speaks Streamable HTTP, which needs version 2.

**The workflow has to be published.** The production URL is only registered for a published workflow.

**An exported trigger node needs its `webhookId`.** My sanitizer removed it as an instance id. Imported with the command line into an empty n8n, the workflow then published its tools at `/mcp/<workflow id>/mcp%20server%20trigger/agency-demo`, not `/mcp/agency-demo`. The export now carries a made-up `webhookId` on the MCP trigger and on the Contact form webhook.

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

Demo site. Neon Otter is a fictional company.
