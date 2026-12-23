// test-lead-score.js - checks the lead scoring rules, without n8n and without the internet.
//
// How to use:  node test-lead-score.js
//
// It takes the real code of the "Score lead and write alert" node out of n8n-workflow.json
// and runs it on made-up leads, so a change to the rules that breaks them shows up here.
const fs = require('fs');
const assert = require('assert');

const workflow = JSON.parse(fs.readFileSync(__dirname + '/n8n-workflow.json', 'utf8'));
const code = workflow.nodes.find((node) => node.name === 'Score lead and write alert').parameters.jsCode;
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const nodeCode = new AsyncFunction('$input', code);

const TRACKED = 'Meta pixel: found; Google Analytics: not found in the page code; Mobile viewport tag: found';
const UNTRACKED = 'Meta pixel: not found in the page code; Google Analytics: not found in the page code; Google Tag Manager: not found in the page code';

// score(): runs the node on one made-up lead and returns its answer.
async function score(budget, site_opened, website_findings, extra = {}) {
  const lead = {
    name: 'Test', business_name: 'Test Co', website: 'https://example.com', what_they_sell: 'things',
    monthly_ad_budget: budget, main_goal: 'sales', preferred_contact: 'a@example.com', summary: 'test',
    website_findings, ...extra,
  };
  const items = await nodeCode.call({}, { first: () => ({ json: { lead, site_opened } }) });
  return items[0].json;
}

const tests = {
  'a budget under 1000 USD is cold, whatever else is true': async () => {
    assert.strictEqual((await score(999, true, TRACKED)).lead.lead_score, 'cold');
    assert.strictEqual((await score(0, false, 'No website given')).lead.lead_score, 'cold');
  },
  'a workable budget alone is warm': async () => {
    assert.strictEqual((await score(1000, false, 'No website given')).lead.lead_score, 'warm');
    assert.strictEqual((await score(2999, false, 'Website was not checked')).lead.lead_score, 'warm');
  },
  'a workable budget with a working website and tracking is hot': async () => {
    assert.strictEqual((await score(1500, true, TRACKED)).lead.lead_score, 'hot');
    assert.strictEqual((await score(1500, true, UNTRACKED)).lead.lead_score, 'warm');   // no tracking: one point short
  },
  'a big budget needs one more good sign to be hot': async () => {
    assert.strictEqual((await score(3000, false, 'No website given')).lead.lead_score, 'warm');
    assert.strictEqual((await score(3000, true, UNTRACKED)).lead.lead_score, 'hot');
    assert.strictEqual((await score(50000, true, TRACKED)).lead.lead_score, 'hot');
  },
  'a site that could not be opened earns nothing': async () => {
    assert.strictEqual((await score(3000, false, 'Could not open the site (no answer)')).lead.lead_score, 'warm');
  },
  'the alert starts with the score and says why': async () => {
    const hot = await score(5000, true, TRACKED);
    const firstLine = hot.alert_text.split('\n')[0];
    assert.match(firstLine, /HOT lead\* \(big budget, website works, tracking already installed\)/);
    assert.match((await score(500, true, TRACKED)).alert_text.split('\n')[0], /COLD lead\* \(budget under 1000 USD\)/);
  },
  'text typed by the visitor cannot ping the channel or fake a link in Slack': async () => {
    // In Slack, <!channel> pings everyone and <address|words> is a link that hides its address.
    const r = await score(2000, false, 'No website given', { business_name: 'Tom & Jerry <!channel>', summary: '<https://bad.example|Click here>' });
    assert.ok(r.alert_text.includes('Tom &amp; Jerry &lt;!channel&gt;'));
    assert.ok(!r.alert_text.includes('<'));   // no raw < anywhere, so Slack sees no special command
  },
};

(async () => {
  let failed = 0;
  for (const [name, test] of Object.entries(tests)) {
    try { await test(); console.log('PASS  ' + name); }
    catch (error) { failed++; console.log('FAIL  ' + name + '\n      ' + error.message); }
  }
  console.log(failed ? failed + ' test(s) failed.' : 'All lead score checks pass.');
  process.exit(failed ? 1 : 0);
})();
