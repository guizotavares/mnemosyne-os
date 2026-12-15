"""Smoke test against an installed, disposable local table. See INSTALL.md."""
import os
import uuid
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.environ["MN_TEST_URL"].rstrip("/")
if urlparse(base).hostname not in {"localhost", "127.0.0.1"}:
    raise SystemExit("Use uma mesa descartável em localhost.")
name = "Lince " + uuid.uuid4().hex[:6]

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None)
    desktop = browser.new_context(viewport={"width": 1280, "height": 820})
    mobile = browser.new_context(viewport={"width": 360, "height": 800}, is_mobile=True)
    director = desktop.new_page()
    director.goto(base)
    director.get_by_label("E-mail do Diretor").fill(os.environ["MN_TEST_EMAIL"])
    director.get_by_label("Senha", exact=True).fill(os.environ["MN_TEST_PASSWORD"])
    director.get_by_role("button", name="Entrar como Diretor").click()
    d=director
    errors=[]
    d.on('pageerror',lambda e:errors.append(str(e)))
    def btn(t):return d.get_by_role('button',name=t,exact=True)
    btn("Cena").click()
    expect(d.get_by_role("heading",name="Mapa 500",exact=True)).to_be_visible()
    expect(d.locator('.station').first).to_be_visible(timeout=10000)
    btn("Lista · 501").click()
    d.get_by_placeholder("Buscar nó ou estado").fill('Nó 498')
    d.locator('.net-list button').first.click()
    btn("Localizar").click()
    node=d.locator('.station').filter(has_text='Nó 498')
    expect(node).to_be_visible()
    d.wait_for_timeout(550)
    frame=d.locator('.flow-frame').bounding_box()
    pos=node.bounding_box()
    assert frame['x']<pos['x']<frame['x']+frame['width']-pos['width']
    assert frame['y']<pos['y']<frame['y']+frame['height']-pos['height']
    assert not errors,errors[:3]
    print("PASS browser 501 nodes, filtered list, locate, zoom")
    browser.close()
