"""Smoke test against an installed, disposable local table. See INSTALL.md."""
import os
import uuid
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.environ["MN_TEST_URL"].rstrip("/")
if urlparse(base).hostname not in {"localhost", "127.0.0.1"}:
    raise SystemExit("Use uma mesa descartável em localhost.")
name = "Lince " + uuid.uuid4().hex[:6]

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None)
    desktop = browser.new_context(viewport={"width": 1280, "height": 820})
    mobile = browser.new_context(viewport={"width": 360, "height": 800}, is_mobile=True)
    director = desktop.new_page()
    director.goto(base)
    director.get_by_label("E-mail").fill(os.environ["MN_TEST_EMAIL"])
    director.get_by_label("Senha", exact=True).fill(os.environ["MN_TEST_PASSWORD"])
    director.get_by_role("button", name="Entrar").click()
    director.get_by_role("button", name="+ Personagem").click()
    director.get_by_label("Nome / Codinome").fill(name)
    director.get_by_role("button", name="Criar personagem").click()
    director.get_by_role("button", name="Gerar convite").click()
    link = director.get_by_label("Convite individual").input_value()
    player = mobile.new_page()
    player.goto(link)
    expect(player.get_by_role("heading", name=name, exact=True)).to_be_visible()
    assert "#" not in player.url
    player.get_by_role("button", name="Entrar neste aparelho", exact=True).click()
    expect(player.get_by_role("heading", name=name,exact=True)).to_be_visible()
    expect(director.get_by_text("Reconectando…", exact=True)).to_have_count(0, timeout=15000)
    player.get_by_role("button", name="Editar identidade").click()
    player.get_by_label("Nome / Codinome").fill(name + " Norte")
    player.get_by_role("button", name="Salvar nome").click()
    # The fallback snapshot interval is 15 s. This assertion exercises Realtime.
    expect(director.get_by_role("heading", name=name + " Norte", exact=True)).to_be_visible(timeout=5000)
    player.keyboard.press("Escape")
    director.get_by_role("button",name="Editar identidade").click()
    expect(director.get_by_label("Nome / Codinome")).to_have_value(name + " Norte")
    mobile.set_offline(True)
    expect(player.get_by_text("Offline", exact=True)).to_be_visible()
    director.reload()
    director.get_by_role("button", name=name + " Norte", exact=False).click()
    director.get_by_role("button",name="Editar identidade").click()
    director.get_by_label("Nome / Codinome").fill(name + " Sul")
    director.get_by_role("button", name="Salvar nome").click()
    expect(director.get_by_role("heading", name=name + " Sul",exact=True)).to_be_visible()
    director.keyboard.press("Escape")
    mobile.set_offline(False)
    expect(player.get_by_role("heading", name=name + " Sul", exact=True)).to_be_visible()
    player.reload()
    player.get_by_role("button",name="Editar identidade").click()
    expect(player.get_by_label("Nome / Codinome")).to_have_value(name + " Sul")
    assert player.evaluate("document.documentElement.scrollWidth <= innerWidth")
    another = browser.new_context().new_page()
    another.goto(link)
    expect(another.get_by_role("alert")).to_contain_text("Convite indisponível")
    director.get_by_text("Gerenciar acesso", exact=True).click()
    director.get_by_role("button", name="Revogar vínculo").click()
    director.get_by_role("button", name="Confirmar").click()
    expect(player.get_by_role("heading", name="Sem vínculo ativo")).to_be_visible(timeout=22000)
    browser.close()
    print("PASS · entrada, convite, edição, sincronização, offline, recarga, uso único e revogação")
