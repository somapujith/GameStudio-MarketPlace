import catalog from '../../../../src/games/iron-warrior/suit-catalog.json';
export const armorCatalog=catalog;

// What a frame can do, as named flags. Weapon, sound and flight code must read
// these and never compare a suit index: the order of the catalog is only the order of the armory.
//   heavy   lands with a shock wave, hits harder with the fists
//   sport   light frame: turns and recovers quickly, takes more damage
//   twin    every third palm shot fires from both hands
//   rotary  artillery: arcing pulse capsules (left mouse) and a shoulder cannon (right mouse)
//   armor   damage taken, 1 = standard    guard  share of a blocked hit that still lands
//   tip     one line for the armory, says only what the flags really do
//   voice   entry in sound.js's engine/repulsor voice table
const base={heavy:false,sport:false,twin:false,rotary:false,armor:1,guard:.18,gauntlet:1,throttle:4.3,run:6.9,sprint:12.6,voice:0};
const frames={
  'mark-1':{heavy:true,tip:'Heavy landings send out a shock wave. Plating stops 22% of all damage.',armor:.78,guard:.13,gauntlet:1.3,throttle:3.4,run:5.8,sprint:10.2,voice:2},
  'mark-3':{tip:'Punches hit 15% harder.',gauntlet:1.15,voice:13},
  'mark-4':{voice:3},
  'mark-5':{sport:true,tip:'Quick thrust and quick feet. Thin plating takes 15% more damage.',armor:1.15,throttle:5,run:7.4,sprint:13.6,voice:7},
  'mark-18':{rotary:true,tip:'Palm fire launches arcing pulse capsules. Right mouse spins up the shoulder cannon.',armor:.92,throttle:4,voice:26},
  'mark-24':{heavy:true,tip:'Punches hit 35% harder. Plating stops 28% of all damage.',armor:.72,guard:.11,gauntlet:1.35,throttle:3.6,run:6.1,sprint:10.8,voice:12},
  'mark-42':{sport:true,twin:true,tip:'Every third palm shot fires from both hands.',armor:1.08,throttle:4.8,voice:14},
  hulkbuster:{heavy:true,tip:'Punches hit 60% harder. Plating stops 40% of all damage.',armor:.6,guard:.1,gauntlet:1.6,throttle:3,run:5.2,sprint:9,voice:19},
  'bleeding-edge':{sport:true,twin:true,tip:'Fastest thrust. Every third palm shot fires from both hands.',armor:1.12,throttle:5.2,voice:15},
  'mark-4-studio':{voice:3},
  'mark-7-light':{sport:true,tip:'A light frame. Faster on foot, 10% more damage taken.',armor:1.1,throttle:4.7,run:7.2,sprint:13.2,voice:11},
  'flight-test':{sport:true,armor:1.05,throttle:4.6,voice:1},
};
export const ironProfiles=catalog.map(s=>({
  ...s,...base,...frames[s.id],spec:s.role,color:Number(s.color.replace('#','0x')),jet:[1,1,1],carry:0,
}));
