// Builds "Eternal Wars game design document.docx" from the same content as the Claude Doc draft.
const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, ImageRun, Table, TableRow, TableCell,
  WidthType, ShadingType, BorderStyle, LevelFormat, PageNumber, Footer, Header, TableOfContents, PageBreak,
} = require('docx');

const IMG = 'C:/Users/somap/AppData/Local/Temp/claude/s/922191086435/scratchpad/doc-images';
const DIAGRAM = path.join(__dirname, 'run-loop.png');
const OUT = process.argv[2];

const FONT = 'Arial';
const INK = '1F1B2E';
const ACCENT = 'B3263E'; // deep coral-red, readable on white
const CONTENT_W = 9026; // A4 width 11906 - 2 x 1440 margins (DXA)
const IMG_W = 600; // px at 96 dpi = 6.25 in

// ---------- helpers
const runs = (text, base = {}) => {
  // **bold** spans inside a string
  const out = [];
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  for (const p of parts) {
    if (p.startsWith('**') && p.endsWith('**')) out.push(new TextRun({ text: p.slice(2, -2), bold: true, ...base }));
    else out.push(new TextRun({ text: p, ...base }));
  }
  return out;
};
const P = (text, opts = {}) => new Paragraph({ children: runs(text), spacing: { after: 140, line: 300 }, ...opts });
const H1 = (text) => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(text)] });
const H2 = (text) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(text)] });
const bullet = (text) => new Paragraph({ numbering: { reference: 'bullets', level: 0 }, children: runs(text), spacing: { after: 80, line: 290 } });
const numbered = (text) => new Paragraph({ numbering: { reference: 'steps', level: 0 }, children: runs(text), spacing: { after: 80, line: 290 } });
const task = (text) => new Paragraph({ numbering: { reference: 'tasks', level: 0 }, children: runs(text), spacing: { after: 80, line: 290 } });

function image(file, caption, { w = IMG_W, ratio = 2 / 3, type = 'jpg' } = {}) {
  const h = Math.round(w * ratio);
  return [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 120, after: 60 },
      keepNext: true,
      children: [new ImageRun({ type, data: fs.readFileSync(file), transformation: { width: w, height: h }, altText: { title: caption, description: caption, name: path.basename(file) } })],
    }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: caption, italics: true, size: 18, color: '5C5670' })] }),
  ];
}
const img = (name, caption, opts) => image(path.join(IMG, `${name}.jpg`), caption, opts);

const border = { style: BorderStyle.SINGLE, size: 4, color: 'C9C4D6' };
const borders = { top: border, bottom: border, left: border, right: border };
function table(headers, rows, widths) {
  const total = widths.reduce((a, b) => a + b, 0);
  const scale = CONTENT_W / total;
  const w = widths.map((x) => Math.round(x * scale));
  w[w.length - 1] += CONTENT_W - w.reduce((a, b) => a + b, 0);
  const cell = (text, i, head) =>
    new TableCell({
      borders,
      width: { size: w[i], type: WidthType.DXA },
      shading: head ? { fill: 'F1E6EA', type: ShadingType.CLEAR, color: 'auto' } : undefined,
      margins: { top: 80, bottom: 80, left: 120, right: 120 },
      children: [new Paragraph({ children: runs(text, head ? { bold: true, size: 19 } : { size: 19 }), spacing: { after: 0, line: 270 } })],
    });
  return [
    new Table({
      width: { size: CONTENT_W, type: WidthType.DXA },
      columnWidths: w,
      rows: [
        new TableRow({ tableHeader: true, children: headers.map((h, i) => cell(h, i, true)) }),
        ...rows.map((r) => new TableRow({ cantSplit: true, children: r.map((t, i) => cell(t, i, false)) })),
      ],
    }),
    new Paragraph({ spacing: { after: 160 }, children: [] }),
  ];
}

// ---------- content
const body = [
  new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun('Eternal Wars')] }),
  new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: 'Game design document', size: 30, color: ACCENT, bold: true })] }),
  new Paragraph({ spacing: { after: 360 }, children: [new TextRun({ text: 'Draft, 20 December 2026', size: 20, color: '5C5670' })] }),
  ...img('12-title-key-art', 'The title screen: the prince between the two sides of the war'),
  new Paragraph({ children: [new PageBreak()] }),
  new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: 'Contents', bold: true, size: 34, color: ACCENT })] }),
  new TableOfContents('Contents', { hyperlink: true, headingStyleRange: '1-2' }),
  new Paragraph({ children: [new PageBreak()] }),

  H1('Overview'),
  P('Eternal Wars is an isometric action game in which Amarendra Baahubali, murdered in Mahishmati, fights his way up through the fourteen realms of the afterlife. Each run climbs realm by realm and chamber by chamber. Every death returns him to the hall of Yama, stronger for the next attempt.'),
  ...table(['Item', 'Detail'], [
    ['Source', 'Baahubali: The Eternal War'],
    ['Genre', 'Isometric action roguelite, single player'],
    ['Camera', 'Fixed overhead three-quarter view, one chamber at a time'],
    ['Platform', 'Browser on desktop and phone, on Jalebi Games'],
    ['Engine', 'Three.js'],
    ['Look', 'Hand-painted 3D: brushwork, halftone dots, dusk light'],
  ], [2, 5]),
  H2('Design pillars'),
  bullet("**Every fight picks a side.** Devas and Asuras both offer blessings. Which ones the prince accepts shapes his powers and his alliances."),
  bullet("**Death is progress.** Each death sends him back to Yama's hall with what he earned, so the next run reaches further."),
  bullet('**A painted world.** Every frame should look like a painting from the film, rendered live.'),
  bullet('**Fast and readable.** Short chambers, clear warnings before every enemy attack, and a dash that always gets him out.'),

  H1('Story and setting'),
  P("The game begins where the prince's life ends. Betrayed and killed in Mahishmati, he wakes in the afterlife, grieving for the family he left behind. There the Devas (Order) and the Asuras (Chaos) fight an eternal war across fourteen realms, and he is pulled into it."),
  P('He cannot win by serving one side. To restore balance he forges an unlikely alliance, taking power from gods and demons alike, and climbs from the lowest realm toward the throne of the Devas.'),
  H2('The fourteen realms'),
  P('Seven realms lie above the earth and seven below it. A run starts in the lowest and climbs.'),
  ...table(['Realm', 'Where it sits', 'In the game'], [
    ['Paataala', 'Lowest of the lower realms', 'Realm 1: the ruins of Tripura'],
    ['Mahatala', 'Lower realm, home of the many-hooded Nagas', 'Realm 2: drowned serpent temples'],
    ['Svarga', 'Upper realm, the city of Indra', 'Realm 3: the cloud palaces and the final boss'],
    ['The other eleven', 'Between and above', 'Later updates'],
  ], [2, 3.5, 3.5]),
  H2('Characters'),
  ...table(['Character', 'Who they are', 'Role in the game'], [
    ['Amarendra Baahubali', 'The murdered prince', 'The player'],
    ['Yama', 'Judge of the dead', 'Keeps the hall where every run starts'],
    ['Chitragupta', "Keeper of every soul's record", "Records each run and the prince's progress"],
    ['Indra', 'King of the Devas', 'Gives lightning blessings; boss of Svarga'],
    ['Agni', 'God of fire', 'Gives fire blessings'],
    ['Varuna', 'God of the waters', 'Gives water blessings'],
    ['Vishasura', 'An Asura who guides and protects the prince', 'Gives Asura blessings; his guide between realms'],
  ], [2.4, 3.3, 3.3]),

  H1('Art direction'),
  P('Every frame should look like a painting from an animated feature, rendered live in 3D. Six rules hold across all realms.'),
  ...table(['Rule', 'How it shows'], [
    ['Painted skies', 'Big brush-stroke clouds and a low sun; each realm has its own sky'],
    ['Halftone dots', 'Printed dots in the shadows and across light sources: sun, fire, gems'],
    ['Painted surfaces', 'Brushed textures and stepped lighting instead of smooth, photo-real shading'],
    ['Colour by realm', 'Base palette of indigo shadows (#18152f), coral mid-tones (#ff5367), peach and gold light (#ffce94, #ffe998); each realm shifts it'],
    ['Grounded Indian detail', 'Carved gopurams and shikharas, stepwells, pillared mandapas, brass and gold ornament, silk'],
    ['Fights like animation', 'Impact flashes, speed lines and smear frames; characters can animate on twos (12 frames a second) for a hand-drawn feel'],
  ], [2.2, 6.8]),
  P('Realm palettes: Paataala is indigo and teal lit by gems and molten gold. Mahatala is turquoise and jade with coral accents. Svarga is rose, peach and gold over pale lilac shadows.'),
  H2('Key art'),
  P('The title screen (shown on the cover) places the prince between the two sides of the war: an Asura lord on one side, a Deva holding lightning on the other, both reaching out to him.'),
  P('The wider key art shows the fourteen realms stacked in the sky, from the golden heavens down to the jewelled underworld.'),
  ...img('01-key-art', 'Key art: the prince and the fourteen realms stacked in the sky'),
  P('A close view of combat shows how the painted look holds on characters in motion.'),
  ...img('05-gameplay', "Combat seen from close: the prince's strike staggers an Asura soldier", { ratio: 941 / 1672 }),

  H1('Core gameplay'),
  P('The camera looks down on one chamber at a time. The prince clears it of enemies, takes the reward it holds and chooses the next door. A chamber should take under a minute.'),
  H2('Controls'),
  ...table(['Action', 'What it does', 'Keyboard and mouse', 'Gamepad'], [
    ['Move', 'Run in eight directions', 'W A S D', 'Left stick'],
    ['Strike', 'Three-hit sword combo; the third hit is heavy', 'Left click or J', 'X / Square'],
    ['Dash', 'A short burst; he cannot be hit while dashing', 'Space', 'A / Cross'],
    ['Divine cast', 'A ranged power that changes with his blessings', 'Right click or K', 'Right trigger'],
    ['Special', 'A charged attack that breaks shields', 'Hold Shift or L', 'Y / Triangle'],
    ['Interact', 'Doors, shrines, rewards, people', 'E', 'B / Circle'],
  ], [1.6, 3.6, 2, 1.8]),
  P('On a phone, a thumb stick on the left and four buttons on the right do the same.'),
  H2('Combat rules'),
  bullet('Every enemy attack is announced first: a red circle or line glows on the floor before it lands.'),
  bullet('Hits stop the action for a few frames and shake the camera slightly, so each blow is felt.'),
  bullet('The divine cast spends one of three gem charges shown under the health bar. Charges refill over time and on kills.'),
  bullet('Health carries from chamber to chamber; healing comes from lotus rewards and blessings.'),
  H2('Enemies of Paataala'),
  ...table(['Enemy', 'How it fights', 'How to beat it'], [
    ['Spear thrower', 'Keeps its distance and throws spears in a line', 'Dash through the line and close in'],
    ['Shield brute', 'Blocks everything from the front, then slams the ground', 'Hit it from behind, or break the shield with the special'],
    ['Twin-blade dancer', 'Fast, closes in and slashes twice', 'Dash out, then punish the pause after its combo'],
  ], [2, 3.5, 3.5]),
  P('The HUD stays at the screen edges: a red brush-stroke health bar with gem charges at bottom left, four ability icons beside it, and the gold count at top right.'),
  ...img('07-iso-combat-room', 'A combat chamber in Paataala from the game camera, with the HUD'),

  H1('Weapons'),
  P("Mayasura, the architect of Tripura, forges six weapons for the prince in Yama's hall. Each plays very differently, and blessings change how each one behaves. The first level ships with the Khadga only; the others follow, each with its own animations."),
  ...table(['Weapon', 'What it is', 'How it plays', 'Strike / special'], [
    ['Khadga', "The prince's straight sword", 'Balanced; the starting weapon', '3-hit combo / a charged lunge'],
    ['Gada', 'A heavy war mace', 'Slow but huge; every hit staggers', 'Overhead smash with a shockwave / a spinning sweep'],
    ['Dhanush', 'A recurve bow', 'Ranged; keep your distance', 'Hold to charge an arrow / a fan of arrows'],
    ['Chakra', 'A sharp-edged throwing discus', 'Ricochets between enemies and flies back', 'Throw / a spinning chakra that orbits the prince'],
    ['Urumi', 'The flexible coiled sword-whip of Kerala', 'Wide whipping arcs at medium range; best against crowds', 'Whip arc / a full 360-degree coil spin'],
    ['Katar', 'Twin punch-daggers', 'Very fast and close; the dash cancels into hits', 'Rapid jabs / a rising uppercut'],
  ], [1.4, 2.4, 3, 2.8]),
  ...(fs.existsSync(path.join(IMG, 'w01-weapons.jpg')) ? img('w01-weapons', 'The six weapons') : []),
  ...(fs.existsSync(path.join(IMG, 'w02-weapon-poses.jpg')) ? img('w02-weapon-poses', 'The prince with each weapon') : []),

  H1('Powers and progression'),
  P('Two kinds of growth: power that lasts one run, and permanent upgrades bought with points between runs. The choice between Order and Chaos runs through both.'),
  H2('The points'),
  ...table(['Point', 'How it is earned', 'What it buys', 'Kept after death'], [
    ['Punya (merit)', 'Every chamber cleared; more from bosses', 'Talents on the Wheel of Karma', 'Yes'],
    ['Ashtadhatu (sacred eight-metal alloy)', 'Bosses and rare chambers', "Mayasura's forge: weapons, aspects, aspect levels", 'Yes'],
    ['Gold', 'Throughout a run', "Mahabali's trades during the run", 'No'],
    ['Soma (the drink of the gods)', 'A rare door reward', 'Levels up one blessing at once', 'Used on the spot'],
  ], [2.6, 2.6, 2.8, 1.4]),
  H2('Power-ups during a run'),
  bullet('**Blessing rarity and levels.** Blessings come as Common, Rare, Epic or Divine (x1.0, x1.3, x1.6, x2.0). Soma raises a blessing a level, about 25% stronger each time, tapering off.'),
  bullet("**Forge embers.** Once or twice a run, Mayasura's ember changes how the current weapon works, for example the Khadga's third strike sends a shockwave. About ten per weapon."),
  bullet('**Alliance blessings.** Holding one Deva and one Asura blessing unlocks blessings that combine both powers.'),
  H2('The Wheel of Karma (permanent, paid with Punya)'),
  P('Eight spokes in Yama\'s hall. Each has a Deva side and an Asura side; the player picks one and can switch for free in the hall. Each spoke has three to five levels, with costs rising: 10, 20, 40, 80, 160 Punya.'),
  ...table(['Spoke', 'Deva side (Order)', 'Asura side (Chaos)'], [
    ['Vitality', '+10 max health per level', 'Heal on every kill'],
    ['Strength', 'More damage to unhurt enemies', 'More damage while below half health'],
    ['Swiftness', 'An extra dash charge', 'Dashing through enemies damages them'],
    ['Divine cast', 'An extra gem charge', 'Casts refill faster on kills'],
    ['Second life', "Yama's mercy: revive once at 30-50% health", 'Revive with a curse for the rest of the run'],
    ['Fortune', 'More Punya', 'More gold'],
    ['Favour', 'The first blessing is Rare or better', 'Soma appears more often'],
    ['Defiance', 'Block the first hit in each chamber', 'Strike back when hit'],
  ], [2, 3.5, 3.5]),
  H2("Mayasura's forge (paid with Ashtadhatu)"),
  bullet('Unlock the Gada, Dhanush, Chakra, Urumi and Katar; the Khadga is free.'),
  bullet('Each weapon has three aspects, each a different way to play it, and each aspect levels from 1 to 5.'),

  H1('Run structure'),
  P("A run starts in Yama's hall and climbs from Paataala toward Svarga, one chamber at a time. Each realm ends in a boss. Death at any point sends the prince back to the hall, keeping the Punya and Ashtadhatu he earned."),
  ...image(DIAGRAM, 'The run loop: three realms and the hall', { type: 'png', ratio: 560 / 2000 }),
  H2('Choosing the path'),
  P('When a chamber is cleared, its exits open. A floating emblem over each door shows what waits behind it, so every door is a decision.'),
  ...table(['Emblem', 'Reward'], [
    ['Lotus', 'Healing'],
    ['Lightning, flame or water orb', 'A Deva blessing'],
    ['Violet ember gem', 'An Asura blessing'],
    ['Gold coin', "Gold for Mahabali's trades"],
    ['Lotus seed', 'Punya for the Wheel of Karma'],
    ['Soma cup', 'Levels up a blessing'],
    ['Iron crown', 'A harder fight with a greater reward'],
  ], [4, 5]),
  ...img('11-choose-path', 'Three doors in the drowned temples of Mahatala, each with its reward emblem'),
  H2('Blessings: picking a side'),
  P('A blessing shrine offers three powers, each from a different giver. Accepting one changes how the prince fights for the rest of the run.'),
  ...table(['Giver', 'Side', 'Element', 'Example blessing'], [
    ['Indra', 'Deva', 'Lightning', 'Strikes chain lightning to two nearby enemies'],
    ['Agni', 'Deva', 'Fire', 'The dash leaves a trail of fire'],
    ['Varuna', 'Deva', 'Water', 'The divine cast becomes a wave that pushes enemies back'],
    ['Vishasura', 'Asura', 'Shadow and ember', 'Kills restore health, but the prince takes more damage'],
  ], [1.6, 1.2, 1.8, 4.4]),
  P('Taking blessings from both sides is the heart of the game. Holding a Deva and an Asura blessing together unlocks alliance blessings that combine the two powers.'),
  ...img('08-blessing-choice', "A blessing shrine offering Indra's lightning, Agni's flame and an Asura's crown"),

  H1('Realms and bosses'),
  P('The first release has three realms, each with its own look, hazards, enemies and boss.'),
  ...table(['Realm', 'Look', 'Hazards', 'Boss'], [
    ['Paataala: the ruins of Tripura', 'Cavern sky of glowing gems, broken temples, serpent statues, molten gold rivers', 'Gold channels that burn, collapsing floor tiles', 'The Iron Gatekeeper of Tripura'],
    ['Mahatala: the drowned temples', 'Turquoise water over carved stone, lilies, coiled Naga statues, glowing plants', 'Deep water slows the prince; serpent statues spit venom', 'The Naga Queen'],
    ['Svarga: the city of Indra', 'Golden palaces on clouds, flying vimanas, eagles, silk banners', "Cloud edges, the white elephant's charge", 'Indra, king of the Devas'],
  ], [2, 3.2, 2.6, 1.8]),
  H2('Paataala'),
  P("The opening realm teaches the fight. Its chambers are sunken courtyards and stepwells in Tripura's three broken cities, lit from above by gems."),
  ...img('02-paataala-tripura', 'Paataala: the ruins of Tripura under a cavern sky of gems'),
  H2('Mahatala'),
  P("The drowned temples test movement. Shallow water is safe, deep water slows, and the Nagas strike from the water's edge."),
  H2('Svarga and the Indra fight'),
  P("Indra fights from a storm cloud above a ring of white marble. Red circles mark where his lightning will fall next, and the many-tusked white elephant charges along the arena's edge."),
  ...img('03-svarga', 'Svarga: golden palaces on clouds, vimanas and the white elephant', { ratio: 941 / 1672 }),
  P('The fight has three phases. As his health drops, the lightning falls faster and the elephant charges more often.'),
  ...img('10-boss-indra', 'The Indra boss fight: lightning danger circles and the charging elephant'),
  H2('The war itself'),
  P('Between realms, short painted scenes show the war the prince walks through: Indra and the Asura champions clashing in the ruins.'),
  ...img('04-battle', 'Indra clashing with an Asura champion in the ruins'),

  H1('The hall of Yama'),
  P("Every run starts, and every death ends, in Yama's hall. The prince rises from the pool of rebirth, spends what he earned and walks out to try again."),
  ...img('09-hub-yama', "The hall of Yama: the pool of rebirth, Yama's throne, Chitragupta's desk, the mirror and the weapon rack"),
  ...table(['Place in the hall', 'What it does'], [
    ['Pool of rebirth', 'Where the prince wakes after each death'],
    ["Yama's throne", 'Yama speaks after each run; his lines move the story forward'],
    ["Chitragupta's desk", 'The record of every run: realms reached, enemies defeated, best times'],
    ['Wheel of Karma', 'Permanent talents bought with Punya, each with a Deva and an Asura side'],
    ["Mayasura's forge", 'The six weapons and their aspects, bought with Ashtadhatu'],
    ['Training courtyard', 'Practice dummies to try moves and blessings safely'],
    ['Waiting spirits', 'Short side stories with rewards'],
  ], [2.4, 6.6]),
  P("Runs are saved to the player's Jalebi Games account, so progress and the leaderboard follow them between devices."),

  H1('The hero: Amarendra Baahubali'),
  P('The model sheet is the reference for every image and for the 3D model. His look should read at a glance, even small on screen from the overhead camera.'),
  ...table(['Part', 'Design'], [
    ['Silhouette', 'Tall and powerful; long wavy black hair past the shoulders; full beard'],
    ['Upper body', 'Bare chest, rudraksha bead necklace, gold armlets and wrist cuffs'],
    ['Sash', 'Red silk with gold borders, over one shoulder and wrapped at the waist; it trails behind him as he runs and dashes'],
    ['Lower body', 'White-cream dhoti, leather sandals'],
    ['Weapon', 'A long straight sword'],
    ['Expressions', 'Calm, war cry, grief'],
  ], [2, 7]),
  P('The red sash is his signature: it makes him easy to find in a crowded fight, and his dash leaves a coral after-image of it.'),
  ...img('06-character-sheet', "The prince's model sheet: four views and three expressions"),

  H1('Technology and performance'),
  P('Eternal Wars runs in the browser as a solo game on Jalebi Games, at its own full-screen page. It must hold at least 30 frames a second on any PC, including low-spec laptops.'),
  ...table(['Area', 'Approach'], [
    ['Engine', "Three.js, the same as the platform's other 3D games, loaded only when the game opens"],
    ['Camera', 'Fixed overhead view of one chamber: little to draw, so it is cheap to render'],
    ['Painted look', 'Halftone, brushwork and stepped light built into the materials, not heavy full-screen effects'],
    ['Simulation', 'Fixed 60 steps a second, separate from drawing, so the fight plays the same at any frame rate'],
    ['Quality tiers', "The platform's graphics governor lowers detail on weak machines to keep the 30 fps floor"],
    ['Input', 'Keyboard and mouse, gamepad and touch, all mapped to the same actions'],
    ['Saves', "Runs saved to the player's account through the platform's solo run API; the leaderboard ranks the deepest and fastest runs"],
  ], [2, 7]),
  P('Every visual feature is measured on the low-spec test machines before it ships.'),

  H1('Open questions and next steps'),
  P('The first playable build covers all three realms, the hall of Yama and the blessing system. These decisions are still open:'),
  task('Asura look: noble human warriors or horned demons? Or both, as champions and foot soldiers.'),
  task("Story beats: align Yama's lines and the scenes between realms with the film's story for Part 1."),
  task('Sivagami: whether and how she appears.'),
  task('Final character models: match the film\'s designs for the prince, Indra and the Asuras.'),
  task('Voice: recorded lines for the prince, Yama and the blessing givers.'),
  H2('Build order'),
  numbered('Combat feel: movement, the three-hit combo, the dash and the three Paataala enemies in one chamber.'),
  numbered('The run: chambers, doors, rewards, blessings and the realm bosses.'),
  numbered('The hall of Yama: upgrades, records and saving runs.'),
  numbered('The painted look on every realm, held at 30 fps on low-spec machines.'),
  numbered('Sound, polish and launch on Jalebi Games.'),

  H1('Appendix: concept art'),
  P('The twelve concept images were generated from written briefs and are kept in the project at assets-source/eternal-wars/concepts/, with the brief for each in prompts/.'),
  ...table(['File', 'Shows'], [
    ['01-key-art', 'The prince and the fourteen realms stacked in the sky'],
    ['02-paataala-tripura', 'Paataala: the ruins of Tripura'],
    ['03-svarga', 'Svarga: the city of Indra'],
    ['04-battle', 'Indra against an Asura champion'],
    ['05-gameplay', 'Combat seen from close'],
    ['06-character-sheet', "The prince's model sheet"],
    ['07-iso-combat-room', 'A combat chamber from the game camera'],
    ['08-blessing-choice', 'Choosing a blessing'],
    ['09-hub-yama', 'The hall of Yama'],
    ['10-boss-indra', 'The Indra boss fight'],
    ['11-choose-path', 'Choosing a door in the drowned temples'],
    ['12-title-key-art', 'The title screen'],
  ], [3, 6]),
];

const doc = new Document({
  creator: 'Jalebi Games',
  title: 'Eternal Wars game design document',
  description: 'Draft game design document for Eternal Wars',
  features: { updateFields: true },
  styles: {
    default: { document: { run: { font: FONT, size: 22, color: INK } } },
    paragraphStyles: [
      { id: 'Title', name: 'Title', basedOn: 'Normal', next: 'Normal', run: { font: FONT, size: 64, bold: true, color: INK }, paragraph: { spacing: { before: 0, after: 80 }, keepNext: true } },
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 34, bold: true, color: ACCENT }, paragraph: { spacing: { before: 420, after: 160 }, keepNext: true, outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 26, bold: true, color: INK }, paragraph: { spacing: { before: 280, after: 120 }, keepNext: true, outlineLevel: 1 } },
    ],
  },
  numbering: {
    config: [
      { reference: 'bullets', levels: [{ level: 0, format: LevelFormat.BULLET, text: '\u2022', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 300 } } } }] },
      { reference: 'steps', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 360 } } } }] },
      { reference: 'tasks', levels: [{ level: 0, format: LevelFormat.BULLET, text: '\u2610', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 360 } } } }] },
    ],
  },
  sections: [
    {
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } } },
      headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: 'Eternal Wars · game design document · draft', size: 16, color: '8A849C' })] })] }) },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: '8A849C' })] })] }) },
      children: body,
    },
  ],
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(OUT, buf);
  console.log('wrote', OUT, buf.length, 'bytes');
});
