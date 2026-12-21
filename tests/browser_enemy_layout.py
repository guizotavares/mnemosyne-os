"""Responsive enemy projection against the real scene fixture; never calls Supabase."""
import os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.environ.get("MN_TEST_URL", "http://127.0.0.1:5173").rstrip("/")
assert urlparse(base).hostname in {"localhost", "127.0.0.1"}

# The portrait only needs to exercise the real image slot and its aspect ratio.
portrait = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAcFBQYFBQcGBgYIBwcICxIMCwsLCxYQERAaFxsbGhcZGRwhJC4nICIsIxkZJTIpLDAxMDgwICQ5PTgyPC4zMDL/2wBDAQcHBwsJCxUNCzkxIzEzMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAT/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCYAHL/2Q=="

def dimensions(card):
    return card.evaluate("""card => {
        const rect = selector => {
            const el = card.querySelector(selector);
            if (!el) return null;
            const {x, y, width, height, right, bottom} = el.getBoundingClientRect();
            return {x, y, width, height, right, bottom};
        };
        const track = [...card.querySelectorAll('[data-state-field="breath"] .track button')];
        const profile = card.querySelector('.scene-character-profile');
        const box = profile.getBoundingClientRect();
        return {
            profile: rect('.scene-character-profile'),
            portrait: rect('.seal'), combat: rect('.enemy-combat'),
            defense: rect('.fact-defense'), attack: rect('.fact-attack'),
            breath: rect('[data-state-field="breath"]'), description: rect('.fact-description'),
            details: getComputedStyle(card.querySelector('.scene-character-details')).display,
            segments: track.map(el => ({width: el.getBoundingClientRect().width, y: el.getBoundingClientRect().y})),
            overflow: profile.scrollWidth > box.width + 1,
        };
    }""")

def near(a, b):
    return abs(a - b) <= 1.5

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=["--no-sandbox"])
    for viewport, player, has_portrait, capacity, specials, widths in [
        (1440, False, True, 7, [1, 3, 5, 7], (620, 440, 268, 210, 175)),
        (390, True, True, 7, [1, 3, 5, 7], (268,)),
        (1440, False, False, 36, [], (268, 210)),
        (1440, False, False, 12, [], (268, 210)),
    ]:
        context = browser.new_context(viewport={"width": viewport, "height": 900}, has_touch=viewport < 500)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        enemy = {"id": "fixture-enemy", "kind": "enemy", "name": "Rivet",
                 "visible": True, "defense": "Crítico", "attack": "2 Crítico",
                 "description": "RIVET: Um lutador fracassado.",
                 "abilities": [{"name": "Sobrecarga", "effect": "Ativa uma capacidade.", "cost": 3}],
                 "specialBreath": specials, "states": {"breath": {"max": capacity, "value": 4, "version": 1, "edit": False}}}
        if has_portrait:
            enemy["image"] = portrait

        def route_request(route):
            u = urlparse(route.request.url)
            if u.hostname not in {"localhost", "127.0.0.1"}:
                return route.abort()
            if u.path == "/rest/v1/rpc/scene_snapshot":
                return route.fulfill(json={"seq": 1, "revision": 1, "source": "fixture", "name": "Teste", "modules": [enemy]})
            if u.path == "/rest/v1/rpc/scene_library":
                return route.fulfill(json=[])
            return route.continue_()

        page.route("**/*", route_request)
        page.route_web_socket("**/realtime/v1/websocket**", lambda ws: None)
        page.goto(base + "/tests/fixtures/scenes.html?live" + ("&player" if player else ""))
        card = page.locator(".projection .scene-card.enemy")
        expect(card).to_be_visible()
        if has_portrait:
            expect(card.locator(".seal img")).to_be_visible()
            assert card.locator(".seal img").evaluate("img => img.complete && img.naturalWidth > 0")
        track = card.get_by_role("group", name="Fôlego perdido")
        expect(track.get_by_role("button")).to_have_count(capacity)
        expect(track.locator(".special-breath")).to_have_count(len(specials))
        expect(track.locator(".lit")).to_have_count(4)
        expect(card.get_by_role("img", name="Custo: 3 de Adrenalina")).to_be_visible()

        # Empty segments must remain visible without relying on a border.
        assert track.evaluate("""el => {
            const panel = getComputedStyle(el.closest('.meter')).backgroundColor;
            const filled = getComputedStyle(el.querySelector('.lit:not(.special-breath)')).backgroundColor;
            return [...el.querySelectorAll('button:not(.lit)')].every(button => {
                const style = getComputedStyle(button);
                return style.borderWidth === '0px' && style.backgroundColor !== panel
                    && style.backgroundColor !== filled && style.backgroundColor !== 'rgba(0, 0, 0, 0)';
            });
        }""")

        for width in widths:
            # Resize the card itself without changing the desktop viewport, as in a recursive grid.
            card.evaluate("(el, width) => el.style.width = width + 'px'", width)
            page.wait_for_timeout(100)
            v = dimensions(card)
            assert not v["overflow"], (width, v)
            assert card.locator(".module-name").evaluate("""el => {
                const title = el.querySelector("h3").getBoundingClientRect();
                return [...el.querySelectorAll(":scope > button, :scope > details")].every(action => {
                    const rect = action.getBoundingClientRect();
                    return title.right <= rect.left || title.bottom <= rect.top;
                });
            }"""), width
            for field in ("defense", "attack"):
                expect(card.locator(f".fact-{field} small svg[aria-hidden=true]")).to_be_visible()
            if width == 620:
                assert v["details"] == "grid"
                assert near(v["defense"]["y"], v["attack"]["y"])
                assert v["breath"]["x"] > v["portrait"]["right"]
            elif has_portrait:
                assert v["details"] == "contents", (width, v)
                assert v["attack"]["y"] >= v["defense"]["bottom"] - 1
                assert near(v["breath"]["width"], v["profile"]["width"])
                assert near(v["description"]["width"], v["profile"]["width"])
                assert v["breath"]["y"] >= max(v["combat"]["bottom"], v["portrait"]["bottom"]) - 1
                if width >= 268:
                    assert v["combat"]["x"] >= v["portrait"]["right"]
                    assert len({round(s["y"]) for s in v["segments"]}) == 1
                if width == 175:
                    assert v["combat"]["y"] >= v["portrait"]["bottom"] - 1
            else:
                assert v["details"] == "grid"
                assert near(v["breath"]["width"], v["profile"]["width"])
                assert len({round(s["y"]) for s in v["segments"]}) > 1
            if width != 620:
                assert min(s["width"] for s in v["segments"]) >= 23, (width, v)
            if os.environ.get("MN_SHOTS") and width in (268, 620) and has_portrait and not player:
                card.screenshot(path=f'{os.environ["MN_SHOTS"]}/enemy-{width}.png')
            print("PASS", viewport, "player" if player else "director", width, capacity, flush=True)
        assert not errors, errors
        context.close()
    browser.close()
