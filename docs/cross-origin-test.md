# The cross-origin test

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

[Back to the README](../README.md)
