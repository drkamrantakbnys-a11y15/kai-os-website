import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PK018_SALES } from '../src/config/pk018-sales.mjs';

// Part 9.6e: the services page makes existing offers discoverable without adding a checkout, storage or claims.
const read = (p) => readFileSync(new URL('../dist/' + p, import.meta.url), 'utf8');
const page = read('services/index.html');
const home = read('index.html');
const contact = read('contact/index.html');
const main = page.match(/<main\b[\s\S]*?<\/main>/)[0];
const decode = (h) => h.replaceAll('&amp;', '&').replaceAll('&#39;', "'");

test('services page lists PK-018 and links to its existing kit page, never straight to Razorpay', () => {
  assert.match(main, /Freelancer Invoice Review Kit/);
  assert.match(main, /id="services-pk018-link"[^>]*href="\/blog\/freelancer-time-to-invoice-checklist\/#kit-heading"|href="\/blog\/freelancer-time-to-invoice-checklist\/#kit-heading"[^>]*id="services-pk018-link"/);
  assert.ok(!/rzp\.io|razorpay\.com/i.test(main), 'checkout stays on the kit page with its terms acknowledgement');
  assert.equal(main.includes('₹199'), PK018_SALES.SALES_ENABLED === true);
});

test('Maintenance Desk is presented as a consultation pilot with limits and no invented results or prices', () => {
  const t = decode(main);
  for (const s of ['Pilot service', 'fictional data only', 'no customer results', 'does not message your tenants or vendors', 'not an emergency service'])
    assert.ok(t.includes(s), s);
  assert.ok(!/₹\s?5,?000|₹\s?2,?000|testimonial|trusted by|customers love|guarantee/i.test(t));
});

test('consultation sends nothing itself: no form submit, no fetch, only a visitor-sent mailto', () => {
  assert.ok(!/<form\b/i.test(main));
  assert.ok(!/fetch\(|\/api\/kai\/leads|XMLHttpRequest|sendBeacon/.test(page));
  assert.match(decode(main), /href="mailto:drkamrantakbnys@gmail\.com\?subject=/);
  assert.match(decode(main), /nothing is sent or stored by this website/);
});

test('homepage and navigation link to the offers; existing pages keep their URLs', () => {
  assert.match(home, /id="hero-services-link"/);
  assert.match(home, /href="\/blog\/freelancer-time-to-invoice-checklist\/#kit-heading"/);
  assert.match(home, /href="\/services"/);
  assert.match(contact, /href="\/services"/);       // header and footer appear site-wide
  for (const p of ['blog/freelancer-time-to-invoice-checklist/index.html', 'kit-terms/index.html', 'privacy/index.html', 'terms/index.html', 'contact/index.html'])
    assert.ok(read(p).length > 1000, p);
});

test('services page is indexable with its own canonical URL', () => {
  assert.match(page, /<link rel="canonical" href="https:\/\/projectkai\.dev\/services"/);
  assert.ok(!/noindex/i.test(page));
});

test('sitemap lists the commercial pages at their canonical URLs', () => {
  const map = read('sitemap.xml');
  assert.match(map, /<loc>https:\/\/projectkai\.dev\/services<\/loc>/);
  assert.match(map, /<loc>https:\/\/projectkai\.dev\/blog\/freelancer-time-to-invoice-checklist<\/loc>/);
  const kit = read('blog/freelancer-time-to-invoice-checklist/index.html');
  assert.match(kit, /<link rel="canonical" href="https:\/\/projectkai\.dev\/blog\/freelancer-time-to-invoice-checklist"/);
});
