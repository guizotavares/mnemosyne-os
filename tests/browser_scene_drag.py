"""Shared drag interaction with mocked RPCs; never writes to a real table."""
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
    page.on("pageerror", lambda e: errors.append(str(e)))

    def rpc(route):
        u = urlparse(route.request.url)
        if u.hostname not in {"localhost", "127.0.0.1"}:
            return route.abort()
        if u.path.endswith("/rpc/scene_snapshot"):
            return route.fulfill(json=copy.deepcopy(snapshot))
        if u.path.endswith("/rpc/set_scene_layout"):
            data = route.request.post_data_json
            if data["p_revision"] != snapshot["revision"] or data["p_version"] != snapshot["layoutVersion"]:
                return route.fulfill(status=409, json={"message": "Layout conflict"})
            snapshot["layout"] = data["p_layout"]
            snapshot["layoutVersion"] += 1
            snapshot["seq"] += 1
            layout_writes.append(data)
            return route.fulfill(json=snapshot["layoutVersion"])
        if u.path.endswith("/rpc/scene_library"):
            return route.fulfill(json=[])
        if "/rpc/" in u.path:
            writes.append(u.path)
            return route.fulfill(status=400, json={"message": "Unexpected test RPC"})
        return route.continue_()

    page.route("**/*", rpc)
    page.route_web_socket("**/realtime/v1/websocket**", lambda ws: None)
    snapshot["modules"] = [m for m in snapshot["modules"] if m["id"] in {"enemy-a", "net-a", "hack-a", "counter-a"}]
    def leaf(id): return {"kind":"leaf","id":id}
    snapshot["layout"] = {"tree":{"kind":"horizontal","children":[leaf("enemy-a"),{"kind":"vertical","children":[leaf("net-a"),leaf("hack-a"),leaf("counter-a")]}]},"dividers":{},"dividerColors":{}}
    snapshot["layoutVersion"] = 1
    page.goto(base + "/tests/fixtures/scenes.html?live&layout")

    grid = page.locator(".scene-grid-custom")
    dock = page.get_by_role("group", name="Módulos guardados")
    def block(id): return grid.locator(f'[data-recursive-block="{id}"]')
    def order(): return grid.locator("[data-recursive-block]").evaluate_all("(els) => els.map(e=>e.dataset.recursiveBlock)")
    def drag(handle, dest, edge=None, cancel=False):
        handle.scroll_into_view_if_needed()
        a, b = handle.bounding_box(), dest.bounding_box()
        x, y = a["x"]+a["width"]/2, a["y"]+a["height"]/2
        tx, ty = b["x"]+b["width"]/2, b["y"]+b["height"]/2
        if edge == "above": ty = b["y"]+2
        if edge == "below": ty = b["y"]+b["height"]-2
        if edge == "left": tx = b["x"]+2
        if edge == "right": tx = b["x"]+b["width"]-2
        before = order()
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(tx,ty,steps=12)
        expect(page.locator(".scene-layout-preview")).to_have_count(1)
        expect(page.locator(".scene-layout-marker")).to_have_count(1)
        assert order() == before
        if edge:
            marker = page.locator(".scene-layout-marker").bounding_box()
            if edge in ("above","below"):
                assert abs(marker["width"] - b["width"]) < 2, (marker,b)
        if cancel: page.keyboard.press("Escape")
        page.mouse.up()
        expect(page.locator(".scene-layout-preview")).to_have_count(0)
        expect(page.locator(".scene-layout-marker")).to_have_count(0)

    expect(dock).to_be_visible()
    expect(block("counter-a")).to_be_visible()
    initial = order()
    # Scene -> dock while in the regular view, no shared write.
    drag(block("counter-a").get_by_role("button",name="Guardar Alarme"),dock,cancel=True)
    assert order() == initial and not layout_writes
    drag(block("counter-a").get_by_role("button",name="Guardar Alarme"),dock)
    expect(block("counter-a")).to_have_count(0)
    entry = dock.get_by_role("button",name="Restaurar Alarme")
    expect(entry).to_be_visible()
    assert not layout_writes
    # Same marker, exact nested slot, persisted via shared RPC.
    drag(entry,block("hack-a"),"above")
    expect(entry).to_have_count(0)
    expect(block("counter-a")).to_be_visible()
    assert order() == ["enemy-a","net-a","counter-a","hack-a"], order()
    assert len(layout_writes)==1
    assert snapshot["layout"]["tree"]["children"][1]["children"] == [leaf("net-a"),leaf("counter-a"),leaf("hack-a")]

    # In arrangement mode, dock insertion is part of the existing undoable draft.
    page.get_by_role("button",name="Organizar cena").click()
    drag(block("counter-a").get_by_role("button",name="Mover Alarme"),dock)
    expect(entry).to_be_visible()
    drag(entry,block("net-a"),"above")
    assert order() == ["enemy-a","counter-a","net-a","hack-a"]
    toolbar = page.get_by_role("group", name="Organização da cena")
    toolbar.get_by_role("button",name="Desfazer").click()
    assert order() == ["enemy-a","net-a","counter-a","hack-a"]
    toolbar.get_by_role("button",name="Refazer").click()
    assert order() == ["enemy-a","counter-a","net-a","hack-a"]
    toolbar.get_by_role("button",name="Cancelar").click()
    assert order() == ["enemy-a","net-a","counter-a","hack-a"]
    assert len(layout_writes)==1
    # Click fallback remains available; no accidental native drag.
    block("counter-a").get_by_role("button",name="Guardar Alarme").click()
    expect(entry).to_be_visible()
    entry.click()
    expect(block("counter-a")).to_be_visible()
    assert len(layout_writes)==1
    # Directors' dock is local; players see shared placement but no drag handles.
    page.goto(base + "/tests/fixtures/scenes.html?live&player")
    expect(block("counter-a")).to_be_visible()
    assert order() == ["enemy-a","net-a","counter-a","hack-a"]
    expect(page.locator("[data-scene-drag-handle]")).to_have_count(0)
    expect(dock).to_have_count(0)
    assert not writes,writes
    assert not errors,errors
    browser.close()
    print("PASS scene/dock drag: cancellation, exact nested insertion, persistence, draft undo/redo, click fallback and player isolation")
