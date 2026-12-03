"""Build editable, self-contained SVG campaign masters and the offline brand studio."""
from pathlib import Path
import base64, html, json, shutil

ROOT = Path(__file__).resolve().parents[1]
A = ROOT/'assets'
INK, CREAM, ORANGE, GREEN, PISTA = '#0b0908','#f7f1e6','#ff6900','#163d2d','#c1d49a'
def uri(name):
    f=A/name
    mime={'svg':'image/svg+xml','webp':'image/webp','png':'image/png','woff2':'font/woff2'}[f.suffix[1:]]
    return 'data:'+mime+';base64,'+base64.b64encode(f.read_bytes()).decode()
def rect(x,y,w,h,c,r=0): return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{c}"/>'
def line(x,y,x2,y2,c,w=1): return f'<path d="M{x} {y}H{x2}" stroke="{c}" stroke-width="{w}"/>' if y==y2 else f'<path d="M{x} {y}L{x2} {y2}" stroke="{c}" stroke-width="{w}"/>'
def txt(s,x,y,size=28,color=INK,weight=500,display=False,extra=''):
    return f'<text x="{x}" y="{y}" font-family="{("Bricolage" if display else "Jakarta")},sans-serif" font-size="{size}" font-weight="{weight}" fill="{color}" {extra}>{html.escape(s)}</text>'
def lines(items,x,y,size=100,color=INK,gap=None,edit=False):
    return ''.join(txt(s,x,y+i*(gap or size*.96),size,color,800,True,f'data-edit="headline-{i}"' if edit else '') for i,s in enumerate(items))
def pic(name,x,y,w,h,fit='xMidYMid slice',extra=''):
    return f'<image href="{uri(name)}" x="{x}" y="{y}" width="{w}" height="{h}" preserveAspectRatio="{fit}" {extra}/>'
def logo(x,y,color=INK):
    return pic('jalebi-logo.svg',x,y,91,66,'xMidYMid meet')+txt('jalebi',x+104,y+37,42,color,800,True)+txt('GAMES',x+107,y+61,15,color,700,extra='letter-spacing="5"')
def tag(s,x,y,color=INK): return txt(s,x,y,18,color,700,extra='letter-spacing="2.4"')
def footer(h,color=INK):
    return line(64,h-127,1016,h-127,color)+tag('GULLY MADE. GAME READY.',64,h-76,color)+txt('www.jalebi.games',722,h-76,25,color,700)
def badge(s,x,y,r=65,c=ORANGE,fg=INK):
    return f'<circle cx="{x}" cy="{y}" r="{r}" fill="{c}"/>'+txt(s,x,y+6,18,fg,800,extra='text-anchor="middle"')
POSTERS=[
 dict(id='01-hyderabad-now-playing',name='Hyderabad. Now playing.',head=['Hyderabad.','Now playing.'],body='Your streets. Your stories. Your next game.',type='launch',bg=CREAM,fg=INK),
 dict(id='02-scene-apna-hai',name='Scene apna hai.',head=['Scene','apna hai.'],body='The city is more than a backdrop. It is the game.',type='culture',bg=ORANGE,fg=INK),
 dict(id='03-nawabi-raj',name='Nawabi Raj',head=['Apna sheher.','Apni chaal.'],body='Buy districts. Make your move. Build your Nawabi Raj.',type='nawabi',bg=GREEN,fg=CREAM),
 dict(id='04-autowala',name='Autowala',head=['Meter on.','Adventure on.'],body='Hyderabad at street level. One fare at a time.',type='auto',bg=INK,fg=CREAM),
 dict(id='05-tiffin-centre',name='Tiffin Centre',head=['Dosa garam.','Game on.'],body='Cook. Serve. Collect. Keep the street stall moving.',type='tiffin',bg=CREAM,fg=INK),
 dict(id='06-bring-your-people',name='Bring your people',head=['Chai break?','Game break.'],body='Bring your people. Let the friendly rivalry begin.',type='friends',bg=GREEN,fg=CREAM)
]
def build(p,h):
    story=h==1920; square=h==1080
    top=146 if story else 62; foot=h-150 if story else h
    # Story controls reserve the top 146px and bottom 150px from essential content.
    parts=[rect(0,0,1080,h,p['bg'])]
    if p['type']=='culture': parts += [rect(60,top-2,99,74,CREAM,12)]
    parts += [logo(64,top,p['fg']),tag('HYDERABAD. NOW PLAYING.',602,top+40,p['fg'])]
    t=p['type']; s=1 if not square else .86; title_y=top+166
    artbase=top+(410 if not square else 376); artend=foot-155
    if t=='launch':
        parts += [lines(p['head'],64,title_y,113*s,INK,edit=True),txt(p['body'],67,title_y+150*s,27,INK,extra='data-edit="body"')]
        name='hyderabad-key-art.webp' if (A/'hyderabad-key-art.webp').exists() else 'heritage-cityscape.webp'
        parts += [pic(name,64,artbase,952,artend-artbase,'xMidYMid slice', 'clip-path="url(#artclip)"'),badge('PLAY LOCAL',907,artbase+40,76),tag('STREETS / STRATEGY / STORIES',88,artend-25,CREAM)]
    elif t=='culture':
        parts += [lines(p['head'],60,title_y+20,155*s,INK,edit=True)]
        cy=artbase+40; ah=artend-cy
        parts += [rect(64,cy-30,952,ah+25,GREEN,110),f'<path d="M80 {cy+ah*.4} C260 {cy-120},840 {cy+ah+80},990 {cy+ah*.3}" fill="none" stroke="{PISTA}" stroke-width="3" stroke-dasharray="8 12"/>',pic('jalebi-logo.svg',195,cy-20,690,ah+20,'xMidYMid meet'),tag('LOCAL HUMOUR.',100,cy+40,CREAM),tag('ORIGINAL WORLDS.',650,cy+ah-70,CREAM),rect(64,artend-36,952,74,INK,8),txt('Familiar streets. Unexpected ways to play.',95,artend+12,29,CREAM,600,extra='data-edit="body"')]
    elif t=='nawabi':
        parts += [tag('NAWABI RAJ / CITY STRATEGY',65,top+123,PISTA),lines(p['head'],64,title_y+70,99*s,CREAM,edit=True),txt('Own the districts. Outplay the table.',67,title_y+166*s+45,27,CREAM,extra='data-edit="body"'),pic('heritage-cityscape.webp',0,artbase,1080,artend-artbase+20),rect(64,artend-62,590,67,ORANGE,4),txt('2–6 PLAYERS   /   BUY. SNATCH. BUILD.',86,artend-19,21,INK,800),badge('YOUR MOVE',923,artbase+60,75,CREAM)]
    elif t=='auto':
        parts += [tag('AUTOWALA / STREET DRIVING',65,top+123,ORANGE),lines(p['head'],64,title_y+70,102*s,CREAM,edit=True),txt(p['body'],67,title_y+169*s+45,26,CREAM,extra='data-edit="body"'),pic('autowala-hero.webp',0,artbase,1080,artend-artbase+20),rect(64,artend-60,565,64,ORANGE,4),txt('PICK UP. DROP OFF. MAKE IT YOURS.',86,artend-19,21,INK,800),badge('CHALO!',930,artbase+64,74,ORANGE)]
    elif t=='tiffin':
        parts += [tag('TIFFIN CENTRE / COOKING & CO-OP',65,top+123,GREEN),lines(p['head'],64,title_y+70,108*s,INK,edit=True),txt(p['body'],67,title_y+175*s+45,25,INK,extra='data-edit="body"')]
        # Actual campaign illustration, labelled as illustration rather than a gameplay screenshot.
        name='tiffin-key-art.webp' if (A/'tiffin-key-art.webp').exists() else 'hyderabad-key-art.webp' if (A/'hyderabad-key-art.webp').exists() else 'heritage-board.webp'
        parts += [pic(name,64,artbase,952,artend-artbase,'xMaxYMid slice'),rect(64,artend-73,952,73,GREEN),txt('First-person cooking. Full-on street energy.',90,artend-27,28,CREAM,650),badge('RUSH HOUR',917,artbase+45,77,ORANGE)]
    else:
        parts += [lines(p['head'],64,title_y+15,112*s,CREAM,edit=True),txt(p['body'],67,title_y+171*s,25,CREAM,extra='data-edit="body"')]
        cy=artbase+15; bh=artend-cy-78
        parts += [pic('heritage-board.webp',64,cy,952,bh,'xMidYMid slice'),rect(64,artend-64,952,70,CREAM,5),txt('NAWABI RAJ  /  TIFFIN CENTRE  /  YOUR PEOPLE',87,artend-20,22,INK,800),badge('ADDA ON',916,cy+45,74,ORANGE)]
    parts += [footer(foot,p['fg'])]
    font=f"@font-face{{font-family:Bricolage;src:url({uri('display.woff2')});font-weight:100 900}}@font-face{{font-family:Jakarta;src:url({uri('body.woff2')});font-weight:100 900}}"
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="{h}" viewBox="0 0 1080 {h}" role="img" aria-label="{html.escape(p["name"])}"><title>{html.escape(p["name"])} — Jalebi Games campaign illustration</title><defs><style>{font}</style><clipPath id="artclip"><rect x="64" y="{artbase}" width="952" height="{artend-artbase}" rx="6"/></clipPath></defs>'+''.join(parts)+'</svg>'

def main():
    identity=ROOT/'templates'/'identity';identity.mkdir(exist_ok=True,parents=True)
    font=f"@font-face{{font-family:Bricolage;src:url({uri('display.woff2')});font-weight:100 900}}@font-face{{font-family:Jakarta;src:url({uri('body.woff2')});font-weight:100 900}}"
    def wrap(w,h,content): return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}"><defs><style>{font}</style></defs>{content}</svg>'
    for theme,color in [('ink',INK),('cream',CREAM)]:
        (identity/f'logo-lockup-{theme}.svg').write_text(wrap(370,125,logo(10,10,color)+txt('Gully made. Game ready.',114,101,17,color)),encoding='utf-8')
    (identity/'profile-avatar.svg').write_text(wrap(1080,1080,rect(0,0,1080,1080,GREEN)+pic('jalebi-logo.svg',140,250,800,580,'xMidYMid meet')),encoding='utf-8')
    (identity/'social-cover.svg').write_text(wrap(1920,640,rect(0,0,1920,640,CREAM)+pic('hyderabad-key-art.webp',980,0,940,640)+logo(65,55)+lines(['Hyderabad.','Now playing.'],60,270,120)+tag('GULLY MADE. GAME READY.',65,520)+txt('www.jalebi.games',65,573,25,INK,700)),encoding='utf-8')
    for fmt,h in [('feed',1350),('story',1920),('square',1080)]:
        d=ROOT/'templates'/fmt; d.mkdir(parents=True,exist_ok=True)
        for p in POSTERS: (d/(p['id']+'.svg')).write_text(build(p,h),encoding='utf-8')
    data={f'{fmt}/{p["id"]}':build(p,h) for fmt,h in [('feed',1350),('story',1920),('square',1080)] for p in POSTERS}
    # Offline studio carries all artwork and font resources inside the document.
    studio='''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Jalebi Games • Campaign Studio</title><style>
    *{box-sizing:border-box}body{margin:0;background:#e9e3d8;color:#0b0908;font:15px system-ui}header{background:#0b0908;color:#f7f1e6;padding:22px 30px;display:flex;justify-content:space-between;align-items:center}header b{font-size:24px}main{display:grid;grid-template-columns:330px 1fr;min-height:90vh}aside{padding:26px;background:#f7f1e6}label{display:block;font-size:12px;text-transform:uppercase;letter-spacing:1px;margin:22px 0 8px}select,input,textarea,button{font:inherit;width:100%;padding:12px;border:1px solid #d4cbbd;border-radius:5px;background:white}button{background:#ff6900;border:0;font-weight:700;cursor:pointer;margin-top:14px}button.secondary{background:#163d2d;color:#fff}.hint{font-size:13px;line-height:1.6;color:#665f54}#canvas{padding:30px;display:flex;justify-content:center;align-items:flex-start}#canvas svg{width:min(100%,540px);height:auto;box-shadow:0 12px 50px #0002}.note{font-size:12px;opacity:.7}@media(max-width:760px){main{grid-template-columns:1fr}aside{max-width:none}#canvas{padding:15px}}a{color:inherit}</style>
    <header><b>jalebi games / campaign studio</b><span>HYDERABAD. NOW PLAYING.</span></header><main><aside><h2>Your next poster.</h2><p class="hint">Choose a design, edit the short copy, then download a ready-to-post PNG or an editable SVG. Works offline.</p><label>Design</label><select id="design"></select><label>Size</label><select id="format"><option value="feed">Feed · 1080 × 1350</option><option value="story">Story · 1080 × 1920</option><option value="square">Square · 1080 × 1080</option></select><label>Headline · first line</label><input id="h0" maxlength="24"><label>Headline · second line</label><input id="h1" maxlength="24"><label>Supporting copy</label><textarea id="body" rows="3" maxlength="65"></textarea><p class="hint" id="fit" role="status"></p><button id="png">Download PNG</button><button id="svg" class="secondary">Download editable SVG</button><button id="reset" class="secondary">Reset this design</button><p class="hint">SVG text remains editable. This studio embeds the brand fonts and artwork. Other design apps may need Bricolage Grotesque and Plus Jakarta Sans installed. Art is campaign illustration, not gameplay footage.</p><p class="hint"><a href="brand-guide.html">Open the brand guide →</a></p></aside><section id="canvas" aria-label="Poster preview"></section></main><script>
    const masters=__DATA__,posters=__POSTERS__;let current;const $=id=>document.getElementById(id);
    posters.forEach(p=>{const o=new Option(p.name,p.id);$('design').add(o)});
    function load(){current=masters[$('format').value+'/'+$('design').value];$('canvas').innerHTML=current;['h0','h1','body'].forEach((id,i)=>$(id).value=$('canvas').querySelector('[data-edit="'+(i<2?'headline-'+i:'body')+'"]').textContent);fit()}
    function fit(){requestAnimationFrame(()=>{let bad=false;$('canvas').querySelectorAll('[data-edit]').forEach(el=>{if(el.getBBox().x+el.getBBox().width>1016)bad=true});$('fit').textContent=bad?'Copy is too long. Shorten it before exporting.':'Copy fits the safe area.';$('png').disabled=$('svg').disabled=bad})}
    ['h0','h1','body'].forEach((id,i)=>$(id).oninput=()=>{$('canvas').querySelector('[data-edit="'+(i<2?'headline-'+i:'body')+'"]').textContent=$(id).value;fit()});
    function serialized(){return new XMLSerializer().serializeToString($('canvas').querySelector('svg'))}
    function download(blob,ext){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=$('design').value+'-'+$('format').value+'.'+ext;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)}
    $('svg').onclick=()=>download(new Blob([serialized()],{type:'image/svg+xml'}),'svg');
    $('png').onclick=async()=>{await document.fonts.ready;const blob=new Blob([serialized()],{type:'image/svg+xml'});const url=URL.createObjectURL(blob);const im=new Image();im.onload=()=>{const c=document.createElement('canvas');c.width=1080;c.height=Number($('canvas').querySelector('svg').getAttribute('height'));c.getContext('2d').drawImage(im,0,0);c.toBlob(b=>download(b,'png'));URL.revokeObjectURL(url)};im.src=url};
    $('design').onchange=$('format').onchange=$('reset').onclick=load;load();</script></html>'''
    (ROOT/'studio.html').write_text(studio.replace('__DATA__',json.dumps(data)).replace('__POSTERS__',json.dumps(POSTERS)),encoding='utf-8')
    (ROOT/'brand-tokens.json').write_text(json.dumps({'brand':'Jalebi Games','tagline':'Gully made. Game ready.','campaign':'Hyderabad. Now playing.','colors':{'ink':INK,'cream':CREAM,'jalebi':ORANGE,'forest':GREEN,'pistachio':PISTA,'muted':'#786e60'},'fonts':{'display':'Bricolage Grotesque','body':'Plus Jakarta Sans'},'sizes':{'feed':[1080,1350],'story':[1080,1920],'square':[1080,1080]},'safeMargin':64,'storySafeTop':146,'storySafeBottom':150},indent=2),encoding='utf-8')
    print('Built 18 SVG masters + offline studio + tokens')
if __name__=='__main__': main()
