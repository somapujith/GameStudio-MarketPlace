"""Download the Microsoft Rocketbox sources the people pipeline needs into a local cache.

Usage:  python -I scripts/people/fetch.py --cache <dir> [--avatars all|m1|Name,...] [--clips all|m1|name,...]

Writes <cache>/avatars/<Name>/{<Name>.fbx, *_color.tga, *_normal.tga, *_opacity_color.tga, <Name>.png}
and <cache>/anims/<folder>/<take>.fbx. Files already present (with the right size) are skipped.
Folder listings go through the GitHub contents API (`gh api` when available, else anonymous HTTPS)
and are cached in <cache>/lists/. Nothing is written into the repository.
"""
import argparse, json, os, shutil, subprocess, sys, urllib.request, concurrent.futures as cf

HERE = os.path.dirname(os.path.abspath(__file__))
CAT = json.load(open(os.path.join(HERE, 'catalog.json'), encoding='utf-8'))
RAW = CAT['rocketbox']['raw']
REPO = CAT['rocketbox']['repo']


def api_list(path, cache):
    """[{name, size, type}] of a repo folder, cached as JSON."""
    os.makedirs(os.path.join(cache, 'lists'), exist_ok=True)
    fn = os.path.join(cache, 'lists', path.replace('/', '__') + '.json')
    if os.path.exists(fn):
        return json.load(open(fn, encoding='utf-8'))
    out = None
    if shutil.which('gh'):
        r = subprocess.run(['gh', 'api', f'repos/{REPO}/contents/{path}'], capture_output=True, text=True, encoding='utf-8')
        if r.returncode == 0:
            out = json.loads(r.stdout)
    if out is None:
        with urllib.request.urlopen(f'https://api.github.com/repos/{REPO}/contents/{path}') as f:
            out = json.loads(f.read())
    rows = [{'name': e['name'], 'size': e.get('size', 0), 'type': e['type']} for e in out]
    json.dump(rows, open(fn, 'w', encoding='utf-8'))
    return rows


def download(rel, dst, size=None):
    if os.path.exists(dst) and (size is None or os.path.getsize(dst) == size):
        return dst, False
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    url = RAW + urllib.request.quote(rel)
    tmp = dst + '.part'
    with urllib.request.urlopen(url) as f, open(tmp, 'wb') as o:
        shutil.copyfileobj(f, o, 1 << 20)
    if size is not None and os.path.getsize(tmp) != size:
        raise RuntimeError(f'size mismatch for {rel}: {os.path.getsize(tmp)} != {size}')
    os.replace(tmp, dst)
    return dst, True


def avatar_jobs(name, group, cache, specular=False):
    base = f'Assets/Avatars/{group}/{name}'
    jobs = []
    for e in api_list(f'{base}/Export', cache):
        if e['name'] == f'{name}.fbx':
            jobs.append((f'{base}/Export/{e["name"]}', os.path.join(cache, 'avatars', name, e['name']), e['size']))
    for e in api_list(f'{base}/Textures', cache):
        n = e['name'].lower()
        if n.endswith('_specular.tga') and not specular:
            continue
        jobs.append((f'{base}/Textures/{e["name"]}', os.path.join(cache, 'avatars', name, e['name']), e['size']))
    for e in api_list(base, cache):
        if e['name'].lower().endswith('.png'):
            jobs.append((f'{base}/{e["name"]}', os.path.join(cache, 'avatars', name, e['name']), e['size']))
    return jobs


def clip_index(cache):
    """take name -> (folder, size); the first folder in catalog order wins (static before xy before xyz)."""
    idx = {}
    for folder in CAT['rocketbox']['animFolders']:
        for e in api_list(f'Assets/Animations/{folder}', cache):
            if e['name'].endswith('.max.fbx'):
                idx.setdefault(e['name'][:-len('.max.fbx')], (folder, e['size']))
    return idx


def clip_path(cache, take):
    idx = clip_index(cache)
    folder, _ = idx[take]
    return os.path.join(cache, 'anims', folder, take + '.max.fbx')


def select(spec, allnames, m1names):
    if spec == 'all':
        return list(allnames)
    if spec == 'm1':
        return list(m1names)
    if spec in ('', 'none'):
        return []
    return [s.strip() for s in spec.split(',') if s.strip()]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache', required=True)
    ap.add_argument('--avatars', default='m1')
    ap.add_argument('--clips', default='m1')
    ap.add_argument('--extra-avatars', default='', help='Rocketbox avatar names (group/Name) to fetch for evaluation')
    ap.add_argument('--jobs', type=int, default=6)
    a = ap.parse_args()
    cache = os.path.abspath(a.cache)
    av = {x['src']: x for x in CAT['avatars']}
    names = select(a.avatars, [x['src'] for x in CAT['avatars']], [x['src'] for x in CAT['avatars'] if x.get('m1')])
    jobs = []
    for n in names:
        jobs += avatar_jobs(n, av[n]['group'], cache)
    for gn in select(a.extra_avatars, [], []):
        g, n = gn.split('/')
        jobs += avatar_jobs(n, g, cache)
    idx = clip_index(cache)
    for c in select(a.clips, CAT['clips'].keys(), CAT['m1clips']):
        for sex in ('m', 'f'):
            take = CAT['clips'][c][sex]
            if take not in idx:
                raise SystemExit(f'clip {c}: take {take} not found in any Rocketbox animation folder')
            folder, size = idx[take]
            jobs.append((f'Assets/Animations/{folder}/{take}.max.fbx', os.path.join(cache, 'anims', folder, take + '.max.fbx'), size))
    got = 0
    with cf.ThreadPoolExecutor(a.jobs) as ex:
        for dst, new in ex.map(lambda j: download(*j), jobs):
            got += new
    print(f'fetch: {len(jobs)} files, {got} downloaded, cache {cache}')


if __name__ == '__main__':
    main()
