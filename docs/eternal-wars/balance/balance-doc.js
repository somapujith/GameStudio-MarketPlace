// Builds "Eternal Wars systems and balance.docx" from docs/eternal-wars/balance/balance.json + results/results.json + the charts.
const fs = require('fs');
const path = require('path');
const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, ImageRun, Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle, LevelFormat, PageNumber, Footer, Header, TableOfContents, PageBreak } = require('docx');

const DIR = 'a:/Coding/Projects/GameHub/docs/eternal-wars/balance';
const B = JSON.parse(fs.readFileSync(path.join(DIR, 'balance.json'), 'utf8'));
const R = JSON.parse(fs.readFileSync(path.join(DIR, 'results', 'results.json'), 'utf8'));
const OUT = process.argv[2];
const FONT = 'Arial', INK = '1F1B2E', ACCENT = 'B3263E', CONTENT_W = 9026;

const pc = (x, d = 0) => `${(100 * x).toFixed(d)}%`;
const n0 = (x) => Math.round(x).toLocaleString('en-IN');
const runs = (text, base = {}) => String(text).split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((p) => (p.startsWith('**') && p.endsWith('**') ? new TextRun({ text: p.slice(2, -2), bold: true, ...base }) : new TextRun({ text: p, ...base })));
const P = (t, o = {}) => new Paragraph({ children: runs(t), spacing: { after: 140, line: 300 }, ...o });
const H1 = (t, br = true) => new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: br, children: [new TextRun(t)] });
const H2 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(t)] });
const bullet = (t) => new Paragraph({ numbering: { reference: 'bullets', level: 0 }, children: runs(t), spacing: { after: 80, line: 290 } });
const formula = (t) => new Paragraph({ indent: { left: 360 }, spacing: { before: 60, after: 160 }, shading: { fill: 'F4F1F7', type: ShadingType.CLEAR, color: 'auto' }, children: [new TextRun({ text: t, font: 'Consolas', size: 20 })] });
const border = { style: BorderStyle.SINGLE, size: 4, color: 'C9C4D6' };
const borders = { top: border, bottom: border, left: border, right: border };
function table(headers, rows, widths) {
  const tot = widths.reduce((a, b) => a + b, 0);
  const w = widths.map((x) => Math.round((x * CONTENT_W) / tot));
  w[w.length - 1] += CONTENT_W - w.reduce((a, b) => a + b, 0);
  const cell = (t, i, head) => new TableCell({ borders, width: { size: w[i], type: WidthType.DXA }, shading: head ? { fill: 'F1E6EA', type: ShadingType.CLEAR, color: 'auto' } : undefined, margins: { top: 70, bottom: 70, left: 110, right: 110 },
    children: [new Paragraph({ alignment: i > 0 && /^[\d.,%x+\-–\s/()]+$|^(PASS|FAIL)$/.test(String(t)) ? AlignmentType.RIGHT : AlignmentType.LEFT, children: runs(String(t), head ? { bold: true, size: 18 } : { size: 18 }), spacing: { after: 0, line: 260 } })] });
  return [new Table({ width: { size: CONTENT_W, type: WidthType.DXA }, columnWidths: w, rows: [new TableRow({ tableHeader: true, children: headers.map((h, i) => cell(h, i, true)) }), ...rows.map((r) => new TableRow({ cantSplit: true, children: r.map((t, i) => cell(t, i, false)) }))] }), new Paragraph({ spacing: { after: 160 }, children: [] })];
}
function chart(file, caption) {
  const buf = fs.readFileSync(path.join(DIR, 'results', file));
  const iw = buf.readUInt32BE(16), ih = buf.readUInt32BE(20);
  return [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 100, after: 40 }, keepNext: true, children: [new ImageRun({ type: 'png', data: buf, transformation: { width: 600, height: Math.round((600 * ih) / iw) }, altText: { title: caption, description: caption, name: file } })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 220 }, children: [new TextRun({ text: caption, italics: true, size: 18, color: '5C5670' })] })];
}

const run = B.run, bl = B.blessings, cb = B.combat, ec = B.economy;
const realms = run.realms;
const totalCombat = realms.reduce((a, r) => a + r.chambers, 0);
const checks = R.checks;
const passed = checks.filter((c) => c.pass).length;
const fmtVal = (v) => (typeof v === 'number' ? (v <= 1.0001 && v >= 0 && !Number.isInteger(v) ? pc(v, 1) : Number.isInteger(v) ? String(v) : v.toFixed(1)) : String(v));
const fmtRange = (r) => (r[1] <= 1 ? `${pc(r[0])}–${pc(r[1])}` : `${r[0]}–${r[1]}`);

const body = [
  new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun('Eternal Wars')] }),
  new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: 'Systems and balance', size: 30, color: ACCENT, bold: true })] }),
  new Paragraph({ spacing: { after: 300 }, children: [new TextRun({ text: 'Draft, 20 December 2026', size: 20, color: '5C5670' })] }),
  P(`Every number in Eternal Wars comes from one file, balance.json, and is checked by simulate.py, which plays ${n0(R.runs)} single runs and ${n0(R.players)} whole player careers for each skill level. **${passed} of ${checks.length} design targets pass.**`),
  ...table(['Design target', 'Result', 'Target', ''], checks.map((c) => [c.target, fmtVal(c.value), fmtRange(c.range), c.pass ? 'PASS' : 'FAIL']), [5.4, 1.3, 1.6, 0.9]),
  P('Skill levels: a novice takes 1.42x the damage of an average player, an expert 0.65x. Each run also varies by a random "form" factor (good and bad days), and players improve by 0.5% a run, to a floor of 80%.'),
  new Paragraph({ children: [new PageBreak()] }),
  new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: 'Contents', bold: true, size: 34, color: ACCENT })] }),
  new TableOfContents('Contents', { hyperlink: true, headingStyleRange: '1-2' }),

  H1('Run structure'),
  P(`A full run is ${totalCombat} combat chambers in three realms, a boss at the end of each realm, and a Mahabali stall in each realm: ${totalCombat + 2 * realms.length} stops, about 15-25 minutes. A sacred spring between realms heals ${pc(run.realm_entry_heal)} of max health.`),
  ...table(['Realm', 'Combat chambers', 'Stall after chamber', 'Elite chance', 'Boss'], realms.map((r) => [r.name, String(r.chambers), String(r.shop_after), `${pc(r.elite_chance)} from chamber ${r.elite_from}`, r.boss[0].toUpperCase() + r.boss.slice(1)]), [1.6, 1.6, 1.8, 2.4, 1.6]),
  H2('Doors'),
  P(`After a clear, ${Object.entries(run.doors.count_weights).map(([k, v]) => `${k} door${k === '1' ? '' : 's'} ${pc(v)}`).join(', ')} of the time: on average **${R.door_mean_choices.toFixed(2)} choices**. Each door's reward is drawn by weight without repeats, so one choice never shows the same reward twice.`),
  ...table(['Reward', 'Weight', 'Chance it is behind at least one door (exact)'], Object.entries(run.reward_weights).map(([k, w]) => [k[0].toUpperCase() + k.slice(1), String(w), pc(R.door_type_exact[k], 1)]), [3, 1.5, 4.5]),
  formula('P(type t among k doors) = sum over ordered draws of the product of w_i / (W - w_drawn so far), mixed over k = 1, 2, 3'),
  bullet(`**Lotus** weight rises with missing health: x(1 + ${run.reward_rules.lotus_weight_per_missing_health} x missing fraction).`),
  bullet(`**Pity:** after ${run.reward_rules.blessing_pity_after_choices} choices without a blessing door, the next choice always offers one.`),
  bullet(`**Forge embers:** from chamber ${run.reward_rules.forge_from_chamber}, at most ${run.reward_rules.forge_max_per_realm} per realm and ${run.reward_rules.forge_max_per_run} per run. **Ashtadhatu** doors only from realm ${run.reward_rules.ashtadhatu_from_realm}.`),
  bullet(`**Elite doors** (an iron crown on the gate): ${cb.budget ? '1.5x' : ''} the enemies, double the reward, and best-of-two rarity on blessings.`),

  H1('Blessings'),
  P(`Four givers: Indra, Agni and Varuna for the Devas (weight 1 each) and Vishasura for the Asuras (weight ${bl.givers.vishasura.weight}), so **${pc(bl.givers.vishasura.weight / Object.values(bl.givers).reduce((a, g) => a + g.weight, 0))} of blessing doors are Asura**. Each giver has ${bl.pool_per_giver.slot} slot blessings (strike, special, cast, dash), ${bl.pool_per_giver.passive} passives, ${bl.pool_per_giver.upgraded} upgraded blessings and 1 legendary; each Deva giver also has ${bl.alliances_per_deva_giver} alliance blessings with Vishasura. **${4 * 11 + 3 * bl.alliances_per_deva_giver} blessings in all.**`),
  H2('The offer'),
  P('Every shrine shows three cards: two from the door\'s giver and one from the other side of the war, so each pick is a choice between Order and Chaos. Cards are drawn by weight from what the prince may take:'),
  ...table(['Card', 'Weight', 'Can appear when'], [
    ['Slot blessing, slot empty', String(bl.card_weights.slot_empty), 'Always'],
    ['Slot blessing, slot held by another giver', String(bl.card_weights.slot_filled_other_giver), 'It would replace the held one'],
    ['Passive', String(bl.card_weights.passive), 'Not yet held'],
    ['Upgraded', String(bl.card_weights.upgraded), "The giver's blessing in that slot is held"],
    ['Legendary', String(bl.card_weights.legendary), 'Any 2 of the giver\'s blessings are held'],
    ['Alliance', String(bl.card_weights.alliance), 'One blessing from each of the two givers is held'],
  ], [3.4, 1.2, 4.4]),
  H2('Rarity'),
  P('Each card rolls its rarity. The odds shift towards the rarer kinds the deeper the chamber:'),
  formula(`P(rare) = ${bl.rarity.base.rare} + ${bl.rarity.per_depth.rare} x depth   P(epic) = ${bl.rarity.base.epic} + ${bl.rarity.per_depth.epic} x depth   P(divine) = ${bl.rarity.base.divine} + ${bl.rarity.per_depth.divine} x depth   P(common) = the rest`),
  ...table(['Chamber', 'Common', 'Rare', 'Epic', 'Divine'], Object.entries(R.rarity_by_depth).map(([d, p]) => [d, pc(p.common, 1), pc(p.rare, 1), pc(p.epic, 1), pc(p.divine, 1)]), [1.6, 1.8, 1.8, 1.8, 1.8]),
  ...chart('rarity.png', 'Rarity odds per card by chamber'),
  P(`Power by rarity: Common x${bl.rarity.multiplier.common}, Rare x${bl.rarity.multiplier.rare}, Epic x${bl.rarity.multiplier.epic}, Divine x${bl.rarity.multiplier.divine}. Across all simulated offers, cards came up ${['common', 'rare', 'epic', 'divine'].map((k) => `${pc(R.rarity_offered_share[k], 1)} ${k}`).join(', ')} (legendary and alliance cards count as divine and epic).`),
  H2('Levels and Soma'),
  formula(`bonus(L) = ${bl.levels.first_step} x (1 - ${bl.levels.decay}^(L - 1)) / (1 - ${bl.levels.decay})`),
  ...table(['Level', ...[2, 3, 4, 5, 6, 8, 10].map(String)], [['Extra power', ...[2, 3, 4, 5, 6, 8, 10].map((l) => `+${pc(R.level_bonus[String(l)])}`)]], [1.6, 1, 1, 1, 1, 1, 1, 1]),
  P(`An average full run takes about ${R.soma_per_full_run ? R.soma_per_full_run.toFixed(1) : 'n/a'} Soma. Blessings held at the end of each realm, average player: ${Object.entries(R.blessings_at_realm_end).map(([k, v]) => `${k} ${v ? v.toFixed(1) : '-'}`).join(', ')}. An alliance is offered by the end of Mahatala in **${pc(R.alliance_offered_by_realm2)}** of runs that get there.`),

  H1('Combat numbers'),
  P(`The Khadga deals 12 + 12 + 28 = 52 damage per 0.95 s combo; at about 55% of the time attacking that is **${cb.player.dps} effective damage per second**. The prince has ${cb.player.health} health.`),
  formula(`enemy budget B = ${cb.budget.base} + ${cb.budget.per_chamber} x chamber   (x${run.elite.budget_multiplier} for elite doors)`),
  formula(`enemy health = B x ${cb.hp_per_point} x realm factor (${cb.realm_hp_factor.join(' / ')})`),
  formula(`seconds = enemy health / (${cb.player.dps} x power) + waves x ${cb.waves.seconds_per_wave} s   (waves = B / ${cb.waves.points_per_wave}, rounded up)`),
  formula('damage taken = seconds x pressure(realm) x skill x defence x form x noise'),
  ...table(['Enemy', 'Budget points', 'Health in Paataala', 'in Mahatala', 'in Svarga'], Object.entries(cb.enemy_points).map(([k, p]) => [k, String(p), n0(p * cb.hp_per_point * cb.realm_hp_factor[0]), n0(p * cb.hp_per_point * cb.realm_hp_factor[1]), n0(p * cb.hp_per_point * cb.realm_hp_factor[2])]), [2, 1.6, 1.8, 1.8, 1.8]),
  ...table(['Realm', 'Pressure (health lost per second of fighting)', 'Boss', 'Boss health', 'Boss pressure'], realms.map((r, i) => [r.name, String(cb.pressure[i]), r.boss, n0(cb.bosses[r.boss].health), `x${cb.bosses[r.boss].pressure_multiplier}`]), [1.5, 3.2, 1.4, 1.4, 1.5]),
  ...chart('fight-length.png', 'Fight length per chamber, average player'),
  P(`Boss fights, median seconds for an average player: ${Object.entries(R.boss_seconds).map(([k, v]) => `${k} ${Math.round(v.p50)} s (10-90%: ${Math.round(v.p10)}-${Math.round(v.p90)} s)`).join('; ')}.`),

  H1('Difficulty and survival'),
  ...chart('survival.png', 'Survival through a first run with no upgrades'),
  ...table(['First run, no upgrades', 'Novice', 'Average', 'Expert'], [
    ['Reaches Lohapala', ...['novice', 'average', 'expert'].map((s) => pc(R.no_upgrades[s].reach_lohapala))],
    ['Beats Lohapala', ...['novice', 'average', 'expert'].map((s) => pc(R.no_upgrades[s].beat_lohapala))],
    ['Beats Kadru', ...['novice', 'average', 'expert'].map((s) => pc(R.no_upgrades[s].beat_kadru))],
    ['Beats Indra (victory)', ...['novice', 'average', 'expert'].map((s) => pc(R.no_upgrades[s].victory, 1))],
    ['Punya earned (mean)', ...['novice', 'average', 'expert'].map((s) => n0(R.no_upgrades[s].mean_punya))],
  ], [3.4, 1.8, 1.8, 1.8]),
  ...table(['With the full Wheel of Karma', 'Novice', 'Average', 'Expert'], [
    ['Beats Lohapala', ...['novice', 'average', 'expert'].map((s) => pc(R.full_wheel[s].beat_lohapala))],
    ['Victory', ...['novice', 'average', 'expert'].map((s) => pc(R.full_wheel[s].victory))],
  ], [3.4, 1.8, 1.8, 1.8]),

  H1('Economy'),
  ...table(['Point', 'Per chamber (by realm)', 'Door reward (by realm)', 'Boss (by realm)', 'Kept'], [
    ['Punya', ec.punya.per_chamber.join(' / '), ec.punya.door.join(' / '), `${ec.punya.boss.join(' / ')} (+${ec.punya.first_boss_bonus} first kill)`, 'Yes'],
    ['Gold', ec.gold.per_chamber.join(' / '), ec.gold.door.join(' / '), '-', 'No'],
    ['Ashtadhatu', '-', `${ec.ashtadhatu.door} (from realm 2)`, `${ec.ashtadhatu.boss.join(' / ')} (+${ec.ashtadhatu.first_boss_bonus.join(' / ')} first kill)`, 'Yes'],
  ], [1.6, 2, 2, 2.4, 1]),
  H2("Mahabali's stall"),
  ...table(['Item', 'Price in Paataala', 'Mahatala (x1.2)', 'Svarga (x1.4)'], Object.entries(ec.shop.items).map(([k, it]) => [k[0].toUpperCase() + k.slice(1), String(it.price), n0(it.price * 1.2), n0(it.price * 1.4)]), [2.4, 2.2, 2.2, 2.2]),
  P(`Gold in hand at each stall, average player (median, 10-90%): ${Object.entries(R.gold_at_shop).map(([k, v]) => `${k} ${Math.round(v.p50)} (${Math.round(v.p10)}-${Math.round(v.p90)})`).join('; ')}. The first stall always buys a lotus, often a blessing too; never everything.`),
  H2('The Wheel of Karma'),
  P(`Base costs per level: ${ec.wheel.costs.join(', ')} Punya. The safety nets cost more: Vitality x${ec.wheel.spokes.vitality.cost_multiplier}, Second life x${ec.wheel.spokes.second_life.cost_multiplier}. The whole Wheel costs **${n0(R.wheel_total_cost)} Punya**; an average player completes it in about **${R.runs_to_full_wheel_average ? R.runs_to_full_wheel_average.p50 : '-'} runs** (middle half ${R.runs_to_full_wheel_average ? `${R.runs_to_full_wheel_average.p25}-${R.runs_to_full_wheel_average.p75}` : '-'}).`),
  ...table(['Spoke', 'Levels', 'Full cost', 'Deva side', 'Asura side'], Object.entries(ec.wheel.spokes).map(([k, s]) => [k.replace('_', ' '), String(s.levels), n0(ec.wheel.costs.slice(0, s.levels).reduce((a, b) => a + b, 0) * (s.cost_multiplier || 1)), s.deva, s.asura]), [1.5, 0.8, 1.1, 2.9, 2.7]),
  H2("Mayasura's forge"),
  P(`Unlocks: ${Object.entries(ec.forge.unlock_weapon).map(([k, v]) => `${k} ${v}`).join(', ')} Ashtadhatu. Each further aspect ${ec.forge.unlock_aspect}; aspect levels ${ec.forge.aspect_level_costs.join(' / ')}. Everything costs ${R.forge_total_cost} Ashtadhatu, a long-tail goal well past the first victory.`),

  H1('Progression across runs'),
  ...chart('first-victory.png', 'First victory over Indra, by runs played'),
  ...table(['', 'Novice', 'Average', 'Expert'], [
    ['Median runs to first victory', ...['novice', 'average', 'expert'].map((s) => String(R.first_victory_median[s] ?? '-'))],
    ['Wheel levels owned at that point (mean)', ...['novice', 'average', 'expert'].map((s) => R.wheel_levels_at_victory[s].toFixed(1))],
  ], [3.6, 1.8, 1.8, 1.8]),
  P('The curve has the intended shape: early deaths are short and teach, each run buys a Wheel level or two, and the first victory arrives after real growth, not on run one.'),

  H1('Method and limits'),
  bullet(`**Monte Carlo:** ${n0(R.runs)} single runs per skill group (average player ${n0(R.runs)}, novice and expert a third each), ${n0(R.players)} careers per skill level, fixed random seed, so results are repeatable.`),
  bullet('**Exact where possible:** door odds, rarity odds and level bonuses are computed exactly, not simulated.'),
  bullet('**What the model simplifies:** fights are modelled as time x pressure, not as individual attacks; the player picks rewards with a sensible fixed priority; the Wheel is bought in a fixed order. Playtests will refine pressure, budgets and skill factors; the file and the simulator make each change a one-line edit and a 90-second check.'),
  bullet('**How to rerun:** python docs/eternal-wars/balance/simulate.py (40,000 runs, about 2 minutes). It prints every target as PASS or FAIL and redraws the charts.'),
];

const doc = new Document({
  creator: 'Jalebi Games', title: 'Eternal Wars systems and balance', features: { updateFields: true },
  styles: { default: { document: { run: { font: FONT, size: 22, color: INK } } }, paragraphStyles: [
    { id: 'Title', name: 'Title', basedOn: 'Normal', next: 'Normal', run: { font: FONT, size: 64, bold: true, color: INK }, paragraph: { spacing: { before: 0, after: 80 }, keepNext: true } },
    { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 34, bold: true, color: ACCENT }, paragraph: { spacing: { before: 300, after: 160 }, keepNext: true, outlineLevel: 0 } },
    { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 26, bold: true, color: INK }, paragraph: { spacing: { before: 240, after: 120 }, keepNext: true, outlineLevel: 1 } }] },
  numbering: { config: [{ reference: 'bullets', levels: [{ level: 0, format: LevelFormat.BULLET, text: '\u2022', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 300 } } } }] }] },
  sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } } },
    headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: 'Eternal Wars · systems and balance · draft', size: 16, color: '8A849C' })] })] }) },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: '8A849C' })] })] }) },
    children: body }],
});
Packer.toBuffer(doc).then((buf) => { fs.writeFileSync(OUT, buf); console.log('wrote', OUT, buf.length); });
