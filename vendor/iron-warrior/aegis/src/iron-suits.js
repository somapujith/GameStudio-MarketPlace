import catalog from '../../../../src/games/iron-warrior/suit-catalog.json';
export const armorCatalog=catalog;
// Loaded mass in kilograms, suit and pilot. Everything about how a frame handles follows from it:
// thrust to weight, spool-up, stride, stopping distance and how hard it hits the ground.
const mass={
  'mark-7':205,'mark-1':340,'mark-3':215,'mark-4':200,'mark-5':130,'mark-18':275,'mark-24':360,
  'mark-42':165,'hulkbuster':900,'bleeding-edge':125,'mark-4-studio':200,'mark-7-light':160,'flight-test':170,
};
// heavy frames shake the street and land in a wave. sport frames carry less and answer sooner.
const heavy=new Set(['mark-1','mark-24','hulkbuster']),sport=new Set(['mark-5','bleeding-edge','mark-7-light']);
export const ironProfiles=catalog.map(s=>{
  const kg=mass[s.id],agility=Math.min(1.2,(200/kg)**.4),giant=s.id==='hulkbuster';
  return {...s,spec:s.role,color:Number(s.color.replace('#','0x')),jet:[1,1,1],
    mass:kg,agility,heavy:heavy.has(s.id),sport:sport.has(s.id),
    walk:giant?1.7:1.9,run:4.6+agility*1.2,sprint:7.4+agility*4.2,
    carry:0,gauntlet:giant?1.6:1,guard:giant?.1:.18};
});
