/**
 * Turns in the story of a run: every day or two something happens in the city and the
 * strain has a choice to make about it. Each choice is a trade: points for a push, a
 * push now for a cost later, or the safe way out. Effects that last a while are kept as
 * plain data on the virus (key, how much, until when), so a saved run keeps them.
 *
 * A choice's effects: pts (points, + or -), boost [[key, mul or {add}, days]], and do(V, G)
 * for anything else. "need" is the points a choice costs; it cannot be taken without them.
 */

const DAY = 480;
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export const EVENTS = [
  {
    id: 'heat', glyph: 'corpse', title: 'Heatwave', when: (V, G) => G.climate.season === 1 && G.climate.temp > 26,
    text: 'Thirty-four degrees and not a breath of wind. Nobody is collecting the bodies, and the city is running short of water.',
    opts: [
      { label: 'Rot in the heat', eff: 'For two days the dead infect whoever touches them.', boost: [['corpse', { add: 1 }, 2]] },
      { label: 'Hunt the thirsty', eff: 'For a day the dead hear further and move faster: people have to go out for water.', boost: [['hear', 1.4, 1], ['speed', 1.12, 1]] },
      { label: 'Wait for the night', eff: '+3 points.', pts: 3 },
    ],
  },
  {
    id: 'blood', glyph: 'blood', title: 'Blood drive', when: (V, G) => V.infections > 25,
    text: 'The hospital is out of blood. Volunteers are queueing at the town hall to donate, and nobody has time to test the bags properly.',
    opts: [
      { label: 'Hide in the donations', need: 4, pts: -4, eff: 'For two days blood spreads it, and the camp\'s checks miss a third more of the bitten.', boost: [['blood', { add: 1 }, 2], ['screen', 0.67, 2]], next: ['blood2', 1] },
      { label: 'Leave the queue alone', eff: 'Nothing changes.' },
    ],
  },
  {
    id: 'convoy', glyph: 'travel', title: 'Evacuation convoy', when: (V, G) => G.military && G.military.active && !V.standT,
    text: 'Forty buses are leaving under escort for the county, full of families with a stamped pass. The soldiers check papers, not arms.',
    opts: [
      { label: 'Ride along', need: 5, pts: -5, eff: 'For two days the outbreak beyond the cordon grows half as fast again, in the county and the country.', boost: [['rR', 1.5, 2], ['rN', 1.35, 2]], next: ['convoy2', 1.5] },
      { label: 'Let them go', eff: '+2 points: one bitten passenger made it onto the last bus anyway.', pts: 2 },
    ],
  },
  {
    id: 'power', glyph: 'labbug', title: 'Blackout at the camp', when: (V) => V.res.state === 'lab' && V.res.goal,
    text: 'The army camp\'s generator has failed. The field lab\'s freezers are warming up, and every soldier is out at the fence with a torch.',
    opts: [
      { label: 'Ruin the samples', eff: 'The lab works at less than half speed for a day, but the noise and the lights draw the dead to the camp.', boost: [['research', 0.45, 1], ['hear', 1.3, 1]], next: ['power2', 0.75] },
      { label: 'Use the distraction', eff: 'For a day the bitten slip past anyone who is looking: nobody is.', boost: [['notice', 0.55, 1]] },
      { label: 'Ignore it', eff: '+2 points.', pts: 2 },
    ],
  },
  {
    id: 'calm', glyph: 'calm', title: 'The mayor on the radio', when: (V) => V.infections > 40 && V.infections < 1500,
    text: '"There is no cause for alarm. Stay indoors, lock your doors and wait for instructions." Half the city believes him.',
    opts: [
      { label: 'Let them believe it', eff: 'For a day and a half the bitten are rarely reported: families keep them at home.', boost: [['notice', 0.5, 1.5], ['tend', { add: 1 }, 1.5]], next: ['calm2', 1] },
      { label: 'Prove him wrong', eff: 'For a day the dead see further: people at the windows are easy to find.', boost: [['sight', 1.35, 1]] },
    ],
  },
  {
    id: 'burst', glyph: 'genome', title: 'Spontaneous mutation', when: (V) => V.researchOpen() && V.freebies().length >= 2,
    text: 'A copying error in a few thousand cells, and the strain has something new. It can only hold on to one of them.',
    opts: (V, a, b) => {
      return [
        { label: a.name, eff: `Free: ${a.desc}`, do: (V2) => V2.gift(a.id) },
        { label: b.name, eff: `Free: ${b.desc}`, do: (V2) => V2.gift(b.id) },
        { label: 'Stay stable', eff: '+5 points.', pts: 5 },
      ];
    },
  },
  {
    id: 'trial', glyph: 'antigen', title: 'Vaccine trial in the county', when: (V) => V.vac.on && V.vac.eff > 0.5,
    text: 'The army is vaccinating a whole district at once, and testing the blood of everyone it reaches.',
    opts: [
      { label: 'Adapt to it', need: 6, pts: -6, eff: 'The vaccine protects a fifth less from now on.', do: (V) => { V.vac.eff = Math.max(0.25, V.vac.eff - 0.2); } },
      { label: 'Spread faster than they can test', eff: 'For a day the county outbreak grows faster.', boost: [['rR', 1.5, 1]] },
    ],
  },
  {
    id: 'fog', glyph: 'night', title: 'Fog', when: (V, G) => G.climate.season >= 2 && V.infections > 20,
    text: 'A thick autumn fog has come in off the river. You cannot see the other side of the street.',
    opts: [
      { label: 'Hunt in the fog', eff: 'For half a day the dead are hard to spot and quick on their feet.', boost: [['see', 0.6, 0.5], ['speed', 1.15, 0.5]] },
      { label: 'Let it hide the bitten', eff: 'For a day the bitten are rarely noticed.', boost: [['notice', 0.6, 1]] },
    ],
  },
  {
    id: 'church', glyph: 'hidden', title: 'Sanctuary', when: (V, G) => G.buildings.list.some((b) => b.sv && G.peds.occH[b.id] > 6),
    text: 'St. Anne\'s has opened its doors to anyone who needs a roof. Dozens are sleeping in the pews, and a few of them have a bandage they will not talk about.',
    opts: [
      { label: 'Wake up inside', need: 4, pts: -4, eff: 'Three people sheltering in the fullest refuge fall ill tonight.', do: (V, G) => { const b = G.buildings.list.filter((x) => x.sv && G.peds.occH[x.id] > 6).sort((x, y) => G.peds.occH[y.id] - G.peds.occH[x.id])[0]; if (b) for (let k = 0; k < 3; k++) G.peds.sicken(b); } },
      { label: 'Leave them their faith', eff: '+2 points.', pts: 2 },
    ],
  },
  {
    id: 'deserters', glyph: 'pound', title: 'Deserters', when: (V, G) => G.military && G.military.alive > 12,
    text: 'A squad has had enough. They are stealing a truck tonight to get to their families, roadblock or not.',
    opts: [
      { label: 'Go with them', eff: 'For a day more carriers get out of the region.', boost: [['rR', 1.3, 1]], pts: 1 },
      { label: 'Let the camp fall apart', eff: 'For a day the army\'s lab loses its guards\' attention: research slows a quarter.', boost: [['research', 0.75, 1]] },
    ],
  },

  // ---------------------------------------------------------------- what comes of a choice (never by chance)
  {
    id: 'convoy2', follow: true, glyph: 'county', title: 'Cases in Kingsferry', when: () => true,
    text: 'The buses reached Kingsferry. Two days on, its hospital has a ward full of fevers it cannot explain, and the doctors are starting to compare notes.',
    opts: [
      { label: 'Let it smoulder', eff: 'For three days the county outbreak grows faster, quietly.', boost: [['rR', 1.3, 3]] },
      { label: 'Burn through the ward', eff: '+6 points and 300 more infected in the county at once, but the army hears of it: its lab works a fifth faster for two days.', pts: 6, boost: [['research', 1.2, 2]], do: (V, G) => { const a = G.outside.ar[0], n = Math.min(300, a.H); a.H -= n; a.Z += n; G.outside.cum += n; if (a.t0 < 0) a.t0 = G.outside.time; } },
    ],
  },
  {
    id: 'blood2', follow: true, glyph: 'blood2', title: 'The transfusion ward', when: () => true,
    text: 'The donated blood went where it was needed most: into the wounded at the field hospital. Some of them are running a fever already.',
    opts: [
      { label: 'Turn the ward', eff: 'Four people in the fullest shelter fall ill tonight, but the doctors start screening blood: for a day blood spreads it only half as well.', do: (V, G) => { const b = G.buildings.list.filter((x) => x.sv && G.peds.occH[x.id] > 4).sort((x, y) => G.peds.occH[y.id] - G.peds.occH[x.id])[0]; if (b) for (let k = 0; k < 4; k++) G.peds.sicken(b); }, boost: [['blood', 0.5, 1]] },
      { label: 'Stay in the blood', eff: 'For two more days the camp\'s checks keep missing the bitten.', boost: [['screen', 0.75, 2]] },
    ],
  },
  {
    id: 'power2', follow: true, glyph: 'labbug', title: 'Reinforcements for the lab', when: (V) => V.res.state === 'lab',
    text: 'With half its samples spoilt, the army is flying in fresh equipment and two more virologists. The convoy from the airfield comes by road tonight.',
    opts: [
      { label: 'Ambush the convoy', need: 5, pts: -5, eff: 'The equipment never arrives: the lab works at two thirds speed for two days.', boost: [['research', 0.66, 2]] },
      { label: 'Let them come', eff: '+3 points, and the lab works a tenth faster for two days.', pts: 3, boost: [['research', 1.1, 2]] },
    ],
  },
  {
    id: 'calm2', follow: true, glyph: 'hidden2', title: 'The mayor\'s son', when: () => true,
    text: 'The mayor\'s son was bitten on the way home and his father has hidden him in the town hall basement. Nobody else knows.',
    opts: [
      { label: 'Let the boy turn', eff: '+6 points. The town hall falls, and the city stops believing anything it hears: for a day the bitten are reported twice as often.', pts: 6, boost: [['notice', 2, 1]] },
      { label: 'Keep the secret', eff: 'The mayor keeps calming the city: for another day the bitten are rarely reported.', boost: [['notice', 0.7, 1]] },
    ],
  },
  // ---------------------------------------------------------------- rare, once a run
  {
    id: 'grid', rare: true, glyph: 'night', title: 'The grid fails', when: (V, G) => V.t > 480 * 5 && V.infections > 150,
    text: 'A substation has burnt out, and with the crews gone nobody is coming to fix it. Half the city is dark tonight, and the half that is not is running every generator it has.',
    opts: [
      { label: 'Hunt in the dark', eff: 'For two days the dead are hard to see and quick at night.', boost: [['see', 0.6, 2], ['night', 1.25, 2]] },
      { label: 'Follow the generators', eff: 'For two days the dead hear the engines from across the city.', boost: [['hear', 1.6, 2]] },
    ],
  },
  {
    id: 'riot', rare: true, glyph: 'horde', title: 'Riot at the camp', when: (V, G) => G.refuge && G.refuge.pop > 40,
    text: 'The rations at the refugee camp have been cut again. A crowd has pushed down the inner fence, and the soldiers at the screening tent have stopped checking anyone.',
    opts: [
      { label: 'Walk in with the crowd', eff: 'For a day almost nobody bitten is caught at the camp\'s checks.', boost: [['screen', 0.3, 1]] },
      { label: 'Let it burn out', eff: '+5 points.', pts: 5 },
    ],
  },
  {
    id: 'exodus', rare: true, glyph: 'nation', title: 'Exodus', when: (V, G) => G.outside.ar[0].Z > 2000 && G.outside.ar[1].t0 < 0,
    text: 'The county has given up on waiting. Every road out is jammed with cars heading for the rest of the country, and there are not enough soldiers to stop them.',
    opts: [
      { label: 'Ride with them', need: 8, pts: -8, eff: 'The country gets its first hundred cases today, and its outbreak grows faster for three days.', boost: [['rN', 1.5, 3]], do: (V, G) => { const a = G.outside.ar[1], n = Math.min(100, a.H); a.H -= n; a.Z += n; G.outside.cum += n; if (a.t0 < 0) a.t0 = G.outside.time; } },
      { label: 'Let the roads clog', eff: '+4 points.', pts: 4 },
    ],
  },
];

/** the next event that can happen now, not the same as the last two */
export function nextEvent(V, G) {
  // what comes of an earlier choice first, when its day has come
  const q = (V.evQueue || []).findIndex((x) => V.t >= x.at);
  if (q >= 0) { const [x] = V.evQueue.splice(q, 1), e = EVENTS.find((y) => y.id === x.id); if (e && e.when(V, G)) return e; }
  // a rare turn, once a run, takes the place of an ordinary one when it can happen
  const rare = EVENTS.filter((e) => e.rare && !V.evSeen.includes(e.id) && e.when(V, G));
  if (rare.length && Math.random() < 0.5) return pick(rare);
  const common = EVENTS.filter((e) => !e.rare && !e.follow);
  const ok = common.filter((e) => !V.evSeen.slice(-2).includes(e.id) && (!V.evSeen.includes(e.id) || V.evSeen.length >= common.length / 2) && e.when(V, G));
  return ok.length ? pick(ok) : null;
}
export const eventDays = () => 1.1 + Math.random() * 1.1;
export { DAY as EV_DAY };
