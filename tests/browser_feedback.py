"""Smoke test against an installed, disposable local table. See INSTALL.md."""
import os
import re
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
    # Deterministic UI fixture on localhost only. The actual engine is tested separately.
    import time,datetime
    def button(p,n):return p.get_by_role("button",name=n,exact=True)
    p=director
    p.set_default_timeout(5500)
    def stamp():return datetime.datetime.now(datetime.timezone.utc).isoformat()
    event=dict(id='test',seq=1,roll_id=str(uuid.uuid4()),step='reroll',author='Diretor',version=2,at=stamp(),duration=0,result=dict(kind='mnemosyne',roll=dict(id='test',phase='choose-loss',last='reroll',bet=True,message='Escolha um Sucesso para perder.',dice=[dict(id=i,face=f,lost=False) for i,f in enumerate([1,1,3,3,4])])))
    p.route('**/rpc/roll_feed',lambda r:r.fulfill(json={'events':[event],'mine':event,'now':stamp()}))
    import copy
    sample=copy.deepcopy(event)
    responses=['coroa','cara']
    def respond(r):
        data=r.request.post_data_json['params']
        if data['step']=='lose':
            assert data['face']==1
            roll=event['result']['roll']
            for die in roll['dice']:die['lost']=die['face']==1
            roll.update(phase='finished',message='Sucesso perdido.')
            event.update(step='lose',id='loss',seq=2,version=3)
        elif data['step']=='coin':
            side=responses.pop(0)
            event.update(id=side,seq=event['seq']+1,step='coin',duration=1200,result=dict(kind='coin',side=side))
        time.sleep(1.1)
        event.update(at=stamp())
        r.fulfill(json={'event':event})
    p.route('**/functions/v1/mesa',respond)
    expect(button(p,"+ Personagem")).to_be_visible()
    p.reload()
    button(p,'Histórico').click()
    expect(p.locator('.deck')).to_be_hidden()
    expect(p.locator('.entry .win')).to_have_count(2)
    expect(p.locator('.entry .miss i')).to_have_text('4')
    button(p,'Fechar histórico').click()
    expect(p.locator('.feed')).to_be_hidden()
    button(p,'Perder 1').click()
    expect(p.get_by_text('Perdido',exact=True)).to_be_visible(timeout=400)
    expect(p.locator('.die.lost')).to_have_count(2)
    expect(p.locator('.throw')).to_be_enabled()
    button(p,'Abrir histórico').click()
    expect(p.locator('.entry .forfeit i')).to_have_count(2)
    expect(p.locator('.entry')).to_have_count(1)
    button(p,'Fechar histórico').click()
    expect(p.locator('.launch .icon circle')).to_have_count(6)
    expect(p.locator('.modes .icon')).to_have_count(4)
    expect(p.locator('.modes image')).to_have_count(0)
    sound=button(p,'Som das rolagens')
    expect(sound).to_have_attribute('aria-pressed','false')
    sound.click()
    expect(sound).to_have_attribute('aria-pressed','true')
    button(p,'Moeda').click()
    for side in ['Coroa','Cara']:
        p.locator('.throw').evaluate("""b=>{window.coinMoving=false;b.click();setTimeout(()=>{const el=document.querySelector('.casting .coin-widget');window.coinMoving=!!el&&el.querySelectorAll('image').length===2&&el.getAnimations().some(a=>a.playState==='running')},770)}""")
        expect(p.locator('.outcome h2')).to_have_text(side)
        assert p.evaluate("window.coinMoving")
        p.wait_for_timeout(380)
        expect(p.locator('.flipping')).to_have_count(0)
        coin=p.locator('.outcome .coin-widget')
        face="21" if side=="Coroa" else "44"
        expect(coin.locator("image")).to_have_attribute("href",re.compile(r"/"+face+r"(?:-[\w-]+)?\.png$"))
        assert coin.evaluate("""el=>{const a=el.getBoundingClientRect(),b=el.querySelector('svg').getBoundingClientRect();return Math.abs(a.left+a.width/2-b.left-b.width/2)<1 && Math.abs(a.top+a.height/2-b.top-b.height/2)<1}""")
        p.locator('.outcome').screenshot(path='/tmp/'+side+'4.png')
    button(p,'Abrir histórico').click()
    expect(p.locator('.feed')).to_be_visible()
    button(p,'Fechar rolador').click()
    button(p,'Abrir rolador').click()
    expect(p.locator('.feed')).to_be_hidden()
    p.evaluate("window.dispatchEvent(new Event('offline'))")
    expect(p.locator('.throw')).to_be_disabled()
    expect(p.locator('.roller [role=status]')).to_contain_text('Offline')
    p.evaluate("window.dispatchEvent(new Event('online'))")
    expect(p.locator('.throw')).to_be_enabled()
    # If the response is lost, verify the same receipt, without a second draw.
    attempts=[]
    def recover(r):
        attempts.append(r.request.post_data_json)
        if len(attempts)==1:
            return r.abort()
        event.update(id='confirmed',seq=5,at=stamp())
        r.fulfill(json={'event':event})
    p.unroute('**/functions/v1/mesa')
    p.route('**/functions/v1/mesa',recover)
    button(p,'Rolar').click()
    expect(button(p,'Verificar jogada')).to_be_visible()
    expect(p.locator('.casting')).to_have_count(0)
    button(p,'Verificar jogada').click()
    expect(p.locator('.throw')).to_be_enabled()
    assert len(attempts)==2 and attempts[0]==attempts[1]
    # The server has appended two pages while the client missed live events.
    p.unroute('**/rpc/roll_feed')
    page_calls=[]
    def history(r):
        before=r.request.post_data_json.get('p_before')
        if before:
            page_calls.append(before)
            if len(page_calls)==1:
                return r.fulfill(status=400,json={'message':'unavailable'})
        rows=[dict(event,id='event-'+str(i),roll_id=event['roll_id'] if i==5 else 'roll-'+str(i),seq=i,author='Equipe') for i in range((before or 66)-1,max(0,(before or 66)-31),-1)]
        r.fulfill(json={'events':rows,'mine':event,'now':stamp()})
    p.route('**/rpc/roll_feed',history)
    p.evaluate("window.dispatchEvent(new Event('online'))")
    button(p,'Abrir histórico').click()
    expect(p.locator('.entry').first).to_have_attribute('data-seq','65')
    button(p,'Mais antigas').click()
    expect(p.locator('.feed [role=alert]')).to_be_visible()
    expect(p.locator('.throw')).to_be_enabled()
    button(p,'Mais antigas').click()
    expect(p.locator('.entry')).to_have_count(60)
    button(p,'Mais antigas').click()
    expect(p.locator('.entry')).to_have_count(65)
    assert page_calls==[36,36,6]
    assert p.locator('.entry').evaluate_all("es=>es.every((e,i)=>Number(e.dataset.seq)===65-i)")
    print('PASS delayed loss, centered coin, collapsed history, same receipt after offline, pagination and reconnect')

    button(p,'Fechar rolador').click()
    p.unroute('**/rpc/roll_feed')
    # Three players, then two revisions of the same rolls in one feed refresh.
    rows=[dict(sample,id=f'e{i}',seq=i,roll_id=f'r{i}',author=alias,step="mnemosyne",version=1,at=stamp())
          for i,alias in [(68,"Evelyn"),(67,"Kenneth"),(66,"Ace")]]
    p.route('**/rpc/roll_feed',lambda r:r.fulfill(json={'events':rows,'now':stamp()}))
    p.evaluate("window.dispatchEvent(new Event('mn-sync'))")
    notices=p.locator('.notice-row')
    expect(notices).to_have_count(3)
    rows[:0]=[dict(rows[1],id="e70",seq=70,version=2,step="reroll"),dict(rows[2],id="e69",seq=69,version=2,step="reroll")]
    p.evaluate("window.dispatchEvent(new Event('mn-sync'))")
    expect(notices.filter(has_text="Rerrolagem")).to_have_count(2)
    expect(notices).to_have_count(3)
    expect(notices.filter(has_text="Ace")).to_have_count(1)
    p.set_viewport_size({"width":360,"height":800})
    expect(p.locator(".notice-row:visible")).to_have_count(1)
    expect(p.locator(".notice-row:visible")).to_contain_text("Kenneth")
    button(p,"Dispensar aviso").first.click()
    expect(notices).to_have_count(2)
    button(p,"Histórico").click()
    expect(p.locator('.entry[data-seq="70"]')).to_have_count(1)
    expect(p.locator('.entry[data-seq="69"]')).to_have_count(1)
    print('PASS concurrent notifications, grouped revisions, dismissal and preserved history')
