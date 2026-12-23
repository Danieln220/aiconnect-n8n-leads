# AI Connect + n8n: a lead chat for a small agency

n8n serves the tools, the page holds the conversation.

- A landing page for a fictional marketing agency. Its `<aiconnect-chat>` answers pricing questions, checks the visitor's website, qualifies the lead and books an intro call.
- The four tools come from one n8n workflow, through n8n's MCP Server Trigger. n8n checks every field, saves the lead, scores it and alerts Slack.
- A plain contact form sends the same lead down the same path.

**Video walkthrough:**

https://github.com/user-attachments/assets/5fc6a35e-0d12-4cb0-8166-9c0a4ce6bc85

## Two ways to run it

| | Command | What you need |
|---|---|---|
| Mock mode | `node server.js --mock` | Node.js. No n8n, nothing is saved, no alert is sent. |
| Full mode | `node server.js` | Node.js and n8n with the workflow imported. |

Then open http://localhost:4610. Every step, Slack included: [docs/setup.md](docs/setup.md).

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

## The four tools

- `agency_info`: services, prices and FAQ from a data table.
- `check_website`: a safe download of the visitor's home page, seven findings.
- `save_lead`: checks every field, saves the lead with a [score](docs/lead-score-and-form.md), alerts Slack.
- `book_intro_call`: lists the open slots, or books one.

Inputs and checks: [docs/tools.md](docs/tools.md).

## What I learned

- The MCP Server Trigger must be `typeVersion: 2`, or AI Connect's POST gets a 404. [More](docs/what-i-learned.md)
- n8n sends no `Access-Control-Expose-Headers`, so a page on another origin cannot read `Mcp-Session-Id`. [The test](docs/cross-origin-test.md)
- A multi-step tool can be a sub-workflow of its own workflow: one file to import. [More](docs/what-i-learned.md)
- A Code node cannot download a stranger's URL safely, hence `safe-fetch.js`. [Safety notes](docs/website-check-safety.md)
- An exported trigger needs its `webhookId`, or the tools get another address. [More](docs/what-i-learned.md)

## Limits of this demo

- n8n runs on my machine. There is no live link.
- The MCP endpoint and the form have no authentication or spam protection.
- There is no real calendar. Two leads can pick the same slot.
- Tested with my own Claude account, not ChatGPT or Gemini.

All limits and the file list: [docs/limits-and-files.md](docs/limits-and-files.md). The fallback form: [docs/lead-score-and-form.md](docs/lead-score-and-form.md).

Demo site. Neon Otter is a fictional company.
