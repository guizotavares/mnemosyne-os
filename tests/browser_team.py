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
    director.get_by_label("E-mail do Diretor").fill(os.environ["MN_TEST_EMAIL"])
    director.get_by_label("Senha", exact=True).fill(os.environ["MN_TEST_PASSWORD"])
    director.get_by_role("button", name="Entrar como Diretor").click()
    director.get_by_role("button", name="+ Personagem").click()
    director.get_by_label("Nome / Codinome").fill(name)
    director.get_by_role("button", name="Criar personagem").click()
    director.get_by_role("button", name="Gerar convite").click()
    link = director.get_by_label("Convite individual").input_value()
    player = mobile.new_page()
    player.goto(link)
    expect(player.get_by_role("heading", name=name, exact=True)).to_be_visible()
    assert "#" not in player.url
    player.get_by_role("button", name="Entrar", exact=True).click()
    expect(player.get_by_label("Nome / Codinome")).to_have_value(name)
    def button(p,n):return p.get_by_role('button',name=n,exact=True)
    for p in [player,director]:
        p.set_default_timeout(6500)
    button(player,"Físico 3").click()
    expect(player.locator('.compact').first.locator("output")).to_have_text("3 / 3")
    expect(director.locator('.compact').first.locator("output")).to_have_text("3 / 3")
    button(director,'Ver equipe').click()
    card=director.locator('.teammate').filter(has_text=name)
    expect(card.get_by_text("Vinculado",exact=True)).to_be_visible()
    director.evaluate("window.scrollTo(0,0)")
    director.screenshot(path='/tmp/team4.png')
    button(card,'Recursos').click()
    button(card,'Adrenalina 5').click()
    expect(button(player,"Adrenalina 5")).to_have_attribute("aria-pressed","true")
    button(player,"Ver equipe").click()
    assert player.locator('.teamtools').count()==0
    player.set_viewport_size({'width':320,'height':760})
    player.evaluate("window.scrollTo(0,0)")
    player.screenshot(path='/tmp/team4phone.png')
    assert player.evaluate('document.body.scrollWidth<=innerWidth')
    button(card,'Gerenciar').click()
    card.get_by_text('Arquivar personagem',exact=True).click()
    button(card,'Confirmar arquivamento').click()
    expect(card).to_have_count(0)
    director.locator('.archives summary').click()
    button(director.locator('.archives>div').filter(has_text=name),'Restaurar').click()
    expect(card.get_by_text('Sem vínculo',exact=True)).to_be_visible()
    expect(card).to_contain_text('5/6')
    button(card,'Gerenciar').click()
    # An invitation must remain available when the roster refresh is offline.
    roster = "**/rest/v1/rpc/team_admin"
    director.route(roster, lambda route: route.abort())
    button(card,'Gerar convite').click()
    invite = card.get_by_label('Convite individual')
    expect(invite).to_be_visible()
    original = invite.input_value()
    expect(button(card,'Gerar convite')).to_be_enabled()
    director.unroute(roster)
    button(card,'Fechar').click()
    button(card,'Gerenciar').click()
    assert invite.input_value() == original
    # Failed reissue must not erase the existing link.
    action = "**/functions/v1/mesa"
    director.route(action, lambda route: route.abort())
    button(card,'Gerar convite').click()
    button(card,'Confirmar').click()
    expect(button(card, 'Gerar convite')).to_be_enabled()
    assert invite.input_value() == original
    director.unroute(action)
    card.get_by_text('Gerenciar acesso', exact=True).click()
    button(card,'Cancelar convite').click()
    expect(invite).to_have_count(0)
    expect(card.get_by_text("Convite cancelado.",exact=True)).to_be_visible()
    print('PASS attribute numbers, director controls, mobile layout, linked access, archive and restore')
