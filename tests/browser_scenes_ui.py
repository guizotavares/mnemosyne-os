"""Isolated scene-editor UI test; mock RPCs, never connect to a real mesa."""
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
        page.set_default_timeout(8000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        def route_request(route):
            u = urlparse(route.request.url)
            if u.hostname not in {"localhost", "127.0.0.1"}:
                return route.abort()
            if u.path == "/rest/v1/rpc/scene_snapshot":
                return route.fulfill(json={"seq": 1, "revision": 1, "source": "fixture",
                    "name": "Operação Vermelha", "modules": [{"id": "fixture-text",
                    "kind": "text", "name": "Sinal de rádio", "description": "Transmissão interrompida.",
                    "visible": True, "states": {}}]})
            if u.path == "/rest/v1/rpc/scene_library":
                return route.fulfill(json=[])
            if u.path == "/rest/v1/rpc/save_scene":
                data = route.request.post_data_json
                return route.fulfill(json={
                    "id": data["p_id"], "version": data["p_version"] + 1,
                    "name": data["p_name"], "modules": data["p_modules"], "notes": data["p_notes"],
                })
            return route.continue_()

        page.route("**/*", route_request)
        page.route_web_socket("**/realtime/v1/websocket**", lambda ws: None)
        page.goto(base + "/tests/fixtures/scenes.html?live")
        toolbar = page.get_by_role("group", name="Ações da cena")
        expect(toolbar.get_by_label("Improvisar na cena")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        fold = page.get_by_role("button", name="Informações", exact=True)
        fold.click()
        expect(page.get_by_role("heading", name="Sinal de rádio")).not_to_be_visible()
        fold.click()
        expect(page.get_by_role("heading", name="Sinal de rádio")).to_be_visible()
        toolbar.get_by_label("Improvisar na cena").select_option("net")
        dialog = page.get_by_role("dialog", name="Painel de Adicionar Netrunning")
        expect(dialog).to_be_visible()
        dialog.get_by_role("button", name="Cancelar", exact=True).click()
        expect(dialog).not_to_be_visible()
        page.goto(base + "/tests/fixtures/scenes.html")
        page.get_by_role("button", name="Nova cena", exact=True).click()
        page.get_by_label("Nome da cena", exact=True).fill("Operação Vermelha")
        page.get_by_role("button", name="+ Netrunning", exact=True).click()
        card = page.locator(".module-stack .setup.net")
        expect(card).to_be_visible()
        expect(card.get_by_label("Nome da rede", exact=True)).to_have_value("Arquitetura NET")
        expect(card.get_by_role("button", name="Editar rede em tela cheia")).to_be_visible()
        card.get_by_label("Nome da rede", exact=True).fill("Arquitetura NET")
        card.get_by_label("Descrição, regras e programas", exact=True).fill("Servidor de acesso e câmeras.")
        card.get_by_text("Quem pode marcar nós? · Diretor", exact=True).click()
        expect(card.locator("details[open]").get_by_text("Não há personagens ativos.", exact=True)).to_be_visible()
        card.get_by_text("Quem pode marcar nós? · Diretor", exact=True).click()
        card.get_by_text("Visibilidade e permissões", exact=True).click()
        expect(card.get_by_text("Mostrar Rastreio", exact=True)).to_be_visible()
        card.get_by_text("Visibilidade e permissões", exact=True).click()
        card.get_by_label("Revelar módulo").uncheck()
        expect(card.get_by_text("Só Diretor", exact=True)).to_be_visible()
        card.get_by_label("Revelar módulo").check()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        assert card.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        assert card.evaluate("el => getComputedStyle(el).borderRadius") == "8px"
        if os.environ.get("MN_SHOTS") and width in (390, 1440):
            card.scroll_into_view_if_needed()
            card.screenshot(path=f'{os.environ["MN_SHOTS"]}/module-net-{width}.png')
        card.get_by_label("Opções de Arquitetura NET", exact=True).click()
        card.get_by_role("button", name="Duplicar módulo", exact=True).click()
        expect(page.locator(".module-stack .setup.net")).to_have_count(2)
        copy = page.locator(".module-stack .setup.net").last
        page.once("dialog", lambda d: d.accept())
        copy.get_by_role("button", name="Remover módulo", exact=True).click()
        expect(page.locator(".module-stack .setup.net")).to_have_count(1)
        card.get_by_label("Editar Arquitetura NET", exact=True).click()
        card.get_by_role("button", name="Editar rede em tela cheia").click()
        expect(page.locator(".net-map.net-full")).to_be_visible()
        page.get_by_role("button", name="Voltar à cena", exact=True).click()
        expect(page.locator(".net-map.net-full")).not_to_be_visible()
        page.get_by_role("button", name="+ Inimigo", exact=True).click()
        enemy = page.locator(".module-stack .setup.enemy")
        enemy.get_by_label("Nome do inimigo", exact=True).fill("Sentinela")
        enemy.get_by_label("Fôlego total", exact=True).fill("4")
        enemy.get_by_role("button", name="+ Capacidade", exact=True).click()
        enemy.get_by_label("Nome da capacidade").fill("Reforços")
        enemy.get_by_label("Efeito da capacidade").fill("Chama reforços.")
        enemy.get_by_role("button", name="Duplicar capacidade", exact=True).click()
        expect(enemy.locator(".ability")).to_have_count(2)
        page.once("dialog", lambda d: d.accept())
        enemy.get_by_role("button", name="Remover capacidade", exact=True).last.click()
        expect(enemy.locator(".ability")).to_have_count(1)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        assert not errors, errors
        context.close()
        print("PASS", width, flush=True)
    browser.close()
