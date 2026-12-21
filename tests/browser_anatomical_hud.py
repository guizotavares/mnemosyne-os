"""Real React/Vite rendering with synthetic local records. No production writes."""
import os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.environ.get("MN_TEST_URL", "http://127.0.0.1:5173").rstrip("/")
assert urlparse(base).hostname in {"localhost", "127.0.0.1"}
categories = {
    "Cérebro": "cerebro", "Olhos": "olhos", "Sistema Nervoso": "sistema-nervoso",
    "Coração": "coracao", "Braços": "bracos", "Corpo": "corpo", "Mãos": "maos",
    "Pele": "pele", "Pernas": "pernas", "Esqueleto": "esqueleto",
}
palette = ("Escarlate", "Laranja", "Ouro", "Solar", "Lima", "Verde neon", "Menta",
           "Turquesa", "Ciano", "Azul elétrico", "Íris", "Violeta", "Orquídea",
           "Fúcsia", "Rosa", "Prata")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
    for width in (320, 390, 768, 1024, 1440):
        ctx = browser.new_context(viewport={"width": width, "height": 900},
                                  has_touch=width <= 390, reduced_motion="reduce")
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/*", lambda r: r.continue_() if urlparse(r.request.url).hostname in
                   {"localhost", "127.0.0.1"} else r.abort())
        page.goto(base + "/tests/fixtures/sheet.html?anatomy")
        button = lambda name: page.get_by_role("button", name=name, exact=True)
        button("Cyberware").click()
        hud = page.locator(".anatomy-hud")
        scan = hud.locator(".neural-scan")
        layers = scan.locator(".anatomy-layers")
        expect(layers).to_have_attribute("data-mode", "geral")
        expect(scan.locator("img")).to_have_count(11)
        page.wait_for_function("Array.from(document.querySelectorAll('.anatomy-layers img')).every(i=>i.complete && i.naturalWidth===560)")
        expect(hud.locator(".loadbar .excess")).to_have_count(3)
        expect(hud.locator(".neural-telemetry output")).to_contain_text("7")
        expect(page.get_by_role("button", name="Localizar Cérebro · 2 implantes")).to_be_visible()
        initial = scan.evaluate("e=>[e.offsetWidth,e.offsetHeight]")
        for label, slug in categories.items():
            control = button("Filtrar " + label)
            control.focus()
            page.keyboard.press("Enter")
            expect(control).to_have_attribute("aria-pressed", "true")
            expect(layers).to_have_attribute("data-mode", slug)
            expect(scan.locator("img.visible")).to_have_count(1)
            assert scan.locator("img.visible").evaluate("e=>e.complete && e.naturalWidth===560 && e.naturalHeight===1000")
            assert scan.evaluate("e=>[e.offsetWidth,e.offsetHeight]") == initial, (width, label)
            expect(scan.locator("svg > g.selected")).to_have_count(1)
            expect(page.locator("select[aria-label='Filtrar implantes']")).to_have_value(label)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            assert hud.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
            if label == "Cérebro":
                expect(hud.locator(".anatomy-implant")).to_have_count(2)
                button("Abrir implante Interface neural").click()
                expect(page.get_by_role("dialog")).to_be_visible()
                expect(button("Abrir implante Interface neural")).to_have_attribute("aria-current", "true")
                button("Concluir").click()
            if label == "Sistema Nervoso":
                expect(hud.locator(".anatomy-implant .damaged")).to_have_text("Avaria")
            if label == "Olhos":
                expect(hud.locator(".anatomy-details")).to_contain_text("Nenhum implante")
        button("Visão geral").click()
        expect(layers).to_have_attribute("data-mode", "geral")
        marker = page.get_by_role("button", name="Localizar Cérebro · 2 implantes")
        marker.click()
        expect(layers).to_have_attribute("data-mode", "cerebro")
        sweep = layers.locator("i")
        expect(sweep).to_have_css("animation-name", "none")
        anchor = "e => {const a=e.getBoundingClientRect(), b=e.closest('.neural-scan').getBoundingClientRect(); return [a.x-b.x,a.y-b.y,a.width,a.height]}"
        box = marker.evaluate(anchor)
        page.emulate_media(reduced_motion="no-preference")
        expect(sweep).to_have_css("animation-name", "anatomy-scan")
        expect(sweep).to_have_css("animation-iteration-count", "1")
        assert all(abs(x-y) < .01 for x, y in zip(marker.evaluate(anchor), box))
        marker.click()
        expect(layers).to_have_attribute("data-mode", "geral")
        expect(sweep).to_have_count(0)
        page.emulate_media(reduced_motion="reduce")
        if width == 1440:
            for name in palette:
                button("Operativo").click()
                button("Alterar cor da identidade").click()
                button(name).click()
                button("Cyberware").click()
                accent = hud.evaluate("e=>getComputedStyle(e).getPropertyValue('--hud-accent').trim()")
                identity = page.locator(".sheet").evaluate("e=>getComputedStyle(e).getPropertyValue('--sheet-accent').trim()")
                assert accent == identity and accent.startswith("#")
                assert hud.locator(".neural-telemetry .overload").first.evaluate("e=>getComputedStyle(e).color") == "rgb(255, 82, 104)"
        assert not errors, errors
        ctx.close()
        print("PASS anatomical HUD", width, flush=True)
    browser.close()
