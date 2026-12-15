#!/usr/bin/env python3
"""Check researched sign-up bonuses against the raw issuer page: amount and spend must both appear near each other. Input: bonus_out_*.json in ~/Documents/tmp/khagna (agent research); output bonus_verified.json."""
import json,re,sys,glob,html,urllib.request
UA={"User-Agent":"Mozilla/5.0 (X11; Linux x86_64) Chrome/130 Safari/537.36","Accept":"text/html,*/*"}
def page(u):
    try:
        r=urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=25)
        t=r.read(4_000_000).decode("utf-8","ignore")
    except Exception as e: return None
    t=re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>"," ",t)
    t=html.unescape(re.sub(r"<[^>]+>"," ",t)); return re.sub(r"\s+"," ",t)
def has_num(t,n):
    n=int(n); forms={f"{n:,}",str(n)}
    if n>=1000 and n%1000==0: forms.add(f"{n//1000}k"); forms.add(f"{n//1000},000")
    return any(re.search(r"(?<![\d,.])\$?"+re.escape(f)+r"(?![\d,])",t,re.I) for f in forms)
out=[]
for f in sorted(glob.glob("/home/subho/Documents/tmp/khagna/bonus_out_*.json")):
    for c in json.load(open(f)):
        v={"bank":c["bank"],"name":c["name"],"verified":False,"why":""}
        if c.get("status")!="ok" or not c.get("has_bonus"): v["why"]=c.get("status","")+" / no bonus"; out.append((c,v)); continue
        t=page(c["source_url"])
        if t is None: v["why"]="raw fetch failed"; out.append((c,v)); continue
        amt=c.get("bonus_amount"); sp=c.get("spend_required_usd")
        a_ok = amt is not None and has_num(t,amt)
        s_ok = (sp in (None,0)) or has_num(t,sp)
        near=True
        if a_ok and sp not in (None,0):
            def pos(n):
                n=int(n); return [m.start() for f in {f"{n:,}",str(n),f"{n//1000}k"} for m in re.finditer(re.escape(f),t,re.I)]
            near=any(abs(i-j)<400 for i in pos(amt) for j in pos(sp))
        v["verified"]=bool(a_ok and s_ok and near); v["why"]=f"amount {'found' if a_ok else 'MISSING'}, spend {'found' if s_ok else 'MISSING'}, near {near}"
        out.append((c,v))
json.dump([{**c,"_verify":v} for c,v in out],open("/home/subho/Documents/tmp/khagna/bonus_verified.json","w"),indent=1)
for c,v in out: print("OK  " if v["verified"] else "NO  ",f'{c["bank"]} {c["name"]}',"|",c.get("bonus_text"),"|",c.get("spend_required_usd"),"|",v["why"])
