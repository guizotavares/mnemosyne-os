"""Director layout browser tests, mocked RPCs; never writes to a real table."""
import os
import copy
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.environ.get("MN_TEST_URL", "http://127.0.0.1:5173").rstrip("/")
assert urlparse(base).hostname in {"localhost", "127.0.0.1"}

def enemy(id, name):
    return {"id": id, "name": name, "kind": "enemy", "visible": True, "defense": "3", "attack": "4",
            "abilities": [{"name": "Blindagem", "effect": "Reduz dano."}],
            "states": {"breath": {"max": 6, "value": 2, "version": 1, "edit": True}}}

snapshot = {"seq": 1, "revision": 1, "layoutVersion": 0, "source": "scene-layout", "name": "Operação Vermelha", "modules": [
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
    writes, layout_writes, errors = [], [], []
    fail_next_snapshot = [False]
    fail_after_first_commit = [True]
    page.on("pageerror", lambda e: errors.append(str(e)))

    def rpc(route):
        u = urlparse(route.request.url)
        if u.hostname not in {"localhost", "127.0.0.1"}:
            return route.abort()
        if u.path.endswith("/rpc/scene_snapshot"):
            if fail_next_snapshot[0]:
                fail_next_snapshot[0] = False
                return route.fulfill(status=503, json={"message": "Temporary refresh outage"})
            view = copy.deepcopy(snapshot)
            if "?live&player" in route.request.frame.url:
                view["modules"] = [m for m in view["modules"] if m.get("visible", True)]
                if view.get("layout"):
                    allowed = {m["id"] for m in view["modules"]} | set(view["layout"]["dividers"])
                    def visible(node):
                        if node is None: return None
                        if node["kind"] == "leaf": return node if node["id"] in allowed else None
                        children = [child for item in node["children"] if (child := visible(item))]
                        if not children: return None
                        if len(children) == 1: return children[0]
                        return {"kind": node["kind"], "children": children}
                    view["layout"]["tree"] = visible(view["layout"]["tree"])
            return route.fulfill(json=view)
        if u.path.endswith("/rpc/set_scene_layout"):
            data = route.request.post_data_json
            if data["p_revision"] != snapshot["revision"] or data["p_version"] != snapshot["layoutVersion"]:
                return route.fulfill(status=409, json={"message": "Layout conflict"})
            snapshot["layout"] = data["p_layout"]
            snapshot["layoutVersion"] += 1
            snapshot["seq"] += 1
            layout_writes.append(data)
            if fail_after_first_commit[0]:
                fail_after_first_commit[0] = False
                fail_next_snapshot[0] = True
            return route.fulfill(json=snapshot["layoutVersion"])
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
    expect(page.locator(".scene-grid-recursive .scene-card.enemy")).to_have_count(3)
    organize.click()
    toolbar = page.get_by_role("group", name="Organização da cena")
    expect(toolbar).to_be_visible()
    grid = page.locator(".scene-grid-custom")
    def block(id, view=page):
        return view.locator(f'[data-recursive-block="{id}"]')

    def order(view=page):
        return view.locator(".scene-grid-recursive > [data-recursive-block]").evaluate_all(
            "(els) => els.map(el => el.dataset.recursiveBlock)")

    def visible_order():
        return grid.locator(":scope > [data-recursive-block]:visible").evaluate_all(
            "(els) => els.map(el => el.dataset.recursiveBlock)")

    def drag(source, target, edge):
        grip = block(source).locator(".scene-layout-grip")
        grip.scroll_into_view_if_needed()
        origin = grip.bounding_box()
        dest = block(target).bounding_box()
        x, y = origin["x"] + origin["width"]/2, origin["y"] + origin["height"]/2
        tx, ty = dest["x"] + dest["width"]/2, dest["y"] + dest["height"]/2
        if edge == "right": tx = dest["x"] + dest["width"] - 2
        if edge == "left": tx = dest["x"] + 2
        if edge == "above": ty = dest["y"] + 2
        if edge == "below": ty = dest["y"] + dest["height"] - 2
        assert 0 < ty < page.viewport_size["height"], (source, target, dest, page.viewport_size)
        before = order()
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(tx, ty, steps=12)
        expect(page.locator(".scene-layout-marker")).to_have_count(1)
        expect(page.locator(".scene-layout-preview")).to_have_count(1)
        if source.startswith("divider:") or target.startswith("divider:"):
            marker = page.locator(".scene-layout-marker").bounding_box()
            assert abs(marker["width"] - grid.bounding_box()["width"]) < 2
        assert order() == before, "Board moved before release"
        page.mouse.up()
        expect(page.locator(".scene-layout-marker")).to_have_count(0)
        expect(page.locator(".scene-layout-preview")).to_have_count(0)

    # The old automatic family's title is not duplicated in custom mode.
    expect(page.get_by_role("button", name="Inimigos", exact=True)).to_have_count(0)
    expect(grid.locator(".scene-card")).to_have_count(len(snapshot["modules"]))
    original = order()
    drag("enemy-b", "enemy-a", "left")
    assert order().index("enemy-b") < order().index("enemy-a")
    toolbar.get_by_role("button", name="Desfazer").click()
    assert order() == original
    page.keyboard.press("Control+Shift+z")
    assert order().index("enemy-b") < order().index("enemy-a")
    page.keyboard.press("Control+z")
    assert order() == original
    toolbar.get_by_role("button", name="Cancelar").click()
    assert order() == original

    # Create two sections. Move the first boundary to the start using keyboard.
    organize.click()
    toolbar.get_by_role("button", name="+ Divisor").click()
    divider = grid.locator(".scene-flat-divider").first
    first_id = divider.get_attribute("data-recursive-block")
    divider.get_by_label("Título do divisor").fill("Combate")
    for _ in range(len(snapshot["modules"])):
        divider.get_by_role("button", name="Mover Combate").press("ArrowUp")
    assert order()[0] == first_id
    toolbar.get_by_role("button", name="+ Divisor").click()
    second = grid.locator(".scene-flat-divider").last
    second_id = second.get_attribute("data-recursive-block")
    second.get_by_label("Título do divisor").fill("Investigação")
    # Move to a root-row boundary before the last card.
    drag(second_id, order()[-2], "above")
    assert order().index(second_id) < len(order()) - 1
    expected = order()
    # Keyboard insertion is local to the first column. The neighboring column stays visible.
    assert expected[:3] == [first_id, "enemy-a", "enemy-b"]
    first_members = ["enemy-a"]
    # Two synchronous clicks must produce one write, even before React rerenders.
    page.evaluate("""() => {
        const button = [...document.querySelectorAll('button')].find(el => el.textContent.trim() === 'Concluir');
        button.click();
        button.click();
    }""")
    expect(toolbar).to_have_count(0)
    assert len(layout_writes) == 1 and snapshot["layout"] is not None
    # The write succeeded even if its follow-up snapshot request failed.
    expect(page.get_by_text("Organização salva no banco. A atualização automática está pendente.")).to_be_visible()
    expect(grid.locator(".scene-layout-grip")).to_have_count(0)
    assert order() == expected
    assert not writes

    # Browser-level change A -> B -> A: per-scene layouts are restored from
    # the authorized snapshot rather than local storage or old component state.
    original_source = snapshot["source"]
    original_name = snapshot["name"]
    original_layout = copy.deepcopy(snapshot["layout"])
    original_version = snapshot["layoutVersion"]
    snapshot.update(source="other-scene", name="Outra cena", layout=None, layoutVersion=0,
                    revision=snapshot["revision"] + 1, seq=snapshot["seq"] + 1)
    page.evaluate("window.dispatchEvent(new Event('mn-sync'))")
    expect(grid.locator(".scene-flat-divider")).to_have_count(0)
    snapshot.update(source=original_source, name=original_name, layout=original_layout,
                    layoutVersion=original_version, revision=snapshot["revision"] + 1,
                    seq=snapshot["seq"] + 1)
    page.evaluate("window.dispatchEvent(new Event('mn-sync'))")
    expect(block(first_id)).to_be_visible()
    assert order() == expected
    assert len(layout_writes) == 1

    # Collapse without changing order, rendering or resource state of another section.
    section = grid.get_by_role("button", name="Combate", exact=False)
    # Collapsing must preserve the mounted module element, not merely restore its data.
    block(first_members[0]).evaluate("el => el.dataset.testIdentity = 'still-mounted'")
    section.click()
    expect(section).to_have_attribute("aria-expanded", "false")
    expect(block(first_members[0])).to_have_attribute("data-test-identity", "still-mounted")
    assert visible_order() == [id for id in expected if id not in first_members]
    assert order() == expected
    expect(grid.get_by_role("button", name="Investigação", exact=True)).to_have_attribute("aria-expanded", "true")
    page.reload()
    expect(grid).to_be_visible()
    section = grid.get_by_role("button", name="Combate", exact=False)
    expect(section).to_have_attribute("aria-expanded", "false")
    assert order() == expected
    assert visible_order() == [id for id in expected if id not in first_members]
    organize.click()
    expect(grid.locator(".scene-card:visible")).to_have_count(len(snapshot["modules"]))
    toolbar.get_by_role("button", name="Cancelar").click()
    expect(section).to_have_attribute("aria-expanded", "false")
    section.click()
    expect(section).to_have_attribute("aria-expanded", "true")
    assert visible_order() == expected

    # Existing live mechanics, dock and NET still work on the saved layout.
    sentinela = block("enemy-a")
    sentinela.get_by_role("button", name="Fôlego perdido 4", exact=True).click()
    expect(sentinela.get_by_role("button", name="Fôlego perdido 4", exact=True)).to_have_attribute("aria-pressed", "true")
    assert len(writes) == 1 and writes[0]["p_module"] == "enemy-a"
    assert order() == expected
    page.get_by_role("button", name="Abrir Netrunning", exact=True).click()
    expect(grid).to_have_count(0)
    expect(page.locator(".net-workspace .net-map")).to_be_visible()
    page.get_by_test_id("fixture-toggle-net").click()
    expect(grid).to_be_visible()
    assert order() == expected
    sentinela.get_by_role("button", name="Guardar Sentinela").click()
    expect(sentinela).to_have_count(0)
    page.get_by_role("button", name="Restaurar Sentinela").click()
    assert order() == expected
    snapshot["modules"].append(enemy("enemy-d", "Novo"))
    snapshot["seq"] += 1
    page.evaluate("window.dispatchEvent(new Event('mn-sync'))")
    expect(block("enemy-d")).to_be_visible()
    assert order() == expected + ["enemy-d"]
    snapshot["modules"] = [m for m in snapshot["modules"] if m["id"] != "enemy-b"]
    snapshot["seq"] += 1
    page.evaluate("window.dispatchEvent(new Event('mn-sync'))")
    expect(block("enemy-b")).to_have_count(0)
    expected = [id for id in expected if id != "enemy-b"] + ["enemy-d"]

    # Geometry and controls fit desktop, tablet and phone: no overlapping blocks.
    for width in (1920, 1440, 1024, 768, 390, 320):
        page.set_viewport_size({"width": width, "height": 1000})
        for editing in (False, True):
            if editing:
                organize.click()
            expect(grid.locator(".scene-card.companion .ally-score")).to_have_count(5)
            page.wait_for_timeout(100)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), (width, editing)
            assert grid.evaluate("""el => {
                const rects = [...el.querySelectorAll(':scope > [data-recursive-block]:not([hidden])')].map(card => card.getBoundingClientRect());
                const root = el.getBoundingClientRect();
                return rects.every((r, i) => r.left >= root.left - 1 && r.right <= root.right + 1 &&
                  rects.slice(i+1).every(s => r.right <= s.left+1 || s.right <= r.left+1 || r.bottom <= s.top+1 || s.bottom <= r.top+1));
            }"""), (width, editing)
            if editing:
                toolbar.get_by_role("button", name="Cancelar").click()
    page.set_viewport_size({"width": 1440, "height": 1000})
    if os.environ.get("MN_SHOTS"):
        page.screenshot(path=os.path.join(os.environ["MN_SHOTS"], "scene-layout-play.png"), full_page=True)
    organize.click()
    grid.get_by_role("button", name="Remover divisor Combate").click()
    expect(block(first_id)).to_have_count(0)
    assert order() == [id for id in expected if id != first_id]
    toolbar.get_by_role("button", name="Desfazer").click()
    assert order() == expected
    toolbar.get_by_role("button", name="Organizar automaticamente").click()
    expect(grid.get_by_label("Título do divisor").first).to_have_value("Netrunning")
    toolbar.get_by_role("button", name="Concluir").click()
    expect(organize).to_be_visible()
    assert len(writes) == 1

    # The player gets the same shared ordering, but never layout controls.
    # Recreate a saved section after the reset above for the player projection.
    snapshot["layout"] = layout_writes[0]["p_layout"]
    snapshot["layoutVersion"] += 1
    snapshot["seq"] += 1
    snapshot["modules"][0]["visible"] = False
    page.goto(base + "/tests/fixtures/scenes.html?live&player")
    expect(page.get_by_role("heading", name="Operação Vermelha")).to_be_visible()
    expect(organize).to_have_count(0)
    expect(grid).to_be_visible()
    expect(block("enemy-a")).to_have_count(0)
    assert "enemy-a" not in order()
    assert all(id in order() for id in [first_id, second_id, "enemy-c", "hack-a"])
    assert len(layout_writes) == 2  # save and automatic reset; player does not write
    section = grid.get_by_role("button", name="Combate", exact=False)
    section.click()
    expect(section).to_have_attribute("aria-expanded", "false")
    page.reload()
    expect(grid.get_by_role("button", name="Combate", exact=False)).to_have_attribute("aria-expanded", "false")
    assert not errors, errors

    # Real touch pointer capture on a narrow screen, not synthetic DOM events.
    phone = browser.new_context(viewport={"width": 390, "height": 900}, has_touch=True, reduced_motion="reduce")
    touch = phone.new_page()
    touch.route("**/*", rpc)
    touch.route_web_socket("**/realtime/v1/websocket**", lambda ws: None)
    touch.goto(base + "/tests/fixtures/scenes.html?live&layout")
    touch.get_by_role("button", name="Organizar cena").tap()
    first = touch.get_by_label("Mover Câmera", exact=True)
    first.scroll_into_view_if_needed()
    a = first.bounding_box()
    b = block("hack-b", touch).bounding_box()
    cdp = phone.new_cdp_session(touch)
    x, y = a["x"] + a["width"] / 2, a["y"] + a["height"] / 2
    tx, ty = b["x"] + b["width"] / 2, b["y"] + b["height"] - 2
    assert 0 < ty < 900, b
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
    for i in range(1, 9):
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x + (tx-x)*i/8, "y": y + (ty-y)*i/8}]})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    assert order(touch).index("hack-b") < order(touch).index("hack-a")
    assert len(writes) == 1
    phone.close()
    browser.close()
    print("PASS recursive scene layout: mouse, touch, keyboard, undo/redo, sections, reload, live edits, NET, dock, module changes, 6 widths and player isolation")
