// Builds "Eternal Wars character bible.docx": the cast, their looks, roles, arcs and voices, with the character sheets.
const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, ImageRun, Table, TableRow, TableCell,
  WidthType, ShadingType, BorderStyle, LevelFormat, PageNumber, Footer, Header, TableOfContents, PageBreak,
} = require('docx');

const CH = 'a:/Coding/Projects/GameHub/assets-source/eternal-wars/characters';
const IMG = 'C:/Users/somap/AppData/Local/Temp/claude/s/922191086435/scratchpad/chars-web';
const OUT = process.argv[2];
const MODELS = fs.existsSync(path.join(__dirname, 'models.json')) ? JSON.parse(fs.readFileSync(path.join(__dirname, 'models.json'), 'utf8')) : [];

const FONT = 'Arial';
const INK = '1F1B2E';
const ACCENT = 'B3263E';
const CONTENT_W = 9026;
const IMG_W = 600;

const runs = (text, base = {}) =>
  String(text).split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((p) =>
    p.startsWith('**') && p.endsWith('**') ? new TextRun({ text: p.slice(2, -2), bold: true, ...base }) : new TextRun({ text: p, ...base }));
const P = (text, opts = {}) => new Paragraph({ children: runs(text), spacing: { after: 140, line: 300 }, ...opts });
const H1 = (text, pageBreak = false) => new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: pageBreak, children: [new TextRun(text)] });
const H2 = (text) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(text)] });
const bullet = (text) => new Paragraph({ numbering: { reference: 'bullets', level: 0 }, children: runs(text), spacing: { after: 80, line: 290 } });
const quote = (text) => new Paragraph({ indent: { left: 360 }, spacing: { after: 100, line: 290 }, border: { left: { style: BorderStyle.SINGLE, size: 18, color: 'E0B4BE', space: 8 } }, children: [new TextRun({ text, italics: true, color: '3D3650' })] });

function image(file, caption, { w = IMG_W, type } = {}) {
  const buf = fs.readFileSync(file);
  // read the pixel size from the file header (png or jpeg)
  let iw = 3, ih = 2;
  if (buf[0] === 0x89) { iw = buf.readUInt32BE(16); ih = buf.readUInt32BE(20); }
  else { let o = 2; while (o < buf.length) { const m = buf[o + 1]; const len = buf.readUInt16BE(o + 2); if (m >= 0xc0 && m <= 0xc3) { ih = buf.readUInt16BE(o + 5); iw = buf.readUInt16BE(o + 7); break; } o += 2 + len; } }
  const h = Math.round((w * ih) / iw);
  return [
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 120, after: 60 }, keepNext: true,
      children: [new ImageRun({ type: type || (buf[0] === 0x89 ? 'png' : 'jpg'), data: buf, transformation: { width: w, height: h }, altText: { title: caption, description: caption, name: path.basename(file) } })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 220 }, children: [new TextRun({ text: caption, italics: true, size: 18, color: '5C5670' })] }),
  ];
}
const sheet = (id, caption, opts) => image(path.join(IMG, `${id}.jpg`), caption, opts);

const border = { style: BorderStyle.SINGLE, size: 4, color: 'C9C4D6' };
const borders = { top: border, bottom: border, left: border, right: border };
function table(headers, rows, widths) {
  const total = widths.reduce((a, b) => a + b, 0);
  const w = widths.map((x) => Math.round((x * CONTENT_W) / total));
  w[w.length - 1] += CONTENT_W - w.reduce((a, b) => a + b, 0);
  const cell = (text, i, head) => new TableCell({
    borders, width: { size: w[i], type: WidthType.DXA },
    shading: head ? { fill: 'F1E6EA', type: ShadingType.CLEAR, color: 'auto' } : undefined,
    margins: { top: 80, bottom: 80, left: 120, right: 120 },
    children: [new Paragraph({ children: runs(text, head ? { bold: true, size: 19 } : { size: 19 }), spacing: { after: 0, line: 270 } })],
  });
  const out = [new Table({ width: { size: CONTENT_W, type: WidthType.DXA }, columnWidths: w,
    rows: [...(headers ? [new TableRow({ tableHeader: true, children: headers.map((h, i) => cell(h, i, true)) })] : []),
      ...rows.map((r) => new TableRow({ cantSplit: true, children: r.map((t, i) => cell(t, i, headers ? false : i === 0)) }))] })];
  out.push(new Paragraph({ spacing: { after: 160 }, children: [] }));
  return out;
}
const card = (rows) => table(null, rows, [2.1, 6.9]);

const PORTRAITS = { 'c01-hero-combat': 'portrait-hero', 'c02-vishasura': 'portrait-vishasura', 'c03-yama': 'portrait-yama', 'c04-chitragupta': 'portrait-chitragupta',
  'c05-mayasura': 'portrait-mayasura', 'c06-mahabali': 'portrait-mahabali', 'c07-indra': 'portrait-indra', 'c08-agni': 'portrait-agni', 'c09-varuna': 'portrait-varuna', 'c11-kadru': 'portrait-kadru' };

// ---------------------------------------------------------------- the cast
const CAST = [
  {
    group: 'The hero',
    id: 'c01-hero-combat', name: 'Amarendra Baahubali', title: 'The murdered prince',
    extra: () => [...sheet('06-character-sheet', 'Model sheet: four views and three expressions')],
    card: [
      ['Role in the game', 'The player character.'],
      ['Who he is', 'The prince of Mahishmati, loved by his people, betrayed and killed by the swordsman sworn to protect him. He wakes in the afterlife in the middle of a war that is not his.'],
      ['Personality', 'Just, warm and fearless; easy with ordinary people, unbending about what is right. In the afterlife grief and anger sit under the calm, and he has to master both.'],
      ['Look', 'Tall and powerful; long wavy black hair, full beard, bare chest, rudraksha beads, gold armlets and cuffs, a red silk sash with gold borders, white-cream dhoti, sandals, a long straight sword. In the afterlife thin golden scars glow where he was struck down, and his eyes carry a faint golden light.'],
      ['Signature', 'The red sash. It trails behind him when he runs and leaves a coral after-image when he dashes, so he is easy to find in any fight.'],
      ['Combat silhouette', 'A wide sword slash, a low forward dash, a lightning cast from the open palm, a two-handed charged slam.'],
    ],
    arc: 'Grief, then anger, then understanding. He refuses to serve either side of the war, and by the end of Part 1 he has become the balance both sides fear: a man who takes power from gods and demons alike and answers to neither.',
    lines: ['"I was a king\'s son. Here I am only a man with a sword. That is enough."', '"I do not fight for Order or for Chaos. I fight for whoever cannot."', '"Again, Yama? Then I will climb again."'],
  },
  {
    group: 'Guide and allies', id: 'c02-vishasura', name: 'Vishasura', title: 'The Asura guide',
    card: [
      ['Role in the game', 'His guide between realms. Appears at Asura shrines to give Asura blessings, and comments on each run.'],
      ['Who he is', 'A veteran of ages of the eternal war, tired of a fight that serves neither side. He sees in the prince a chance to break the cycle.'],
      ['Personality', 'Sardonic, blunt, protective; hopeful in secret and ashamed of it.'],
      ['Look', 'Tall and lean, slate-blue skin, long swept-back horns (the left one broken), matted hair bound with iron rings, ochre war-paint, ember-orange eyes, a tattered violet cloak, iron armlets, a glaive whose blade smoulders with violet ember.'],
      ['Signature', 'The broken horn and the violet ember glaive.'],
    ],
    arc: 'He begins by using the prince as a weapon against the Devas. He ends Part 1 standing beside him against his own kind.',
    lines: ['"Gods and demons, prince. Different crowns, same hunger."', '"You died well, I am told. Try to live better."'],
  },
  {
    group: 'Guide and allies', id: 'c05-mayasura', name: 'Mayasura', title: 'The architect of Tripura',
    card: [
      ['Role in the game', 'Met among the ruins of Tripura in Paataala; afterwards he moves into Yama\'s hall and keeps the weapon rack, unlocking and improving the prince\'s weapons.'],
      ['Who he is', 'The legendary builder of the Asuras, who raised the three flying cities of Tripura. The cities are ruins now, and so is he.'],
      ['Personality', 'Proud, gruff, a perfectionist, grieving. He softens for anyone who respects good work.'],
      ['Look', 'Old but powerful: barrel chest, burn-scarred forearms, worn-down horns, a copper circlet, a long white beard braided with copper beads, a leather smith\'s apron, a belt of gold and copper instruments, a great forging hammer.'],
      ['Signature', 'The crystal lens on its chain, and the hammer.'],
    ],
    arc: 'He built Lohapala to guard Tripura\'s gate. He asks the prince to give his iron guardian rest, and in return he forges for him.',
    lines: ['"I raised three cities into the sky. Now I mend swords for a dead prince. Hold still."', '"Lohapala was my finest work. Make his rest worthy of him."'],
  },
  {
    group: 'Guide and allies', id: 'c06-mahabali', name: 'Mahabali', title: 'The generous Asura king',
    card: [
      ['Role in the game', 'A wandering host who appears in some chambers and trades gifts for gems: the in-run shop.'],
      ['Who he is', 'The Asura king of Sutala, so generous that he gave away his kingdom and was loved for it.'],
      ['Personality', 'Jovial, open-handed, nostalgic; wise about losing everything.'],
      ['Look', 'Tall, broad, round-bellied, a big smile and a curled moustache, a tall golden crown, white and gold kasavu garments, many gold chains, a palm-leaf ceremonial parasol.'],
      ['Signature', 'The palm-leaf parasol and the laugh.'],
    ],
    arc: 'A warm counterweight to the war. He reminds the prince that a king is measured by what he gives, not by what he holds.',
    lines: ['"Take it, take it! A gift is only heavy for the one who keeps it."', '"I lost a kingdom once, and found I had more friends than land."'],
  },
  {
    group: 'The hall of Yama', id: 'c03-yama', name: 'Yama', title: 'Judge of the dead',
    card: [
      ['Role in the game', 'Lord of the hall where every run begins and every death ends. He speaks after each run, and his lines move the story forward.'],
      ['Who he is', 'The first mortal to die, who became the lord of death and the judge of every soul.'],
      ['Personality', 'Stern, fair, patient, with a very dry wit. Bound by law; troubled that this soul refuses to rest.'],
      ['Look', 'Large and imposing, blue-black skin with a green sheen, a heavy gold crown with a sun disc, red and maroon silk with gold borders, a rope noose in one hand and a mace-staff in the other; enthroned on a great carved water buffalo.'],
      ['Signature', 'The noose and the buffalo throne.'],
    ],
    arc: 'At first the prince is a problem to be filed. Slowly he becomes a soul Yama respects, and Yama begins to hint at why he was not allowed to rest.',
    lines: ['"Every soul comes to me once. You insist on coming back."', '"The war above is not my concern. You, unfortunately, are."'],
  },
  {
    group: 'The hall of Yama', id: 'c04-chitragupta', name: 'Chitragupta', title: 'Keeper of every record',
    card: [
      ['Role in the game', 'Keeps the record of every run: realms reached, enemies defeated, the book of creatures and characters.'],
      ['Who he is', 'Yama\'s scribe, who writes every deed of every life.'],
      ['Personality', 'Fussy, kind, delighted by anything irregular. The prince is his favourite irregularity.'],
      ['Look', 'Slight and middle-aged, a neat beard and a top knot, ink-stained fingers, saffron and cream robes full of pockets, reed pens, a brass inkpot on a chain, an armful of palm-leaf manuscripts.'],
      ['Signature', 'The armful of palm leaves.'],
    ],
    arc: 'Comic relief with a heart. His record of the prince keeps growing when it should have ended, and he is the first to say so.',
    lines: ['"Seventeen Asuras, one gatekeeper and a very rude Naga. Splendid. I will need more leaves."', '"Your record was finished. Now it keeps growing. Most irregular."'],
  },
  {
    group: 'The Devas', id: 'c07-indra', name: 'Indra', title: 'King of the Devas, final boss of Part 1',
    card: [
      ['Role in the game', 'Gives lightning blessings early in a run; the final boss of Part 1 in Svarga, fought from his storm cloud with Airavata charging the arena.'],
      ['Who he is', 'King of the gods, wielder of the vajra, rider of the white elephant Airavata; forever afraid of losing his throne.'],
      ['Personality', 'Proud and charismatic; generous to the useful and ruthless to threats.'],
      ['Look', 'Tall and imperious, golden skin, a towering crown, golden armour engraved with many open eyes, a deep blue cape lined with gold, the crackling vajra.'],
      ['Signature', 'The armour of a thousand eyes, and the vajra.'],
    ],
    arc: 'He courts the prince as a champion of Order. When the prince takes Asura blessings too and will not kneel, Indra sees a rival, and the climb ends at his throne.',
    lines: ['"Kneel to Order, prince, and Svarga will sing your name."', '"A man who will not choose a side is a storm I cannot command."'],
  },
  {
    group: 'The Devas', id: 'c08-agni', name: 'Agni', title: 'God of fire',
    card: [
      ['Role in the game', 'Gives fire blessings.'],
      ['Who he is', 'The god of fire, who carried the offerings of mortals to the gods for ages.'],
      ['Personality', 'Eager, playful and impatient; dangerous when bored. Fond of mortals, who fed him for ten thousand years.'],
      ['Look', 'Wiry, red-orange skin, hair of living flame with a second face glowing within it, small tongues of fire around his shoulders, a saffron dhoti, a flaming spear and a sacrificial ladle, a ram at his side.'],
      ['Signature', 'The hair of flame and the ram.'],
    ],
    arc: 'The friendliest of the Devas, and the first to doubt Indra.',
    lines: ['"Mortals fed me for ten thousand years. I never forget a good meal."', '"Burn brighter, prince! Ashes are only fire that gave up."'],
  },
  {
    group: 'The Devas', id: 'c09-varuna', name: 'Varuna', title: 'God of the waters, keeper of oaths',
    card: [
      ['Role in the game', 'Gives water blessings.'],
      ['Who he is', 'The god of the waters and of cosmic law, who judges those who break their oaths.'],
      ['Personality', 'Serene, distant, exacting. He understands the prince\'s death better than anyone, and it troubles him.'],
      ['Look', 'Blue-green skin, silver-white hair that flows like water, pearl and coral jewellery, a crown like a breaking wave, robes that ripple like water, a noose of glowing water; he rides a makara.'],
      ['Signature', 'The noose of water.'],
    ],
    arc: 'He reminds the prince that his killer kept an oath, and that oaths can be cruel. Through him the prince starts to understand his betrayal.',
    lines: ['"Your killer kept an oath. That is the cruelty of oaths."', '"Water remembers every shape it has held. So should you."'],
  },
  {
    group: 'Bosses', id: 'c10-lohapala', name: 'Lohapala', title: 'The Iron Gatekeeper of Tripura (boss of Paataala)',
    card: [
      ['Role in the game', 'The boss of Paataala.'],
      ['Who he is', 'An iron guardian built by Mayasura to guard the gate of Tripura, still guarding a city that is gone.'],
      ['Personality', 'Silent and relentless; a guardian that has outlived its purpose.'],
      ['Look', 'Three times human height; dark iron inlaid with gold temple carvings, a cracked serene mask, a furnace of molten gold in the chest, moss and glowing gems in the joints, a great chain weapon and an iron temple door for a shield.'],
      ['How he fights', 'Ground slams, a spinning chain sweep, and calls the warband of Tripura to his side.'],
    ],
    arc: 'When he falls, his mask cracks open and the furnace goes out. Mayasura thanks the prince for giving his work an ending.',
    lines: [],
  },
  {
    group: 'Bosses', id: 'c11-kadru', name: 'Kadru', title: 'Mother of Serpents (boss of Mahatala)',
    card: [
      ['Role in the game', 'The boss of Mahatala.'],
      ['Who she is', 'The mother of the Nagas, who in the old stories cursed her own children when they would not obey her.'],
      ['Personality', 'Tender and terrible; she loves by owning.'],
      ['Look', 'A regal woman above a vast coiling serpent tail of jade and turquoise, a crown of five cobra hoods, venom-green eyes, pearls and coral, a red coral trident.'],
      ['How she fights', 'Dives into the water and bursts out under the prince, sprays fans of venom, sweeps with her tail and calls her children.'],
    ],
    arc: 'She mirrors the queen mother whose word ended the prince\'s life. Facing her is the first time he faces that wound.',
    lines: ['"Every child of mine is mine forever. Even the ones I burn."', '"A mother\'s word killed you. Did you think mothers here are softer?"'],
  },
  {
    group: 'Memories of Mahishmati', id: 'c12-mahishmati', name: 'Sivagami, Devasena and Kattappa', title: 'The people he left behind',
    card: [
      ['Role in the game', 'Seen only as memories: short painted scenes between realms and dreams in Yama\'s hall. They drive the story\'s heart.'],
      ['Sivagami', 'The queen mother. Regal and stern in white and gold silk, regret in her eyes. Her word ended his life.'],
      ['Devasena', 'His wife. A fierce warrior princess in red and gold with her bow, proud and defiant.'],
      ['Kattappa', 'The old royal swordsman bound by an oath. Bald, grey-bearded, in plain dark armour with a long sword, his head bowed in guilt.'],
      ['Look in the game', 'They glow in faded gold light and dissolve at the edges into golden mist.'],
    ],
    arc: 'Every memory changes how the prince fights the war. Their final shape must follow the film\'s story.',
    lines: [],
  },
];

const ENEMIES = [
  { id: 'c13-enemies-paataala', name: 'Paataala: the Asura warband of Tripura', rows: [
    ['Spear thrower', 'Lean, purple-skinned, short horns, javelins on the back', 'Keeps its distance and throws spears along a line'],
    ['Shield brute', 'Huge, curled horns, a bronze shield with a snarling face, a studded club', 'Blocks from the front, then slams the ground'],
    ['Twin-blade dancer', 'Lithe, curved twin daggers, a flowing violet sash', 'Closes fast, slashes twice, then pauses'],
  ] },
  { id: 'c14-enemies-mahatala', name: 'Mahatala: the Nagas of the drowned temples', rows: [
    ['Naga warrior', 'An armoured torso on a green serpent tail, a cobra hood, spear and shield', 'Lunges along a line, spits venom'],
    ['Conch priestess', 'Sea-green robes and pearls, a glowing conch shell', 'Raises water geysers around the prince'],
    ['Naga hatchlings', 'Small serpents with tiny hoods', 'Swarm and bite'],
  ] },
  { id: 'c15-enemies-svarga', name: 'Svarga: the host of Indra', rows: [
    ['Deva guard', 'Golden armour, a sun shield, a long spear, a calm golden mask', 'Shield up, then a spear lunge'],
    ['Apsara archer', 'Pink and gold silks, a bow strung with light', 'Fans of three arrows'],
    ['Suparna', 'An eagle-winged warrior with an eagle head, talons and a curved sword', 'Swoops in along a line from the arena edge'],
  ] },
];

// ---------------------------------------------------------------- body
const body = [
  new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun('Eternal Wars')] }),
  new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: 'Character bible', size: 30, color: ACCENT, bold: true })] }),
  new Paragraph({ spacing: { after: 300 }, children: [new TextRun({ text: 'Draft, 20 December 2026', size: 20, color: '5C5670' })] }),
  ...sheet('c01-hero-combat', 'Amarendra Baahubali in combat'),
  new Paragraph({ children: [new PageBreak()] }),
  new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: 'Contents', bold: true, size: 34, color: ACCENT })] }),
  new TableOfContents('Contents', { hyperlink: true, headingStyleRange: '1-2' }),

  H1('The cast at a glance', true),
  P('Fifteen characters carry Part 1: the hero, his guide and allies, the two keepers of the hall of the dead, three Devas, two bosses and the three people he left behind, plus a squad of enemies for each realm.'),
  ...table(['Character', 'Side', 'Role in the game', 'Where he meets them'], [
    ['Amarendra Baahubali', 'Neither', 'The player', 'Everywhere'],
    ['Vishasura', 'Asura', 'Guide; Asura blessings', 'Between realms, at Asura shrines'],
    ['Mayasura', 'Asura', 'Weapon smith', 'The ruins of Tripura, then the hall'],
    ['Mahabali', 'Asura', 'Wandering trader', 'Chambers in every realm'],
    ['Yama', 'The court of the dead', 'Lord of the hall; the story', 'The hall of Yama'],
    ['Chitragupta', 'The court of the dead', 'Records and lore', 'The hall of Yama'],
    ['Indra', 'Deva', 'Lightning blessings; final boss', 'Blessing shrines; Svarga'],
    ['Agni', 'Deva', 'Fire blessings', 'Blessing shrines'],
    ['Varuna', 'Deva', 'Water blessings', 'Blessing shrines'],
    ['Lohapala', 'Asura construct', 'Boss of Paataala', 'The gate of Tripura'],
    ['Kadru', 'Naga', 'Boss of Mahatala', 'The deepest drowned temple'],
    ['Sivagami, Devasena, Kattappa', 'Mahishmati', 'Memories', 'Scenes between realms, dreams'],
  ], [2.6, 1.7, 2.5, 2.2]),
  ...image(path.join(__dirname, 'cast-map.png'), 'How the cast connects to the prince, and the four threads that tie them together', { type: 'png' }),

  H1('Sides of the war', true),
  ...table(['Side', 'What they want', 'How they see the prince'], [
    ['Devas (Order)', 'To hold the realms as they are, under Indra', 'A champion to recruit, then a threat to crush'],
    ['Asuras (Chaos)', 'To break Order and take the high realms', 'A weapon against the Devas; to a few, a hope'],
    ['Nagas', 'To keep the deep places and their treasures', 'A trespasser'],
    ['The court of the dead', 'That every soul rests, and the law of death holds', 'An irregularity that will not stay filed'],
    ['Mahishmati', 'Nothing now: they are memories', 'The life that was taken from him'],
  ], [2, 3.6, 3.4]),
  H2('Threads that tie the cast'),
  bullet('**Mothers.** Sivagami, whose word ended his life, and Kadru, the serpent mother who owns what she loves.'),
  bullet('**Oaths.** Kattappa, who killed him to keep an oath, and Varuna, the god who judges oaths.'),
  bullet('**Order and Chaos.** Indra, who wants him kneeling, and Vishasura, who wants him free.'),
  bullet('**Makers.** Mayasura and the iron guardian he built, still guarding a city that is gone.'),
];

let lastGroup = null;
for (const c of CAST) {
  const first = c.group !== lastGroup;
  if (first) { body.push(H1(c.group, true)); lastGroup = c.group; }
  body.push(new Paragraph({ heading: HeadingLevel.HEADING_2, pageBreakBefore: !first, children: [new TextRun(`${c.name}: ${c.title}`)] }));
  body.push(...sheet(c.id, `${c.name}: character sheet`));
  body.push(...card(c.card));
  body.push(P(`**Arc.** ${c.arc}`));
  if (c.lines.length) {
    body.push(new Paragraph({ spacing: { before: 60, after: 80 }, children: [new TextRun({ text: 'Voice', bold: true })] }));
    for (const l of c.lines) body.push(quote(l));
  }
  if (c.extra) body.push(...c.extra());
  const pid = PORTRAITS[c.id];
  if (pid && fs.existsSync(path.join(IMG, `${pid}.jpg`))) body.push(...sheet(pid, `${c.name}: dialogue portrait`, { w: 330 }));
}

body.push(H1('Enemies', true));
body.push(P('Each realm has its own squad of three, built to teach one lesson: Paataala teaches reading attacks, Mahatala teaches movement, Svarga teaches handling attacks from range and from the air.'));
for (const e of ENEMIES) {
  body.push(H2(e.name));
  body.push(...sheet(e.id, e.name));
  body.push(...table(['Enemy', 'Look', 'How it fights'], e.rows, [2, 4, 3]));
}

body.push(H1('Art style and readability', true));
body.push(P('Every character is drawn as hand-made concept art: clean inked line art with a heavier outer contour, a flat colour pass with two or three brush-stroke shading steps, and detail kept to the face, hands and key ornaments. No glow, airbrush or glossy shine.'));
body.push(P('The silhouette test below shows each character as a solid shape, large and at about the size they will appear under the game camera. Every character reads from shape alone, except the three tall robed figures (the prince, Indra and Varuna), who are told apart by colour: red, electric blue and teal.'));
if (fs.existsSync(path.join(IMG, 'silhouette-test.jpg'))) body.push(...image(path.join(IMG, 'silhouette-test.jpg'), 'Silhouette test: the cast as solid shapes'));
body.push(H1('Open questions', true));
body.push(bullet('Vishasura\'s final design, and how much of the film\'s afterlife story Part 1 can follow.'));
body.push(bullet('Sivagami, Devasena and Kattappa: how and when each appears, in line with the film.'));
body.push(bullet('Who stands behind the war in Part 2.'));
body.push(bullet('Voices for every speaking character.'));
body.push(bullet('3D models for every character, built from these sheets once the designs are signed off.'));

const doc = new Document({
  creator: 'Jalebi Games', title: 'Eternal Wars character bible', features: { updateFields: true },
  styles: {
    default: { document: { run: { font: FONT, size: 22, color: INK } } },
    paragraphStyles: [
      { id: 'Title', name: 'Title', basedOn: 'Normal', next: 'Normal', run: { font: FONT, size: 64, bold: true, color: INK }, paragraph: { spacing: { before: 0, after: 80 }, keepNext: true } },
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 34, bold: true, color: ACCENT }, paragraph: { spacing: { before: 300, after: 160 }, keepNext: true, outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 26, bold: true, color: INK }, paragraph: { spacing: { before: 240, after: 120 }, keepNext: true, outlineLevel: 1 } },
    ],
  },
  numbering: { config: [{ reference: 'bullets', levels: [{ level: 0, format: LevelFormat.BULLET, text: '\u2022', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 300 } } } }] }] },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } } },
    headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: 'Eternal Wars · character bible · draft', size: 16, color: '8A849C' })] })] }) },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: '8A849C' })] })] }) },
    children: body,
  }],
});
Packer.toBuffer(doc).then((buf) => { fs.writeFileSync(OUT, buf); console.log('wrote', OUT, buf.length); });
