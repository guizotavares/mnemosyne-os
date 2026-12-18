"""Director layout browser tests, mocked RPCs; never writes to a real table."""
import os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.environ.get("MN_TEST_URL", "http://127.0.0.1:5173").rstrip("/")
assert urlparse(base).hostname in {"localhost", "127.0.0.1"}

def enemy(id, name):
    return {"id": id, "name": name, "kind": "enemy", "visible": True, "defense": "3", "attack": "4",
            "abilities": [{"name": "Blindagem", "effect": "Reduz dano."}],
            "states": {"breath": {"max": 6, "value": 2, "version": 1, "edit": True}}}

snapshot = {"seq": 1, "revision": 1, "source": "scene-layout", "name": "Operação Vermelha", "modules": [
    enemy("enemy-a", "Sentinela"), enemy("enemy-b", "Guardião"), enemy("enemy-c", "Reforço"),
    {"id": "companion-a", "kind": "companion", "name": "Kestrel", "owner": "fixture-owner", "ref": "companion:fixture", "visible": True, "states": {}},
    {"id": "net-a", "kind": "net", "name": "Rede", "visible": True, "states": {},
     "nodes": [{"id": "entry", "type": "entry", "name": "Entrada", "x": 100, "y": 100, "color": "#64dcc2", "visible": True, "access": "entry"}], "edges": []},
    {"id": "counter-a", "kind": "counter", "name": "Alarme", "visible": True,
     "states": {"count": {"max": 6, "value": 2, "version": 1, "edit": True}}},
    {"id": "text-a", "kind": "text", "name": "Informação", "visible": True, "description": "Atenção.", "states": {}},
    {"id": "hack-a", "kind": "hack", "name": "Câmera", "visible": True,
     "states": {"status": {"max": None, "value": "Ativo", "version": 1, "edit": True}}},
    {"id": "hack-b", "kind": "hack", "name": "Torreta", "visible": True,
     "states": {"status": {"max": None, "value": "Inativo", "version": 1, "edit": True}}},
]}

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
    context = browser.new_context(viewport={"width": 1920, "height": 1300}, reduced_motion="reduce")
    page = context.new_page()
    page.set_default_timeout(7000)
    writes, errors = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def rpc(route):
        u = urlparse(route.request.url)
        if u.hostname not in {"localhost", "127.0.0.1"}:
            return route.abort()
        if u.path.endswith("/rpc/scene_snapshot"):
            return route.fulfill(json=snapshot)
        if u.path.endswith("/rpc/scene_library"):
            return route.fulfill(json=[])
        if u.path.endswith("/rpc/change_scene_state"):
            data = route.request.post_data_json
            writes.append(data)
            card = next(c for c in snapshot["modules"] if c["id"] == data["p_module"])
            state = card["states"][data["p_field"]]
            state.update(value=data["p_value"], version=state["version"] + 1)
            snapshot["seq"] += 1
            return route.fulfill(json=None)
        if "/rpc/" in u.path:
            writes.append(u.path)
            return route.fulfill(status=400, json={"message": "Unexpected test RPC"})
        return route.continue_()

    page.route("**/*", rpc)
    page.route_web_socket("**/realtime/v1/websocket**", lambda ws: None)
    page.goto(base + "/tests/fixtures/scenes.html?live&layout")
    organize = page.get_by_role("button", name="Organizar cena")
    expect(organize).to_be_visible()
    expect(page.get_by_role("button", name="Inimigos", exact=True)).to_have_count(1)
    expect(page.locator(".scene-grid-custom")).to_have_count(0)
    organize.click()
    toolbar = page.get_by_role("group", name="Organização da cena")
    expect(toolbar).to_be_visible()
    grid = page.locator(".scene-grid-custom")
    family = grid.locator('[data-layout-family="enemy"]')
    cards = family.locator("[data-layout-card]")

    def order():
        return cards.evaluate_all("(els) => els.map(el => el.dataset.layoutCard)")

    def groups():
        return grid.locator(":scope > [data-layout-family]").evaluate_all("(els) => els.map(el => el.dataset.layoutFamily)")

    toolbar.get_by_label("Colunas da cena").select_option("3")
    page.get_by_label("Largura de Inimigos").select_option("3")
    assert grid.evaluate("el => getComputedStyle(el).gridTemplateColumns.split(' ').length") == 3
    assert family.locator(".scene-section-items").evaluate("el => getComputedStyle(el).gridTemplateColumns.split(' ').length") == 3
    page.get_by_label("Largura de Sentinela").select_option("2")
    if os.environ.get("MN_SHOTS"):
        page.screenshot(path=os.path.join(os.environ["MN_SHOTS"], "scene-layout-edit.png"), full_page=True)
    assert cards.first.evaluate("el => getComputedStyle(el).gridColumnStart") == "span 2"

    # Keyboard and pointer reordering preserve exactly one family header.
    page.get_by_label("Mover Sentinela", exact=True).press("ArrowRight")
    assert order() == ["enemy-b", "enemy-a", "enemy-c"]
    grip = page.get_by_label("Mover Guardião", exact=True)
    grip.scroll_into_view_if_needed()
    origin = grip.bounding_box()
    target = family.locator('[data-layout-card="enemy-a"]').bounding_box()
    page.mouse.move(origin["x"] + origin["width"] / 2, origin["y"] + origin["height"] / 2)
    page.mouse.down()
    page.mouse.move(target["x"] + target["width"] / 2, target["y"] + target["height"] / 2, steps=12)
    page.mouse.up()
    assert order() == ["enemy-a", "enemy-b", "enemy-c"]
    page.get_by_label("Mover Inimigos", exact=True).press("ArrowUp")
    assert groups()[0] == "enemy"
    assert not writes

    toolbar.get_by_role("button", name="Cancelar").click()
    expect(grid).to_have_count(0)
    organize.click()
    page.get_by_label("Mover Inimigos", exact=True).press("ArrowUp")
    page.get_by_label("Mover Sentinela", exact=True).press("ArrowRight")
    toolbar.get_by_role("button", name="Concluir").click()
    expect(toolbar).to_have_count(0)
    expect(page.locator(".scene-layout-grip")).to_have_count(0)
    assert order() == ["enemy-b", "enemy-a", "enemy-c"]
    assert groups()[0] == "enemy"
    assert not writes
    if os.environ.get("MN_SHOTS"):
        page.screenshot(path=os.path.join(os.environ["MN_SHOTS"], "scene-layout-play.png"), full_page=True)

    # Canonical resource update does not move or duplicate cards.
    before = order()
    sentinela = family.locator('[data-layout-card="enemy-a"]')
    sentinela.get_by_role("button", name="Fôlego perdido 4", exact=True).click()
    expect(sentinela.get_by_role("button", name="Fôlego perdido 4", exact=True)).to_have_attribute("aria-pressed", "true")
    assert len(writes) == 1 and writes[0]["p_module"] == "enemy-a"
    assert order() == before
    page.get_by_role("button", name="Abrir Netrunning", exact=True).click()
    expect(grid).to_have_count(0)
    expect(page.locator(".net-workspace .net-map")).to_be_visible()
    page.get_by_test_id("fixture-toggle-net").click()
    expect(grid).to_be_visible()
    assert order() == before
    assert groups()[0] == "enemy"
    sentinela.get_by_role("button", name="Guardar Sentinela").click()
    assert order() == ["enemy-b", "enemy-c"]
    page.get_by_role("button", name="Restaurar Sentinela").click()
    assert order() == before
    snapshot["modules"].append(enemy("enemy-d", "Novo"))
    snapshot["seq"] += 1
    page.evaluate("window.dispatchEvent(new Event('mn-sync'))")
    expect(cards).to_have_count(4)
    assert order() == before + ["enemy-d"]
    snapshot["modules"] = [m for m in snapshot["modules"] if m["id"] != "enemy-b"]
    snapshot["seq"] += 1
    page.evaluate("window.dispatchEvent(new Event('mn-sync'))")
    expect(cards).to_have_count(3)
    assert order() == ["enemy-a", "enemy-c", "enemy-d"]

    # Check layout in normal and edit mode across desktop, tablet and phone.
    for width in (1920, 1440, 1024, 768, 390, 320):
        page.set_viewport_size({"width": width, "height": 1000})
        for editing in (False, True):
            if editing:
                organize.click()
            expect(page.get_by_role("button", name="Inimigos", exact=True)).to_have_count(1)
            expect(grid.locator(".scene-card.companion .ally-score")).to_have_count(5)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), (width, editing)
            assert grid.evaluate("""el => [...el.querySelectorAll('.scene-card')].every(card => {
                const r = card.getBoundingClientRect(), root = el.getBoundingClientRect();
                return r.left >= root.left - 1 && r.right <= root.right + 1 && card.scrollWidth <= card.clientWidth + 1;
            })"""), (width, editing)
            if editing:
                toolbar.get_by_role("button", name="Cancelar").click()
    page.set_viewport_size({"width": 1440, "height": 1000})
    organize.click()
    toolbar.get_by_role("button", name="Restaurar automático").click()
    expect(grid).to_have_count(0)
    expect(page.get_by_role("button", name="Inimigos", exact=True)).to_have_count(1)
    assert len(writes) == 1

    # Player projection keeps the existing UI. No layout controls or state.
    page.goto(base + "/tests/fixtures/scenes.html?live&player")
    expect(page.get_by_role("heading", name="Operação Vermelha")).to_be_visible()
    expect(organize).to_have_count(0)
    expect(grid).to_have_count(0)
    assert not errors, errors

    # Real touch pointer capture on a narrow screen; not synthetic DOM events.
    phone = browser.new_context(viewport={"width": 390, "height": 900}, has_touch=True, reduced_motion="reduce")
    touch = phone.new_page()
    touch.route("**/*", rpc)
    touch.route_web_socket("**/realtime/v1/websocket**", lambda ws: None)
    touch.goto(base + "/tests/fixtures/scenes.html?live&layout")
    touch.get_by_role("button", name="Organizar cena").tap()
    first = touch.get_by_label("Mover Câmera", exact=True)
    first.scroll_into_view_if_needed()
    a = first.bounding_box()
    b = touch.locator('[data-layout-card="hack-b"]').bounding_box()
    cdp = phone.new_cdp_session(touch)
    x, y = a["x"] + a["width"] / 2, a["y"] + a["height"] / 2
    tx, ty = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
    assert 0 < ty < 900
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
    for i in range(1, 9):
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x + (tx-x)*i/8, "y": y + (ty-y)*i/8}]})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    expect(touch.locator('[data-layout-family="hack"] [data-layout-card]').first).to_have_attribute("data-layout-card", "hack-b")
    assert len(writes) == 1
    phone.close()
    browser.close()
    print("PASS scene layout: mouse, touch, keyboard, widths, cancel/reset, live edits, NET, dock, module changes, 6 widths and player isolation")
