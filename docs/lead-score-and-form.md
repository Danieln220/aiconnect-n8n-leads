# Lead score and the contact form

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

## No wallet, no lost lead

AI Connect answers with the visitor's own AI account. A visitor with no wallet and no account gets three free answers in 24 hours on a site with a site key, then a step that asks them to install AI Wallet or sign in. Qualifying a lead takes about eight answers, so that visitor cannot finish in the chat.

The page therefore has a contact form under the chat button, always visible, with the same fields. It posts JSON to `/api/lead`, `server.js` forwards it to a Webhook node in the same workflow, and that node feeds the `Validate lead` node the chat uses. From there nothing differs: same checks, same website findings, same score, same row, same Slack alert. The row and the alert say `form` where the chat's say `chat`.

Three things the form path does on its own:

- `server.js` takes only a POST with `Content-Type: application/json`, of 10 KB at most. A form on another site cannot send JSON here without a CORS preflight, which this server never answers.
- The form has no summary field. n8n writes the summary and ignores one that was sent, and it sets `source` itself.
- If n8n answers with an error, the visitor gets one plain line. n8n's own error carries file paths and a stack trace.

[Back to the README](../README.md)
