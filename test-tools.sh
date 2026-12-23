#!/bin/bash
# test-tools.sh - checks that every n8n tool answers correctly.
#
# How to use:  run "node server.js" in one terminal, then "./test-tools.sh" in another.
# It calls the tools the same way the chat does: through /api/mcp, which server.js forwards to n8n.
# To skip server.js and test n8n directly:  ./test-tools.sh http://localhost:5678/mcp/agency-demo
# To test mock mode (node server.js --mock): the same command. The mock has the same tools.
# In mock mode nothing below is saved and nothing is posted to Slack.
#
# It also posts to the contact form address (/api/lead), the way the page's form does.
#
# NOTE: the three "good" tests save two real test leads. If the two Slack nodes in the workflow
# are switched on, they also post three messages to the Slack channel.
# The website tests need internet access (they look up and open example.com).

URL=${1:-http://localhost:4610/api/mcp}
HEAD=(-H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream')

# Step 1: open an MCP session. n8n answers with a session id in the response headers.
SESSION=$(curl -s -D - -o /dev/null -m 20 -X POST "$URL" "${HEAD[@]}" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"test-tools","version":"1"}}}' \
  | grep -i '^mcp-session-id' | awk '{print $2}' | tr -d '\r')
if [ -z "$SESSION" ]; then
  echo "FAIL  could not open a session at $URL (is server.js running? is the workflow published?)"
  exit 1
fi

# call <tool name> <json arguments>  -> prints n8n's raw answer
call() {
  curl -s -m 60 -X POST "$URL" "${HEAD[@]}" -H "Mcp-Session-Id: $SESSION" \
    -d "{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/call\",\"params\":{\"name\":\"$1\",\"arguments\":$2}}"
}

# check <test name> <text that must appear in the answer> <the answer>
FAILED=0
check() {
  if echo "$3" | grep -q "$2"; then
    echo "PASS  $1"
  else
    echo "FAIL  $1"; echo "      wanted: $2"; echo "      got:    $3"; FAILED=1
  fi
}

# A fresh contact for every run, so the booking test finds exactly one lead.
CONTACT="test-$(date +%s)@example.com"

# The tool inputs, written as JSON. Each one is built in its own variable first,
# because the old bash on macOS mangles JSON typed directly inside "$( ... )".
BAD_LEAD='{"name":"Test","business_name":"Test Co","what_they_sell":"things","monthly_ad_budget":2000,"main_goal":"more sales","preferred_contact":"call me maybe","summary":"test"}'
GOOD_LEAD='{"name":"Test Lead","business_name":"Test & Co <demo>","website":"example.com","what_they_sell":"Test products","monthly_ad_budget":2000,"main_goal":"More sales","preferred_contact":"'$CONTACT'","summary":"AUTOMATED TEST from test-tools.sh"}'
NO_SLOT='{"preferred_contact":"'$CONTACT'","slot":""}'
BAD_SLOT='{"preferred_contact":"'$CONTACT'","slot":"next year"}'

check "agency_info returns the real prices" "900 USD per month" "$(call agency_info '{}')"
# check_website must refuse anything that is not a normal public website (the rules are in
# safe-fetch.js, which server.js runs). The last one really downloads the page of example.com.
check "check_website refuses localhost" "cannot be checked" "$(call check_website '{"website":"http://localhost:5678"}')"
check "check_website refuses a private IP address" "cannot be checked" "$(call check_website '{"website":"192.168.1.1"}')"
check "check_website refuses a name that points to this machine" "cannot be checked" "$(call check_website '{"website":"localtest.me"}')"
check "check_website reads a normal site" "Mobile viewport tag: found" "$(call check_website '{"website":"example.com"}')"

check "save_lead refuses a bad contact" "preferred_contact must be" "$(call save_lead "$BAD_LEAD")"
check "save_lead saves a good lead" "Lead saved" "$(call save_lead "$GOOD_LEAD")"

SLOTS=$(call book_intro_call "$NO_SLOT")
check "book_intro_call lists the open slots" "Open slots" "$SLOTS"
# Take the first open slot from the answer, for example 2026-12-24 10:00
SLOT=$(echo "$SLOTS" | grep -o '20[0-9][0-9]-[0-9][0-9]-[0-9][0-9] [0-9][0-9]:[0-9][0-9]' | head -1)
UNKNOWN_CONTACT='{"preferred_contact":"nobody-'$CONTACT'","slot":"'$SLOT'"}'
GOOD_BOOKING='{"preferred_contact":"'$CONTACT'","slot":"'$SLOT'"}'

check "book_intro_call refuses a slot that is not on the list" "not available" "$(call book_intro_call "$BAD_SLOT")"
check "book_intro_call refuses an unknown contact" "No saved lead" "$(call book_intro_call "$UNKNOWN_CONTACT")"
check "book_intro_call books a real slot" "Intro call booked for" "$(call book_intro_call "$GOOD_BOOKING")"

# ---- The contact form ----
# The form is not an MCP tool. The page posts it as JSON to /api/lead, and server.js forwards it
# to the "Contact form" webhook in n8n. It ends in the same checks and the same table as save_lead.
# (Skipped when you test n8n directly, because /api/lead lives in server.js.)
if [[ "$URL" == */api/mcp ]]; then
  FORM=${URL%/api/mcp}/api/lead   # the same server, the form's address
  FORM_LEAD='{"name":"Form Lead","business_name":"Form & Co","website":"example.com","what_they_sell":"Test products","monthly_ad_budget":1500,"main_goal":"More sales","preferred_contact":"form-'$CONTACT'"}'
  form() { curl -s -m 60 -X POST "$FORM" -H "Content-Type: $1" -d "$2"; }

  check "contact form refuses a bad contact" "preferred_contact must be" "$(form application/json "$BAD_LEAD")"
  check "contact form refuses a post that is not JSON" "Send the form as JSON" "$(form text/plain "$FORM_LEAD")"
  check "contact form saves a good lead" '"ok":true' "$(form application/json "$FORM_LEAD")"
fi

if [ $FAILED -eq 0 ]; then echo "All tools work."; else echo "Some tests failed."; fi
exit $FAILED
