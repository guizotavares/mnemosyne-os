"""Isolated mercenary-sheet smoke test; all edits stay in React state."""
import os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.environ.get("MN_TEST_URL", "http://127.0.0.1:5173").rstrip("/")
assert urlparse(base).hostname in {"localhost", "127.0.0.1"}

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
    for width in (320, 390, 768, 1024, 1440):
        context = browser.new_context(viewport={"width": width, "height": 900},
                                      has_touch=width <= 390, reduced_motion="reduce")
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/*", lambda r: r.continue_() if urlparse(r.request.url).hostname in
                   {"localhost", "127.0.0.1"} else r.abort())
        page.goto(base + "/tests/fixtures/sheet.html")
        button = lambda name: page.get_by_role("button", name=name, exact=True)
        def layout():
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            assert page.locator(".sheet").evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        expect(page.get_by_role("heading", name="Lince")).to_be_visible()
        layout()
        expect(page.locator(".condition .condition-icon")).to_have_css("animation-name", "none")
        expect(page.locator(".stats .affected small")).to_have_text("Ferido · −1")
        expect(page.locator(".dashboard .meter > div:first-child b > svg[aria-hidden=true]")).to_have_count(6)
        hero = page.locator(".resources .hero b").first
        assert hero.evaluate("el => el.offsetHeight <= parseFloat(getComputedStyle(el).lineHeight) + 1")
        selected = button("Operativo")
        assert selected.evaluate("el => getComputedStyle(el).backgroundColor") != "rgba(0, 0, 0, 0)"
        button("Alterar cor da identidade").click()
        button("Turquesa").click()
        expect(button("Físico 1")).to_have_css("background-color", "rgb(40, 217, 208)")
        expect(button("Fôlego perdido 1")).to_have_css("background-color", "rgb(255, 82, 104)")
        for resource, value in (("Fôlego perdido", 7), ("Instabilidade", 5)):
            filled = button(f"{resource} {value}")
            empty = button(f"{resource} {value + 1}")
            color = "el => getComputedStyle(el).backgroundColor"
            assert filled.evaluate(color) != empty.evaluate(color), (resource, width)
        dial = page.locator(".dial").bounding_box()
        call = button("Roleta da Morte").bounding_box()
        assert dial["x"] + dial["width"] <= call["x"]
        button("Fôlego perdido 8").click()
        expect(button("Fôlego perdido 8")).to_have_attribute("aria-pressed", "true")
        button("Adrenalina 4").click()
        expect(button("Adrenalina 4")).to_have_attribute("aria-pressed", "true")
        button("Balas Letais 3").click()
        expect(button("Balas Letais 3")).to_have_attribute("aria-pressed", "true")
        page.get_by_label("EGO neste episódio").check()
        expect(page.get_by_label("EGO neste episódio")).to_be_checked()
        button("Limites dos recursos").click()
        expect(page.get_by_role("dialog", name="Painel de Limites dos recursos")).to_be_visible()
        maximum = page.get_by_label("Máximo de Fôlego", exact=True)
        maximum.fill("24")
        maximum.press("Tab")
        button("Concluir").click()
        long_track = page.locator(".resources .breath .track.long")
        expect(long_track).to_be_visible()
        assert long_track.locator("button").count() == 24
        assert button("Fôlego perdido 24").evaluate("el => getComputedStyle(el).transform") != "none"
        button("Fôlego perdido 19").click()
        expect(button("Fôlego perdido 19")).to_have_attribute("aria-pressed", "true")
        layout()
        button("Físico 3").click()
        expect(button("Físico 3")).to_have_attribute("aria-pressed", "true")
        button("+ Vantagem").click()
        page.get_by_label("Nome da vantagem", exact=True).fill("Reflexos aumentados")
        button("Concluir").click()
        added = page.locator(".advantage").filter(has_text="Reflexos aumentados")
        expect(added).to_be_visible()
        added.get_by_role("button", name="Alterar cor").click()
        button("Turquesa").click()
        expect(added).to_have_css("border-left-color", "rgb(40, 217, 208)")
        palette = added.get_by_role("button", name="Alterar cor")
        palette.click()
        page.evaluate("document.dispatchEvent(new Event('scroll'))")
        expect(button("Turquesa")).to_be_visible()
        page.evaluate("window.scrollTo(0, 0)")
        expect(button("Turquesa")).to_have_count(0)
        if os.environ.get("MN_SHOTS") and width in (390, 1440):
            page.screenshot(path=f'{os.environ["MN_SHOTS"]}/sheet-operative-{width}.png', full_page=True)
        for tab, marker in (("Equipamentos", "Pistola inteligente"),
                            ("Cyberware", "Interface neural"), ("Aliados", "Contato de teste")):
            button(tab).click()
            expect(page.get_by_text(marker, exact=True)).to_be_visible()
            layout()
            if tab == "Equipamentos":
                button("Aumentar EGO").click()
                expect(page.locator(".ego-inventory .stepper b")).to_have_text("3")
                weapon = page.locator(".record.weapon .recordhead > span:first-child svg")
                item = page.locator(".record.item .recordhead > span:first-child svg")
                expect(weapon).to_be_visible()
                assert weapon.inner_html() != item.inner_html()
                button("Guardar item").click()
                expect(button("Carregar item")).to_have_attribute("aria-pressed", "false")
                button("Carregar item").click()
                button("Editar Pistola inteligente").click()
                expect(page.get_by_role("dialog")).to_be_visible()
                if width == 390:
                    default = weapon.inner_html()
                    assert button("Alterar ícone").locator("svg").inner_html() == default
                    button("Alterar ícone").click()
                    page.locator(".gi-grid button").first.click()
                    expect(weapon.locator("use")).to_have_attribute("href", "/gi/0.svg#g0")
                    button("Alterar ícone").click()
                    button("Padrão").click()
                    assert weapon.inner_html() == default
                button("Concluir").click()
            if tab == "Cyberware":
                scan = page.locator(".neural-scan img.visible")
                assert scan.evaluate("el => el.complete && el.naturalWidth > 0")
                region = button("Filtrar Cérebro")
                region.click()
                expect(region).to_have_attribute("aria-pressed", "true")
                expect(page.locator("select[aria-label='Filtrar implantes']")).to_have_value("Cérebro")
                expect(page.locator(".neural-scan svg g.selected")).to_have_count(1)
                region.click()
                expect(page.locator("select[aria-label='Filtrar implantes']")).to_have_value("")
                if os.environ.get("MN_SHOTS") and width in (390, 1440):
                    page.locator(".neural").screenshot(path=f'{os.environ["MN_SHOTS"]}/scan-{width}.png')
            if os.environ.get("MN_SHOTS") and width in (390, 1440):
                page.screenshot(path=f'{os.environ["MN_SHOTS"]}/sheet-{tab}-{width}.png', full_page=True)
        assert not errors, errors
        context.close()
        print(f"PASS sheet {width}px")
    page = browser.new_page(viewport={"width": 390, "height": 900})
    page.goto(base + "/tests/fixtures/sheet.html?readonly")
    expect(page.get_by_role("button", name="Fôlego perdido 8", exact=True)).to_be_disabled()
    expect(page.get_by_role("button", name="+ Vantagem", exact=True)).to_have_count(0)
    expect(page.get_by_role("button", name="Consultar Sangue frio", exact=True)).to_be_visible()
    expect(page.locator(".condition .condition-icon")).to_have_css("animation-name", "condition-beat")
    print("PASS read-only and condition motion")
    browser.close()
