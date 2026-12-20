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
        saved = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        def route_request(route):
            u = urlparse(route.request.url)
            if u.hostname not in {"localhost", "127.0.0.1"}:
                return route.abort()
            if u.path == "/rest/v1/rpc/scene_snapshot":
                return route.fulfill(json={"seq": 1, "revision": 1, "source": "fixture",
                    "name": "Operação Vermelha",
                    "layout": {"tree": {"kind": "vertical", "children": [
                        {"kind": "leaf", "id": key} for key in ("divider:info", "fixture-text",
                        "fixture-counter", "fixture-npc", "fixture-enemy", "fixture-hack1", "fixture-hack2")]},
                        "dividers": {"divider:info": "Informações"}},
                    "modules": [{"id": "fixture-text",
                    "kind": "text", "name": "Sinal de rádio", "description": "Transmissão interrompida.",
                    "visible": True, "states": {}},
                    {"id": "fixture-counter", "kind": "counter", "name": "Alarme", "color": "#82a9f5", "visible": True, "states": {"count": {"max": 6, "value": 2, "version": 1, "edit": False}}},
                    {"id":"fixture-npc","kind":"npc","name":"Corvo","visible":True,"description":"Informante da resistência.","ability":"Contatos clandestinos","traits":{"stat0":3,"stat1":5,"stat2":6,"stat3":4,"stat4":2},"states":{"breath":{"max":18,"value":3,"version":1,"edit":False}}},
                    {"id": "fixture-enemy", "kind": "enemy", "name": "Sentinela", "visible": True, "defense": "3", "attack": "4", "ability": "Chamar reforços", "abilities": [{"name": "Blindagem", "effect": "Reduz dano"}], "states": {"breath": {"max": 5, "value": 2, "version": 1, "edit": False}}},
                    {"id": "fixture-hack1", "kind": "hack", "name": "Câmera", "visible": True, "description": "Vigia a entrada", "defense": "2", "states": {"status": {"max": None, "value": "Ativo", "version": 1, "edit": False}}},
                    {"id": "fixture-hack2", "kind": "hack", "name": "Torreta", "visible": False, "defense": "4", "states": {"status": {"max": None, "value": "Inativo", "version": 1, "edit": False}}}]})
            if u.path == "/rest/v1/rpc/scene_library":
                return route.fulfill(json=[])
            if u.path == "/rest/v1/rpc/save_scene":
                data = route.request.post_data_json
                saved.append(data)
                return route.fulfill(json={
                    "id": data["p_id"], "version": data["p_version"] + 1,
                    "name": data["p_name"], "modules": data["p_modules"], "notes": data["p_notes"],
                })
            return route.continue_()

        page.route("**/*", route_request)
        page.route_web_socket("**/realtime/v1/websocket**", lambda ws: None)
        page.goto(base + "/tests/fixtures/scenes.html?live")
        toolbar = page.get_by_role("group", name="Ações da cena")
        improvise = toolbar.get_by_role("combobox", name="Improvisar na cena")
        expect(improvise).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        group = page.locator(".projection")
        expect(group.locator(".quickhack-targets")).to_have_count(2)
        expect(group.locator(".scene-card.hack")).to_have_count(2)
        expect(group.get_by_role("heading", name="Câmera")).to_be_visible()
        expect(group.get_by_role("heading", name="Torreta")).to_be_visible()
        expect(group.get_by_text("Só Diretor", exact=True)).to_be_visible()
        expect(group.get_by_text("Vigia a entrada")).to_be_visible()
        npc_view = group.locator(".scene-card.npc")
        expect(npc_view.get_by_role("heading", name="Corvo")).to_be_visible()
        expect(npc_view.locator(".ally-score output").nth(1)).to_have_text("5")
        expect(npc_view.locator(".track.long button")).to_have_count(18)
        assert npc_view.locator(".track.long button").first.evaluate("el => getComputedStyle(el).transform") != "none"
        assert npc_view.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        npc_view.locator(".npc-anatomy summary").click()
        expect(npc_view.locator(".anatomy-hud")).to_be_visible()
        expect(npc_view.locator(".anatomy-note")).to_contain_text("não registra implantes")
        expect(npc_view.locator(".neural-telemetry")).to_have_count(0)
        npc_view.get_by_role("button", name="Filtrar Cérebro", exact=True).click()
        expect(npc_view.locator(".anatomy-layers")).to_have_attribute("data-mode", "cerebro")
        assert npc_view.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        if os.environ.get("MN_SHOTS") and width in (390, 1440):
            npc_view.screenshot(path=f'{os.environ["MN_SHOTS"]}/npc-anatomy-{width}.png')
        npc_view.locator(".npc-anatomy summary").click()

        if os.environ.get("MN_SHOTS") and width in (390, 1440):
            npc_view.screenshot(path=f'{os.environ["MN_SHOTS"]}/npc-{width}.png')
        enemy_view = page.locator(".projection .scene-card.enemy")
        for heading in group.locator(".module-name").all():
            assert heading.evaluate("""el => {
                const actions = el.querySelectorAll(':scope > button, :scope > details')
                return el.scrollWidth <= el.clientWidth + 1 &&
                    [...actions].every(a => Math.abs(a.getBoundingClientRect().top - actions[0].getBoundingClientRect().top) < 2)
            }"""), width
        expect(enemy_view.locator(".enemy-combat .fact-defense")).to_contain_text("3")
        expect(enemy_view.locator(".enemy-combat .fact-attack")).to_contain_text("4")
        expect(enemy_view.locator(".enemy-advantages")).to_contain_text("Blindagem")
        expect(enemy_view.locator(".enemy-special")).to_contain_text("Chamar reforços")
        expect(enemy_view.get_by_role("group", name="Fôlego perdido")).to_be_visible()
        assert page.locator(".projection .scene-card.counter").evaluate("el => getComputedStyle(el).getPropertyValue('--counter').trim()") == "#82a9f5"
        if os.environ.get("MN_SHOTS") and width in (390, 1440):
            group.locator(".quickhack-targets").first.screenshot(path=f'{os.environ["MN_SHOTS"]}/quickhack-{width}.png')
            enemy_view.screenshot(path=f'{os.environ["MN_SHOTS"]}/enemy-{width}.png')
        if os.environ.get("MN_PROJECTION_ONLY"):
            assert not errors, errors
            context.close()
            print("PASS character projection", width, flush=True)
            continue
        group.get_by_role("button", name="Guardar Câmera", exact=True).click()
        expect(group.locator(".scene-card.hack")).to_have_count(1)
        page.get_by_role("button", name="Restaurar Câmera", exact=True).click()
        expect(group.locator(".scene-card.hack")).to_have_count(2)
        fold = page.get_by_role("button", name="Informações")
        fold.click()
        expect(page.get_by_role("heading", name="Sinal de rádio")).not_to_be_visible()
        fold.click()
        expect(page.get_by_role("heading", name="Sinal de rádio")).to_be_visible()
        improvise.click()
        page.get_by_role("option", name="Netrunning").click()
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
        assert card.evaluate("el => getComputedStyle(el).borderRadius") == "0px"
        if os.environ.get("MN_SHOTS") and width in (390, 1440):
            card.scroll_into_view_if_needed()
            card.screenshot(path=f'{os.environ["MN_SHOTS"]}/module-net-{width}.png')
        card.get_by_label("Opções de Arquitetura NET", exact=True).click()
        card.get_by_role("button", name="Duplicar módulo", exact=True).click()
        expect(page.locator(".module-stack .setup.net")).to_have_count(2)
        copy = page.locator(".module-stack .setup.net").last
        copy.get_by_role("button", name="Remover módulo", exact=True).click()
        page.get_by_role("button", name="Confirmar", exact=True).click()
        expect(page.locator(".module-stack .setup.net")).to_have_count(1)
        card.get_by_label("Editar Arquitetura NET", exact=True).click()
        card.get_by_role("button", name="Editar rede em tela cheia").click()
        expect(page.locator(".net-map.net-full")).to_be_visible()
        page.get_by_role("button", name="Voltar à cena", exact=True).click()
        expect(page.locator(".net-map.net-full")).not_to_be_visible()
        page.get_by_role("button", name="+ Inimigo", exact=True).click()
        enemy = page.locator(".module-stack .setup.enemy")
        enemy.get_by_label("Nome do inimigo", exact=True).fill("Sentinela")
        track = enemy.get_by_role("group", name="Fôlego", exact=True)
        expect(track.get_by_role("button")).to_have_count(5)
        expect(enemy.get_by_label("Fôlego total", exact=True)).to_have_count(0)
        expect(enemy.get_by_label("Fôlego perdido inicial", exact=True)).to_have_count(0)
        track.get_by_role("button", name="Fôlego 2", exact=True).click()
        track.get_by_role("button", name="Fôlego 5", exact=True).click()
        expect(track.get_by_role("button", name="Fôlego 5 · Especial", exact=True)).to_have_attribute("aria-pressed", "true")
        enemy.get_by_role("button", name="Diminuir Fôlego total", exact=True).click()
        expect(track.get_by_role("button")).to_have_count(4)
        enemy.get_by_role("button", name="Aumentar Fôlego total", exact=True).click()
        expect(track.get_by_role("button", name="Fôlego 5", exact=True)).to_have_attribute("aria-pressed", "false")
        enemy.get_by_role("button", name="Diminuir Fôlego total", exact=True).click()
        expect(track.get_by_role("button")).to_have_count(4)
        enemy.get_by_role("button", name="+ Capacidade", exact=True).click()
        enemy.get_by_label("Nome da capacidade").fill("Reforços")
        enemy.get_by_label("Efeito da capacidade").fill("Chama reforços.")
        enemy.get_by_role("button", name="Duplicar capacidade", exact=True).click()
        expect(enemy.locator(".ability")).to_have_count(2)
        enemy.get_by_role("button", name="Remover capacidade", exact=True).last.click()
        page.get_by_role("button", name="Confirmar", exact=True).click()
        expect(enemy.locator(".ability")).to_have_count(1)
        enemy.get_by_role("button", name="Reforços", exact=True).click()
        expect(enemy.get_by_label("Efeito da capacidade")).to_have_text("Chama reforços.")
        enemy.get_by_label("Ações especiais", exact=True).fill("Sobrecarga.")
        page.get_by_role("button", name="+ Contador", exact=True).click()
        counter = page.locator(".module-stack .setup.counter")
        counter.get_by_label("Nome do contador", exact=True).fill("Alarme")
        palette = page.get_by_role("dialog", name="Paleta Mnemosyne")
        trigger = counter.get_by_role("button", name="Alterar cor")
        trigger.scroll_into_view_if_needed()
        trigger.click()
        expect(palette.locator(".mn-palette-swatch")).to_have_count(16)
        blue = palette.get_by_role("button", name="Azul elétrico")
        blue.click()
        trigger.click()
        expect(blue).to_have_attribute("aria-pressed", "true")
        page.keyboard.press("Escape")
        expect(trigger).to_be_focused()
        assert counter.evaluate("el => getComputedStyle(el).getPropertyValue('--counter').trim()") == "#579bff"
        page.get_by_role("button", name="+ Quickhacking", exact=True).click()
        hack_group = page.locator(".module-stack .quickhack-edit")
        expect(hack_group).to_have_count(1)
        hack_group.get_by_label("Alvo", exact=True).fill("Câmera")
        hack_group.get_by_role("button", name="Adicionar alvo").click()
        expect(hack_group.locator(".setup.hack")).to_have_count(2)
        hack_group.locator(".setup.hack").last.get_by_label("Alvo", exact=True).fill("Torreta")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        with page.expect_response(lambda res: res.url.endswith("/rpc/save_scene")):
            page.get_by_role("button", name="Salvar rascunho", exact=True).click()
        assert saved
        modules = saved[-1]["p_modules"]
        assert next(m for m in modules if m["kind"] == "counter")["color"] == "#579bff"
        saved_enemy = next(m for m in modules if m["kind"] == "enemy")
        assert saved_enemy["capacity"] == 4
        assert saved_enemy["initial"]["breath"] == 0
        assert saved_enemy["specialBreath"] == [2]
        assert saved_enemy["ability"] == "Sobrecarga."
        assert saved_enemy["abilities"] == [{"name": "Reforços", "effect": "Chama reforços."}]
        targets = [m for m in modules if m["kind"] == "hack"]
        assert len(targets) == 2 and len({m["id"] for m in targets}) == 2
        assert [m["name"] for m in targets] == ["Câmera", "Torreta"]
        assert not errors, errors
        context.close()
        print("PASS", width, flush=True)
    browser.close()
