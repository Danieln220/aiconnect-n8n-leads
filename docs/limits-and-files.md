# Limits and files

## Limits

- **n8n runs on my machine.** There is no live link, so this ships as a repo. A public version needs n8n on a public URL, behind a proxy, for the reason in [Can the page call n8n from another origin?](cross-origin-test.md).
- **The MCP endpoint has no authentication.** Anyone who can reach it can call `save_lead`. That is fine on localhost. In public it needs rate limiting at the proxy, because a browser page cannot keep a secret.
- **The contact form has no spam protection.** Like the MCP endpoint, anyone who can reach `/api/lead` can save a lead and trigger an alert. In public it needs the same rate limiting.
- **The form does not check the website.** It reuses findings when the chat already checked that domain. Otherwise the lead is saved with "Website was not checked" and earns no website points, so that lead can be warm at most.
- **There is no real calendar.** Slots are 10:00 and 15:00 on the next three working days, in the workflow's time zone. Two leads can pick the same slot, and public holidays are offered like any other day.
- **A booking finds its lead by contact.** If the same contact saved two leads, both rows get the slot.
- **Website findings are stored per domain and never expire.** A lead saved next month gets the findings from the first check of that domain.
- **Prices live in two places:** the data table the chat reads, and the pricing section of the page.
- **I tested the chat with my own Claude account** through AI Wallet. I have not run it on ChatGPT or Gemini.
- **I verified the import two ways, and publishing only one way.** On an empty n8n, with the command line: all 30 nodes and their connections arrive, the workflow publishes with no Slack credential, and the tools answer at `/mcp/agency-demo`. With no data tables created there, the six checks in `test-tools.sh` that need no table pass and the other five fail with "Data table not found", as they should. That command needs an `id` field, so I used a copy of `n8n-workflow.json` with one added. The file itself has none, as the editor's Import from file expects. Through the editor's Import from file, on my own n8n: all 30 nodes and 28 connections arrive, the Slack nodes stay switched off and both trigger nodes keep their `webhookId`. The editor drops the settings that equal n8n's defaults and changes nothing else. I did not publish that copy, because the live workflow already holds the same two paths, so publishing from the editor is untested.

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

[Back to the README](../README.md)
