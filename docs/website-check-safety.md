# Website check: safety notes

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

[Back to the README](../README.md)
