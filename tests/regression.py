"""Dependency-free markup, asset, link, and JavaScript regression checks."""
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
import re
import subprocess
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
VOID = set("area base br col embed hr img input link meta param source track wbr".split())


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids, self.links, self.stack, self.scripts = [], [], [], []
        self.script = None

    def handle_starttag(self, tag, attributes):
        attributes = dict(attributes)
        if "id" in attributes:
            self.ids.append(attributes["id"])
        self.links.extend(attributes[key] for key in ("src", "href") if key in attributes)
        if tag == "script" and "src" not in attributes:
            self.script = ""
        if tag not in VOID:
            self.stack.append(tag)

    def handle_startendtag(self, tag, attributes):
        self.handle_starttag(tag, attributes)
        if tag not in VOID:
            self.handle_endtag(tag)

    def handle_data(self, data):
        if self.script is not None:
            self.script += data

    def handle_endtag(self, tag):
        assert self.stack and self.stack[-1] == tag, f"Unexpected </{tag}> inside {self.stack}"
        self.stack.pop()
        if tag == "script" and self.script is not None:
            self.scripts.append(self.script)
            self.script = None


pages = {}
for path in PUBLIC.glob("*.html"):
    page = Page()
    page.feed(path.read_text(encoding="utf-8"))
    assert not page.stack, (path.name, page.stack)
    assert all(count == 1 for count in Counter(page.ids).values()), path.name
    for script in page.scripts:
        subprocess.run(["node", "--check"], input=script, text=True, check=True, capture_output=True)
    pages[path.name] = page

for name, page in pages.items():
    for link in page.links:
        url = urlsplit(link)
        if url.scheme or url.netloc:
            continue
        target = "index.html" if url.path == "/" else (url.path.lstrip("/") or name)
        assert (PUBLIC / unquote(target)).is_file(), (name, link)
        if url.fragment and target in pages:
            assert url.fragment in pages[target].ids, (name, link)

css = (PUBLIC / "styles.css").read_text(encoding="utf-8")
for asset in re.findall(r'url\([\'"]?([^\)\'\"]+)', css):
    assert (PUBLIC / asset.lstrip("/")).is_file(), asset
assert css.count("{") == css.count("}"), "Unbalanced stylesheet"
for script in PUBLIC.glob("*.js"):
    subprocess.run(["node", "--check", str(script)], check=True)
subprocess.run(["node", str(ROOT / "tests" / "interactions.cjs")], check=True, cwd=ROOT)
print(f"PASS: {len(pages)} pages, HTML nesting, unique IDs, local links/anchors/assets, and all scripts.")
