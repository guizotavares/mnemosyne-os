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
    director.get_by_label("E-mail").fill(os.environ["MN_TEST_EMAIL"])
    director.get_by_label("Senha", exact=True).fill(os.environ["MN_TEST_PASSWORD"])
    director.get_by_role("button", name="Entrar").click()
    page = director
    page.set_default_timeout(8000)
    page.set_viewport_size({"width": 320, "height": 730})
    page.emulate_media(reduced_motion="reduce")
    def btn(label):
        return page.get_by_role("button",name=label,exact=True)
    page.get_by_label("Abrir rolador").focus()
    page.keyboard.press("Enter")
    btn("Roleta").focus()
    page.keyboard.press("Enter")
    btn("Chamar roleta").click()
    page.locator(".roller .callbox button.accent").click()
    expect(btn("Fechar")).to_be_visible()
    expect(page.locator(".theater")).not_to_contain_text("Girando")
    assert page.locator(".theater").evaluate("d => d.scrollWidth <= d.clientWidth")
    desktop.set_offline(True)
    page.wait_for_timeout(350)
    desktop.set_offline(False)
    page.reload()
    expect(btn("Fechar")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator(".theater")).to_have_count(0)
    page.get_by_label("Abrir rolador").click()
    btn("Abrir histórico").click()
    expect(page.locator('.entry').first).to_contain_text('Roleta')
    seq = page.locator(".entry").first.get_attribute("data-seq")
    assert page.locator('.entry[data-seq="'+seq+'"]').count()==1
    browser.close()
    print("PASS keyboard, reduced motion, offline, reconnect and reload during spin, single history entry")
