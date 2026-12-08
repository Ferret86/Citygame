# Crumbleton

A cosy isometric city sandbox where everything can be destroyed. Built with Three.js.

- Procedural city of roads, intersections, plazas, parks, row houses, apartment slabs and towers
- Every building is built from storey-sized cells with a structural model: knock out the lower floors and what's above collapses, shatters on impact and piles up as rubble
- Working traffic: cars follow lanes, stop at traffic lights, turn at intersections and U-turn at rubble; traffic also runs through the suburbs (unsignalled junctions), along the country roads out to the map edge and into the village lanes. Every vehicle carries a limited tank. Four petrol stations on the country roads keep pumping after the outbreak alert for as long as their underground tanks hold out; drivers running low queue at the pumps or drain the tank of a parked or abandoned car with a hose. Cars that run dry are left where they stop. Panicking drivers leave blocked or jammed roads and cut across sidewalks, lawns and fields, where they can bog down (more so when it is wet or snowy)
- Pedestrians walk the sidewalks, wait for the walk signal at crosswalks, and flee from explosions
- Day/night cycle with lit windows, street lamps, headlights and moonlight shadows
- Ink outlines, screen-space ambient occlusion, bloom and colour grading
- Tools: Inspect, Charge, Missile, Meteor, Orbital Laser, Fire, Controlled Demolition, Earthquake, Zombie, Rebuild
- Zombie outbreak: the bitten lie still like corpses and rise when someone comes close; people hide in buildings, where quiet ones are safe but noise draws zombies in to break in; zombies hear running, screaming people from far away but barely notice calm ones; explosions attract them; panicking drivers run them over
- Survival: every building has food, water, ammo, fuel, power and a barricade. Once the city realises what is happening, people hole up, fortify, eat and drink, and send looting parties out; four defensible buildings become camps with generators and armed guards (they fight quietly by hand and only shoot when a horde gathers or a barricade gives way; veteran shooters hit more often and use fewer rounds, and everyone learns with each shot; gunfire draws hordes; bitten members are dealt with before they turn). The power grid fails district by district (dark windows, candles, dead street lamps). Hunting zombies pull nearby zombies into hordes.
- Supplies and seasons: medicine (homes have a little, pharmacies and the hospital a lot), weapons (police station and prison), food (grocery stores). Water mains fail after the power; survivors build rooftop rain barrels, boil rain and lake water over wood fires, cut trees for firewood (noise draws the dead), grow vegetable beds on roofs and in back yards (they need water, wither in droughts and die in frost), fish at the lake, and farms keep producing. Dirty water and cold cause sickness; without medicine the sick die and reanimate.
- World: the suburbs continue the city grid (two rings of residential streets with sidewalks, street lamps, detached houses with driveways and back gardens, a school, shopping parades, churches, a park, low-rise flats). The four country roads run out through a patchwork of fields aligned with the roads, hedgerows, pastures with grazing cattle, orchards and woods. Three villages sit where a lane crosses a country road (church with churchyard, green with a pond, store, inn, farms at the ends of the lane); lone farmsteads, a walled prison, and a river that passes under the roads on bridges into a large irregular lake with a boathouse. A compressed calendar (5-day seasons, starting in late summer) drives rain, storms, droughts, snow and snow cover. Testing: `?weather=rain|storm|snow|clear`, `?day=N`.
- Power station: a coal plant with a 92 m chimney, two hyperboloid cooling towers on raking columns that steam while they run, a switchyard and pylons to a substation. It keeps the city lit for a while after the outbreak until the shifts stop coming in, or until it is wrecked (blow up the turbine hall, the boiler house or both cooling towers and every district goes dark at once). The chimney and the towers are built from panels: blast holes in them, and once a ring loses too much of its circumference everything above it comes down.
- Fire: explosions, car crashes, earthquakes (broken gas lines), lightning in storms and the Fire tool start fires. Buildings burn floor by floor, mostly upwards, with flames in the windows; the soot stays on the facade for good and burnt-out floors may give way. Fire jumps to the house next door (more easily downwind), into gardens and onto parked cars. Dry grass, crops and hedges carry a grass fire with the wind (roads and rivers are firebreaks), trees burn to charcoal, and the dead burn too. Burning cars explode when there is fuel in the tank; petrol stations, the army fuel dump and the power station's oil tanks explode with a force that depends on how much fuel they still hold. Rain and snow put fires out.
- Scarred ground: blasts at ground level leave craters, in fields and in the road (traffic turns back or drives round them), and burnt ground stays black.
- Military cordon: when the outbreak is announced a convoy of army trucks drives in from the south, sets up a camp beside the south road (tents, sandbag walls, watchtowers, a fuel dump) and then closes every road out of the map one after the other. The trucks shuttle barriers, sandbags, wire and soldiers out to the eight roadblocks, which grow in stages. Once a road is closed, fleeing drivers either turn back and find shelter somewhere, or try to break out across the fields, where the soldiers open fire on them. Soldiers carry limited ammunition and walk back to the camp to rearm; trucks burn fuel, top up from the camp's fuel dump or at petrol stations, push wrecks off the road, and once dry they are abandoned and their soldiers continue on foot. Bitten soldiers rise again.
- Night and light: fires and explosions light up their surroundings, soldiers and survivors carry flashlights, the army camp has floodlight masts and the roadblocks sweep searchlights over the fields.
- Radio: a scanner panel follows the police, fire brigade, army, emergency services and news channels in a timestamped log; important calls also show as toasts.
- Fire brigade: three engines with six firefighters each, 2,400 L tanks and a station cistern. They answer fire calls, run hoses from hydrants (while the district has water) or draw from open water, spray the flames floor by floor and pull out when zombies close in.
- Police: five patrol cars with limited ammunition. They patrol, respond to incidents, set up a cordon round the worst cluster of zombies, radio when they are overrun and fall back when the outbreak outgrows them. Blue lights flash, and at night the beacons light the street.
- Bridges and the dam: the river bridges are built from piers and deck slabs. Blow out a pier or too much of the deck and the span drops into the river, so traffic and pedestrians can no longer use the road. The reservoir dam west of town breaks where it is hit; the breach erodes wider and a shallow-water flood runs down the valley. It stalls and wrecks cars, sweeps people away, puts out fires, floods houses (spoiling food), washes bridge decks off and leaves silt behind.
- Tanks and a helicopter: two main battle tanks reach the camp at stage 3. They drive to the roadblock under the most pressure, crush wrecks, trees and zombies, fire the machine gun and use high-explosive rounds on crowds when no one friendly is close. Fuel and shells come from the camp. Eagle 1 arrives at stage 4: it flies ammunition out to roadblocks that are running short, circles outbreaks with a door gunner, kicks up rotor wash and carries a searchlight at night. It autorotates into a crash when it is hit or runs out of fuel.
- Graphics quality: Auto, Low, Medium or High. Auto picks a level from the device (mobile, CPU cores, memory and GPU) and steps down if the frame rate stays low. The levels change resolution, shadow map size and refresh rate, ambient occlusion, bloom, particle and weather density, texture refresh and physics rate. The choice is remembered.

## Run

```bash
npm install
npm run dev      # development server
npm run build    # production build in dist/
```

## Controls

| Input | Action |
| --- | --- |
| Click / tap | use the selected tool |
| Drag, right-drag, WASD | pan |
| Q / E, middle-drag | rotate |
| Scroll, pinch | zoom |
| 1–8 | select tool |
| Space | pause |
| N | skip 3 hours |
