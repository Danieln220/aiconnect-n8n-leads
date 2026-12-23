# Setup: mock mode, n8n and Slack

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

[Back to the README](../README.md)
