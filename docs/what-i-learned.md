# What I learned

## Why n8n

The AI Connect repo has one example today, `examples/web-components`. A Mastra example is an open pull request ([#899](https://github.com/tensorpass/aiconnect/pull/899)) that is not merged yet, and nothing covers n8n. n8n is where a lot of small-business automation already runs, so I wanted to see how well the two fit.

## What I learned the hard way

**The MCP Server Trigger has to be `typeVersion: 2`.** With version 1, n8n only registers the older SSE layout, and a POST to `/mcp/<path>` returns 404 with "This webhook is not registered for POST requests". AI Connect speaks Streamable HTTP, which needs version 2.

**The workflow has to be published.** The production URL is only registered for a published workflow.

**An exported trigger node needs its `webhookId`.** My sanitizer removed it as an instance id. Imported with the command line into an empty n8n, the workflow then published its tools at `/mcp/<workflow id>/mcp%20server%20trigger/agency-demo`, not `/mcp/agency-demo`. The export now carries a made-up `webhookId` on the MCP trigger and on the Contact form webhook.

**A multi-step tool needs a sub-workflow, and it can be the same workflow.** Only tool nodes connect to the MCP trigger, so "validate, save, then alert" cannot hang off it directly. Both tools call their own workflow (`{{ $workflow.id }}`), an Execute Workflow Trigger starts the run, and a Switch routes by a fixed `action` value that each tool node sets itself. The result is one file to import, with no second workflow to link by id.

**Let n8n work out the weekday.** My first version returned slots as `2026-12-24 10:00` and left the wording to the model. The tool now returns "Thursday 24 December at 10:00" next to each slot code, so the model never has to calculate a date.

**A Code node cannot download a stranger's URL safely.** On my n8n the Code node runs in a sandbox with no `URL`, `fetch` or `AbortController`, and `this.helpers.httpRequest` reads the whole response before it returns (n8n sets axios `maxContentLength` to `Infinity`). So there is no way to cap a download, and no way to choose the IP address it connects to. My first version did the download in the Code node and had both gaps. Now the download lives in `safe-fetch.js`, about 170 lines of plain Node, and the page analysis stays in n8n.

**The chat element opens from page code with one attribute.** `chat.setAttribute('open', '')` is all the "Talk to us" buttons do.

[Back to the README](../README.md)
