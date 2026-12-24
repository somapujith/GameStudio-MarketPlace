// Where the home tower stands, and the launch line across its landing pad (world metres).
// The pad's centre line runs along -z, from the penthouse front (apron) over the round pad to the edge above the river (exit).
export const site={x:-162.5,z:125.3}
export const runway={x:site.x,spawnZ:110.3,exit:95.8,lift:97,top:155.78,apron:134}
/** The plot the tower takes up in the street plan. */
export function isDeck(lot){return lot.x===-156&&lot.z===144}
