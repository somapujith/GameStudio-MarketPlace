import catalog from '../../../../src/games/iron-warrior/suit-catalog.json';
import {handling} from './flight-model.js';
export const armorCatalog=catalog;
export const ironProfiles=catalog.map(s=>({
  ...s,spec:s.role,color:Number(s.color.replace('#','0x')),jet:[1,1,1],
  carry:0,gauntlet:s.id==='hulkbuster'?1.6:1,
  guard:s.id==='hulkbuster'?.1:.18,
  ...handling(s.id),
}));
