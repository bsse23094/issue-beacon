"""Synthetic browser regression for the production Pages bundle. No live GitHub calls."""
import functools
import http.server
import json
import os
from pathlib import Path
import sys
import threading
import time
import urllib.parse
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
dist = root / "dist/github-issue-explorer/browser"
out = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root / "test-evidence"
out.mkdir(parents=True, exist_ok=True)
assert (dist / "index.html").exists(), "Build with --base-href=/issue-beacon/ first"

class Static(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        relative = urllib.parse.urlsplit(path).path
        if relative.startswith("/issue-beacon/"):
            result = super().translate_path(relative[len("/issue-beacon"):])
            return result
        return super().translate_path(path)
    def log_message(self, *_):
        pass

server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Static, directory=str(dist)))
threading.Thread(target=server.serve_forever, daemon=True).start()
origin = f"http://127.0.0.1:{server.server_port}"
api = "https://api.github.com"
requests = []
external_blocked = []
errors = []
fixture = lambda n, title, state="open": {
    "id": n, "number": n, "title": title, "body": "Synthetic fixture",
    "state": state, "labels": [], "user": {"id": 1, "login": "fixture-user", "avatar_url": "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"},
    "comments": 0, "created_at": "2026-12-27T00:00:00Z", "updated_at": "2026-12-27T00:00:00Z",
    "html_url": "https://example.invalid/fixture"
}
reset = str(int(time.time())+600)
headers = {"access-control-allow-origin":"*", "access-control-expose-headers":"Link, X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After", "content-type":"application/json"}
def route_request(route):
    r = route.request
    if r.url == origin+"/fixture-setup":
        route.fulfill(status=200,content_type="text/html",body="<!doctype html><html><title>Fixture setup</title></html>")
        return
    if r.url.startswith(origin+"/"):
        route.continue_()
        return
    if not r.url.startswith(api+"/"):
        external_blocked.append(r.url)
        route.abort()
        return
    assert "authorization" not in r.headers
    req = urllib.parse.urlsplit(r.url)
    query=urllib.parse.parse_qs(req.query,keep_blank_values=True)
    requests.append({"path":req.path, "query":query})
    h=dict(headers)
    if req.path.endswith("/issues"):
        label=query.get("labels",[""])[0]
        state=query.get("state",[""])[0]
        page=query.get("page",["1"])[0]
        if label=="forbidden":
            route.fulfill(status=403,headers=h,json={"message":"Forbidden"})
            return
        if label=="throttle":
            h.update({"x-ratelimit-remaining":"0","x-ratelimit-reset":reset})
            route.fulfill(status=403,headers=h,json={"message":"API rate limit exceeded"})
            return
        if label=="empty":
            body=[]
        elif state=="closed":
            body=[fixture(4,"Fixture closed issue","closed")]
        elif page=="2":
            body=[fixture(2,"Fixture open page two")]
            h["link"]=f'<{api}/repos/facebook/react/issues?page=1>; rel="prev"'
        else:
            body=[fixture(1,"Fixture open page one")]
            h["link"]=f'<{api}/repos/facebook/react/issues?page=2>; rel="next"'
        route.fulfill(status=200,headers=h,json=body)
    else:
        route.fulfill(status=500,headers=h,json={"message":"Unexpected synthetic endpoint"})
def wait_text(page,text):
    expect(page.get_by_text(text,exact=True)).to_be_visible(timeout=15000)
def settled(page):
    page.wait_for_timeout(300)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROME_BIN","/tmp/chromium"),headless=True,args=["--no-sandbox","--disable-dev-shm-usage","--disable-background-networking"])
    context=browser.new_context(viewport={"width":1280,"height":850})
    context.route("**/*",route_request)
    page=context.new_page()
    page.on("pageerror",lambda e:errors.append(str(e)))
    # Establish a legacy v1 database with synthetic record before loading the app.
    page.goto(origin+"/fixture-setup")
    page.evaluate("""() => new Promise((resolve,reject)=>{
      const req=indexedDB.open('github-issue-explorer',1);
      req.onupgradeneeded=()=>{const store=req.result.createObjectStore('issues',{keyPath:'id'});store.createIndex('by-repo','repoKey');store.put({id:999,repoKey:'fixture/legacy',cachedAt:Date.now(),title:'Legacy sentinel'});};
      req.onerror=()=>reject(req.error);req.onsuccess=()=>{req.result.close();resolve();};
    })""")
    page.goto(origin+"/issue-beacon/")
    wait_text(page,"Fixture open page one")
    settled(page)
    assert len(requests)==1, requests
    assert page.evaluate("""() => new Promise((resolve,reject)=>{const req=indexedDB.open('github-issue-explorer',2);req.onsuccess=()=>{const db=req.result;const query=db.transaction('issues').objectStore('issues').get(999);query.onsuccess=()=>{db.close();resolve(query.result.title==='Legacy sentinel');};};req.onerror=()=>reject(req.error);})"""), "legacy v1 data lost"
    page.get_by_role("button",name="Next",exact=True).click()
    wait_text(page,"Fixture open page two")
    assert len(requests)==2
    page.get_by_role("button",name="Previous",exact=True).click()
    wait_text(page,"Fixture open page one")
    expect(page.get_by_text("Showing a matching cached page",exact=False)).to_be_visible()
    assert len(requests)==2
    assert page.get_by_role("button",name="Next",exact=True).is_enabled()
    page.get_by_label("State",exact=True).select_option("closed")
    wait_text(page,"Fixture closed issue")
    assert len(requests)==3
    page.get_by_label("State",exact=True).select_option("open")
    wait_text(page,"Fixture open page one")
    assert len(requests)==3
    page.get_by_label("Repository Owner").fill("other")
    page.get_by_label("Repository Name").fill("repo")
    settled(page)
    assert len(requests)==3, "editing inputs must not query"
    # Production may drop ng-reflect; click only after restoring draft field.
    page.get_by_label("Repository Owner").fill("facebook")
    page.get_by_label("Repository Name").fill("react")
    labels=page.get_by_label("Labels",exact=True)
    labels.fill("empty")
    labels.press("Tab")
    wait_text(page,"No issues found")
    assert len(requests)==4
    assert page.get_by_role("alert").count()==0
    labels.fill("forbidden")
    labels.press("Tab")
    expect(page.get_by_role("alert")).to_contain_text("GitHub denied access")
    assert len(requests)==5
    labels.fill("throttle")
    labels.press("Tab")
    expect(page.get_by_role("alert")).to_contain_text("GitHub API rate limit reached")
    expect(page.get_by_text("GitHub API requests paused until",exact=False)).to_be_visible()
    assert len(requests)==6
    page.get_by_role("alert").scroll_into_view_if_needed()
    page.screenshot(path=str(out/"desktop-throttled.png"))
    page.get_by_role("button",name="Retry",exact=True).click()
    settled(page)
    assert len(requests)==6, "retry during cooldown caused egress"
    labels.fill("")
    labels.press("Tab")
    wait_text(page,"Fixture open page one")
    assert len(requests)==6
    page.get_by_text("Showing a matching cached page",exact=False).scroll_into_view_if_needed()
    page.screenshot(path=str(out/"desktop-cache.png"))
    # Age a synthetic cached page then verify stale fallback and reload cooldown.
    page.evaluate("""() => new Promise((resolve,reject)=>{
      const req=indexedDB.open('github-issue-explorer',2);
      req.onsuccess=()=>{const db=req.result,tx=db.transaction('issuePages','readwrite'),store=tx.objectStore('issuePages'),all=store.getAll();
      all.onsuccess=()=>{for(const item of all.result){if(item.issues[0]?.number===1){item.cachedAt=Date.now()-360000;store.put(item);}}};
      tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);};req.onerror=()=>reject(req.error);
    })""")
    page.reload()
    wait_text(page,"Fixture open page one")
    expect(page.get_by_text("Showing a stale cached page",exact=False)).to_be_visible()
    assert len(requests)==6
    page.set_viewport_size({"width":390,"height":844})
    page.get_by_text("Showing a stale cached page",exact=False).evaluate("el => el.scrollIntoView({block: 'center', behavior: 'instant'})")
    settled(page)
    page.screenshot(path=str(out/"mobile-stale.png"))
    labels.fill("unseen")
    labels.press("Tab")
    expect(page.get_by_role("alert")).to_contain_text("GitHub API rate limit reached")
    settled(page)
    assert len(requests)==6
    assert page.locator(".issue-card").count()==0
    assert page.get_by_text("No issues found",exact=True).count()==0
    assert not errors,errors
    context.close()
    browser.close()
server.shutdown()
receipt={"result":"PASS","requests":requests,"external_blocked_count":len(external_blocked),"page_errors":errors,"fixture_only":True,"assertions":["initial route one GET; no Authorization","v1 cache preserved","exact state/page/label separation; links restored","empty result vs access denial","explicit repository input","403 proper rate classification; retry suppressed","reload cooldown; stale matching cache only","mobile no mixed data"]}
(out/"browser-receipt.json").write_text(json.dumps(receipt,indent=2))
print(json.dumps(receipt,indent=2))
