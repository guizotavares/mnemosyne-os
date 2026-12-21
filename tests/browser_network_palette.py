"""NET palette regression with intercepted scene RPCs — never touches a real table."""
import copy
import os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.getenv("MN_TEST_URL", "http://127.0.0.1:5173").rstrip("/")
assert urlparse(base).hostname in {"localhost", "127.0.0.1"}

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for width in (390, 1440):
        context = browser.new_context(viewport={"width": width, "height": 900},
                                      has_touch=width == 390, reduced_motion="reduce")
        page = context.new_page()
        page.set_default_timeout(8000)
        errors, saves = [], []
        page.on("pageerror", lambda e: errors.append(str(e)))

        def rpc(route):
            u = urlparse(route.request.url)
            if u.hostname not in {"localhost", "127.0.0.1"}:
                return route.abort()
            if u.path.endswith("/rpc/scene_library"):
                return route.fulfill(json=saves[-1:] if saves else [])
            if u.path.endswith("/rpc/save_scene"):
                data = route.request.post_data_json
                saved = {"id": data["p_id"], "version": data["p_version"] + 1,
                         "name": data["p_name"], "modules": data["p_modules"], "notes": data["p_notes"]}
                saves.append(saved)
                return route.fulfill(json=saved)
            if u.path.endswith("/rpc/scene_snapshot"):
                modules = copy.deepcopy(saves[-1]["modules"]) if saves else []
                for m in modules:
                    m["states"] = {"trace": {"value": 4, "max": 8, "edit": False, "version": 1}}
                    for i, n in enumerate(m["nodes"]):
                        n["access"] = "entry" if i == 0 else "locked"
                        if i > 0:
                            n["marks"] = {"health": 2, "alert": 1}
                return route.fulfill(json={"seq": 1, "revision": 1, "source": "fixture",
                                           "name": "Rede teste", "modules": modules})
            return route.continue_()

        page.route("**/*", rpc)
        page.route_web_socket("**/realtime/v1/websocket**", lambda ws: None)
        page.goto(base + "/tests/fixtures/scenes.html")
        def button(name, root=page):
            return root.get_by_role("button", name=name, exact=True)
        button("Nova cena").click()
        page.get_by_label("Nome da cena", exact=True).fill("Rede teste")
        button("+ Netrunning").click()
        button("Editar rede em tela cheia").click()
        net = page.locator(".net-map")
        palette = page.get_by_role("dialog", name="Paleta Mnemosyne")
        def inspect():
            if width == 390 and not net.get_by_role("button", name="Cor do nó").is_visible():
                net.locator(".net-mobile-inspector button").click()
        def choose(label, name):
            button(label, net).click()
            expect(palette).to_be_visible()
            box = palette.bounding_box()
            assert box["x"] >= 0 and box["x"] + box["width"] <= width + 1
            button(name, palette).click()
            expect(palette).not_to_be_visible()
        inspect()
        choose("Cor do nó", "Menta")
        expect(net.locator(".station")).to_have_attribute("style", "--node: #43f0bc;")
        choose("Cor do nó", "Restaurar padrão")
        expect(net.locator(".station")).to_have_attribute("style", "--node: #64dcc2;")
        choose("Cor do nó", "Azul elétrico")
        button("Cor do nó", net).click()
        page.keyboard.press("Escape")
        expect(palette).not_to_be_visible()
        expect(net).to_be_visible()
        if width == 390:
            net.locator(".net-sheet-close").click()
        button("+ Nó", net).click()
        page.get_by_label("Título do nó", exact=True).fill("Servidor")
        choose("Cor do nó", "Escarlate")
        if width == 390:
            net.locator(".net-sheet-close").click()
        button("Conectar", net).click()
        button("Lista de nós (2)", net).click()
        net.locator(".net-list button").filter(has_text="Entrada").click()
        if width == 390 and not button("Cor da linha", net).is_visible():
            net.locator(".net-mobile-inspector button").click()
        choose("Cor da linha", "Ouro")
        choose("Cor da linha", "Restaurar padrão")
        choose("Cor da linha", "Ouro")
        if width == 390:
            net.locator(".net-sheet-close").click()
        button("Ativar modo leitura", net).click()
        expect(net.get_by_role("button", name="Cor da linha")).to_have_count(0)
        button("Desbloquear edição", net).click()
        button("Voltar à cena", net).click()
        button("Salvar rascunho").click()
        expect(page.get_by_text("Rascunho salvo.").first).to_be_visible()
        graph = saves[-1]["modules"][0]
        assert [n["color"] for n in graph["nodes"]] == ["#579bff", "#ff5268"]
        assert graph["edges"][0]["color"] == "#ffc247"
        page.goto(base + "/tests/fixtures/scenes.html?live&player")
        button("Abrir Netrunning").click()
        net = page.locator(".net-map")
        expect(net.locator(".station")).to_have_count(2)
        expect(net.locator(".station").filter(has_text="Entrada")).to_have_attribute("style", "--node: #579bff;")
        expect(net.locator(".station").filter(has_text="Servidor")).to_have_attribute("style", "--node: #a0a1ac;")
        expect(net.locator(".station").filter(has_text="Servidor")).to_contain_text("Bloqueado")
        expect(net.locator(".react-flow__edge-path")).to_have_css("stroke", "rgb(255, 194, 71)")
        expect(net.get_by_role("button", name="Cor do nó")).to_have_count(0)
        expect(net.get_by_role("button", name="Cor da linha")).to_have_count(0)
        trace = page.locator(".net-workspace-trace")
        expect(trace.locator("small")).to_have_text("Detectado")
        assert trace.locator("small").bounding_box()["width"] > 20
        expect(net.locator(".net-route")).to_have_count(1)
        signal = net.locator(".net-route .net-signal")
        expect(signal).to_have_css("animation-name", "none")
        expect(signal).to_have_css("pointer-events", "none")
        page.emulate_media(reduced_motion="no-preference")
        expect(signal).to_have_css("animation-name", "net-signal")
        page.emulate_media(reduced_motion="reduce")
        frame = net.locator(".flow-frame")
        if width == 390:
            expect(net.locator(".net-mobile-inspector button")).to_be_visible()
        sizes = "els => els.map(el => [el.offsetWidth, el.offsetHeight])"
        stations = net.locator(".station")
        original = stations.evaluate_all(sizes)
        for action, target in [("Reduzir mapa", "true"), ("Aproximar mapa", "false")]:
            for _ in range(8):
                if frame.get_attribute("data-overview") == target:
                    break
                button(action, net).click()
            expect(frame).to_have_attribute("data-overview", target)
            assert original == stations.evaluate_all(sizes)
        button("Lista de nós (2)", net).click()
        expect(net.locator(".net-list .net-locked svg")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert not errors, errors
        context.close()
    browser.close()
print("NET palette: draft save, node/edge defaults, Escape, player projection and mobile/desktop passed.")
