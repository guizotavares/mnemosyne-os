"""Multiplayer test in a disposable installation. Never use a hosted campaign."""
import os,uuid
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=os.environ["MN_TEST_URL"]
assert urlparse(base).hostname in {"localhost","127.0.0.1"}
def btn(page,label):
    return page.get_by_role("button",name=label,exact=True).first
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
    d=b.new_page()
    d.goto(base)
    d.get_by_label("E-mail").fill(os.environ["MN_TEST_EMAIL"])
    d.get_by_label("Senha",exact=True).fill(os.environ["MN_TEST_PASSWORD"])
    btn(d,"Entrar").click()
    party=[]
    suffix=uuid.uuid4().hex[:6]
    for i,alias in enumerate(["Ace","Evelyn","Kenneth","Björn","Amélie"]):
        name=alias+" "+suffix
        btn(d,"+ Personagem").click()
        d.get_by_label("Nome / Codinome").fill(name)
        btn(d,"Criar personagem").click()
        btn(d,"Gerar convite").click()
        link=d.get_by_label("Convite individual").input_value()
        p=b.new_page(viewport={"width":390 if i%2==0 else 1280,"height":850})
        p.goto(link)
        btn(p,"Entrar neste aparelho").click()
        expect(btn(p,"Físico 3")).to_be_visible()
        party.append((name,p))
        btn(d,"Equipe").click()
    party[-1][1].context.set_offline(True)
    btn(party[0][1],"Netrunning").click()
    d.locator(".session-open").click()
    btn(d,"+ Teste coletivo").click()
    d.get_by_label("Nome do teste").fill("Escapar do incinerador")
    form=d.locator(".session-panel form")
    form.locator("summary").first.click()
    for _ in range(2):
        if form.locator("input:checked").count():btn(form,"Todos / Nenhum").click()
    for name,p in party:form.get_by_text(name,exact=True).click()
    btn(d,"Solicitar teste").click()
    expect(d.locator(".session-panel")).to_contain_text("0 de 5",timeout=12000)
    for name,p in party[:-1]:
        expect(p.locator(".session-open")).to_contain_text("Teste",timeout=12000)
        assert not p.locator("dialog[open]").count()
    btn(party[1][1],"Adrenalina 3").click()
    party[-1][1].context.set_offline(False)
    party[-1][1].reload()
    for name,p in party:
        p.locator(".session-open").click()
        btn(p,"Abrir teste").click()
    for name,p in party:btn(p,"Rolar").click()
    for name,p in party:
        expect(p.locator(".skill-choice")).to_have_count(0)
        p.keyboard.press("Escape")
        expect(btn(p,"Concluir")).to_be_enabled()
    for name,p in party[:3]:btn(p,"Concluir").click()
    expect(d.locator(".session-panel")).to_contain_text("3 de 5",timeout=12000)
    if os.environ.get("MN_SHOTS"):d.locator(".session-panel").screenshot(path=os.environ["MN_SHOTS"]+"/Painel-5.png")
    d.once("dialog",lambda x:x.accept())
    btn(d,"Encerrar teste").click()
    expect(d.locator(".session-panel")).not_to_contain_text("3 de 5")
    print("PASS director + 5 players, delayed reconnect, sheet change, Netrunning navigation, early closure")
    b.close()
