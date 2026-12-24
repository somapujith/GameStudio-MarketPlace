import catalog from '../../../../src/games/iron-warrior/suit-catalog.json';
import {handling} from './flight-model.js';
export const armorCatalog=catalog;

// What a frame can do, as named flags. Weapon, sound and flight code must read
// these and never compare a suit index: the order of the catalog is only the order of the armory.
//   heavy   lands with a shock wave            (heavy, sport and the speeds on foot follow
//   sport   light frame, quick to turn          from the mass in flight-model.js)
//   twin    every third palm shot fires from both hands
//   rotary  artillery: arcing pulse capsules (left mouse) and a shoulder cannon (right mouse)
//   armor   damage taken, 1 = standard    guard  share of a blocked hit that still lands
//   tip     one line for the armory, says only what the flags really do
//   voice   entry in sound.js's engine/repulsor voice table
const base={twin:false,rotary:false,armor:1,guard:.18,gauntlet:1,voice:0};
const frames={
  'mark-1':{tip:'Heavy landings send out a shock wave. Plating stops 22% of all damage.',armor:.78,guard:.13,gauntlet:1.3,voice:2},
  'mark-3':{tip:'Punches hit 15% harder.',gauntlet:1.15,voice:13},
  'mark-4':{voice:3},
  'mark-5':{tip:'Quick thrust and quick feet. Thin plating takes 15% more damage.',armor:1.15,voice:7},
  'mark-18':{rotary:true,tip:'Palm fire launches arcing pulse capsules. Right mouse spins up the shoulder cannon.',armor:.92,voice:26},
  'mark-24':{tip:'Punches hit 35% harder. Plating stops 28% of all damage.',armor:.72,guard:.11,gauntlet:1.35,voice:12},
  'mark-42':{twin:true,tip:'Every third palm shot fires from both hands.',armor:1.08,voice:14},
  hulkbuster:{tip:'Punches hit 60% harder. Plating stops 40% of all damage.',armor:.6,guard:.1,gauntlet:1.6,voice:19},
  'bleeding-edge':{twin:true,tip:'Fastest thrust. Every third palm shot fires from both hands.',armor:1.12,voice:15},
  'mark-4-studio':{voice:3},
  'mark-7-light':{tip:'A light frame. Faster on foot, 10% more damage taken.',armor:1.1,voice:11},
  'flight-test':{armor:1.05,voice:1},
};
export const ironProfiles=catalog.map(s=>({
  ...s,...base,...frames[s.id],spec:s.role,color:Number(s.color.replace('#','0x')),jet:[1,1,1],carry:0,
  ...handling(s.id),
}));
