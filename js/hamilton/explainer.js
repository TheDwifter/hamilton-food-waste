export const STEPS = [
  { place: 'stores', view: 1, secs: 4.5, bag: 'atStore', cam: { pos: [118, 58, 46], look: [60, 5, -36] },
    text: 'A store has food it can’t sell. It is still safe to eat.' },
  { place: 'stores', view: 1, secs: 4.5, bag: 'toDumpster', cam: { pos: [14, 40, -93], look: [53, 3, -55] },
    text: 'The dumpster is cheaper and easier.' },
  { place: 'cityhall', view: 1, secs: 5.5, bag: 'inDumpster', cam: { pos: [10, 70, -40], look: [-30, 6, 22] },
    text: 'The tax rules don’t help: donating earns no tax benefit.' },
  { place: 'landfill', view: 1, secs: 5.5, bag: 'truck', cam: { pos: [100, 85, 150], look: [165, 4, 50] },
    text: 'So a truck takes it to the landfill.' },
  { place: 'foodbank', view: 1, secs: 5, bag: 'gone', cam: { pos: [22, 52, 176], look: [-18, 4, 96] },
    text: 'Meanwhile the food bank queue grows: over 20,000 people a month.' },
  { place: 'bridge', view: 1, secs: 4, bag: 'gone', cam: { pos: [12, 150, 236], look: [10, 12, 38] },
    text: 'Nothing connects the two, and nobody counts the surplus.' },
  { place: 'bridge', view: 2, secs: 6, bag: 'toBank', count: true, cam: { pos: [6, 178, 292], look: [6, 12, 44] },
    text: 'My fix: a middle layer that moves the food to the food bank, and counts it.' },
  { place: 'limits', view: 2, secs: 4, bag: 'atBank', cam: { pos: [44, 58, 184], look: [0, 4, 104] },
    text: 'Rent and wages need their own fix, so part of the queue remains. But the food now reaches people, and it is counted.' },
];
export const TOTAL_SECS = STEPS.reduce((n, s) => n + s.secs, 0);
