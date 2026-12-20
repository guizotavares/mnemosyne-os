"""Isolated UI regression: run against Vite dev server, no database or config."""
import os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.environ.get("MN_TEST_URL", "http://127.0.0.1:5173").rstrip("/")
assert urlparse(base).hostname in {"localhost", "127.0.0.1"}
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
    errors = []
    for width in [320, 360, 390, 768, 1024, 1440]:
        context = browser.new_context(viewport={"width": width, "height": 850},
                                      has_touch=width <= 390, reduced_motion="reduce")
        page = context.new_page()
        page.set_default_timeout(8000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("**/*", lambda route: route.continue_() if
                   urlparse(route.request.url).hostname in {"localhost", "127.0.0.1"}
                   else route.abort())
        page.goto(base + "/tests/fixtures/settings.html")
        undo = page.get_by_role("button", name="Desfazer", exact=True)
        undo.click()
        expect(page.get_by_role("button", name="Refazer", exact=True)).to_have_attribute("data-highlight", "true")
        page.get_by_role("button", name="Refazer", exact=True).click()
        expect(undo).to_have_attribute("data-highlight", "true")
        page.get_by_role("button", name="Configurações", exact=True).click()
        panel = page.get_by_role("dialog", name="Painel de Configurações")
        expect(panel).to_be_visible()
        assert panel.evaluate("el => el.parentElement === document.body")
        assert panel.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        assert page.locator("#legacy").evaluate("el => getComputedStyle(el).borderRadius") == "1px"
        summary = panel.locator("summary").filter(has_text="Atalhos de teclado")
        assert summary.evaluate("el => getComputedStyle(el).backgroundColor") == "rgba(0, 0, 0, 0)"
        summary.focus()
        page.keyboard.press("Enter")
        expect(panel.get_by_text("Ctrl + K", exact=True)).to_be_visible()
        page.keyboard.press("Enter")
        expect(panel.get_by_text("Ctrl + K", exact=True)).not_to_be_visible()
        size = panel.get_by_role("combobox", name="Texto", exact=True)
        size.click()
        page.get_by_role("option", name="Grande", exact=True).click()
        expect(size).to_have_text("Grande")
        assert panel.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        size.press("Enter")
        size.press("Home")
        size.press("Enter")
        expect(size).to_have_text("Normal")
        panel.locator("summary").filter(has_text="Conexão e diagnóstico").click()
        expect(panel.get_by_role("button", name="Sincronizar novamente")).to_be_visible()
        panel.get_by_role("button", name="Sincronizar novamente").click()
        panel.locator("summary").filter(has_text="Backup e recuperação").click()
        expect(panel.get_by_role("button", name="Exportar campanha")).to_be_visible()
        assert panel.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        panel.locator("summary").filter(has_text="Backup e recuperação").click()
        panel.locator("summary").filter(has_text="Conexão e diagnóstico").click()
        if os.environ.get("MN_SHOTS") and width in (390, 1440):
            panel.evaluate("el => el.scrollTop = 0")
            page.screenshot(path=f'{os.environ["MN_SHOTS"]}/settings-{width}.png')
        page.keyboard.press("Escape")
        expect(panel).not_to_be_visible()
        context.close()
        print("PASS", width, flush=True)
    assert not errors, errors
    browser.close()
