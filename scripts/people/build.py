"""Tiffin Centre people: build every shipped file of the asset contract (docs/people/PLAN.md) from Microsoft Rocketbox sources.

  python -I scripts/people/build.py --cache <scratch>/assets-cache --stage <scratch>/people-stage
         [--avatars m1|all|id,id] [--clips m1|all|name,name] [--libs core,extra] [--skip-fetch] [--no-avatars] [--no-anims]
         [--blender "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe"] [--jobs 4]

Outputs (repo):  public/models/tiffin/people/<id>.glb, <id>.lo.glb, people/manifest.json, anims/{m,f}-{core,extra}.glb,
                 LICENSE-rocketbox.txt
Intermediates (stage, never committed): raw GLBs, per-avatar info JSON, per-library meta / report JSON.
Steps: fetch.py (downloads) -> blender_avatar.py + avatar_post.py (avatars) -> blender_anims.py + post_anims.py (libraries)
       -> manifest. Then run `node scripts/people/check.mjs`.
"""
import sys; sys.dont_write_bytecode = True
import argparse, json, os, subprocess, sys, shutil, urllib.request, concurrent.futures as cf

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, 'public', 'models', 'tiffin')
CAT = json.load(open(os.path.join(HERE, 'catalog.json'), encoding='utf-8'))
sys.path.insert(0, HERE)
import fetch  # noqa: E402

BLENDER = r'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe'
LO_ARGS = ''   # extra blender_avatar.py flags for every lo (e.g. "--lo-seam-keep 0.6"); catalog avatars[].loArgs overrides
LIB_RIG = {'m': 'Male_Adult_15', 'f': 'Female_Adult_10'}   # reference rigs of the libraries (any avatar of the sex works)


def run(cmd, log=None):
    r = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace')
    out = r.stdout + r.stderr
    if log:
        open(log, 'w', encoding='utf-8').write(out)
    keep = [l for l in out.splitlines() if l.startswith('[') or 'Error' in l or 'Traceback' in l]
    for l in keep:
        print('   ', l)
    if r.returncode != 0 or 'Traceback' in out:
        raise SystemExit(f'command failed: {" ".join(cmd[:4])} ... (see {log})')
    return out


def blender(script, args, log):
    return run([BLENDER, '-b', '--factory-startup', '--python', os.path.join(HERE, script), '--'] + args, log)


def py(script, args, log=None):
    return run([sys.executable, '-I', os.path.join(HERE, script)] + args, log)


def build_avatar(av, a):
    src = os.path.join(a.cache, 'avatars', av['src'])
    st = os.path.join(a.stage, 'avatars', av['id'])
    os.makedirs(st, exist_ok=True)
    os.makedirs(os.path.join(OUT, 'people'), exist_ok=True)
    args = ['--fbx', os.path.join(src, av['src'] + '.fbx'), '--out-hi', os.path.join(st, 'hi.raw.glb'),
            '--out-lo', os.path.join(st, 'lo.raw.glb'), '--info', os.path.join(st, 'info.json'), '--lo-tris', str(av.get('loTris', 2500))]
    if av.get('loDropAlpha', True):
        args.append('--lo-drop-alpha')
    args += (av.get('loArgs') or LO_ARGS).split()
    blender('blender_avatar.py', args, os.path.join(st, 'blender.log'))
    rec = json.dumps(av['recolour']) if av.get('recolour') else ''
    for tier, raw, out in (('hi', 'hi.raw.glb', f'{av["id"]}.glb'), ('lo', 'lo.raw.glb', f'{av["id"]}.lo.glb')):
        args = ['--raw', os.path.join(st, raw), '--info', os.path.join(st, 'info.json'), '--src', src, '--tier', tier,
                '--out', os.path.join(OUT, 'people', out), '--texdir', os.path.join(st, 'tex')]
        if rec:
            args += ['--recolour', rec]
        py('avatar_post.py', args, os.path.join(st, f'post-{tier}.log'))
    return av['id']


def build_hands(a):
    h = CAT['hands']
    src = os.path.join(a.cache, 'avatars', h['src'])
    st = os.path.join(a.stage, 'hands')
    os.makedirs(st, exist_ok=True)
    blender('blender_avatar.py', ['--fbx', os.path.join(src, h['src'] + '.fbx'), '--out-hi', os.path.join(st, 'raw.glb'),
                                  '--info', os.path.join(st, 'info.json'), '--hands'], os.path.join(st, 'blender.log'))
    args = ['--raw', os.path.join(st, 'raw.glb'), '--info', os.path.join(st, 'info.json'), '--src', src, '--tier', 'hands',
            '--out', os.path.join(OUT, 'hands.glb'), '--texdir', os.path.join(st, 'tex')]
    if h.get('recolour'):
        args += ['--recolour', json.dumps(h['recolour'])]
    py('avatar_post.py', args, os.path.join(st, 'post.log'))
    return 'hands'


def build_lib(sex, lib, names, a):
    st = os.path.join(a.stage, 'anims')
    os.makedirs(st, exist_ok=True)
    os.makedirs(os.path.join(OUT, 'anims'), exist_ok=True)
    clips = [{'name': n, 'take': CAT['clips'][n][sex], 'path': fetch.clip_path(a.cache, CAT['clips'][n][sex])} for n in names]
    cj = os.path.join(st, f'{sex}-{lib}.clips.json')
    json.dump(clips, open(cj, 'w'), indent=1)
    raw, meta = os.path.join(st, f'{sex}-{lib}.raw.glb'), os.path.join(st, f'{sex}-{lib}.meta.json')
    rig = os.path.join(a.cache, 'avatars', LIB_RIG[sex], LIB_RIG[sex] + '.fbx')
    blender('blender_anims.py', ['--rig', rig, '--clips', cj, '--out', raw, '--meta', meta], os.path.join(st, f'{sex}-{lib}.blender.log'))
    defs = os.path.join(st, 'defs.json')
    json.dump({k: {kk: v[kk] for kk in ('loop', 'fps', 'locomotion', 'turn', 'lib') if kk in v} for k, v in CAT['clips'].items()},
              open(defs, 'w'), indent=1)
    py('post_anims.py', ['--raw', raw, '--meta', meta, '--defs', defs, '--out', os.path.join(OUT, 'anims', f'{sex}-{lib}.glb'),
                         '--report', os.path.join(st, f'{sex}-{lib}.report.json')], os.path.join(st, f'{sex}-{lib}.post.log'))
    return sex, lib


def licence(a):
    os.makedirs(OUT, exist_ok=True)
    dst = os.path.join(OUT, 'LICENSE-rocketbox.txt')
    src = os.path.join(a.cache, 'LICENSE.md')
    if not os.path.exists(src):
        with urllib.request.urlopen(CAT['rocketbox']['raw'] + 'LICENSE.md') as f:
            open(src, 'wb').write(f.read())
    body = open(src, encoding='utf-8').read().strip()
    head = ('The avatar models, textures and animations under public/models/tiffin/people/, public/models/tiffin/anims/ and\n'
            'public/models/tiffin/hands.glb are derived from Microsoft Rocketbox (https://github.com/microsoft/Microsoft-Rocketbox):\n'
            're-exported to glTF, retargeted, trimmed, decimated, resized and (where docs/people/assets.md says so) recoloured by\n'
            'scripts/people/. They are used under the MIT licence of the Rocketbox repository, reproduced below.\n\n')
    open(dst, 'w', encoding='utf-8', newline='\n').write(head + body + '\n')


def glb_height(path):
    from glb import GLB
    j = GLB.load(path).json
    lo = min(j['accessors'][p['attributes']['POSITION']]['min'][1] for m in j['meshes'] for p in m['primitives'])
    hi = max(j['accessors'][p['attributes']['POSITION']]['max'][1] for m in j['meshes'] for p in m['primitives'])
    return round(hi - lo, 3)


def manifest(a, avatars, libs):
    mpath = os.path.join(OUT, 'people', 'manifest.json')
    old = json.load(open(mpath, encoding='utf-8')) if os.path.exists(mpath) else {}
    out = {'version': 1, 'source': 'Microsoft Rocketbox (MIT)', 'licence': 'LICENSE-rocketbox.txt'}
    ids = {x['id'] for x in CAT['avatars']}
    av_out = {x['id']: x for x in old.get('avatars', []) if x['id'] in ids}
    for av in avatars:
        st = os.path.join(a.stage, 'avatars', av['id'])
        info = json.load(open(os.path.join(st, 'info.json')))
        files = {'hi': f'people/{av["id"]}.glb', 'lo': f'people/{av["id"]}.lo.glb'}
        av_out[av['id']] = {
            'id': av['id'], 'src': av['src'], 'sex': av['sex'], 'age': av['age'], 'height': glb_height(os.path.join(OUT, files['hi'])),
            'hip': round(info['hip'], 3), 'roles': av['roles'], 'looks': av['looks'],
            'skin': 'recoloured' if av.get('recolour') else 'original', 'files': files,
            'tris': {'hi': info['tris']['hi'], 'lo': info['tris']['lo']},
            'bytes': {k: os.path.getsize(os.path.join(OUT, v)) for k, v in files.items()},
            'alpha': {'hi': any('alpha' in m['tex'] for m in info['materials']),
                      'lo': any('alpha' in m['tex'] for m in info['materials']) and not info.get('loDroppedAlpha', False)}}
    order = [x['id'] for x in CAT['avatars']]
    out['avatars'] = sorted(av_out.values(), key=lambda x: order.index(x['id']) if x['id'] in order else 999)
    clips = dict(old.get('clips', {}))
    hips = dict(old.get('rig', {}).get('hip', {}))
    for (sex, lib) in libs:
        rep = json.load(open(os.path.join(a.stage, 'anims', f'{sex}-{lib}.report.json')))
        meta = json.load(open(os.path.join(a.stage, 'anims', f'{sex}-{lib}.meta.json')))
        for name, r in rep.items():
            d = CAT['clips'][name]
            c = clips.get(name) or {'lib': d['lib'], 'loop': d['loop'], 'fps': d['fps'], 'src': {}, 'bySex': {}}
            c['src'][sex] = r['take']
            bs = {'dur': r['dur'], 'window': r['window'], 'srcDur': r['srcDur']}
            if d.get('locomotion'):
                bs['speed'] = r['speed']
            if d.get('turn'):
                bs['turn'] = r['turn']
            c['bySex'][sex] = bs
            ref = c['bySex'].get('m') or bs
            c['dur'] = ref['dur']
            if d.get('locomotion'):
                c['speed'] = ref['speed']
            if d.get('turn'):
                c['turn'] = ref['turn']
            clips[name] = c
        idle = next((m for m in meta['clips'] if m['name'] == 'idle'), None)
        if idle and lib == 'core':
            hips[sex] = round(sum(idle['pelvisZ']) / 2, 3)
    corder = list(CAT['clips'].keys())
    out['clips'] = {k: clips[k] for k in sorted(clips, key=corder.index)}
    lib_out = {}
    for name in sorted({c['lib'] for c in clips.values()}, key=['core', 'extra'].index):
        lib_out[name] = {s: f'anims/{s}-{name}.glb' for s in ('m', 'f') if os.path.exists(os.path.join(OUT, 'anims', f'{s}-{name}.glb'))}
    out['libs'] = lib_out
    out['hands'] = 'hands.glb' if os.path.exists(os.path.join(OUT, 'hands.glb')) else None
    if out['hands'] is None:
        out.pop('hands')
    out['rig'] = {
        'root': 'Bip01', 'pelvis': 'Bip01 Pelvis', 'bones': 80, 'facing': '+Z', 'units': 'm',
        'hip': hips,
        'note': 'Pelvis translation in the libraries is absolute (metres, rig space of the library reference skeleton whose standing '
                'hip height is rig.hip[sex]). For an avatar whose hip differs, scale the pelvis position by avatar.hip / rig.hip[sex] '
                'after the mixer update (children!). three.js GLTFLoader sanitises node names: "Bip01 Head" -> "Bip01_Head".',
    }
    json.dump(out, open(mpath, 'w', encoding='utf-8', newline='\n'), indent=1)
    print('manifest ->', mpath, len(out['avatars']), 'avatars', len(out['clips']), 'clips')


def main():
    global BLENDER
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache', required=True)
    ap.add_argument('--stage', required=True)
    ap.add_argument('--avatars', default='m1')
    ap.add_argument('--clips', default='m1')
    ap.add_argument('--libs', default='core,extra')
    ap.add_argument('--skip-fetch', action='store_true')
    ap.add_argument('--no-avatars', action='store_true')
    ap.add_argument('--no-anims', action='store_true')
    ap.add_argument('--hands', action='store_true', help='build hands.glb (also implied by --avatars all)')
    ap.add_argument('--blender', default=BLENDER)
    ap.add_argument('--jobs', type=int, default=4)
    ap.add_argument('--lo-args', default='', help='extra blender_avatar.py flags for the lo meshes')
    a = ap.parse_args()
    global LO_ARGS
    BLENDER = a.blender
    LO_ARGS = a.lo_args
    a.cache, a.stage = os.path.abspath(a.cache), os.path.abspath(a.stage)
    os.makedirs(a.stage, exist_ok=True)
    avs = [x for x in CAT['avatars'] if (a.avatars == 'all' or (a.avatars == 'm1' and x.get('m1')) or x['id'] in a.avatars.split(','))]
    clip_names = fetch.select(a.clips, CAT['clips'].keys(), CAT['m1clips'])
    if a.avatars == 'all' and not a.no_avatars:
        a.hands = True
    if a.no_avatars:
        avs = []
    if a.no_anims:
        clip_names = []
    if not a.skip_fetch:
        need = sorted({x['src'] for x in avs} | set(LIB_RIG.values()) | ({CAT['hands']['src']} if a.hands else set()))
        run([sys.executable, '-I', os.path.join(HERE, 'fetch.py'), '--cache', a.cache, '--avatars', ','.join(need) if need else 'none',
             '--clips', ','.join(clip_names) if clip_names else 'none'])
    licence(a)
    jobs = []
    libs_wanted = [l for l in a.libs.split(',') if l]
    with cf.ThreadPoolExecutor(a.jobs) as ex:
        if a.hands:
            jobs.append(ex.submit(build_hands, a))
        for av in avs:
            jobs.append(ex.submit(build_avatar, av, a))
        for lib in libs_wanted:
            names = [n for n in clip_names if CAT['clips'][n]['lib'] == lib]
            if names:
                for sex in ('m', 'f'):
                    jobs.append(ex.submit(build_lib, sex, lib, names, a))
        done = [j.result() for j in jobs]
    libs = [d for d in done if isinstance(d, tuple)]
    manifest(a, avs, libs)


if __name__ == '__main__':
    main()
