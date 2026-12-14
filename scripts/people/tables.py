"""Markdown tables for docs/people/assets.md, from the shipped manifest + the catalog (so the doc's numbers are the files').

  python -I scripts/people/tables.py > <scratch>/tables.md
"""
import sys; sys.dont_write_bytecode = True
import json, os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, 'public', 'models', 'tiffin')
man = json.load(open(os.path.join(OUT, 'people', 'manifest.json'), encoding='utf-8'))
cat = json.load(open(os.path.join(HERE, 'catalog.json'), encoding='utf-8'))
rec = {a['id']: a.get('recolour') for a in cat['avatars']}


def recolour_note(r):
    if not r:
        return 'original'
    bits = []
    if r.get('skin'): bits.append('skin ' + r['skin']['tone'])
    if r.get('hair'): bits.append('hair ' + r['hair']['tone'])
    if r.get('skin'): bits.append('brown irises')
    for c in r.get('cloth', []): bits.append('shirt ' + c['to'])
    return ', '.join(bits)


print('| id | Rocketbox | sex / age | roles | looks | recolour | height m | hip m | hi tris / bytes | lo tris / bytes |')
print('|---|---|---|---|---|---|---:|---:|---:|---:|')
for a in man['avatars']:
    print(f"| `{a['id']}` | {a['src']} | {a['sex']} / {a['age']} | {', '.join(a['roles'])} | {a['looks']} | {recolour_note(rec.get(a['id']))} | "
          f"{a['height']} | {a['hip']} | {a['tris']['hi']} / {a['bytes']['hi']:,} | {a['tris']['lo']} / {a['bytes']['lo']:,} |")
print()
hi = [a['bytes']['hi'] for a in man['avatars']]; lo = [a['bytes']['lo'] for a in man['avatars']]
print(f"hi: {min(hi):,}-{max(hi):,} B (budget 700,000), total {sum(hi):,} B; lo: {min(lo):,}-{max(lo):,} B (budget 300,000), total {sum(lo):,} B")
libs = {f'{s}-{l}': os.path.getsize(os.path.join(OUT, 'anims', f'{s}-{l}.glb')) for l in man['libs'] for s in man['libs'][l]}
print('libraries: ' + ', '.join(f'{k} {v:,} B' for k, v in libs.items()) + f'; total {sum(libs.values()):,} B (budget 4,000,000)')
if man.get('hands'):
    print(f"hands.glb: {os.path.getsize(os.path.join(OUT, man['hands'])):,} B")
print()
print('| clip | lib | loop | m take | m s (window in take) | f take | f s (window in take) | speed m / f (m/s) | turn |')
print('|---|---|---|---|---|---|---|---|---|')
for n, c in man['clips'].items():
    bm, bf = c['bySex'].get('m', {}), c['bySex'].get('f', {})
    w = lambda b: f"{b['dur']:.2f} ({b['window'][0]:.1f}-{b['window'][1]:.1f} of {b['srcDur']:.1f})" if b else '-'
    sp = f"{bm.get('speed', 0):.2f} / {bf.get('speed', 0):.2f}" if 'speed' in c else ''
    tu = f"{c.get('turn')}" if 'turn' in c else ''
    print(f"| `{n}` | {c['lib']} | {'yes' if c['loop'] else 'no'} | {c['src'].get('m', '-')} | {w(bm)} | {c['src'].get('f', '-')} | {w(bf)} | {sp} | {tu} |")
