import catalog from '../../../../src/games/iron-warrior/suit-catalog.json';
export const armorCatalog=catalog;
export const ironProfiles=catalog.map(s=>({
  ...s,spec:s.role,color:Number(s.color.replace('#','0x')),jet:[1,1,1],
  throttle:s.id==='hulkbuster'?3:4.3,run:s.id==='hulkbuster'?5.2:6.9,
  sprint:s.id==='hulkbuster'?9:12.6,carry:0,gauntlet:s.id==='hulkbuster'?1.6:1,
  guard:s.id==='hulkbuster'?.1:.18,
}));
