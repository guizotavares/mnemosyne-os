"""Local recovery, revalidation, sign-out and navigation regressions."""
import os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.environ["MN_TEST_URL"].rstrip("/")
if urlparse(base).hostname not in {"localhost", "127.0.0.1"}:
    raise SystemExit("Use uma mesa descartável em localhost.")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None)
    p = browser.new_page(viewport={"width": 320, "height": 760})
    p.set_default_timeout(9000)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))

    def btn(name):
        return p.get_by_role("button", name=name, exact=True)

    def fits():
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")

    # No mail or password changes. Broken links must not leak into history.
    p.goto(base + "/#convite/fake")
    expect(p.get_by_role("alert")).to_contain_text("inválido")
    assert "#" not in p.url
    btn("Voltar à mesa").click()
    expect(btn("Entrar como Diretor")).to_be_visible()
    p.goto("about:blank")
    p.goto(base + "/#error_code=otp_expired")
    expect(p.get_by_role("alert")).to_contain_text("expirado")
    assert "#" not in p.url
    fits()
    p.get_by_role("link", name="Voltar ao login").click()
    btn("Esqueci minha senha").click()
    btn("Já tenho o link").click()
    p.get_by_label("Link de recuperação").fill("https://example.invalid/path")
    btn("Verificar link").click()
    expect(p.get_by_role("alert")).to_contain_text("inválido")
    fits()
    p.get_by_role("link", name="Voltar ao login").click()
    p.get_by_label("E-mail do Diretor").fill(os.environ["MN_TEST_EMAIL"])
    p.get_by_label("Senha", exact=True).fill(os.environ["MN_TEST_PASSWORD"])
    btn("Entrar como Diretor").click()
    btn("Cena").click()
    btn("Preparar cenas").click()
    btn("Nova cena").click()
    name = p.get_by_label("Nome da cena", exact=True)
    name.fill("Rascunho pendente")
    fits()

    # Supabase re-emits SIGNED_IN on tab focus. A temporary outage here
    # must not destroy the scene editor or force a reload.
    endpoint = "**/rest/v1/rpc/my_access"
    p.route(endpoint, lambda route: route.fulfill(status=503, json={"message": "offline"}))
    with p.expect_response(lambda r: r.url.endswith("/my_access") and r.status == 503):
        p.evaluate("window.dispatchEvent(new Event('visibilitychange'))")
    p.wait_for_timeout(300)
    expect(name).to_have_value("Rascunho pendente")
    p.unroute(endpoint)
    with p.expect_response(lambda r: r.url.endswith("/my_access") and r.status == 200):
        p.evaluate("window.dispatchEvent(new Event('online'))")
    btn("Equipe").click()
    btn("Cena").click()
    expect(name).to_have_value("Rascunho pendente")
    p.set_viewport_size({"width": 780, "height": 360})
    fits()

    p.once("dialog", lambda dlg: dlg.dismiss())
    btn("Sair").click()
    expect(name).to_have_value("Rascunho pendente")
    p.once("dialog", lambda dlg: dlg.accept())
    btn("Sair").click()
    expect(btn("Entrar como Diretor")).to_be_visible()
    assert not errors, errors[:3]
    browser.close()
    print("PASS session recovery, invalid invitation, revalidation, dirty exit, mobile and landscape")
