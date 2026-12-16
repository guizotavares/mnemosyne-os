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
    third=browser.new_page(viewport={"width":390,"height":800})
    director.get_by_role("button",name="Equipe").click()
    director.get_by_role("button",name="+ Personagem").click()
    director.get_by_label("Nome / Codinome").fill("Eco "+name)
    director.get_by_role("button",name="Criar personagem").click()
    director.get_by_role("button",name="Gerar convite").click()
    third.goto(director.get_by_label("Convite individual").input_value())
    third.get_by_role("button",name="Entrar neste aparelho",exact=True).click()
    clients=[director,player,third]
    for p in clients:
        p.get_by_label('Abrir rolador').click()
        expect(p.locator('.feed')).to_be_hidden()
    def button(p,s):return p.get_by_role("button",name=s,exact=True)
    def compare():
        for p in clients: button(p,'Abrir histórico').click()
        first=director.locator('.entry').first
        expect(first).to_be_visible()
        for p in clients:
            expect(p.locator('.entry').first).to_have_attribute('data-seq',first.get_attribute('data-seq'))
            assert p.locator('.entry b').first.inner_text()==first.locator('b').inner_text()
            assert p.locator('.roller').evaluate('d=>d.scrollWidth<=d.clientWidth')
        for p in clients: button(p,"Fechar histórico").click()
    previous=director.locator(".entry").first.get_attribute("data-seq") if director.locator(".entry").count() else "0"
    expect(director.locator(".throw")).to_be_enabled()
    button(director,"Mnemosyne").click()
    director.locator('.throw').evaluate('b=>{b.click();b.click()}')
    expect(director.locator(".entry").first).not_to_have_attribute("data-seq", previous)
    expect(director.locator('.outcome')).to_be_visible()
    compare()
    director.screenshot(path='/tmp/table-dice.png')
    player.screenshot(path='/tmp/phone-dice.png')
    for p,mode in [(player,'Moeda'),(third,'D6')]:
        button(p,mode).click()
        p.locator('.throw').click()
        expect(p.locator('.outcome')).to_be_visible()
        expect(director.locator('.entry small').first).to_contain_text(mode)
        compare()
    observer=desktop.new_page()
    observer.goto(base)
    button(observer,"+ Personagem").click()
    target=observer.get_by_label("Nome / Codinome")
    target.fill("Rascunho local")
    button(director,'Roleta').click()
    button(director,'Chamar roleta').click()
    for p in clients: expect(p.locator('.roller .callbox')).to_be_visible()
    expect(button(third,"Girar")).to_have_count(0)
    button(director,'Girar').click()
    for p in clients:expect(p.locator('.theater')).to_be_visible()
    director.screenshot(path="/tmp/spin4.png")
    for p in clients:
        assert p.locator(".theater text").evaluate_all("els=>els.every((e,i)=>els.every((x,j)=>i===j||Math.hypot(e.getBoundingClientRect().x-x.getBoundingClientRect().x,e.getBoundingClientRect().y-x.getBoundingClientRect().y)>25))")
    button(player,'Ver resultado').click()
    button(player,'Fechar').click()
    button(player,'Roleta').click()
    button(player,'Chamar roleta').click()
    expect(player.locator('.roller [role=alert]')).to_contain_text('Aguarde')
    for p in [third,director]:
        expect(button(p,'Fechar')).to_be_visible(timeout=7000)
        button(p,'Fechar').click()
    expect(observer.locator(".theater.floating")).to_be_visible()
    expect(target).to_be_focused()
    expect(target).to_have_value("Rascunho local")
    button(observer,"Cena").click(timeout=1500)
    observer.close()
    compare()
    third.reload()
    third.get_by_label('Abrir rolador').click()
    compare()
    button(director,"Roleta").click()
    for _ in range(5): director.get_by_label("Aumentar",exact=True).click()
    button(director,"Chamar roleta").click()
    button(director,"Girar").click()
    for p in clients:
        expect(p.locator(".theater")).to_contain_text("Falha automática",timeout=8200)
        button(p,"Fechar").click()
    compare()
    print('PASS three clients, mobile, realtime, spin, collision, history')
