"""Hub layout: responsive session UI, no real Supabase calls."""
import os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.environ.get("MN_TEST_URL", "http://127.0.0.1:5173").rstrip("/")
assert urlparse(base).hostname in {"localhost", "127.0.0.1"}
episode = {"id": "ep", "number": 9, "name": "Episódio com um título bastante longo para testar a hierarquia visual", "participants": ["player-a", "player-b"], "started": "2026-12-20T00:00:00Z", "notes": "Nota privada"}
test = {"id": "test", "name": "Sobreviver à perseguição", "description": "Um teste coletivo em andamento", "suggestion": {"attr": "", "skill": "", "difficulty": ""}, "cancelled": False, "entries": [{"id": "player-a", "event": None, "completed": False},{"id": "player-b", "event": None, "completed": True}]}
archived_episode = {**episode, "id": "ep-old", "number": 8, "name": "Registro anterior", "ended": "2026-12-20T01:00:00Z"}
archived_test = {**test, "id": "test-old", "name": "Teste anterior", "ended": "2026-12-20T01:00:00Z"}
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=["--no-sandbox"])
    for width in (1440, 900, 390, 320):
        page = browser.new_page(viewport={"width": width, "height": 900}, has_touch=width < 500)
        errors, requests, actions = [], [], []
        snapshot = {"episodes": [episode, archived_episode], "tests": [test], "recent": ["player-a"]}
        page.on("pageerror", lambda err: errors.append(str(err)))
        def route_request(route):
            path = urlparse(route.request.url)
            if path.hostname not in {"localhost", "127.0.0.1"}:
                return route.abort()
            if path.path.endswith("/rpc/session_sync"):
                requests.append(route.request.post_data_json)
                return route.fulfill(json={
                    **snapshot,
                    "episodes": snapshot["episodes"],
                    "tests": snapshot["tests"] + ([archived_test] if route.request.post_data_json["p_archive"] else []),
                })
            if path.path.endswith("/rpc/session_action"):
                actions.append(route.request.post_data_json)
                if actions[-1]["p_action"] == "delete_episode":
                    snapshot["episodes"] = [e for e in snapshot["episodes"] if e["id"] != actions[-1]["p_id"]]
                return route.fulfill(status=200, body="null", content_type="application/json")
            if "/rest/v1/" in path.path:
                return route.fulfill(status=400, json={"message":"unexpected RPC"})
            return route.continue_()
        page.route("**/*", route_request)
        page.route_web_socket("**/realtime/v1/websocket**", lambda ws: None)
        page.goto(base + "/tests/fixtures/hub.html")
        hub = page.get_by_role("region", name="Hub do Diretor")
        expect(hub.get_by_role("heading", name="Hub do Diretor")).to_be_visible()
        expect(hub.get_by_text("Dados atualizados")).to_be_visible()
        expect(hub.get_by_text("Sobreviver à perseguição")).to_be_visible()
        records = hub.locator(".hub-records")
        summary = records.locator(":scope > summary")
        expect(hub.get_by_text("Participantes do episódio")).to_have_count(0)
        expect(hub.get_by_label("Anotações privadas")).to_be_hidden()
        assert not records.evaluate("el => el.open")
        summary.click()
        current = hub.locator(".hub-episode").filter(has_text=episode["name"])
        expect(current.locator(".hub-episode-index strong")).to_have_text("09")
        expect(hub.get_by_role("button", name="Baixar campanha")).to_have_count(0)
        current.get_by_role("button", name="Equipe").click()
        expect(hub.get_by_text("Experiências usadas").first).to_be_visible()
        current.get_by_role("button", name="Anotações").click()
        expect(hub.get_by_label("Anotações privadas")).to_have_value("Nota privada")
        expect(hub.get_by_role("button", name="Encerrar episódio")).to_be_visible()
        expect(current.get_by_role("button", name="Histórico do episódio")).to_be_visible()
        hub.get_by_label("Anotações privadas").fill("Rascunho preservado")
        current.get_by_role("button", name="Equipe").click()
        expect(hub.get_by_label("Anotações privadas")).to_be_hidden()
        current.get_by_role("button", name="Anotações").click()
        summary.click()
        summary.click()
        expect(hub.get_by_label("Anotações privadas")).to_have_value("Rascunho preservado")
        hub.get_by_label("Anotações privadas").fill("Nota privada")
        assert hub.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        summary.click()
        if width in (1440,390):
            page.screenshot(path=f"/tmp/hub-{width}.png")
        hub.get_by_role("button", name="Novo teste").click()
        hub.get_by_label("Descrição").fill("Teste que deve sobreviver à navegação")
        page.get_by_role("button", name="Alternar área").click()
        expect(hub).to_be_hidden()
        page.get_by_role("button", name="Alternar área").click()
        expect(hub.get_by_label("Descrição")).to_have_value("Teste que deve sobreviver à navegação")
        hub.get_by_role("button", name="Voltar").click()
        summary.click()
        expect(hub.get_by_role("heading", name="Registro anterior")).to_be_visible()
        archived = hub.locator(".hub-episode").filter(has_text="Registro anterior")
        expect(archived.get_by_role("button", name="Histórico do episódio")).to_be_visible()
        expect(archived.get_by_role("button", name="Excluir episódio")).to_be_visible()
        assert hub.locator(".hub-episode").first.bounding_box()["y"] < archived.bounding_box()["y"]
        archived.get_by_role("button", name="Excluir episódio").click()
        page.get_by_role("button", name="Confirmar", exact=True).click()
        expect(archived).to_have_count(0)
        assert actions[-1]["p_action"] == "delete_episode"
        summary.click()
        snapshot["tests"] = []
        snapshot["episodes"] = []
        hub.get_by_role("button", name="Atualizar").click()
        expect(hub.get_by_text("Nenhum teste em andamento.")).to_be_visible()
        expect(hub.get_by_role("heading", name="Registro anterior")).to_have_count(0)
        # An episode is not required to create a collective test.
        hub.get_by_role("button", name="Novo teste").click()
        hub.get_by_label("Descrição").fill("Teste sem episódio")
        hub.get_by_role("button", name="Solicitar teste").click()
        expect(hub.get_by_role("button", name="Novo teste")).to_be_visible()
        assert actions[-1]["p_action"] == "test"
        assert actions[-1]["p_data"]["name"] == "Teste sem episódio"
        summary.click()
        hub.get_by_role("button", name="Iniciar episódio").click()
        expect(hub.get_by_label("Número")).to_be_visible()
        hub.get_by_role("button", name="Voltar").click()
        assert not errors, errors
        page.close()
    page = browser.new_page(viewport={"width":390,"height":900}, has_touch=True)
    def player_route(route):
        path = urlparse(route.request.url)
        if path.hostname not in {"localhost","127.0.0.1"}: return route.abort()
        if path.path.endswith("/rpc/session_sync"):
            return route.fulfill(json={"episodes":[{k:v for k,v in episode.items() if k != "notes"}], "tests":[test], "recent":[]})
        return route.continue_()
    page.route("**/*", player_route)
    page.route_web_socket("**/realtime/v1/websocket**", lambda ws: None)
    page.goto(base + "/tests/fixtures/hub.html?player")
    expect(page.get_by_role("button", name="Teste · 1")).to_be_visible()
    page.get_by_role("button", name="Teste · 1").click()
    expect(page.get_by_role("button", name="Abrir rolador manual")).to_be_visible()
    expect(page.get_by_role("heading", name="Hub do Diretor")).to_have_count(0)
    expect(page.get_by_label("Anotações privadas")).to_have_count(0)
    expect(page.get_by_role("button", name="Novo teste")).to_have_count(0)
    browser.close()
print("Hub: 4 larguras e fluxo do jogador aprovados.")
