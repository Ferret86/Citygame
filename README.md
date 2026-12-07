# Crumbleton

A cosy isometric city sandbox where everything can be destroyed. Built with Three.js.

- Procedural city of roads, intersections, plazas, parks, row houses, apartment slabs and towers
- Every building is built from storey-sized cells with a structural model: knock out the lower floors and what's above collapses, shatters on impact and piles up as rubble
- Working traffic: cars follow lanes, stop at traffic lights, turn at intersections and U-turn at rubble
- Pedestrians walk the sidewalks, wait for the walk signal at crosswalks, and flee from explosions
- Day/night cycle with lit windows, street lamps, headlights and moonlight shadows
- Ink outlines, screen-space ambient occlusion, bloom and colour grading
- Tools: Inspect, Charge, Missile, Meteor, Orbital Laser, Controlled Demolition, Earthquake, Zombie, Rebuild
- Zombie outbreak: the bitten lie still like corpses and rise when someone comes close; people hide in buildings, where quiet ones are safe but noise draws zombies in to break in; zombies hear running, screaming people from far away but barely notice calm ones; explosions attract them; panicking drivers run them over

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
