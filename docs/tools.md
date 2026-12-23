# The tools and how input is checked

- A landing page for a fictional marketing agency, with an `<aiconnect-chat>` that answers pricing questions, takes a quick look at the visitor's website, qualifies them as a lead and books an intro call.
- The chat gets its four tools from one n8n workflow, through n8n's MCP Server Trigger. n8n checks every field, saves the lead, scores it and alerts the sales team in Slack.
- A plain contact form sends the same lead down the same path, for visitors who do not use the chat.

The page holds the conversation and pays nothing per answer. n8n holds the facts and the side effects. Nothing about the agency is written into the prompt: prices come from a data table, so changing a price is a table edit.

## The tools

| Tool | Input | What n8n does |
|---|---|---|
| `agency_info` | none | Returns every row of the `ai_connect_demo_agency_info` table. The system prompt tells the model to quote prices only from this. |
| `check_website` | a website address | Asks a local helper (`safe-fetch.js`) for the home page. The helper refuses anything that is not a normal public website. The node then reports seven things: Meta pixel, Google Analytics, Tag Manager, mobile viewport tag, page title, meta description and download time. The result is also stored in `ai_connect_demo_site_checks`. |
| `save_lead` | name, business name, website (optional), what they sell, monthly ad budget (number), main goal, one contact, one-line summary | Checks types, lengths, contact format and website format. Saves a row in `ai_connect_demo_leads`, then sends the Slack alert. Both carry the website findings, which n8n reads from its own table, not from the model, and a lead score. On bad input it saves nothing and tells the model which field to fix. |
| `book_intro_call` | the saved contact, a slot (optional) | Without a slot it returns the open slots. With a slot from that list it writes the slot on the lead's row and sends a second alert. |

`check_website`, `save_lead` and `book_intro_call` are "Call n8n Sub-Workflow Tool" nodes with typed inputs (`$fromAI`), so the model receives a real JSON schema and sends structured fields, not one text blob.

## Visitor input is untrusted

Everything a visitor types reaches n8n only as tool arguments, or as the fields of the contact form, which go through the same checks.

- Each field is checked for type and length. The contact must look like an email or a phone number, and the website like a normal web address.
- A slot is accepted only if it is exactly one of the slots n8n generated.
- The text is stored and sent to Slack with `&`, `<` and `>` escaped. In Slack those characters are commands: `<!channel>` pings everyone and `<address|words>` hides where a link goes. No model in n8n ever reads the text, so there is nothing for an injected instruction to steer.
- The `action` that routes a call is set by the tool node, not by the model.
- A website's page title is somebody else's text too. It is stripped of tags, cut to 80 characters and escaped like the rest.

[Back to the README](../README.md)
