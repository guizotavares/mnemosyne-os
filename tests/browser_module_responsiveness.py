"""Real scene and sheet fixtures at varied card widths. RPCs are mocked; no live database."""
import os
import json
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.environ.get("MN_TEST_URL", "http://127.0.0.1:5173").rstrip("/")
assert urlparse(base).hostname in {"localhost", "127.0.0.1"}
portrait = (Path(__file__).parent / "fixtures/responsive-data.ts").read_text().split('export const portrait = "')[1].split('"')[0]
narrative = "Texto de exemplo sobre uma missão da equipe. " * 7
def state(maximum, value):
    return {"max": maximum, "value": value, "version": 1, "edit": False}
def module(kind, **config):
    return {"id": "fixture-" + kind, "kind": kind, "name": "Teste " + kind, "visible": True, "states": {}, **config}
modules = [
    module("companion", owner="fixture-owner", ref="companion:fixture"),
    module("npc", image=portrait, ability=narrative, description=narrative, states={"breath": state(3, 1)}),
    module("chase", owner="fixture-owner", objective=narrative, description=narrative, ability="Uma manobra", states={"progress": state(14, 4), "speed": state(6, 3)}),
    module("hack", defense="2 Crítico", description=narrative, states={"status": state(None, "Interferido")}),
    module("counter", description=narrative, states={"count": state(12, 3)}),
    module("objective", description=narrative),
    module("text", description=narrative),
    module("image", image=portrait, description=narrative),
    module("net", nodes=[], edges=[], states={"trace": state(6, 1)}),
]

def resize(locator, width):
    locator.evaluate("(el, width) => el.style.setProperty('width', width+'px','important')", width)
    locator.page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")

def profile_check(card, compact):
    result = card.locator(".ally-profile").evaluate("""profile => {
        const image = profile.querySelector('.seal').getBoundingClientRect();
        const box = profile.getBoundingClientRect();
        const lines = [...profile.querySelectorAll('.rich-text-view p')].flatMap(p => {
            const range = document.createRange(); range.selectNodeContents(p);
            return [...range.getClientRects()].filter(r => r.width > 0);
        });
        return {display: getComputedStyle(profile).display,
            beside: lines.some(r => r.y < image.bottom - 2 && r.x >= image.right - 1),
            below: lines.some(r => r.y >= image.bottom && Math.abs(r.x - box.x) < 2),
            overlaps: lines.some(r => r.x < image.right - 1 && r.y < image.bottom - 2 && r.bottom > image.y),
            fits: profile.scrollWidth <= profile.clientWidth + 1};
    }""")
    assert result["fits"] and not result["overlaps"], result
    assert result["display"] == ("flow-root" if compact else "grid"), result
    assert result["beside"], result
    assert result["below"] == compact, result
    assert not separated_labels(card), separated_labels(card)

def separated_labels(card):
    # Check actual text fragments, not container boxes (which span the float).
    return card.locator(".ally-profile").evaluate("""profile => {
        const photo = profile.querySelector(':scope > .seal');
        if (!photo || getComputedStyle(photo).float === 'none') return [];
        const edge = photo.getBoundingClientRect().right;
        function fragments(el) {
            const range = document.createRange();
            range.selectNodeContents(el);
            return Array.from(range.getClientRects()).filter(r => r.width > 0 && r.height > 0);
        }
        return [...profile.querySelectorAll(':scope > :is(.ally-relations,.scene-character-details) > div')].flatMap(field => {
            const label = field.querySelector('small');
            const body = field.querySelector('.rich-text-view');
            if (!label || !body) return [];
            const titleLines = fragments(label);
            const firstBody = [...body.querySelectorAll('p,li')].flatMap(fragments)[0];
            if (!titleLines.length || !firstBody) return [];
            const first = titleLines[0], last = titleLines.at(-1);
            return first.left >= edge - 1 && (last.left < edge - 1 || firstBody.left < edge - 1)
                ? [label.textContent] : [];
        });
    }""")

def sweep_boundaries(card, wrapper):
    # Repeatedly fold and unfold the same card, including both sides of the breakpoint.
    cleared = 0
    for width in (*range(208, 453, 4), 620, 268, 180, 400):
        resize(wrapper, width)
        assert not separated_labels(card), (width, separated_labels(card))
        cleared += card.locator("[data-portrait-clear]").count()
        assert card.locator(".ally-profile").evaluate("el => el.scrollWidth <= el.clientWidth + 1"), width
    return cleared

def check_portrait_updates(card, wrapper, editable=False):
    resize(wrapper, 400)
    profile = card.locator(".ally-profile")
    profile.page.evaluate("() => document.fonts.ready")
    # Count expensive text measurements only inside this profile.
    profile.evaluate("""profile => {
        const original = Range.prototype.getBoundingClientRect;
        window.portraitReads = 0;
        Range.prototype.getBoundingClientRect = function() {
            if (profile.contains(this.commonAncestorContainer)) window.portraitReads++;
            return original.call(this);
        };
        window.restorePortraitReads = () => { Range.prototype.getBoundingClientRect = original; };
    }""")
    if editable:
        # An actual React rerender that changes Fôlego, not the portrait or narrative.
        button = card.get_by_role("button", name="Fôlego perdido 4", exact=True)
        button.click()
        expect(button).to_have_attribute("aria-pressed", "true")
        profile.page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
        assert profile.page.evaluate("window.portraitReads") == 0, "unrelated render remeasured text"
        print("PASS no text measurements on unrelated React render", flush=True)
    # Change the portrait height without changing the container's width.
    initial_width = profile.evaluate("el => el.getBoundingClientRect().width")
    for height in (65, 95, 125, 155, 185, 215, 245, 275):
        reads = profile.page.evaluate("window.portraitReads")
        profile.evaluate("""(el, height) => new Promise(resolve => {
            requestAnimationFrame(() => {
                el.querySelector('.seal').style.height = height + 'px';
                requestAnimationFrame(resolve);
            });
        })""", height)
        assert profile.evaluate("el => el.getBoundingClientRect().width") == initial_width
        assert profile.page.evaluate("window.portraitReads") > reads, ("portrait height ignored", height)
        assert not separated_labels(card), (height, separated_labels(card))
    print("PASS portrait-only resizes (8 successive frames)", flush=True)
    profile.evaluate("el => el.querySelector('.seal').style.removeProperty('height')")
    profile.page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    # Simulate changed narrative content at the same width, including a new text node.
    reads = profile.page.evaluate("window.portraitReads")
    profile.evaluate("""el => new Promise(resolve => {
        requestAnimationFrame(() => {
            el.querySelector('.rich-text-view p').append('mais uma linha de texto '.repeat(5));
            requestAnimationFrame(resolve);
        });
    })""")
    assert profile.page.evaluate("window.portraitReads") > reads, "narrative mutation ignored"
    assert not separated_labels(card), separated_labels(card)
    print("PASS narrative mutation at fixed width", flush=True)
    profile.page.evaluate("window.restorePortraitReads()")

def columns(locator):
    return len(locator.evaluate("el => getComputedStyle(el).gridTemplateColumns.split(' ')"))
def check_track(track, count, wrapped):
    boxes = track.get_by_role("button")
    expect(boxes).to_have_count(count)
    rects = boxes.evaluate_all("els => els.map(el => ({width: el.getBoundingClientRect().width, y: el.getBoundingClientRect().y}))")
    assert min(r["width"] for r in rects) >= 23, rects
    assert (len({round(r["y"]) for r in rects}) > 1) == wrapped, rects

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=["--no-sandbox"])
    for viewport, player, widths in [(1440, False, (620, 400, 268)), (390, True, (268,))]:
        context = browser.new_context(viewport={"width": viewport, "height": 900}, has_touch=viewport < 500)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        def route_request(route):
            u = urlparse(route.request.url)
            if u.hostname not in {"localhost", "127.0.0.1"}:
                return route.abort()
            if u.path == "/rest/v1/rpc/scene_snapshot":
                projected = modules
                if "boundary" in page.url:
                    # NPCs have two narrative fields, including formatted text and lists.
                    formatted = "mn-rich:v1:" + json.dumps([
                        {"kind": "paragraph", "runs": [{"text": "sdasdasdasda" * 12, "marks": ["bold"]}]},
                        {"kind": "bullet", "runs": [{"text": "Uma lista com formatação", "marks": ["italic"]}]},
                    ])
                    projected = [dict(m, ability="asdasdasdasd" * 12, description=formatted)
                                 if m["kind"] == "npc" else m for m in modules]
                return route.fulfill(json={"seq": 1, "revision": 1, "source": "fixture", "name": "Teste responsivo", "modules": projected})
            if u.path == "/rest/v1/rpc/scene_library":
                return route.fulfill(json=[])
            if u.path.startswith("/rest/v1/"):
                return route.fulfill(json=[])
            return route.continue_()
        page.route("**/*", route_request)
        page.route_web_socket("**/realtime/v1/websocket**", lambda ws: None)
        page.goto(base + "/tests/fixtures/scenes.html?live&responsive" + ("&player" if player else ""))
        for width in widths:
            for item in modules:
                kind = item["kind"]
                card = page.locator(".projection .scene-card." + kind)
                expect(card).to_be_visible()
                # Quickhack queries use the enclosing list, not the viewport.
                resize(card.locator(".."), width)
                assert card.evaluate("el => el.scrollWidth <= el.clientWidth + 1"), (kind, width)
                assert card.locator(".module-name").evaluate("el => el.scrollWidth <= el.clientWidth + 1"), (kind, width)
                if kind in ("companion", "npc"):
                    profile_check(card, width < 440)
                    expect(card.locator(".ally-score")).to_have_count(5)
                if kind == "chase":
                    vehicle = card.locator(".vehicle-status")
                    expect(vehicle).to_be_visible()
                    assert columns(vehicle) == (2 if width == 620 else 1), (width, columns(vehicle))
                    check_track(card.locator('[data-state-field="progress"] .track'), 14, width != 620)
                if kind == "counter":
                    check_track(card.locator('[data-state-field="count"] .track'), 12, width == 268)
                if kind == "hack":
                    assert columns(card) == (1 if width == 268 else 2), (width, columns(card))
                if kind == "image":
                    expect(card.locator(".scene-image")).to_be_visible()
                if kind == "net":
                    expect(card.get_by_role("button", name="Abrir Netrunning")).to_be_visible()
                if os.environ.get("MN_SHOTS") and not player and kind in ("companion", "npc", "chase") and width in (268, 620):
                    card.screenshot(path=f'{os.environ["MN_SHOTS"]}/{kind}-{width}.png')
                print("PASS", "scene", viewport, width, kind, flush=True)
        if not player:
            # The same synthetic record is used in the sheet and live scene.
            page.goto(base + "/tests/fixtures/scenes.html?live&responsive&boundary")
            for kind in ("companion", "npc"):
                card = page.locator(".projection .scene-card." + kind)
                expect(card).to_be_visible()
                corrections = sweep_boundaries(card, card.locator(".."))
                assert corrections > 0, (kind, "fixture did not reproduce a split label")
                print("PASS boundary sweep", kind, "clearances", corrections, flush=True)
                if kind == "npc":
                    check_portrait_updates(card, card.locator(".."))
        assert not errors, errors
        context.close()
    # The screenshot came from the sheet itself; also exercise the actual sheet component.
    context = browser.new_context(viewport={"width": 1440, "height": 900})
    page = context.new_page()
    page.route("**/*", lambda route: route.continue_() if urlparse(route.request.url).hostname in {"localhost", "127.0.0.1"} else route.abort())
    page.goto(base + "/tests/fixtures/sheet.html?responsive")
    page.get_by_role("button", name="Aliados", exact=True).click()
    companion = page.locator(".record.companion").filter(has_text="Companheira de teste")
    expect(companion).to_be_visible()
    for width in (620, 400, 268):
        resize(companion, width)
        profile_check(companion, width < 440)
        if os.environ.get("MN_SHOTS") and width == 400:
            companion.screenshot(path=f'{os.environ["MN_SHOTS"]}/sheet-companion-400.png')
        print("PASS", "sheet companion", width, flush=True)
    page.get_by_role("button", name="Equipamentos", exact=True).click()
    vehicle = page.locator(".inventory-vehicle > .sheetbox")
    expect(vehicle).to_be_visible()
    for width in (620, 400, 268):
        resize(vehicle, width)
        assert columns(vehicle.locator(".vehicle-dashboard")) == (2 if width == 620 else 1)
        assert columns(vehicle.locator(".vehicle-status")) == (2 if width == 620 else 1)
        print("PASS", "sheet vehicle", width, flush=True)
    page.goto(base + "/tests/fixtures/sheet.html?responsive&boundary")
    page.get_by_role("button", name="Aliados", exact=True).click()
    for kind in ("companion", "contact"):
        card = page.locator(".record." + kind)
        expect(card).to_be_visible()
        corrections = sweep_boundaries(card, card)
        assert corrections > 0, (kind, "fixture did not reproduce a split label")
        print("PASS boundary sweep", "sheet", kind, "clearances", corrections, flush=True)
        if os.environ.get("MN_SHOTS"):
            resize(card, 416)
            card.screenshot(path=f'{os.environ["MN_SHOTS"]}/boundary-{kind}.png')
        if kind == "companion":
            check_portrait_updates(card, card, editable=True)
    context.close()
    browser.close()
