#!/usr/bin/env python3
"""Re-verify researched card contact data against the live issuer pages.

Usage: verify-card-contacts.py OUT.json research1.json [research2.json ...]

For every (phone number, source URL) pair cited in the research files this
fetches the URL itself and checks that the number really appears in the page
text (any separator style). It prints one line per pair: OK / MISSING / FETCH-FAIL
and writes OUT.json with {"verified": {url: [numbers]}, ...}. Only numbers marked
OK should be written into src/lib/usa-cards.ts. Read-only, ~1 request per URL.
"""
import json, re, sys, time, urllib.request, urllib.parse

UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"

def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,*/*"})
    with urllib.request.urlopen(req, timeout=25) as r:
        return r.read(3_000_000).decode("utf-8", "ignore")

def pattern(num):
    d = re.sub(r"\D", "", num)
    if len(d) == 11 and d[0] == "1":
        d = d[1:]
    a, b, c = d[:3], d[3:6], d[6:]
    return re.compile(rf"(?:\+?1[\s.\-]*)?\(?{a}\)?[\s.\-]*{b}[\s.\-]*{c}")

def main():
    out_path, files = sys.argv[1], sys.argv[2:]
    pairs = {}
    for f in files:
        for c in json.load(open(f)):
            for numk, urlk in (("customer_care", "phone_source_url"), ("fraud_number", "fraud_source_url")):
                num, url = c.get(numk), c.get(urlk) or (c.get("phone_source_url") if numk == "fraud_number" else None)
                if num and url:
                    pairs.setdefault((url, num), []).append(f"{c['bank']}/{c['name']}:{numk}")
    cache, results = {}, {}
    for (url, num), who in sorted(pairs.items()):
        if url not in cache:
            try:
                html = fetch(url)
                cache[url] = re.sub(r"<[^>]+>", " ", html)
            except Exception as e:  # noqa
                cache[url] = f"__ERR__ {e}"
            time.sleep(0.6)
        text = cache[url]
        if text.startswith("__ERR__"):
            status = "FETCH-FAIL"
        else:
            status = "OK" if pattern(num).search(text) else "MISSING"
        results[f"{url}|{num}"] = {"status": status, "used_by": who}
        print(f"{status:10} {num:18} {url}  ({len(who)} cards)")
    json.dump(results, open(out_path, "w"), indent=1)

main()
