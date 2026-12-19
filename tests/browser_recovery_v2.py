"""Only localhost. Simulate tab crashes, malformed storage and a lost confirmed response."""
import os,uuid
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=os.environ['MN_TEST_URL']
assert urlparse(base).hostname in {"localhost","127.0.0.1"}
def button(p,n):
    return p.get_by_role("button", name=n,exact=True).first
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
    c=browser.new_context()
    a=c.new_page()
    a.goto(base)
    a.get_by_label('E-mail').fill(os.environ['MN_TEST_EMAIL'])
    a.get_by_label('Senha',exact=True).fill(os.environ['MN_TEST_PASSWORD'])
    button(a,'Entrar').click()
    button(a,'+ Personagem').click()
    name = "Teste local "+uuid.uuid4().hex[:5]
    a.get_by_label("Nome / Codinome").fill(name)
    button(a,"Criar personagem").click()
    expect(button(a,"Físico 3")).to_be_visible()
    # Advertise a newer frontend while the current tab has an unsaved edit.
    def updated(route):
        if route.request.resource_type == "fetch":
            route.fulfill(content_type="text/html",body='<meta name="version" content="99.0.0">')
        else:
            route.continue_()
    a.route(base.rstrip("/")+"/",updated)
    a.evaluate("window.dispatchEvent(new Event('focus'))")
    expect(a.locator(".work-toggle")).to_contain_text("Atualizar")
    c.set_offline(True)
    button(a,"Adrenalina 4").click()
    button(a,"Comandos e preferências").click()
    expect(a.get_by_role("button",name="Atualização disponível",exact=False)).to_be_disabled()
    a.keyboard.press("Escape")
    a.evaluate("""()=>{
        const k=Object.keys(localStorage).find(k=>k.startsWith('mn.sheet.v2.'))
        const p=JSON.parse(localStorage[k])
        localStorage[k+'2']=JSON.stringify({...p,tab:crypto.randomUUID(),value:5})
        localStorage[k+'3']='{'
    }""")
    a.close()
    c.set_offline(False)
    a=c.new_page()
    a.goto(base)
    expect(button(a,"Recuperar arquivo")).to_be_visible()
    expect(a.get_by_role('button',name="Escolher esta e descartar as demais")).to_have_count(2)
    b=c.new_page()
    b.goto(base)
    expect(button(b,"Usar valor da mesa")).to_be_visible()
    button(a,"Usar valor da mesa").click()
    expect(button(b,"Usar valor da mesa")).to_have_count(0)
    b.once('dialog',lambda d:d.accept())
    button(b,'Descartar').click()
    a.reload()
    expect(button(a,"+ Personagem")).to_be_visible()
    assert not a.evaluate("Object.keys(localStorage).some(k=>k.startsWith('mn.sheet.'))")
    # Pause a tab while a different session view saves a newer value.
    for tab in [a,b]:
        if not button(tab,"Adrenalina 4").is_visible():
            button(tab,"Abrir ficha de "+name).click()
    expect(button(a,"Adrenalina 4")).to_be_visible()
    expect(button(b,"Adrenalina 4")).to_be_visible()
    a.bring_to_front()
    cdp = c.new_cdp_session(b)
    cdp.send("Page.setWebLifecycleState", {"state":"frozen"})
    with a.expect_response("**/rpc/save_sheet") as resp:
        button(a,"Adrenalina 4").click()
    assert resp.value.ok
    cdp.send("Page.setWebLifecycleState", {"state":"active"})
    b.bring_to_front()
    expect(button(b,"Adrenalina 4")).to_have_attribute("aria-pressed","true",timeout=10000)
    cdp.detach()
    attempts=[]
    def lost(r):
        attempts.append(r.request.post_data_json["request"])
        result=r.fetch()
        assert result.ok
        r.abort()
    a.route("**/functions/v1/mesa",lost)
    button(a,"Abrir rolador").click()
    button(a,"Rolar").click()
    expect(button(a,"Verificar jogada")).to_be_visible()
    a.close()
    b.reload()
    b.on("request",lambda r:attempts.append("repeat") if r.url.endswith("functions/v1/mesa") else None)
    button(b,"Abrir rolador").click()
    button(b,"Verificar jogada").click()
    expect(b.locator(".throw")).to_be_enabled()
    assert len(attempts)==1, "Receipt should avoid a second command"
    assert not b.evaluate("Object.keys(localStorage).some(k=>k.startsWith('mn.roll.'))")
    b.keyboard.press("Escape")
    b.evaluate("navigator.serviceWorker.ready")
    c.set_offline(True)
    b.reload()
    expect(b.get_by_text('Rolagem local',exact=True)).to_be_visible()
    button(b,"Rolar").click()
    expect(b.locator("output")).not_to_be_empty()
    print("PASS quarantine, two tabs, discard, reopened receipt, no duplicate, PWA emergency")
    browser.close()
