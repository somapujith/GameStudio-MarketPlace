"""Eternal Wars balance simulator.

Reads balance.json, computes the exact probabilities that have a closed form (door types, rarity by depth, blessing levels),
then plays Monte Carlo runs (single runs and whole player careers across many runs) and checks every design target.

    python simulate.py [--runs 40000] [--players 1500] [--out results]

Writes results/results.json and the charts results/*.png. Deterministic (fixed seed).
"""
import argparse, itertools, json, math, os, random, statistics
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
B = json.load(open(os.path.join(HERE, 'balance.json'), encoding='utf-8'))
RUN, BL, CB, EC = B['run'], B['blessings'], B['combat'], B['economy']
REALMS = RUN['realms']
RARITIES = ['common', 'rare', 'epic', 'divine']
GIVERS = list(BL['givers'])
DEVAS = [g for g in GIVERS if BL['givers'][g]['side'] == 'deva']
ASURAS = [g for g in GIVERS if BL['givers'][g]['side'] == 'asura']
TOTAL_COMBAT = sum(r['chambers'] for r in REALMS)


# ---------------------------------------------------------------- closed forms
def level_bonus(level):
    lv = BL['levels']
    return lv['first_step'] * (1 - lv['decay'] ** (level - 1)) / (1 - lv['decay'])


def rarity_probs(depth, extra_rare=0.0):
    base, step = BL['rarity']['base'], BL['rarity']['per_depth']
    p = {k: base[k] + step.get(k, 0) * depth for k in RARITIES}
    p['rare'] += extra_rare
    p['common'] = 1 - p['rare'] - p['epic'] - p['divine']
    return p


def door_type_probs(weights, k):
    """Exact P(type appears among k doors) when k types are drawn without replacement, proportional to weight."""
    types = list(weights)
    out = Counter()
    total_p = 0.0
    for perm in itertools.permutations(types, k):
        p, left = 1.0, sum(weights.values())
        for t in perm:
            p *= weights[t] / left
            left -= weights[t]
        total_p += p
        for t in perm:
            out[t] += p
    return {t: out[t] / total_p for t in types}


# ---------------------------------------------------------------- the blessing pool
def build_pool():
    pool = []
    for g in GIVERS:
        for s in BL['slots']:
            pool.append({'id': f'{g}-{s}', 'giver': g, 'kind': 'slot', 'slot': s})
        for i in range(BL['pool_per_giver']['passive']):
            pool.append({'id': f'{g}-passive{i}', 'giver': g, 'kind': 'passive'})
        for i, s in enumerate(['strike', 'cast'][: BL['pool_per_giver']['upgraded']]):
            pool.append({'id': f'{g}-up-{s}', 'giver': g, 'kind': 'upgraded', 'needs_slot': s})
        pool.append({'id': f'{g}-legendary', 'giver': g, 'kind': 'legendary'})
    for d in DEVAS:
        for a in ASURAS:
            for i in range(BL['alliances_per_deva_giver']):
                pool.append({'id': f'alliance-{d}-{a}-{i}', 'giver': d, 'kind': 'alliance', 'pair': (d, a)})
    return pool


POOL = build_pool()


class Prince:
    def __init__(self, wheel, skill, rng):
        self.wheel = wheel  # spoke -> level (Deva side)
        sig = CB.get('run_form_sigma', 0)
        self.skill = CB['skill'][skill] * rng.lognormvariate(-sig * sig / 2, sig)  # this run's form
        self.max_hp = CB['player']['health'] + EC['wheel']['spokes']['vitality']['deva_value']['health'] * wheel.get('vitality', 0)
        self.hp = self.max_hp
        sl = wheel.get('second_life', 0)
        self.revives = 1 if sl else 0
        self.revive_frac = EC['wheel']['spokes']['second_life']['deva_value']['revive'][sl - 1] if sl else 0
        self.blessings = {}  # id -> dict(kind, giver, slot, rarity, level)
        self.forges = 0
        self.gold = self.punya = self.ashta = 0
        self.soma_taken = 0
        self.first_blessing = True

    # power and defence from everything held
    def damage_mult(self):
        m = 1.0
        for b in self.blessings.values():
            v = BL['power_value'][b['kind'] if b['kind'] != 'slot' else b['slot']]
            if b['kind'] in ('slot', 'passive', 'upgraded'):
                v *= BL['rarity']['multiplier'][b['rarity']]
            m *= 1 + v * (1 + level_bonus(b['level']))
        m *= 1 + EC['wheel']['spokes']['strength']['deva_value']['damage'] * self.wheel.get('strength', 0) + 0.03 * self.wheel.get('divine_cast', 0)
        m *= 1 + 0.15 * self.forges
        return m

    def defence_mult(self):
        d = 1.0
        for b in self.blessings.values():
            key = b['slot'] if b['kind'] == 'slot' else b['kind']
            if key in BL['defence_value']:
                d *= 1 - BL['defence_value'][key] * BL['rarity']['multiplier'].get(b['rarity'], 1)
        sp = EC['wheel']['spokes']
        d *= 1 - sp['swiftness']['deva_value']['defence'] * self.wheel.get('swiftness', 0) - sp['defiance']['deva_value']['defence'] * self.wheel.get('defiance', 0)
        return d

    def holds_from(self, giver):
        return sum(1 for b in self.blessings.values() if b['giver'] == giver)


def eligible(prince, item):
    held = prince.blessings
    if item['id'] in held:
        return 0.0
    w = BL['card_weights']
    k = item['kind']
    if k == 'slot':
        cur = next((b for b in held.values() if b['kind'] == 'slot' and b['slot'] == item['slot']), None)
        if cur is None:
            return w['slot_empty']
        return 0.0 if cur['giver'] == item['giver'] else w['slot_filled_other_giver']
    if k == 'passive':
        return w['passive']
    if k == 'upgraded':
        ok = any(b['kind'] == 'slot' and b['slot'] == item['needs_slot'] and b['giver'] == item['giver'] for b in held.values())
        return w['upgraded'] if ok else 0.0
    if k == 'legendary':
        return w['legendary'] if prince.holds_from(item['giver']) >= 2 else 0.0
    if k == 'alliance':
        d, a = item['pair']
        return w['alliance'] if prince.holds_from(d) >= 1 and prince.holds_from(a) >= 1 else 0.0
    return 0.0


def draw_cards(prince, giver, n, rng, exclude):
    cands = [(it, eligible(prince, it)) for it in POOL if (it['giver'] == giver or (it['kind'] == 'alliance' and giver in it['pair'])) and it['id'] not in exclude]
    cands = [(it, w) for it, w in cands if w > 0]
    out = []
    for _ in range(n):
        if not cands:
            break
        tot = sum(w for _, w in cands)
        x = rng.random() * tot
        for i, (it, w) in enumerate(cands):
            x -= w
            if x <= 0:
                out.append(it)
                cands.pop(i)
                break
    return out


def roll_rarity(rng, depth, extra_rare, rolls):
    best = 0
    for _ in range(rolls):
        p = rarity_probs(depth, extra_rare)
        x, acc = rng.random(), 0.0
        for i, r in enumerate(RARITIES):
            acc += p[r]
            if x <= acc:
                best = max(best, i)
                break
    return RARITIES[best]


def card_value(prince, card, rarity):
    key = card['slot'] if card['kind'] == 'slot' else card['kind']
    v = BL['power_value'][key]
    if card['kind'] in ('slot', 'passive', 'upgraded'):
        v *= BL['rarity']['multiplier'][rarity]
    if card['kind'] == 'slot':
        cur = next((b for b in prince.blessings.values() if b['kind'] == 'slot' and b['slot'] == card['slot']), None)
        if cur:
            v -= BL['power_value'][cur['slot']] * BL['rarity']['multiplier'][cur['rarity']] * (1 + level_bonus(cur['level']))
    return v


def blessing_offer(prince, rng, depth, stats, rolls=1, giver=None):
    """One shrine: 2 cards from the door's giver + 1 from the other side. Returns the picked blessing or None."""
    if giver is None:
        ws = [BL['givers'][g]['weight'] for g in GIVERS]
        giver = rng.choices(GIVERS, ws)[0]
    other = rng.choice(DEVAS) if giver in ASURAS else rng.choice(ASURAS)
    cards = draw_cards(prince, giver, BL['offer']['from_door_giver'], rng, set())
    cards += draw_cards(prince, other, BL['offer']['from_other_side'], rng, {c['id'] for c in cards})
    if not cards:
        return None
    extra = 0.0
    fav = prince.wheel.get('favour', 0)
    if fav >= 2:
        extra = 0.04 * (fav - 1)
    offered = []
    for c in cards:
        r = roll_rarity(rng, depth, extra, rolls)
        if prince.first_blessing and fav >= 1 and r == 'common':
            r = 'rare'
        if c['kind'] in ('legendary', 'alliance'):
            r = 'divine' if c['kind'] == 'legendary' else 'epic'
        offered.append((c, r))
        stats['offered_rarity'][r] += 1
        if c['kind'] == 'alliance':
            stats['alliance_offered'] = True
    c, r = max(offered, key=lambda cr: card_value(prince, cr[0], cr[1]))
    if c['kind'] == 'slot':  # replacing a slot drops the old one
        for bid, b in list(prince.blessings.items()):
            if b['kind'] == 'slot' and b['slot'] == c['slot']:
                del prince.blessings[bid]
    prince.blessings[c['id']] = {'kind': c['kind'], 'giver': c['giver'], 'slot': c.get('slot'), 'rarity': r, 'level': 1}
    prince.first_blessing = False
    stats['taken_rarity'][r] += 1
    if c['kind'] == 'alliance':
        stats['alliance_taken'] = True
    return c


def apply_soma(prince, levels):
    if not prince.blessings:
        return
    # the player levels the blessing that gains the most power
    best = max(prince.blessings.values(), key=lambda b: BL['power_value'][b['slot'] if b['kind'] == 'slot' else b['kind']])
    best['level'] = min(BL['levels']['max'], best['level'] + levels)
    prince.soma_taken += levels


def pick_door(prince, doors):
    """A sensible player: heal when low, otherwise power first."""
    frac = prince.hp / prince.max_hp
    order = ['blessing', 'soma', 'forge', 'punya', 'gold', 'ashtadhatu', 'lotus']
    if frac < 0.45:
        order = ['lotus'] + order[:-1]
    best = min(doors, key=lambda d: (order.index(d[0]), 0 if d[1] and frac > 0.6 else 1))
    return best


def fight(prince, rng, seconds, pressure, sigma):
    dmg = seconds * pressure * prince.skill * prince.defence_mult() * rng.lognormvariate(-sigma * sigma / 2, sigma)
    prince.hp -= dmg
    if prince.hp <= 0 and prince.revives:
        prince.revives -= 1
        prince.hp = prince.max_hp * prince.revive_frac
    return prince.hp > 0


def play_run(rng, skill='average', wheel=None, first_time_bosses=None, learned=1.0):
    wheel = wheel or {}
    p = Prince(wheel, skill, rng)
    p.skill *= learned
    st = {'offered_rarity': Counter(), 'taken_rarity': Counter(), 'alliance_offered': False, 'alliance_taken': False}
    out = {'stops': 0, 'victory': False, 'bosses': 0, 'blessings_at_realm_end': [], 'alliance_offered_r2': False,
           'gold_at_shop': [], 'combat_seconds': [], 'boss_seconds': [], 'soma': 0, 'punya': 0, 'ashta': 0, 'forges': 0}
    depth = 0
    pity = 0
    blessing_offer(p, rng, 0, st)  # the first reward is always a blessing
    rw = RUN['reward_weights']
    rules = RUN['reward_rules']
    punya_mult = 1 + 0.10 * wheel.get('fortune', 0)
    forges_realm = 0
    for ri, realm in enumerate(REALMS):
        forges_realm = 0
        if ri > 0:
            p.hp = min(p.max_hp, p.hp + p.max_hp * RUN.get('realm_entry_heal', 0))
        for c in range(1, realm['chambers'] + 1):
            depth += 1
            # the doors
            k = int(rng.choices(list(RUN['doors']['count_weights']), list(RUN['doors']['count_weights'].values()))[0])
            w = dict(rw)
            w['lotus'] *= 1 + rules['lotus_weight_per_missing_health'] * (1 - p.hp / p.max_hp)
            if not p.blessings:
                w.pop('soma')
            if depth < rules['forge_from_chamber'] or p.forges >= rules['forge_max_per_run'] or forges_realm >= rules['forge_max_per_realm']:
                w.pop('forge')
            if ri + 1 < rules['ashtadhatu_from_realm']:
                w.pop('ashtadhatu')
            types = []
            if pity >= rules['blessing_pity_after_choices']:
                types.append('blessing')
            ww = {t: v for t, v in w.items() if t not in types}
            while len(types) < k and ww:
                t = rng.choices(list(ww), list(ww.values()))[0]
                types.append(t)
                ww.pop(t)
            doors = [(t, c >= realm['elite_from'] and rng.random() < realm['elite_chance']) for t in types]
            pity = 0 if any(t == 'blessing' for t, _ in doors) else pity + 1
            reward, elite = pick_door(p, doors)
            # the fight
            budget = (CB['budget']['base'] + CB['budget']['per_chamber'] * depth) * (RUN['elite']['budget_multiplier'] if elite else 1)
            hp_total = budget * CB['hp_per_point'] * CB['realm_hp_factor'][ri]
            waves = math.ceil(budget / CB['waves']['points_per_wave'])
            secs = hp_total / (CB['player']['dps'] * p.damage_mult()) + waves * CB['waves']['seconds_per_wave']
            out['combat_seconds'].append((depth, secs))
            if not fight(p, rng, secs, CB['pressure'][ri], CB['noise_sigma']):
                out['stops'] = out['stops']
                break
            out['stops'] += 1
            sp = EC['punya']['spread']
            p.punya += EC['punya']['per_chamber'][ri] * punya_mult
            p.gold += EC['gold']['per_chamber'][ri] * rng.uniform(1 - EC['gold']['spread'], 1 + EC['gold']['spread'])
            mult = RUN['elite']['reward_multiplier'] if elite else 1
            if reward == 'blessing':
                blessing_offer(p, rng, depth, st, RUN['elite']['blessing_rarity_rolls'] if elite else 1)
            elif reward == 'soma':
                apply_soma(p, EC['soma_levels'] * mult)
            elif reward == 'forge':
                p.forges += 1
                forges_realm += 1
            elif reward == 'punya':
                p.punya += EC['punya']['door'][ri] * rng.uniform(1 - sp, 1 + sp) * mult * punya_mult
            elif reward == 'gold':
                p.gold += EC['gold']['door'][ri] * rng.uniform(0.8, 1.2) * mult
            elif reward == 'lotus':
                p.hp = min(p.max_hp, p.hp + p.max_hp * EC['lotus_heal'] * (1.67 if elite else 1))
            elif reward == 'ashtadhatu':
                p.ashta += EC['ashtadhatu']['door'] * mult
            # Mahabali's trades
            if c == realm['shop_after']:
                out['gold_at_shop'].append(p.gold)
                f = EC['shop']['price_factor'][ri]
                items = EC['shop']['items']
                if p.hp / p.max_hp < 0.5 and p.gold >= items['lotus']['price'] * f:
                    p.gold -= items['lotus']['price'] * f
                    p.hp = min(p.max_hp, p.hp + p.max_hp * items['lotus']['heal'])
                if p.gold >= items['blessing']['price'] * f:
                    p.gold -= items['blessing']['price'] * f
                    blessing_offer(p, rng, depth, st)
                elif p.gold >= items['soma']['price'] * f and p.blessings:
                    p.gold -= items['soma']['price'] * f
                    apply_soma(p, 1)
        else:
            # the boss
            boss = CB['bosses'][realm['boss']]
            secs = boss['health'] / (CB['player']['dps'] * p.damage_mult()) + boss['phases'] * CB['boss_phase_seconds']
            out['boss_seconds'].append((ri, secs))
            if not fight(p, rng, secs, CB['pressure'][ri] * boss['pressure_multiplier'], CB['noise_sigma'] * 0.7):
                break
            out['stops'] += 1
            out['bosses'] += 1
            p.punya += EC['punya']['boss'][ri] * punya_mult
            p.ashta += EC['ashtadhatu']['boss'][ri]
            if first_time_bosses is not None and realm['boss'] not in first_time_bosses:
                first_time_bosses.add(realm['boss'])
                p.punya += EC['punya']['first_boss_bonus']
                p.ashta += EC['ashtadhatu']['first_boss_bonus'][ri]
            out['blessings_at_realm_end'].append(len(p.blessings))
            if ri == 1:
                out['alliance_offered_r2'] = st['alliance_offered']
            continue
        break
    else:
        out['victory'] = True
    out['soma'] = p.soma_taken
    out['punya'] = p.punya
    out['ashta'] = p.ashta
    out['forges'] = p.forges
    out['rarity_offered'] = st['offered_rarity']
    out['rarity_taken'] = st['taken_rarity']
    out['final_blessings'] = len(p.blessings)
    return out


# ---------------------------------------------------------------- careers: many runs, buying the Wheel of Karma
def full_wheel():
    return {k: v['levels'] for k, v in EC['wheel']['spokes'].items()}


def career(rng, skill, max_runs=150):
    wheel = Counter()
    bank = 0.0
    bosses = set()
    order = EC['wheel']['buy_order']
    costs = EC['wheel']['costs']
    spokes = EC['wheel']['spokes']
    for n in range(1, max_runs + 1):
        L = CB.get('learning', {})
        learned = max(L.get('floor', 1.0), 1 - L.get('per_run', 0) * (n - 1))
        r = play_run(rng, skill, dict(wheel), bosses, learned)
        bank += r['punya']
        if r['victory']:
            return n, sum(wheel.values())
        bought = True
        while bought:
            bought = False
            for s in order:
                lv = wheel[s]
                price = costs[lv] * spokes[s].get('cost_multiplier', 1) if lv < spokes[s]['levels'] else None
                if price is not None and bank >= price:
                    bank -= price
                    wheel[s] += 1
                    bought = True
                    break
    return None, sum(wheel.values())


def wheel_completion(rng, skill, max_runs=400):
    wheel, bank, bosses = Counter(), 0.0, set()
    costs, spokes, order = EC['wheel']['costs'], EC['wheel']['spokes'], EC['wheel']['buy_order']
    target = sum(s['levels'] for s in spokes.values())
    for n in range(1, max_runs + 1):
        L = CB.get('learning', {})
        learned = max(L.get('floor', 1.0), 1 - L.get('per_run', 0) * (n - 1))
        bank += play_run(rng, skill, dict(wheel), bosses, learned)['punya']
        bought = True
        while bought:
            bought = False
            for s in list(order) + list(spokes):
                lv = wheel[s]
                if lv < spokes[s]['levels'] and bank >= costs[lv] * spokes[s].get('cost_multiplier', 1):
                    bank -= costs[lv] * spokes[s].get('cost_multiplier', 1)
                    wheel[s] += 1
                    bought = True
                    break
        if sum(wheel.values()) >= target:
            return n
    return None


# ---------------------------------------------------------------- charts
INK, INK2, GRID = '#191919', '#666666', '#e6e6e6'
SLOT = ['#257de0', '#f47230', '#00b894']  # validated default slots 1-3
ORDINAL = ['#84b9f3', '#338ced', '#1b64be', '#0e3d7e']  # blue ramp 250 / 400 / 550 / 700


def style(ax, title, xlabel, ylabel):
    ax.set_title(title, loc='left', fontsize=13, color=INK, fontweight='bold', pad=12)
    ax.set_xlabel(xlabel, color=INK2, fontsize=10)
    ax.set_ylabel(ylabel, color=INK2, fontsize=10)
    ax.grid(axis='y', color=GRID, linewidth=0.8)
    ax.set_axisbelow(True)
    for s in ('top', 'right'):
        ax.spines[s].set_visible(False)
    for s in ('left', 'bottom'):
        ax.spines[s].set_color('#bdbdbd')
    ax.tick_params(colors=INK2, labelsize=9)


def charts(res, outdir):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    plt.rcParams['font.family'] = 'Arial'
    stops = TOTAL_COMBAT + len(REALMS)
    # 1. survival
    fig, ax = plt.subplots(figsize=(8.6, 4.4), dpi=160)
    ends = []
    for i, skill in enumerate(['novice', 'average', 'expert']):
        ys = [100 * v for v in res['survival'][skill]]
        ax.plot(range(0, stops + 1), ys, color=SLOT[i], linewidth=2, label=skill.capitalize())
        ends.append([ys[-1], f'{skill.capitalize()} {ys[-1]:.1f}%'])
    ends.sort()
    for k in range(1, len(ends)):  # keep end labels at least 6 points apart
        ends[k][0] = max(ends[k][0], ends[k - 1][0] + 6)
    for y, t in ends:
        ax.text(stops + 0.3, y, t, color=INK, fontsize=9, va='center')
    x = 0
    for r in REALMS:
        x += r['chambers'] + 1
        ax.axvline(x, color='#bdbdbd', linewidth=0.8, linestyle=(0, (3, 3)))
        ax.text(x - 0.2, 103, f"{r['name']} boss", color=INK2, fontsize=8, ha='right')
    style(ax, 'Share of first runs still alive at each stop (no upgrades)', 'Stop in the run (chambers and bosses)', 'Players still alive (%)')
    ax.set_ylim(0, 108)
    ax.set_xlim(0, stops + 4)
    fig.tight_layout()
    fig.savefig(os.path.join(outdir, 'survival.png'))
    plt.close(fig)
    # 2. fight length by chamber
    fig, ax = plt.subplots(figsize=(8.6, 4.0), dpi=160)
    xs = list(range(1, TOTAL_COMBAT + 1))
    med = [res['combat_seconds'][str(d)]['p50'] for d in xs]
    lo = [res['combat_seconds'][str(d)]['p10'] for d in xs]
    hi = [res['combat_seconds'][str(d)]['p90'] for d in xs]
    t0, t1 = CB['targets']['combat_seconds']
    ax.axhspan(t0, t1, color='#eef5fd', zorder=0)
    ax.text(0.6, t1 - 2.5, f'Target {t0}-{t1} s', color=INK2, fontsize=8)
    ax.fill_between(xs, lo, hi, color=SLOT[0], alpha=0.18, linewidth=0)
    ax.plot(xs, med, color=SLOT[0], linewidth=2, marker='o', markersize=4)
    style(ax, 'Seconds to clear each combat chamber, average player (median, 10-90% band)', 'Combat chamber in the run', 'Seconds')
    ax.set_ylim(0, max(hi) * 1.15)
    fig.tight_layout()
    fig.savefig(os.path.join(outdir, 'fight-length.png'))
    plt.close(fig)
    # 3. rarity by depth
    fig, ax = plt.subplots(figsize=(8.6, 3.8), dpi=160)
    ds = list(range(0, TOTAL_COMBAT + 1))
    for i, r in enumerate(RARITIES):
        ys = [100 * rarity_probs(d)[r] for d in ds]
        ax.plot(ds, ys, color=ORDINAL[i], linewidth=2)
        ax.text(ds[-1] + 0.3, ys[-1], f'{r.capitalize()} {ys[-1]:.1f}%', color=INK, fontsize=9, va='center')
    style(ax, 'Chance of each rarity per blessing card, by chamber', 'Chamber in the run', 'Chance (%)')
    ax.set_xlim(0, TOTAL_COMBAT + 4)
    ax.set_xticks(range(0, TOTAL_COMBAT + 1, 2))
    fig.tight_layout()
    fig.savefig(os.path.join(outdir, 'rarity.png'))
    plt.close(fig)
    # 4. first victory
    fig, ax = plt.subplots(figsize=(8.6, 4.0), dpi=160)
    show = 70
    for i, skill in enumerate(['novice', 'average', 'expert']):
        cdf = res['first_victory_cdf'][skill][:show]
        ax.plot(range(1, len(cdf) + 1), [100 * v for v in cdf], color=SLOT[i], linewidth=2)
        med = res['first_victory_median'][skill]
        if med:
            ax.plot([med], [50], marker='o', markersize=7, color=SLOT[i], markeredgecolor='white', markeredgewidth=1.5, zorder=3)
            dy = {'expert': 9, 'average': -8, 'novice': -8}[skill]
            ax.text(med + 1.2, 50 + dy, f'{skill.capitalize()}: median {med} runs', color=INK, fontsize=9, va='center')
    ax.axhline(50, color='#bdbdbd', linewidth=0.8, linestyle=(0, (3, 3)))
    style(ax, 'First victory over Indra, by runs played (Wheel bought along the way)', 'Runs played', 'Players with a victory (%)')
    ax.set_ylim(0, 105)
    ax.set_xlim(1, show)
    fig.tight_layout()
    fig.savefig(os.path.join(outdir, 'first-victory.png'))
    plt.close(fig)


# ---------------------------------------------------------------- main
def smean(xs):
    xs = list(xs)
    return statistics.mean(xs) if xs else None


def pct(xs, q):
    s = sorted(xs)
    return s[min(len(s) - 1, int(q * len(s)))]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--runs', type=int, default=40000)
    ap.add_argument('--players', type=int, default=1500)
    ap.add_argument('--out', default=os.path.join(HERE, 'results'))
    ap.add_argument('--no-charts', action='store_true')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    rng = random.Random(20261220)
    res = {'runs': a.runs, 'players': a.players}

    # exact door probabilities (no constraints, typical chamber in realm 2)
    w = {k: v for k, v in RUN['reward_weights'].items()}
    kw = RUN['doors']['count_weights']
    exact = Counter()
    for k, pk in kw.items():
        for t, p in door_type_probs(w, int(k)).items():
            exact[t] += pk * p
    res['door_type_exact'] = dict(exact)
    res['door_mean_choices'] = sum(int(k) * p for k, p in kw.items())
    res['rarity_by_depth'] = {d: rarity_probs(d) for d in (0, 6, 12, 16)}
    res['level_bonus'] = {L: level_bonus(L) for L in range(1, BL['levels']['max'] + 1)}

    stops = TOTAL_COMBAT + len(REALMS)
    res['survival'] = {}
    res['no_upgrades'] = {}
    for skill in ('novice', 'average', 'expert'):
        n = a.runs // 3 if skill != 'average' else a.runs
        runs = [play_run(rng, skill) for _ in range(n)]
        alive = [sum(1 for r in runs if r['stops'] >= s) / n for s in range(stops + 1)]
        res['survival'][skill] = alive
        boss_stop = REALMS[0]['chambers']
        res['no_upgrades'][skill] = {
            'reach_lohapala': sum(1 for r in runs if r['stops'] >= boss_stop) / n,
            'beat_lohapala': sum(1 for r in runs if r['bosses'] >= 1) / n,
            'beat_kadru': sum(1 for r in runs if r['bosses'] >= 2) / n,
            'victory': sum(1 for r in runs if r['victory']) / n,
            'mean_punya': statistics.mean(r['punya'] for r in runs),
            'mean_ashta': statistics.mean(r['ashta'] for r in runs),
        }
        if skill == 'average':
            avg_runs = runs
    # detail from average players' runs
    cs = defaultdict(list)
    for r in avg_runs:
        for d, s in r['combat_seconds']:
            cs[d].append(s)
    res['combat_seconds'] = {str(d): {'p10': pct(v, .1), 'p50': pct(v, .5), 'p90': pct(v, .9), 'n': len(v)} for d, v in sorted(cs.items())}
    bs = defaultdict(list)
    for r in avg_runs:
        for ri, s in r['boss_seconds']:
            bs[ri].append(s)
    res['boss_seconds'] = {REALMS[ri]['boss']: {'p10': pct(v, .1), 'p50': pct(v, .5), 'p90': pct(v, .9)} for ri, v in sorted(bs.items())}
    full = [r for r in avg_runs if len(r['blessings_at_realm_end']) >= 2]
    res['blessings_at_realm_end'] = {REALMS[i]['name']: smean(r['blessings_at_realm_end'][i] for r in avg_runs if len(r['blessings_at_realm_end']) > i) for i in range(3)}
    res['alliance_offered_by_realm2'] = sum(1 for r in full if r['alliance_offered_r2']) / max(1, len(full))
    shop = defaultdict(list)
    for r in avg_runs:
        for i, g in enumerate(r['gold_at_shop']):
            shop[i].append(g)
    res['gold_at_shop'] = {REALMS[i]['name']: {'p10': pct(v, .1), 'p50': pct(v, .5), 'p90': pct(v, .9)} for i, v in shop.items()}
    offered, taken = Counter(), Counter()
    for r in avg_runs:
        offered.update(r['rarity_offered'])
        taken.update(r['rarity_taken'])
    res['rarity_offered_share'] = {k: offered[k] / sum(offered.values()) for k in RARITIES}
    res['soma_per_full_run'] = statistics.mean(r['soma'] for r in avg_runs if r['victory']) if any(r['victory'] for r in avg_runs) else None

    # with a full Wheel of Karma
    res['full_wheel'] = {}
    for skill in ('novice', 'average', 'expert'):
        n = a.runs // 6
        runs = [play_run(rng, skill, full_wheel()) for _ in range(n)]
        res['full_wheel'][skill] = {'beat_lohapala': sum(1 for r in runs if r['bosses'] >= 1) / n, 'victory': sum(1 for r in runs if r['victory']) / n,
                                    'mean_punya': statistics.mean(r['punya'] for r in runs)}
        if skill == 'average':
            past2 = [r for r in runs if r['bosses'] >= 2]
            res['alliance_offered_by_realm2'] = sum(1 for r in past2 if r['alliance_offered_r2']) / max(1, len(past2))
            vic = [r for r in runs if r['victory']]
            res['blessings_full_run'] = statistics.mean(r['final_blessings'] for r in vic) if vic else None
            res['soma_per_full_run'] = statistics.mean(r['soma'] for r in vic) if vic else res['soma_per_full_run']

    # careers
    res['first_victory_cdf'], res['first_victory_median'], res['wheel_levels_at_victory'] = {}, {}, {}
    horizon = 120
    for skill in ('novice', 'average', 'expert'):
        firsts = []
        levels = []
        for _ in range(a.players):
            n, lv = career(rng, skill, horizon)
            firsts.append(n)
            levels.append(lv)
        cdf = [sum(1 for f in firsts if f is not None and f <= k) / a.players for k in range(1, horizon + 1)]
        res['first_victory_cdf'][skill] = cdf
        got = sorted(f for f in firsts if f is not None)
        res['first_victory_median'][skill] = got[len(firsts) // 2] if len(got) > len(firsts) // 2 else None
        res['wheel_levels_at_victory'][skill] = statistics.mean(levels)

    comp = [wheel_completion(rng, 'average') for _ in range(max(60, a.players // 10))]
    comp = sorted(c for c in comp if c)
    res['runs_to_full_wheel_average'] = {'p25': comp[len(comp) // 4], 'p50': comp[len(comp) // 2], 'p75': comp[3 * len(comp) // 4]} if comp else None
    wheel_total = sum(sum(EC['wheel']['costs'][: s['levels']]) * s.get('cost_multiplier', 1) for s in EC['wheel']['spokes'].values())
    res['wheel_total_cost'] = wheel_total
    forge = EC['forge']
    res['forge_total_cost'] = sum(forge['unlock_weapon'].values()) + 6 * 2 * forge['unlock_aspect'] + 6 * 3 * sum(forge['aspect_level_costs'])

    # targets
    T = B['targets']
    checks = []
    def chk(name, val, lo, hi):
        checks.append({'target': name, 'value': val, 'range': [lo, hi], 'pass': val is not None and lo <= val <= hi})
    for s, (lo, hi) in T['first_run_reach_boss'].items():
        chk(f'First run reaches Lohapala ({s})', res['no_upgrades'][s]['reach_lohapala'], lo, hi)
    for s, (lo, hi) in T['beat_lohapala_no_upgrades'].items():
        chk(f'Beats Lohapala with no upgrades ({s})', res['no_upgrades'][s]['beat_lohapala'], lo, hi)
    for s, (lo, hi) in T['victory_no_upgrades'].items():
        chk(f'Victory with no upgrades ({s})', res['no_upgrades'][s]['victory'], lo, hi)
    for s, (lo, hi) in T['runs_to_first_victory_median'].items():
        chk(f'Median runs to first victory ({s})', res['first_victory_median'][s], lo, hi)
    chk('Median gold at the first stall covers a lotus', res['gold_at_shop']['Paataala']['p50'] / EC['shop']['items']['lotus']['price'], 1.0, 3.0)
    chk('Blessings held at the end of a full run', res['blessings_full_run'], *T['blessings_full_run'])
    chk('Alliance offered by the end of Mahatala', res['alliance_offered_by_realm2'], *T['alliance_offered_by_realm_2_end'])
    t0, t1 = CB['targets']['combat_seconds']
    meds = [v['p50'] for v in res['combat_seconds'].values()]
    chk('Median chamber length, shortest (s)', min(meds), t0, t1)
    chk('Median chamber length, longest (s)', max(meds), t0, t1)
    b0, b1 = CB['targets']['boss_seconds']
    for bname, v in res['boss_seconds'].items():
        chk(f'Median boss fight, {bname} (s)', v['p50'], b0, b1)
    res['checks'] = checks
    json.dump(res, open(os.path.join(a.out, 'results.json'), 'w'), indent=1, default=lambda o: dict(o) if isinstance(o, Counter) else str(o))
    for sk, v in res['no_upgrades'].items():
        print('no upgrades', sk, {k: round(x, 3) for k, x in v.items()})
    for sk, v in res['full_wheel'].items():
        print('full wheel ', sk, {k: round(x, 3) for k, x in v.items()})
    for c in checks:
        v = c['value']
        vs = f'{v:.3f}' if isinstance(v, float) else str(v)
        print(f"{'PASS' if c['pass'] else 'FAIL'}  {c['target']}: {vs}  (target {c['range'][0]}-{c['range'][1]})")
    if not a.no_charts:
        charts(res, a.out)


if __name__ == '__main__':
    main()
