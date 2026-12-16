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
    # GoTrue local com confirmação automática e uma caixa fictícia por teste.
    def click(page, label):
        page.get_by_role('button', name=label, exact=True).click()

    def login(page, email, password):
        page.goto(base)
        page.get_by_label('E-mail', exact=True).fill(email)
        page.get_by_label('Senha', exact=True).fill(password)
        click(page, 'Entrar')
        expect(page.locator('.identity h2')).to_have_text(name)

    email = uuid.uuid4().hex + '@example.invalid'
    password = uuid.uuid4().hex
    player = mobile.new_page()
    player.set_default_timeout(10000)
    player.goto(link)
    click(player, 'Criar conta')
    player.get_by_label('E-mail').fill(email)
    player.get_by_label('Senha', exact=True).fill(password)
    click(player, 'Cadastrar e-mail')
    click(player, 'Vincular personagem')
    expect(player.locator('.identity h2')).to_have_text(name)

    other = browser.new_context().new_page()
    login(other, email, password)
    for width in (1440, 1024, 390, 320):
        other.set_viewport_size({'width': width, 'height': 850})
        for tab in ('Operativo', 'Equipamentos', 'Cyberware'):
            click(other, tab)
            assert other.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, tab)
    click(other, 'Operativo')
    mobile.set_offline(True)
    click(player, 'Adrenalina 4')
    expect(player.locator('.sheetstate')).to_contain_text('Pendente')
    assert player.evaluate("Object.keys(localStorage).some(k=>k.startsWith('mn.sheet.'))")
    # Fecha a página sem reabrir a conexão. A nova instância deve consumir a fila.
    player.close()
    mobile.set_offline(False)
    player = mobile.new_page()
    player.goto(base)
    expect(other.locator('.adrenaline output')).to_contain_text('4/')
    expect(player.locator('.sheetstate')).to_be_empty()
    assert not player.evaluate("Object.keys(localStorage).some(k=>k.startsWith('mn.sheet.'))")
    with other.expect_download() as downloaded:
        click(other, 'Exportar ficha')
    director.once('dialog', lambda dlg: dlg.accept())
    click(director,'Equipe')
    director.locator('input[type=file]').set_input_files(downloaded.value.path())
    expect(director.locator('.identity h2')).to_have_text(name+' · Recuperada')
    expect(director.locator('.adrenaline output')).to_contain_text('4/')
    click(other,'Sair')
    expect(other.get_by_role('heading',name='Acesso à mesa')).to_be_visible()
    login(other,email,password)
    browser.close()
    print('PASS account, second device, 4 widths, offline queue after closing tab, export, restore, sign-out')
