"""Render all campaign SVGs with embedded fonts, check text bounds, and test editor."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, ImageOps, ImageDraw
import json

ROOT=Path(__file__).resolve().parents[1]
CHROME=Path.home()/'AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe'
def main():
    checks=[]
    (ROOT/'qa').mkdir(exist_ok=True)
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=str(CHROME),headless=True)
        page=browser.new_page(viewport={'width':1080,'height':1350},device_scale_factor=1)
        for fmt,h in [('feed',1350),('story',1920),('square',1080)]:
            (ROOT/'exports'/fmt).mkdir(parents=True,exist_ok=True)
            for f in sorted((ROOT/'templates'/fmt).glob('*.svg')):
                page.set_viewport_size({'width':1080,'height':h})
                page.goto(f.as_uri()); page.evaluate('document.fonts.ready');page.wait_for_timeout(150)
                bounds=page.evaluate('''()=>Array.from(document.querySelectorAll('text')).map(e=>({text:e.textContent,...Object.fromEntries(['x','y','width','height'].map(k=>[k,e.getBBox()[k]]))})).filter(b=>b.x<0||b.x+b.width>1081||b.y<0||b.y+b.height>Number(document.documentElement.getAttribute('height')))''')
                checks.append({'file':str(f.relative_to(ROOT)),'outOfBounds':bounds})
                page.screenshot(path=str(ROOT/'exports'/fmt/(f.stem+'.png')))
        (ROOT/'exports'/'identity').mkdir(parents=True,exist_ok=True)
        import xml.etree.ElementTree as ET
        for f in sorted((ROOT/'templates'/'identity').glob('*.svg')):
            node=ET.parse(f).getroot();w,h=int(node.attrib['width']),int(node.attrib['height'])
            page.set_viewport_size({'width':w,'height':h});page.goto(f.as_uri());page.evaluate('document.fonts.ready')
            page.screenshot(path=str(ROOT/'exports'/'identity'/(f.stem+'.png')),omit_background=True)
        page.set_viewport_size({'width':1440,'height':1100})
        page.goto((ROOT/'studio.html').as_uri());page.evaluate('document.fonts.ready');page.wait_for_timeout(300)
        page.locator('#h0').fill('Hyderabad.'); page.locator('#h1').fill('Game on.');page.wait_for_timeout(150)
        assert page.locator('[data-edit="headline-1"]').text_content()=='Game on.'
        with page.expect_download() as d: page.locator('#png').click()
        dl=d.value;dl.save_as(str(ROOT/'qa'/'editor-export-test.png'))
        assert Image.open(ROOT/'qa'/'editor-export-test.png').size==(1080,1350)
        page.locator('#reset').click();page.locator('#format').select_option('story');page.wait_for_timeout(150)
        assert page.locator('#canvas svg').get_attribute('height')=='1920'
        page.locator('#format').select_option('feed');page.wait_for_timeout(100)
        page.screenshot(path=str(ROOT/'qa'/'studio-preview.png'),full_page=True)
        checks.append({'editor':'passed: editing, reset, story resize and real PNG download'})
        for f in (ROOT/'exports/feed').glob('*.png'):
            thumb=Image.open(f).convert('RGB');thumb.thumbnail((360,450))
            thumb.save(ROOT/'assets'/('guide-'+f.stem+'.jpg'),quality=90)
        if (ROOT/'brand-guide.html').exists():
            page.goto((ROOT/'brand-guide.html').as_uri());page.evaluate('document.fonts.ready');page.wait_for_timeout(500)
            page.pdf(path=str(ROOT/'Jalebi-Games-Brand-Guide.pdf'),print_background=True,prefer_css_page_size=True)
        collection='<!doctype html><html><meta charset="utf-8"><title>Jalebi Games Campaign Posters</title><style>@page{size:1080px 1350px;margin:0}*{margin:0}img{display:block;width:1080px;height:1350px;break-after:page}</style>'
        collection+=''.join('<img src="exports/feed/'+f.name+'" alt="Jalebi Games campaign poster">' for f in sorted((ROOT/'exports/feed').glob('*.png')))
        (ROOT/'poster-collection.html').write_text(collection,encoding='utf-8')
        page.goto((ROOT/'poster-collection.html').as_uri());page.wait_for_timeout(300)
        page.pdf(path=str(ROOT/'Jalebi-Games-Poster-Collection.pdf'),print_background=True,prefer_css_page_size=True)
        browser.close()
    (ROOT/'qa.json').write_text(json.dumps(checks,indent=2),encoding='utf-8')
    thumbs=[]
    for f in sorted((ROOT/'exports/feed').glob('*.png')):
        thumbs.append((f,ImageOps.contain(Image.open(f).convert('RGB'),(360,450))))
    sheet=Image.new('RGB',(1152,1004),'#dfd8ca');draw=ImageDraw.Draw(sheet)
    for i,(f,im) in enumerate(thumbs):
        x=24+(i%3)*376;y=20+(i//3)*492;sheet.paste(im,(x,y));draw.text((x,y+460),f.stem,fill='#0b0908')
    sheet.save(ROOT/'campaign-overview.jpg',quality=94)
    print(json.dumps({'posters':len(checks)-1,'overflow':sum(bool(c.get('outOfBounds')) for c in checks),'editor':'passed'}))
if __name__=='__main__':main()
