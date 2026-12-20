"""Hub layout: responsive session UI, no real Supabase calls."""
import json
import os
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.environ.get("MN_TEST_URL", "http://127.0.0.1:5173").rstrip("/")
assert urlparse(base).hostname in {"localhost", "127.0.0.1"}
episode = {"id": "ep", "number": 9, "name": "Episódio com um título bastante longo para testar a hierarquia visual", "participants": ["player-a", "player-b"], "started": "2026-12-20T00:00:00Z", "notes": "Nota privada"}
test = {"id": "test", "name": "Sobreviver à perseguição", "description": "Um teste coletivo em andamento", "suggestion": {"attr": "", "skill": "", "difficulty": ""}, "cancelled": False, "entries": [{"id": "player-a", "event": None, "completed": False},{"id": "player-b", "event": None, "completed": True}]}
def stamp(seconds=0):
    return (datetime.now(timezone.utc) + timedelta(seconds=seconds)).isoformat()
test["entries"][0]["deadline"] = stamp(30)
archived_episode = {**episode, "id": "ep-old", "number": 8, "name": "Registro anterior", "ended": "2026-12-20T01:00:00Z"}
archived_test = {**test, "id": "test-old", "name": "Teste anterior", "ended": "2026-12-20T01:00:00Z"}
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=["--no-sandbox"])
    for width in (1440, 900, 390, 320):
        page = browser.new_page(viewport={"width": width, "height": 900}, has_touch=width < 500)
        page.set_default_timeout(5000)
        errors, requests, actions = [], [], []
        test["entries"][0]["deadline"] = stamp(30)
        test["entries"][1].update(event={"author":"Lince","at":stamp(),"skill_label":"Manual",
          "result":{"kind":"mnemosyne","roll":{"bet":False,"phase":"initial","dice":[
            {"id":i,"face":2,"lost":False} for i in range(3)]}}})
        snapshot = {"adrenaline": 0, "adrenaline_revision": 0, "pressure": 0, "pressure_revision": 0, "episodes": [episode, archived_episode], "tests": [test], "recent": ["player-a"]}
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
                key = actions[-1]["p_action"]
                if key in ("pressure", "adrenaline"):
                    change = actions[-1]["p_data"]
                    assert change["revision"] == snapshot[key + "_revision"]
                    if key == "pressure": assert abs(change["value"] - snapshot[key]) == 1
                    snapshot[key] = change["value"]
                    snapshot[key + "_revision"] += 1
                if actions[-1]["p_action"] == "delete_episode":
                    snapshot["episodes"] = [e for e in snapshot["episodes"] if e["id"] != actions[-1]["p_id"]]
                return route.fulfill(status=200, body="null", content_type="application/json")
            if path.path.endswith("/rpc/roll_feed"):
                return route.fulfill(json={"now":stamp(), "events":[], "mine":None})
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
        gauge = hub.get_by_role("region", name="Pressão da mesa")
        meter = gauge.get_by_role("meter")
        down, up = gauge.get_by_label("Diminuir pressão"), gauge.get_by_label("Aumentar pressão")
        expect(down).to_be_disabled()
        expect(meter).to_have_attribute("aria-valuenow", "0")
        assert gauge.locator(".resource-heading").bounding_box()["y"] >= gauge.bounding_box()["y"]
        tests = hub.locator(".hub-tests").bounding_box()
        if width == 1440:
            assert tests["x"] >= gauge.bounding_box()["x"] + gauge.bounding_box()["width"]
        elif width < 500:
            assert tests["y"] >= gauge.bounding_box()["y"] + gauge.bounding_box()["height"]
        adrenaline = hub.get_by_role("region", name="Adrenalina do Diretor")
        expect(adrenaline.get_by_label("Diminuir adrenalina")).to_be_disabled()
        adrenaline.get_by_label("Aumentar adrenalina").click()
        filled = adrenaline.locator("button[data-filled=true]")
        expect(filled).to_have_count(1)
        adrenaline.get_by_role("button", name="Adrenalina 8", exact=True).click()
        expect(filled).to_have_count(8)
        adrenaline.get_by_role("button", name="Adrenalina 4", exact=True).click()
        expect(filled).to_have_count(3)
        expect(meter).to_have_attribute("aria-valuenow", "0")
        snapshot.update(pressure=8, pressure_revision=8)
        hub.get_by_role("button", name="Atualizar").click()
        expect(meter).to_have_attribute("aria-valuenow", "8")
        up.click()
        expect(gauge.locator(".pressure-cell[data-filled=true]")).to_have_count(9)
        expect(gauge.locator(".pressure-marks [data-reached=true]")).to_have_count(2)
        for mark in gauge.locator(".pressure-marks li b").all():
            cell = gauge.locator(".pressure-cell").nth(int(mark.inner_text()) - 1).bounding_box()
            center = mark.bounding_box()["y"] + mark.bounding_box()["height"] / 2
            assert cell["y"] <= center <= cell["y"] + cell["height"]
        page.screenshot(path=f"/tmp/pressure-{width}.png")
        down.click()
        expect(meter).to_have_attribute("aria-valuenow", "8")
        snapshot.update(pressure=12, pressure_revision=14)
        hub.get_by_role("button", name="Atualizar").click()
        expect(meter).to_have_attribute("aria-valuenow", "12")
        expect(up).to_be_disabled()
        # A failed refresh must never show zero or leave the controls enabled.
        page.route("**/rpc/session_sync", lambda r: r.fulfill(status=503, json={"message":"offline"}))
        hub.get_by_role("button", name="Atualizar").click()
        expect(gauge.get_by_text("Indisponível")).to_be_visible()
        expect(down).to_be_disabled()
        page.unroute("**/rpc/session_sync")
        hub.get_by_role("button", name="Atualizar").click()
        expect(meter).to_have_attribute("aria-valuenow", "12")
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
        hub.locator(".test-results summary").click()
        expect(hub.locator(".test-results .breakdown")).to_be_visible()
        assert hub.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        if width in (1440,390):
            page.screenshot(path=f"/tmp/hub-{width}.png")
        hub.get_by_role("button", name="Todos (2)").click()
        hub.get_by_label("Descrição").fill("Teste que deve sobreviver à navegação")
        page.get_by_role("button", name="Alternar área").click()
        expect(hub).to_be_hidden()
        page.get_by_role("button", name="Alternar área").click()
        expect(hub.get_by_label("Descrição")).to_have_value("Teste que deve sobreviver à navegação")
        hub.get_by_label("Descrição").fill("")
        hub.get_by_role("button", name="Todos (2)").click()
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
        expect(hub.get_by_text(test["name"])).to_have_count(0)
        expect(hub.get_by_role("heading", name="Registro anterior")).to_have_count(0)
        # An episode is not required to create a collective test.
        ask = hub.get_by_role("button", name="Pedir teste")
        ask.click()
        page.wait_for_function("document.querySelector('.test-command button[type=submit]').disabled === false")
        assert actions[-1]["p_action"] == "test"
        assert actions[-1]["p_data"]["name"] == "Teste coletivo"
        assert actions[-1]["p_data"]["people"] == ["player-a", "player-b"]
        command = hub.get_by_label("Comando do teste")
        command.fill("fisico + forca 2c")
        expect(hub.locator("#command-preview span")).to_have_text(["Físico","Força","2 Críticos"])
        command.press("Enter")
        expect(command).to_have_value("")
        assert actions[-1]["p_data"]["skill"] == "stat03" and actions[-1]["p_data"]["attr"] == "0"
        assert actions[-1]["p_data"]["difficulty"] == "2 Críticos"
        command.fill("Reação")
        hub.get_by_role("button", name="Todos (2)").click()
        difficulty = hub.get_by_role("combobox", name="Dificuldade")
        difficulty.evaluate("el => el.scrollIntoView({block: 'center', behavior: 'instant'})")
        difficulty.click()
        page.get_by_role("option", name="2 Críticos").click()
        hub.get_by_label("Lince").uncheck()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        ask.click()
        expect(command).to_have_value("")
        assert actions[-1]["p_data"]["people"] == ["player-a"]
        assert actions[-1]["p_data"]["difficulty"] == "2 Críticos"
        summary.click()
        hub.get_by_role("button", name="Iniciar episódio").click()
        expect(hub.get_by_label("Número")).to_be_visible()
        hub.get_by_role("button", name="Voltar").click()
        assert not errors, errors
        page.close()
    test["entries"][1]["event"] = None
    for width in (390, 320, 1440):
        page = browser.new_page(viewport={"width":width,"height":850},has_touch=width<500)
        page.set_default_timeout(5000)
        errors, plans, rolls = [], [], []
        page.on("pageerror", lambda err: errors.append(str(err)))
        live = {**test,"name":"Reação", "suggestion":{"difficulty":"2 Críticos"},
                "entries":[{**test["entries"][0], "deadline":stamp(30)},test["entries"][1]]}
        shared = {"pressure": 6, "pressure_revision": 6}
        def player_route(route):
            path = urlparse(route.request.url)
            if path.hostname not in {"localhost","127.0.0.1"}: return route.abort()
            if path.path.endswith(("/rpc/session_sync","/rpc/session_view")):
                return route.fulfill(json={**shared, "episodes":[], "server_now":stamp(),
                   "tests":[] if live.get("ended") and not route.request.post_data_json["p_archive"] else [live], "recent":[]})
            if path.path.endswith("/rpc/roll_feed"):
                return route.fulfill(json={"events":rolls[::-1],"mine":rolls[-1] if rolls else None,"now":stamp()})
            if path.path.endswith("/rpc/session_action"):
                plans.append(route.request.post_data_json)
                return route.fulfill(status=200,body="null",content_type="application/json")
            if path.path.endswith("/functions/v1/mesa"):
                data = route.request.post_data_json["params"]
                n = len(rolls)+1
                event = {"id":str(n),"step":data["step"],"seq":n,"version":2 if n==2 else 1,
                         "test_id":"test","character_id":"player-a","actor":"fixture","author":"Lince",
                         "duration":0,"roll_id":data.get("roll",str(n)),"at":stamp(),
                         "result":{"kind":"mnemosyne","roll":{"phase":"finished" if n==2 else "initial",
                         "last":"free" if n==2 else "initial","bet":False,"message":"",
                         "dice":[{"id":i,"face":v,"lost":False} for i,v in enumerate([2,2,3,4,6])]}}}
                rolls.append(event)
                live["entries"][0].update(event=event,deadline=stamp(1 if n==3 else 15))
                return route.fulfill(json={"event":event})
            return route.continue_()
        page.route("**/*", player_route)
        # Exercise the actual client subscription; the server is simulated.
        session = {}
        def connect(ws):
            def receive(raw):
                join, ref, topic, event, payload = json.loads(raw)
                if topic != "realtime:session" or event != "phx_join":
                    return
                [binding] = payload["config"]["postgres_changes"]
                assert binding == {"schema":"public", "table":"session_signal", "event":"UPDATE"}
                session.update(ws=ws, join=join, topic=topic)
                reply = {"status":"ok", "response":{"postgres_changes":[{**binding, "id":1}]}}
                ws.send(json.dumps([join, ref, topic, "phx_reply", reply]))
            ws.on_message(receive)
        page.route_web_socket("**/realtime/v1/websocket**", connect)
        page.goto(base + "/tests/fixtures/hub.html?player")
        gauge = page.locator(".pressure-compact")
        meter = gauge.get_by_role("meter")
        expect(meter).to_have_attribute("aria-valuenow", "6")
        expect(page.get_by_label("Aumentar pressão")).to_have_count(0)
        expect(page.get_by_label("Diminuir pressão")).to_have_count(0)
        expect(page.locator(".test-invite strong")).to_be_visible()
        for _ in range(50):
            if session: break
            page.wait_for_timeout(50)
        assert session
        shared.update(pressure=9, pressure_revision=9)
        change = {"schema":"public", "table":"session_signal", "type":"UPDATE",
                  "record":{**shared, "seq":9, "singleton":True}, "columns":[]}
        session["ws"].send(json.dumps([session["join"], None, session["topic"], "postgres_changes",
                                       {"ids":[1], "data":change}]))
        expect(meter).to_have_attribute("aria-valuenow", "9")
        assert gauge.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        assert page.locator(".header-undo").bounding_box()["x"] + page.locator(".header-undo").bounding_box()["width"] <= page.locator(".launch").bounding_box()["x"]
        gauge.get_by_role("button").click()
        expect(gauge.get_by_text("+1 ponto para criar inimigos")).to_be_visible()
        page.screenshot(path=f"/tmp/invite-{width}.png")
        page.keyboard.press("Escape")
        page.get_by_role("button", name="Dispensar teste").click()
        page.get_by_role("button", name="Abrir rolador · teste coletivo ativo").click()
        page.locator(".test-switch").click()
        dialog = page.get_by_role("dialog")
        expect(dialog).to_be_visible()
        dialog.get_by_role("button",name="Usar perícia").click()
        expect(dialog.get_by_text("Modificador")).to_have_count(0)
        expect(dialog.get_by_role("combobox")).to_have_count(2)
        assert dialog.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        page.screenshot(path=f"/tmp/skill-{width}.png")
        dialog.get_by_role("button",name="Quantidade manual").click()
        dialog.get_by_role("button",name="Rolar",exact=True).click()
        dialog.get_by_role("button",name="Rerrolar grátis").click()
        expect(dialog.get_by_role("button",name="Rerrolar grátis")).to_have_count(0)
        dialog.get_by_role("button",name="Aumentar").click()
        dialog.get_by_role("button",name="Refazer tudo").click()
        expect(dialog.get_by_role("button",name="Rerrolar grátis")).to_be_visible()
        assert plans[-1]["p_data"]["replaces"] == "1" and len(plans)==2
        assert dialog.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        page.screenshot(path=f"/tmp/roller-{width}.png")
        # Only the scheduled deadline refresh should fetch this snapshot.
        page.wait_for_function("document.querySelector('.roll-pick .test-clock')?.textContent === '1 s'")
        live.update(ended=stamp())
        live["entries"][0]["previous"] = ["1"]
        expect(dialog.get_by_text("Tempo encerrado")).to_be_visible()
        expect(dialog.get_by_role("button",name="Refazer tudo")).to_be_disabled()
        dialog.get_by_role("button",name="Abrir histórico").click()
        card = dialog.locator(".collective-entry")
        expect(card).to_have_count(1)
        expect(dialog.locator(".feed .entry")).to_have_count(1)
        expect(card.locator("summary .seal img")).to_have_count(1)
        expect(card.locator(".collective-entry-unrolled .seal")).to_have_text("L")
        card.locator("summary").click()
        expect(card.get_by_text("Tentativa 1")).to_be_visible()
        assert card.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        page.screenshot(path=f"/tmp/history-{width}.png")
        card.get_by_text("Tentativa 1").click()
        expect(dialog.get_by_text("Voltar ao histórico")).to_be_visible()
        dialog.get_by_text("Voltar ao histórico").click()
        expect(card).to_be_visible()
        dialog.get_by_role("button",name="Fechar histórico").click()
        dialog.get_by_role("button",name="Sair do teste").click()
        expect(dialog.get_by_role("button", name="Rolar", exact=True)).to_be_enabled()
        assert not errors, errors
        page.close()
    browser.close()
print("Hub, jogador, rolador e histórico aprovados.")
