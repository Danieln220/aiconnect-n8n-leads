# AI Connect + n8n: a lead chat for a small agency

A landing page for a fictional marketing agency, with an AI Connect chat that answers pricing questions, qualifies the visitor as a lead, saves the lead and alerts the salesperson on Telegram.

The chat gets its three tools from a single n8n workflow, through n8n's MCP Server Trigger. AI Connect has an example for Mastra but not for n8n, and n8n is where a lot of small-business automation already runs, so I wanted to see how well the two fit.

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
        ├─ save_lead         validate → insert row → Telegram alert
        └─ book_intro_call   validate slot → update row → Telegram alert
```

The page holds the conversation and pays nothing per answer. n8n holds the facts and the side effects. Nothing about the agency is written into the prompt: prices come from a data table, so changing a price is a table edit.

## The tools

| Tool | Input | What n8n does |
|---|---|---|
| `agency_info` | none | Returns every row of the `ai_connect_demo_agency_info` table. The system prompt tells the model to quote prices only from this. |
| `save_lead` | name, business name, website (optional), what they sell, monthly ad budget (number), main goal, one contact, one-line summary | Checks types, lengths, contact format and website format. Saves a row in `ai_connect_demo_leads`, then sends the Telegram alert. On bad input it saves nothing and tells the model which field to fix. |
| `book_intro_call` | the saved contact, a slot (optional) | Without a slot it returns the open slots. With a slot from that list it writes the slot on the lead's row and sends a second alert. |

`save_lead` and `book_intro_call` are "Call n8n Sub-Workflow Tool" nodes with typed inputs (`$fromAI`), so the model receives a real JSON schema and sends structured fields, not one text blob.

## Run it

You need Node.js, n8n 2.x (I built this on 2.35.7), a Telegram bot credential in n8n, and AI Wallet in your browser.

1. **Create the two data tables.** In n8n, go to Data tables, choose Create data table, then Import CSV.
   - `data/agency_info.csv` as `ai_connect_demo_agency_info`
   - `data/leads_example.csv` as `ai_connect_demo_leads`. Check that `monthly_ad_budget` came in as a number column and the rest as text, then delete the example row.

   The names must match exactly, because the workflow finds the tables by name.
2. **Import the workflow.** Workflows, then Import from file, then `n8n-workflow.json`. On the two Telegram nodes, pick your own Telegram credential and replace `YOUR_TELEGRAM_CHAT_ID` with your chat id.
3. **Publish the workflow.** The address `/mcp/agency-demo` does not exist until you do.
4. **Start the page.**
   ```bash
   node server.js
   ```
5. **Open http://localhost:4610** and talk to the chat. Ask what Google Ads management costs, then say you want help with your ads.

To check the three tools without the chat:

```bash
./test-tools.sh
```

It calls each tool through `/api/mcp` the way the chat does and prints PASS or FAIL for seven cases. The two passing cases save a test lead and send two real Telegram alerts.

The site key in `index.html` is mine. It is public by design and works on `localhost`. For your own domain, create one with `npx @tensorpass/aiconnect site-key <domain>`.

## What I learned the hard way

**The MCP Server Trigger has to be `typeVersion: 2`.** With version 1, n8n only registers the older SSE layout, and a POST to `/mcp/<path>` returns 404 with "This webhook is not registered for POST requests". AI Connect speaks Streamable HTTP, which needs version 2.

**The workflow has to be published.** The production URL is only registered for a published workflow.

**A multi-step tool needs a sub-workflow, and it can be the same workflow.** Only tool nodes connect to the MCP trigger, so "validate, save, then alert" cannot hang off it directly. Both tools call their own workflow (`{{ $workflow.id }}`), an Execute Workflow Trigger starts the run, and a Switch routes by a fixed `action` value that each tool node sets itself. The result is one file to import, with no second workflow to link by id.

**Let n8n work out the weekday.** My first version returned slots as `2026-12-24 10:00` and left the wording to the model. The tool now returns "Thursday 24 December at 10:00" next to each slot code, so the model never has to calculate a date.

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

## Visitor input is untrusted

Everything a visitor types reaches n8n only as tool arguments.

- Each field is checked for type and length. The contact must look like an email or a phone number, and the website like a normal web address.
- A slot is accepted only if it is exactly one of the slots n8n generated.
- The text is stored and sent to Telegram with `&`, `<` and `>` escaped. No model in n8n ever reads it, so there is nothing for an injected instruction to steer.
- The `action` that routes a call is set by the tool node, not by the model.

## Limits

- **n8n runs on my machine.** There is no live link, so this ships as a repo. A public version needs n8n on a public URL, behind a proxy for the reason above.
- **The MCP endpoint has no authentication.** Anyone who can reach it can call `save_lead`. That is fine on localhost. In public it needs rate limiting at the proxy, because a browser page cannot keep a secret.
- **There is no real calendar.** Slots are 10:00 and 15:00 on the next three working days, in the workflow's time zone. Two leads can pick the same slot, and public holidays are offered like any other day.
- **A booking finds its lead by contact.** If the same contact saved two leads, both rows get the slot.
- **Prices live in two places:** the data table the chat reads, and the pricing section of the page.
- **I tested the chat with my own Claude account** through AI Wallet. I have not run it on ChatGPT or Gemini.
- **I verified the import with the n8n command line** on an empty n8n, using a copy of `n8n-workflow.json` with an `id` field added, which that command requires. The file itself has no id, as the editor's Import from file expects.

## Files

| File | What it is |
|---|---|
| `index.html` | The page, the chat element and the system prompt. Plain HTML and CSS. |
| `server.js` | Serves the page and forwards `/api/mcp` to n8n. No dependencies. |
| `n8n-workflow.json` | The workflow export. Credentials by name only, chat id replaced with a placeholder. |
| `data/` | The contents of the two n8n data tables, as CSV. |
| `test-tools.sh` | Seven curl checks against the three tools. |

Demo site. Neon Otter is a fictional company.
