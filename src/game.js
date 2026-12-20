import * as THREE from 'three';
import { Buildings } from './world/buildings.js';
import { Props } from './world/props.js';
import { Rubble } from './world/rubble.js';
import { Structures } from './world/structures.js';
import { Scars } from './world/scars.js';
import { Jobs } from './sim/jobs.js';
import { SkyLight } from './world/skylight.js';
import { makeFacadeTexture } from './world/facadeTex.js';
import { makeGroundTexture } from './world/groundTex.js';
import { Fire } from './sim/fire.js';
import { Flood } from './sim/flood.js';
import { Services } from './sim/services.js';
import { Armor } from './sim/armor.js';
import { Groups } from './sim/groups.js';
import { Outside } from './sim/outside.js';
import { Refuge } from './sim/refuge.js';
import { Hygiene } from './sim/hygiene.js';
import { Hunting } from './sim/hunting.js';
import { Virus } from './sim/virus.js';
import { Meta } from './sim/meta.js';
import { NightLights } from './fx/lights.js';
import { generateCity } from './world/city.js';
import { pendingCity } from './world/cities.js';
import { Traffic } from './sim/traffic.js';
import { Pedestrians } from './sim/pedestrians.js';
import { Survival } from './sim/survival.js';
import { Military } from './sim/military.js';
import { Climate } from './sim/climate.js';
import { Weather } from './fx/weather.js';
import { Physics } from './sim/physics.js';
import { FX } from './fx/fx.js';
import { Environment } from './fx/environment.js';
import { Post } from './fx/post.js';
import { CameraRig } from './camera.js';
import { Audio } from './audio.js';
import { UI } from './ui/ui.js';
import { SaveGame } from './save.js';
import { uniforms, FX_LAYER } from './shared.js';
import { BLOCK_Y, FLOOR_H, CITY_HALF, NB, setCitySize } from './config.js';
import { rand } from './util/rng.js';

export const TOOLS = [
  { id: 'inspect', name: 'Inspect', radius: 0, hint: 'Hover over buildings to inspect them. Drag to pan the camera.', touch: 'Tap a building to inspect it. Drag to pan, pinch to zoom.' },
  { id: 'charge', name: 'Charge', radius: 5, hint: 'Click anywhere to set off a small demolition charge.' },
  { id: 'missile', name: 'Missile', radius: 9, hint: 'Click to call in a missile strike.' },
  { id: 'meteor', name: 'Meteor', radius: 17, hint: 'Click to summon a meteor. Best enjoyed from a distance.' },
  { id: 'laser', name: 'Laser', radius: 3, hint: 'Hold and drag to carve through the city with an orbital laser.', touch: 'Touch and drag to carve with the laser. Two fingers to move the camera.' },
  { id: 'fire', name: 'Fire', radius: 6, hint: 'Click to start a fire. It spreads through buildings, gardens and dry fields; fuel tanks and petrol stations explode.' },
  { id: 'demolish', name: 'Demolish', radius: 0, hint: 'Click a building to bring it down with a controlled demolition.' },
  { id: 'quake', name: 'Quake', radius: 130, hint: 'Click to trigger an earthquake. Tall buildings suffer most.' },
  { id: 'zombie', name: 'Zombie', radius: 1.6, hint: 'Click to release a zombie. Anyone it bites turns a few seconds later. Explosions attract them.', touch: 'Tap to release a zombie. Anyone it bites turns a few seconds later.' },
  { id: 'rebuild', name: 'Rebuild', action: true, hint: 'Rebuild the entire city.' },
];

const VALUE = { cell: 180000, roof: 45000, prop: 30000, car: 28000, tree: 2500, pine: 2500, lamp: 6000, bush: 400, bollard: 300, bin: 250, hydrant: 1800, sign: 400, postbox: 900 };

/** What each graphics level costs. */
const QUALITY = {
  // pixel ratio cap, shadow map, shadow refresh, AO, bloom, outline pre-pass scale,
  // particle share, rain/snow share, flood + scar texture refresh (s), physics Hz
  high: { pr: 1.5, shadow: 4096, shadowEvery: 1, ao: true, bloom: true, norm: 1, fx: 1, weather: 1, floodTex: 0.12, scarTex: 0.5, physHz: 45 },
  medium: { pr: 1.15, shadow: 2048, shadowEvery: 1, ao: true, bloom: true, norm: 0.75, fx: 0.65, weather: 0.6, floodTex: 0.2, scarTex: 0.8, physHz: 40 },
  low: { pr: 0.85, shadow: 2048, shadowEvery: 2, ao: false, bloom: false, norm: 0.7, fx: 0.35, weather: 0.3, floodTex: 0.35, scarTex: 1.2, physHz: 30 },
};

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.quality = 'high';
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 25, 3000);
    this.camera.layers.enableAll();

    this.rubble = new Rubble();
    this.scars = new Scars();
    this.audio = new Audio();
    this.physics = new Physics((x, y, z) => this.support(x, y, z));
    this.buildings = new Buildings(this);
    this.props = new Props(this);
    // which city: the home city, or the one a reload was asked to build (its size first: the road graph needs it)
    this.city = pendingCity();
    setCitySize(this.city.nb);
    this.structs = new Structures(this);
    this.traffic = new Traffic(this);
    this.fx = new FX(this, this.scene);
    this.env = new Environment(this.scene, this.renderer);
    this.rig = new CameraRig(this.camera, canvas);

    const ground = generateCity(this, this.city.seed, this.city.plan);
    this.rubble.ground; // remember the ground as built
    this.scene.add(ground);
    this.buildings.build(this.scene);
    this.sky = new SkyLight(this); this.sky.full();
    makeFacadeTexture(); makeGroundTexture();
    this.props.build(this.scene);
    this.structs.build(this.scene);
    this.incidents = [];
    this.traffic.build(this.scene);
    this.peds = new Pedestrians(this, Math.min(30000, +(new URLSearchParams(location.search).get('peds')) || Math.round(1100 * (NB / 8) ** 2 / 50) * 50));
    this.peds.build(this.scene);
    this.climate = new Climate(this);
    this.weather = new Weather(this.scene);
    this.military = new Military(this);
    this.military.build(this.scene);
    this.fire = new Fire(this);
    this.jobs = new Jobs(this);
    this.flood = new Flood(this, this.scene);
    this.lights = new NightLights(this, this.scene);
    this.survival = new Survival(this);
    this.survival.reset();
    this.services = new Services(this);
    this.services.build(this.scene);
    this.groups = new Groups(this);
    this.groups.build(this.scene);
    this.armor = new Armor(this);
    this.armor.build(this.scene);
    this.outside = new Outside(this);
    this.outside.build(this.scene);
    this.refuge = new Refuge(this);
    this.refuge.build(this.scene);
    this.hygiene = new Hygiene(this);
    this.hygiene.build(this.scene);
    this.hygiene.reset();
    this.hunting = new Hunting(this);
    this.hunting.reset();
    this.meta = new Meta(); // the strain archive: carries over between games as the virus
    this.virus = new Virus(this);
    this.virus.reset();
    this.post = new Post(this.renderer, this.scene, this.camera);

    // targeting reticle
    const rm = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false });
    this.reticle = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 72).rotateX(-Math.PI / 2), rm);
    const fill = new THREE.Mesh(new THREE.CircleGeometry(1, 72).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff7a3d, transparent: true, opacity: 0.16, depthWrite: false, depthTest: false }));
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.06, 16).rotateX(-Math.PI / 2), rm);
    this.reticle.add(fill, ring, dot);
    this.reticle.traverse((o) => { o.layers.set(FX_LAYER); o.renderOrder = 10; });
    this.reticle.visible = false;
    this.reticleRing = ring;
    this.scene.add(this.reticle);
    // laser beam
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 16, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.4, 3.2), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.beamCore = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 10, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 6, 6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.beam.add(this.beamCore); this.beamCore.scale.set(0.4, 1, 0.4);
    this.beam.layers.set(FX_LAYER); this.beamCore.layers.set(FX_LAYER);
    this.beam.visible = false; this.scene.add(this.beam);
    this.laserLight = new THREE.PointLight(0xff60d0, 0, 60, 1.5); this.scene.add(this.laserLight);
    this.projectiles = [];
    this.timers = [];
    this.quakes = [];

    this.tool = 'inspect';
    this.speed = 1;
    this.flash = 0;
    this.stats = { damage: 0, cars: 0, trees: 0, down: 0, tallDown: 0, pieces: 0, crashes: 0, zombies: 0, infected: 0, roadkill: 0, loots: 0, shot: 0, overrun: 0, melee: 0, rounds: 0, mercy: 0, chopped: 0, sickDeaths: 0, harvests: 0, dry: 0, bogged: 0, offroad: 0, escaped: 0, refuels: 0, siphoned: 0, turnedBack: 0, sheltered: 0, shotDrivers: 0, breakouts: 0, soldiersLost: 0 };
    this.ui = new UI(this);
    this.setupInput();
    // graphics quality: remembered choice, else 'auto' (detected from the device)
    let saved = null; try { saved = localStorage.getItem('crumbleton.quality'); } catch { /* private mode */ }
    this.qualityMode = QUALITY[saved] || saved === 'auto' ? saved : 'auto';
    this.detected = this.detectQuality();
    this.applyQuality(this.qualityMode === 'auto' ? this.detected : this.qualityMode);
    this.ui.showQuality(this.qualityMode, this.quality);
    this.resize();
    addEventListener('resize', () => this.resize());
    this.clock = new THREE.Timer();
    this.frame = this.frame.bind(this);
    this.started = false;
    // a virus run in progress is kept: every few game hours, and whenever the page is put away
    this.saver = new SaveGame(this); this.saveT = 0;
    const away = () => { if (this.virus.on && this.virus.started && !this.virus.result) this.saver.save(); };
    addEventListener('pagehide', away);
    document.addEventListener('visibilitychange', () => { if (document.hidden) away(); });
    this.ui.boot(this.city.then);
    requestAnimationFrame(this.frame);
  }

  // ------------------------------------------------------------ world queries
  support(x, y, z) {
    const r = this.rubble.get(x, z);
    const s = this.buildings.supportTop(x, y, z);
    if (s && s.y > r) return s;
    return { y: r, piece: null };
  }
  isVisible(x, z) {
    const v = new THREE.Vector3(x, 0, z).project(this.camera);
    return Math.abs(v.x) < 1.15 && Math.abs(v.y) < 1.15 && v.z < 1;
  }

  // ------------------------------------------------------------ callbacks
  onPieceDestroyed(p) {
    this.sky.touch(p.b);
    this.stats.damage += p.kind === 0 ? VALUE.cell * (1 + p.iy * 0.04) : p.kind === 1 ? VALUE.roof : VALUE.prop;
    this.stats.pieces++;
    if (this.jobs) this.jobs.onPiece(p);
  }
  /** A place of danger: pedestrians and drivers nearby flee, others route around it. */
  addIncident(x, z, r, sev, ttl) {
    // merge with a nearby incident instead of piling up
    for (const inc of this.incidents) {
      if (Math.hypot(inc.x - x, inc.z - z) < Math.min(inc.r, r) * 0.4) {
        inc.r = Math.max(inc.r, r); inc.sev = Math.max(inc.sev, sev); inc.ttl = Math.max(inc.ttl, ttl); return inc;
      }
    }
    const inc = { x, z, r, sev, ttl };
    this.incidents.push(inc);
    if (this.incidents.length > 40) this.incidents.shift();
    return inc;
  }
  updateIncidents(dt) {
    for (let i = this.incidents.length - 1; i >= 0; i--) {
      const inc = this.incidents[i];
      inc.ttl -= dt;
      if (inc.ttl <= 0) this.incidents.splice(i, 1);
    }
  }
  onCrash(a, b, rel) {
    this.stats.crashes++;
    this.stats.damage += 12000 + rel * 3000;
    const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
    const p = new THREE.Vector3(x, 1, z);
    this.addIncident(x, z, 28 + rel * 1.5, Math.min(1, 0.3 + rel / 25), 45);
    this.fx.chips(p, 0xb8c4cc, 6, 3 + rel * 0.3);
    this.fx.dust(p, 1.2, 1);
    this.fx.smokeAt(p, 30, 0.6);
    if (rel > 13 && rand() < 0.5) this.fx.fireAt(new THREE.Vector3(x, 0.6, z), 20 + rand() * 20, 0.5);
    if (rel > 15 && rand() < 0.3) this.fire.igniteCar(rand() < 0.5 ? a : b);
    if (rel > 4 && rand() < 0.5) this.peds.carAlarm(x, z); // the din carries for blocks
    this.audio.crash(rel, this.camDist(p));
    const now = performance.now();
    if (!this.lastCrashToast || now - this.lastCrashToast > 4000) {
      this.lastCrashToast = now;
      this.ui.radio('police', 'Car crash: the road is blocked', true, 'warn');
    }
  }
  // ------------------------------------------------------------ outbreak
  releaseZombie(p) {
    const P = this.peds, V = this.virus;
    if (V.on && V.started) { this.ui.toast('Patient zero is already loose. Spend your mutation points instead.', 'warn'); return; }
    // recruit a citizen nobody is looking at (keeps the population constant)
    let pick = -1;
    for (let k = 0; k < 400; k++) {
      const i = (rand() * P.count) | 0;
      if (P.zom[i] !== 0 || P.state[i] === 2) continue;
      pick = i;
      if (!this.isVisible(P.x[i], P.z[i])) break;
    }
    if (pick < 0) { this.ui.toast('There is nobody left to infect', 'warn'); return; }
    P.makeZombie(pick, p.x, p.z); // snapped to the nearest street or sidewalk
    const x = P.x[pick], z = P.z[pick];
    if (V.on) {
      // the virus starts with someone who does not know yet: bitten, still on their feet, out among people
      P.setSpec(pick, 0);
      P.zom[pick] = 1; P.state[pick] = 0; P.inc[pick] = 60 + rand() * 30; P.knock[pick] = 0; P.task[pick] = 0;
      const a = P.zomAttr.array; a[pick] = 0; P.zomAttr.needsUpdate = true;
      P.spd[pick] = 1.15 + rand() * 0.5;
      V.started = true; V.patient = pick; this.ui.virusStarted(); return;
    }
    this.stats.zombies++;
    const pos = new THREE.Vector3(x, this.rubble.get(x, z) + 0.6, z);
    this.fx.dust(pos, 0.8, 1);
    this.audio.groan(this.camDist(pos));
    if (this.stats.zombies === 1) this.ui.toast('Patient zero is loose. Keep clicking to release more.', 'warn');
  }
  onBite(x, z, inside = false) {
    this.stats.infected++;
    if (this.virus) this.virus.onInfect();
    if (inside) { if (this.isVisible(x, z)) this.audio.scream(this.camDist({ x, z })); return; }
    this.addIncident(x, z, 24, 0.55, 8);
    const p = new THREE.Vector3(x, this.rubble.get(x, z) + 0.5, z);
    this.fx.chips(p, 0x8a1010, 4, 2);
    if (this.isVisible(x, z)) this.audio.bite(this.camDist(p));
    if (this.stats.infected === 1) this.ui.toast('First infection! The bitten will rise again.', 'boom');
    if (this.peds.humans <= 1 && !this.endToast) { this.endToast = true; this.ui.toast('Nobody is left alive.', 'boom'); }
  }
  onTurned(x, z) {
    if (this.isVisible(x, z) && rand() < 0.5) this.audio.groan(this.camDist({ x, z }));
  }
  onChopParty(b, p, n) {}
  onShelterNoise(x, z) {
    if (this.isVisible(x, z)) this.audio.scream(this.camDist({ x, z }) * 1.6); // muffled through the walls
  }
  onBreakIn(x, z) {
    const p = new THREE.Vector3(x, this.rubble.get(x, z) + 1, z);
    this.fx.chips(p, 0x9aa0a6, 3, 2);
    if (this.isVisible(x, z)) this.audio.thud(6);
    const now = performance.now();
    if (!this.lastBreakToast || now - this.lastBreakToast > 8000) { this.lastBreakToast = now; this.ui.radio('civil', 'Zombies are breaking into a building!', true, 'warn'); }
  }
  onParty(home, target, n) {
    this.stats.parties = (this.stats.parties || 0) + 1;
    if (home.sv.camp) this.ui.radio('civil', `${home.name}: ${n} of us are heading out to ${target.name} for supplies`, this.isVisible(home.sv.door.x, home.sv.door.z));
  }
  onAbandon(b) {
    if (this.isVisible(b.sv.door.x, b.sv.door.z) || b.sv.camp) this.ui.toast(`${b.name} ran out of supplies. The survivors move on.`, 'warn');
  }
  onCampOverrun(b) {
    this.stats.overrun++;
    this.ui.radio('civil', `Camp ${b.name} has been overrun`, true, 'boom');
    if (this.virus) this.virus.onShelterFell();
  }
  onGunshot(b, door, tx, tz, hit) {
    const from = new THREE.Vector3(door.x, this.rubble.get(door.x, door.z) + 1.4, door.z);
    this.fx.chips(from, 0xffd27a, 2, 3);
    if (hit) this.fx.chips(new THREE.Vector3(tx, this.rubble.get(tx, tz) + 1, tz), 0x6a1010, 4, 2);
    if (this.isVisible(door.x, door.z)) this.audio.gunshot(this.camDist(from));
  }
  onPersonShot(x, z, tx, tz, hit) {
    const from = new THREE.Vector3(x, this.rubble.get(x, z) + 1.3, z);
    this.fx.chips(from, 0xffd27a, 2, 3);
    if (hit) this.fx.chips(new THREE.Vector3(tx, this.rubble.get(tx, tz) + 1, tz), 0x6a1010, 4, 2);
    if (this.isVisible(x, z)) this.audio.gunshot(this.camDist(from));
  }
  onScream(x, z) {
    if (this.isVisible(x, z)) this.audio.scream(this.camDist({ x, z }));
  }
  onRoadkill(x, z, car) {
    this.stats.roadkill++;
    const g = this.rubble.get(x, z);
    this.fx.chips(new THREE.Vector3(x, g + 0.6, z), 0x6a1010, 6, 3 + car.v * 0.3);
    this.fx.decals.add(x, g, z, 1.4);
    this.audio.thud(car.v * 2);
  }
  onCollapse(b, n) {
    if (n > 8) this.addIncident((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2, 45 + Math.min(60, n / 4), 1.3, 30);
    this.audio.rumble(Math.min(1, n / 60));
    const d = this.camDist(b.min);
    if (n > 20) this.rig.addShake(Math.min(1.2, n / 150) * Math.max(0.2, 1 - d / 500));
    if (n > 25) {
      const c = new THREE.Vector3((b.min.x + b.max.x) / 2, BLOCK_Y + 4, (b.min.z + b.max.z) / 2);
      setTimeout(() => this.fx.bigDust(c, Math.min(14, 4 + n / 30)), 900);
    }
  }
  onBuildingDown(b) {
    this.stats.down++;
    if (b.ny >= 10) this.stats.tallDown++;
    this.ui.radio('news', `${b.name} has collapsed`, true, 'boom');
  }
  onPropDestroyed(p) {
    if (p.chopped) { this.stats.chopped++; return; } // survivors cutting firewood
    this.stats.damage += VALUE[p.kind] || 1000;
    if (p.kind === 'tree' || p.kind === 'pine') this.stats.trees++;
  }
  /** a bridge deck has a hole in it: the road and the footpaths across are closed */
  onBridgeCut(g) {
    this.traffic.cutAt(g.rect);
    this.peds.cutAt(g.rect);
    this.stats.bridges = (this.stats.bridges || 0) + 1;
    this.ui.radio('police', `The ${g.name} has collapsed. The road is closed`, true, 'bad');
    this.addIncident(g.cx, g.cz, 40, 0.8, 20);
  }
  /** a slab of a bridge deck falls: whatever is on it goes with it */
  onDeckLost(p) {
    this.traffic.fallAt(p.rect);
    this.peds.fallAt(p.rect);
  }

  onCarWrecked(c) {
    this.stats.damage += VALUE.car;
    this.stats.cars++;
    if (rand() < 0.6) this.fx.fireAt(new THREE.Vector3(c.x, c.y + 0.5, c.z), 10 + rand() * 15, 0.5);
  }
  crushAt(pos, r) {
    this.traffic.crushAt(pos, r);
    const t = this.tool;
  }
  camDist(p) { return Math.hypot(p.x - this.rig.target.x, p.z - this.rig.target.z); }

  // ------------------------------------------------------------ weapons
  explode(point, radius, power, opts = {}) {
    const b = this.buildings.explode(point, radius, power, opts);
    this.props.blast(point, radius * 1.7, power);
    this.structs.explode(point, radius, power);
    // a blast at ground level leaves a crater (also in the road) and sets things alight
    const gy = this.rubble.get(point.x, point.z);
    if (point.y - gy < radius * 0.6 && !opts.noCrater) this.scars.crater(point.x, point.z, Math.min(radius * 0.8, 1.2 + radius * 0.5) * (opts.quiet ? 0.6 : 1));
    if (point.y - gy < radius * 1.5) this.scars.dustAt(point.x, point.z, radius * 2.4, opts.quiet ? 0.12 : 0.3);
    if (opts.fire !== false && this.fire) this.fire.onExplosion(point, radius, power);
    this.traffic.blast(point, radius * 1.35, power);
    if (this.armor) this.armor.blast(point, radius, power);
    if (this.groups) this.groups.blast(point, radius, power);
    this.peds.scare(point, radius * 6, radius * 1.5);
    // danger zone that people and drivers perceive and flee from
    this.addIncident(point.x, point.z, radius * 7 + 20, Math.min(2, 0.5 + radius / 9), opts.quiet ? 6 : 25);
    if (!opts.quiet) {
      this.fx.explosion(point, radius);
      const d = this.camDist(point);
      this.rig.addShake(Math.min(2.6, radius / 6) * Math.max(0.15, 1 - d / 450));
      this.audio.explosion(radius, d);
      this.flash = Math.min(0.5, this.flash + radius / 50);
    }
    return b;
  }

  useTool(pick) {
    const t = this.tool;
    if (!pick) { if (t === 'inspect') this.ui.closeGroup(); return; }
    // on a job only its tools work, and every shot counts
    if (t === 'demolish' && !pick.building) { this.ui.toast('Click on a building to demolish it', 'warn'); return; }
    if (this.jobs.active && !this.jobs.use(t)) return;
    const p = pick.point;
    if (t === 'charge') this.explode(p, 5, 14);
    else if (t === 'missile') this.launch(p, 'missile');
    else if (t === 'meteor') this.launch(p, 'meteor');
    else if (t === 'demolish') {
      if (pick.building) this.demolish(pick.building);
      else this.ui.toast('Click on a building to demolish it', 'warn');
    } else if (t === 'quake') this.startQuake(p);
    else if (t === 'fire') this.fire.incendiary(p);
    else if (t === 'zombie') this.releaseZombie(p);
    else if (t === 'inspect') this.ui.inspect(pick.building);
  }

  launch(target, kind) {
    const yaw = this.rig.yaw + Math.PI * 0.55 + (rand() - 0.5) * 0.6;
    const dist = kind === 'meteor' ? 700 : 260;
    const height = kind === 'meteor' ? 650 : 320;
    const start = new THREE.Vector3(target.x - Math.sin(yaw) * dist * -1, height, target.z - Math.cos(yaw) * dist * -1);
    if (kind === 'missile') start.set(target.x + (rand() - 0.5) * 200, height, target.z + (rand() - 0.5) * 200);
    const speed = kind === 'meteor' ? 320 : 230;
    const dir = target.clone().sub(start); const len = dir.length(); dir.divideScalar(len);
    let mesh;
    if (kind === 'meteor') {
      mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(5, 1), new THREE.MeshStandardMaterial({ color: 0x3a2a22, emissive: new THREE.Color(3, 1.2, 0.3), emissiveIntensity: 1, flatShading: true }));
    } else {
      mesh = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 4, 8).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xdedcd6, roughness: 0.4 }));
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.1, 8).rotateX(Math.PI / 2).translate(0, 0, 2.5), new THREE.MeshStandardMaterial({ color: 0xc8453b }));
      mesh.add(body, nose);
    }
    mesh.position.copy(start);
    mesh.lookAt(target);
    mesh.traverse((o) => o.layers.set(FX_LAYER));
    this.scene.add(mesh);
    const pr = { kind, pos: mesh.position, mesh, dir, speed, remaining: len, target: target.clone(), done: false };
    this.projectiles.push(pr);
    this.fx.trail(pr, kind);
    this.audio.launch();
    if (kind === 'meteor') this.ui.toast('Meteor incoming!', 'warn');
  }

  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const step = p.speed * dt;
      p.mesh.rotation.z += dt * 3;
      // stop early if we hit a building on the way
      let hit = false;
      if (step >= p.remaining) { p.pos.copy(p.target); hit = true; }
      else {
        p.pos.addScaledVector(p.dir, step); p.remaining -= step;
        const b = this.buildings.buildingAt(p.pos.x, p.pos.z);
        if (b && this.buildings.cellAt(b, p.pos.x, p.pos.y, p.pos.z)) hit = true;
        if (p.pos.y < this.rubble.get(p.pos.x, p.pos.z)) hit = true;
      }
      if (hit) {
        p.done = true;
        this.scene.remove(p.mesh);
        if (p.kind === 'meteor') { this.explode(p.pos.clone(), 17, 34); this.rig.addShake(2.5); }
        else this.explode(p.pos.clone(), 9, 22);
        this.projectiles.splice(i, 1);
      }
    }
  }

  demolish(b) {
    if (b.intact === 0) return;
    this.ui.toast(`Demolishing ${b.name}…`, 'boom');
    const cells = b.pieces.filter((p) => p.kind === 0 && p.iy <= 1 && p.state === 0);
    const ground = cells.filter((p) => p.iy === 0);
    const n = Math.min(10, ground.length);
    for (let k = 0; k < n; k++) {
      const p = ground[(rand() * ground.length) | 0];
      this.timers.push({ t: 0.15 * k, fn: () => {
        const c = p.center.clone();
        this.fx.explosion(c, 2.2);
        this.audio.explosion(2, this.camDist(c));
        this.rig.addShake(0.25);
      } });
    }
    this.timers.push({ t: 0.15 * n + 0.4, fn: () => {
      for (const p of cells) if (p.state === 0) this.buildings.destroyPiece(p, p.center.clone().add(new THREE.Vector3(rand() - 0.5, 1, rand() - 0.5)), 2, rand() < 0.5);
      this.buildings.markDirty(b);
      const c = new THREE.Vector3((b.min.x + b.max.x) / 2, BLOCK_Y + 2, (b.min.z + b.max.z) / 2);
      this.fx.bigDust(c, Math.max(6, Math.max(b.nx, b.nz) * 1.6));
      this.peds.scare(c, 90, 0);
      this.audio.explosion(6, this.camDist(c));
      this.audio.rumble(1);
    } });
  }

  startQuake(p) {
    this.quakes.push({ pos: p.clone(), t: 0, dur: 7 });
    this.addIncident(p.x, p.z, 140, 1.4, 14);
    this.ui.toast('Earthquake!', 'warn');
    this.audio.rumble(1);
    this.peds.scare(p, 300, 0);
  }
  updateQuakes(dt) {
    for (let i = this.quakes.length - 1; i >= 0; i--) {
      const q = this.quakes[i];
      q.t += dt;
      const env = Math.sin(Math.min(1, q.t / q.dur) * Math.PI);
      this.rig.shake = Math.max(this.rig.shake, 0.9 + env * 1.4);
      this.audio.rumble(env);
      this.buildings.quake(q.pos, 130, env * 1.2, dt);
      this.structs.quake(q.pos, 130, env * 1.2, dt);
      // broken gas lines catch fire
      if (rand() < dt * 0.9 * env) {
        const a = rand() * 6.28, r = rand() * 110, b = this.buildings.buildingAt(q.pos.x + Math.cos(a) * r, q.pos.z + Math.sin(a) * r);
        if (b && b.intact) { const ps = b.pieces.filter((p) => p.state === 0 && p.kind === 0 && p.iy === 0); if (ps.length) this.fire.ignitePiece(ps[(rand() * ps.length) | 0], 0.4); }
      }
      if (rand() < dt * 6 * env) {
        const a = rand() * 6.28, r = rand() * 110;
        const pt = new THREE.Vector3(q.pos.x + Math.cos(a) * r, 0, q.pos.z + Math.sin(a) * r);
        this.props.blast(pt, 8, 5);
        this.fx.dust(new THREE.Vector3(pt.x, this.rubble.get(pt.x, pt.z) + 1, pt.z), 2, 2);
      }
      if (q.t >= q.dur) this.quakes.splice(i, 1);
    }
  }

  updateLaser(dt) {
    const firing = this.tool === 'laser' && this.input.firing && this.hover;
    this.beam.visible = !!firing;
    this.audio.laser(!!firing);
    if (!firing) { this.laserLight.intensity = 0; return; }
    const p = this.hover.point;
    const top = p.y + 400;
    this.beam.position.set(p.x, (p.y + top) / 2, p.z);
    const w = 1.2 + Math.sin(performance.now() * 0.05) * 0.25;
    this.beam.scale.set(w, top - p.y, w);
    this.laserLight.position.set(p.x, p.y + 3, p.z);
    this.laserLight.intensity = 400;
    this.laserAcc = (this.laserAcc || 0) + dt;
    if (this.laserAcc > 0.06) {
      this.laserAcc = 0;
      this.explode(p, 3.2, 9, { quiet: true, scorch: 1.4 });
      this.fx.fire.emit(p.x, p.y + 0.5, p.z, (rand() - 0.5) * 6, 6 + rand() * 6, (rand() - 0.5) * 6, 0.5, 3, 0.5, [4, 1.6, 3.4, 1], [1, 0.3, 0.5, 0], 1, -8);
      for (let k = 0; k < 4; k++) this.fx.fire.emit(p.x, p.y + 0.3, p.z, (rand() - 0.5) * 20, rand() * 14, (rand() - 0.5) * 20, 0.5 + rand() * 0.4, 0.4, 0.1, [4, 2.5, 1.5, 1], [2, 0.4, 0.2, 0], 1, -18);
      if (rand() < 0.35) this.fx.smoke.emit(p.x, p.y + 1, p.z, (rand() - 0.5) * 2, 4, (rand() - 0.5) * 2, 4, 2, 9, [0.25, 0.24, 0.24, 0.6], [0.5, 0.5, 0.5, 0], 0.5, 1);
      if (rand() < 0.15) this.fx.decals.add(p.x, this.rubble.get(p.x, p.z), p.z, 3.5);
      this.rig.addShake(0.05);
    }
  }

  rebuild(quiet) {
    this.physics.clear();
    this.rubble.reset();
    this.buildings.resetInstances();
    this.sky.reset();
    this.props.reset();
    this.structs.reset();
    this.fire.reset();
    this.flood.reset();
    this.traffic.reset();
    this.peds.reset();
    this.military.reset();
    this.survival.reset();
    this.services.reset();
    this.armor.reset();
    this.groups.reset();
    this.outside.reset();
    this.refuge.reset();
    this.hygiene.reset();
    this.hunting.reset();
    this.virus.reset();
    this.fx.clear();
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    this.projectiles.length = 0; this.timers.length = 0; this.quakes.length = 0; this.incidents.length = 0; this.endToast = false;
    if (!quiet) this.ui.toast('The city has been rebuilt', 'ok');
  }

  // ------------------------------------------------------------ input
  pick(cx, cy) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, this.camera);
    let hit = this.buildings.raycast(ray.ray);
    const sh = this.structs.raycast(ray.ray);
    if (sh && (!hit || sh.t < hit.t)) hit = { t: sh.t, point: sh.point, building: null, piece: null };
    // ground (march to rubble height field)
    const o = ray.ray.origin, d = ray.ray.direction;
    let gp = null;
    if (d.y < 0) {
      let t = (BLOCK_Y + 20 - o.y) / d.y;
      for (let k = 0; k < 120; k++) {
        const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
        const g = this.rubble.get(x, z);
        if (y <= g) { gp = new THREE.Vector3(x, g, z); break; }
        t += Math.max(0.3, (y - g) / -d.y);
      }
      if (!gp) { t = -o.y / d.y; gp = new THREE.Vector3(o.x + d.x * t, 0, o.z + d.z * t); }
    }
    const gt = gp ? gp.distanceTo(o) : Infinity;
    if (hit && hit.t < gt) return { point: hit.point, building: hit.building, piece: hit.piece };
    if (!gp) return null;
    if (Math.abs(gp.x) > 2000 || Math.abs(gp.z) > 2000) return null;
    return { point: gp, building: null };
  }

  setupInput() {
    // anything the player does wakes the full frame rate
    const wake = () => { this.lastInput = performance.now(); };
    for (const ev of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'touchstart']) addEventListener(ev, wake, { capture: true, passive: true });
    const c = this.canvas;
    const pointers = new Map();
    this.input = { firing: false, x: 0, y: 0 };
    let drag = null, pinch = null;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      this.audio.init();
      this.input.x = e.clientX; this.input.y = e.clientY;
      if (e.pointerType !== 'mouse') this.hover = this.pick(e.clientX, e.clientY);
      c.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
        drag = null; this.input.firing = false; return;
      }
      const pan = e.button === 2 || e.button === 1 || e.shiftKey;
      drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, pan, moved: false, rot: e.button === 1 };
      if (!pan && this.tool === 'laser') this.input.firing = true;
    });
    c.addEventListener('pointermove', (e) => {
      this.input.x = e.clientX; this.input.y = e.clientY;
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        this.rig.zoom(pinch.d / d);
        this.rig.rotate(-(ang - pinch.ang));
        this.rig.dragPan(cx - pinch.cx, cy - pinch.cy);
        pinch = { d, ang, cx, cy };
        return;
      }
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 7) drag.moved = true;
      if (drag.rot) this.rig.rotate(dx * 0.006);
      else if ((drag.pan || (drag.moved && this.tool !== 'laser'))) this.rig.dragPan(dx, dy);
      drag.x = e.clientX; drag.y = e.clientY;
    });
    const up = (e) => {
      pointers.delete(e.pointerId);
      if (pinch) { if (pointers.size < 2) pinch = null; drag = null; return; }
      if (drag && !drag.moved && !drag.pan && e.type === 'pointerup') {
        const p = this.pick(e.clientX, e.clientY);
        this.useTool(p);
      }
      drag = null; this.input.firing = false;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => { this.hover = null; });
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.rig.zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
    addEventListener('keydown', (e) => {
      if (e.repeat || this.ui.evCard) return;
      if (e.code === 'KeyV' && this.virus.on && this.started) { this.ui.toggleEvolve(); return; }
      if (e.code === 'KeyM' && this.virus.on && this.started && !this.ui.evo.isOpen) { this.ui.toggleMap(); return; }
      if (this.ui.evo && this.ui.evo.isOpen) return;
      let n = parseInt(e.key, 10);
      if (n === 0) n = 10;
      if (n >= 1 && n <= TOOLS.length) this.ui.selectTool(TOOLS[n - 1].id);
      if (e.code === 'Space') { e.preventDefault(); this.ui.setSpeed(this.speed === 0 ? 1 : 0); }
      if (e.code === 'KeyN') this.env.hour = (this.env.hour + 3) % 24;
    });
  }

  setTool(id) {
    if (this.virus.on && id !== 'inspect' && id !== 'zombie') return;
    if (id === 'rebuild') { if (this.jobs.active) this.ui.jobRestart(); else this.rebuild(); return; }
    if (this.jobs.active && !this.jobs.allows(id)) { this.ui.toast('That tool is not part of this job', 'warn'); return; }
    this.tool = id;
  }

  /** Pick a starting level from what the device tells us about itself. */
  detectQuality() {
    const nav = navigator, ua = nav.userAgent || '';
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const mobile = /Android|iPhone|iPad|iPod|Mobile|Silk/i.test(ua) || (touch && Math.min(screen.width, screen.height) < 900);
    const cores = nav.hardwareConcurrency || 4, mem = nav.deviceMemory || 8;
    let gpu = '';
    try { const gl = this.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ''; } catch { /* blocked */ }
    this.gpuName = gpu;
    const software = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    const weakGpu = /Mali-[4T]|Mali-G[357]\d|Adreno \(TM\) [3-5]\d\d|PowerVR|Intel\(R\) (HD|UHD) Graphics( [2-6]\d\d)?$|GMA/i.test(gpu);
    if (software || weakGpu || (mobile && (cores <= 4 || mem <= 3))) return 'low';
    if (mobile || cores <= 4 || mem <= 4 || /Intel/i.test(gpu)) return 'medium';
    return 'high';
  }

  /** From the settings menu: 'auto', 'low', 'medium' or 'high'. */
  setQuality(mode) {
    this.qualityMode = mode;
    try { localStorage.setItem('crumbleton.quality', mode); } catch { /* private mode */ }
    this.applyQuality(mode === 'auto' ? this.detected : mode);
    this.ui.showQuality(mode, this.quality);
  }

  applyQuality(q) {
    const P = QUALITY[q];
    this.quality = q; this.qp = P;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, P.pr));
    this.post.enabled.ao = P.ao; this.post.enabled.bloom = P.bloom;
    this.post.normScale = P.norm; this.post.shadowEvery = P.shadowEvery;
    const S = this.env.sun.shadow;
    if (S.mapSize.x !== P.shadow) {
      S.mapSize.set(P.shadow, P.shadow);
      if (S.map) { S.map.dispose(); S.map = null; }
    }
    this.fx.setDensity(P.fx);
    this.weather.setDensity(P.weather);
    this.lights.setQuality(q);
    this.flood.texEvery = P.floodTex;
    this.scars.every = P.scarTex;
    this.physHz = P.physHz;
    this.gov = { t: 0, n: 0, acc: 0, good: 0, hold: 6 };
    this.resize();
  }

  /** In auto mode keep an eye on the frame rate and step down (or back up) a level. */
  governQuality(rdt) {
    if (this.qualityMode !== 'auto' || !this.started || document.hidden) return;
    const g = this.gov;
    if (g.hold > 0) { g.hold -= rdt; return; }
    g.t += rdt; g.n++;
    if (g.t < 4) return;
    const fps = g.n / g.t; g.t = 0; g.n = 0;
    const order = ['low', 'medium', 'high'], i = order.indexOf(this.quality);
    if (fps < 26 && i > 0) {
      this.applyQuality(order[i - 1]);
      this.ui.toast(`Graphics lowered to ${order[i - 1]} to keep the game smooth`, 'info', false);
      this.ui.showQuality('auto', this.quality);
    } else if (fps > 55 && i < order.indexOf(this.detected)) {
      if (++g.good >= 4) { this.applyQuality(order[i + 1]); this.ui.showQuality('auto', this.quality); }
    } else g.good = 0;
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // portrait screens get a wider field of view so the framing stays similar
    this.camera.fov = w < h ? 42 : 30;
    this.camera.updateProjectionMatrix();
    this.post.setSize(w, h);
  }

  // ------------------------------------------------------------ loop
  /**
   * How many frames a second the scene needs right now: all of them while the
   * world moves or the player does something, a few while it stands still
   * (paused, or hidden behind the lab or the evolution screen). 0 is no limit.
   */
  /** what the score should say: how bad it is, how empty the streets are, the hour, the army */
  scoreMood() {
    const V = this.virus, P = this.peds, M = this.military, A = this.audio;
    if (!A.ctx) return;
    const on = this.started && V.on && !V.result;
    if (!on) { A.setMood({ on: false }); return; }
    const living = V.living && V.living.city ? V.living.city : P.count, z = P.zombies || 0;
    const turned = z / Math.max(1, z + living);
    const R = V.res, vax = R && R.goal ? Math.max(0, (R.progress || 0) - 0.5) * 0.8 : 0;
    let tension = V.zero ? 0.12 + Math.min(1, turned * 1.6) * 0.6 + vax : 0.04;
    if (V.standT) tension += 0.25;
    if (V.vac && V.vac.on) tension += 0.15;
    const h = this.env.hour, night = h > 20 || h < 5 ? 1 : h > 18 ? (h - 18) / 2 : h < 7 ? (7 - h) / 2 : 0;
    // how empty: against the most people the city had this run (soldiers and the camp count too)
    if (V.t < 1 || !this.livingMax) this.livingMax = living; this.livingMax = Math.max(this.livingMax, living);
    A.setMood({ on: true, tension: Math.min(1, tension), empty: Math.min(1, Math.max(0, 1 - living / this.livingMax)), night, army: M && M.active ? Math.min(1, M.alive / 30) : 0, paused: this.speed === 0 });
  }
  frameCap() {
    const now = performance.now(), U = this.ui;
    if (now - (this.lastInput || 0) < 1500 || this.rig.keys.size) return 0;
    if ((U.lab && U.lab.classList.contains('show')) || (U.evo && U.evo.isOpen) || (U.helpEl && U.helpEl.classList.contains('show'))) return 6;
    if (this.started && this.speed === 0) return 15;
    return 0;
  }
  frame() {
    requestAnimationFrame(this.frame);
    // a still world is drawn less often: the time skipped joins the next frame's step
    const cap = this.frameCap(), now = performance.now();
    if (cap) {
      if (now - (this.lastDraw || 0) < 1000 / cap - 4) return;
      this.gov.t = 0; this.gov.n = 0; this.gov.hold = Math.max(this.gov.hold, 1); // a slow still frame says nothing about the device
    }
    this.lastDraw = now;
    this.clock.update(); const raw = this.clock.getDelta(), rdt = Math.min(0.05, raw);
    if (!cap) this.governQuality(Math.min(0.5, raw));
    const dt = rdt * this.speed;
    uniforms.uTime.value += rdt;
    this.rig.update(rdt);
    this.env.hour = (this.env.hour + dt * (24 / 480)) % 24;
    if (this.virus.on && this.virus.started && !this.virus.result && (this.saveT += dt) > 60) { this.saveT = 0; this.saver.save(); }
    this.climate.update(dt);
    const cl = this.climate;
    this.env.overcast = cl.overcast;
    { const want = [12.5, 15, 11, 8.5][cl.season]; this.env.dayLen = (this.env.dayLen || want) + (want - (this.env.dayLen || want)) * Math.min(1, dt / 60); }
    uniforms.uSnow.value = cl.cover; uniforms.uRain.value = cl.wet;
    uniforms.uMist.value = Math.min(1, cl.rain * 0.8 + cl.overcast * 0.35 + cl.snow * 0.6);
    this.env.update(dt, this.rig.target);
    this.weather.update(this.rig.target, cl.rain, cl.snow);

    if (dt > 0) {
      const steps = Math.ceil(dt / (1 / (this.physHz || 45)));
      const h = dt / steps;
      for (let s = 0; s < steps; s++) this.physics.step(h);
      for (let i = this.timers.length - 1; i >= 0; i--) { const t = this.timers[i]; t.t -= dt; if (t.t <= 0) { this.timers.splice(i, 1); t.fn(); } }
      this.updateProjectiles(dt);
      this.updateQuakes(dt);
      this.updateIncidents(dt);
      this.traffic.update(dt);
      this.peds.update(dt);
      this.survival.update(dt);
      this.groups.update(dt);
      this.military.update(dt);
      this.fire.update(dt);
      this.flood.update(dt);
      this.services.update(dt);
      this.armor.update(dt);
      this.outside.update(dt);
      this.refuge.update(dt);
      this.hygiene.update(dt);
      this.hunting.update(dt);
      this.virus.update(dt);
      this.lights.update(dt);
      this.fx.update(dt);
      this.jobs.update(dt);
      this.updateLaser(dt);
    } else { this.audio.laser(false); this.beam.visible = false; }
    this.buildings.update(dt);
    this.sky.update(rdt); // real time: a rebuild while paused still relights the streets
    this.props.update();
    this.structs.update(dt);
    if ((this.moodT = (this.moodT || 0) - rdt) <= 0) { this.moodT = 0.5; this.scoreMood(); }
    this.audio.update(rdt);

    // hover / reticle
    if (this.started && this.input && (this.input.x || this.input.y)) {
      this.hoverAcc = (this.hoverAcc || 0) + rdt;
      if (this.hoverAcc > 0.05 || this.input.firing) { this.hoverAcc = 0; this.hover = this.pick(this.input.x, this.input.y); }
    }
    const tool = TOOLS.find((t) => t.id === this.tool);
    if (this.hover && tool.radius > 0) {
      this.reticle.visible = true;
      const r = tool.id === 'quake' ? 30 : tool.radius;
      this.reticle.position.set(this.hover.point.x, this.hover.point.y + 0.3, this.hover.point.z);
      const pulse = 1 + Math.sin(performance.now() * 0.006) * 0.04;
      this.reticle.scale.setScalar(r * pulse);
    } else this.reticle.visible = false;

    this.flash = Math.max(0, this.flash - rdt * 1.8);
    this.post.render(this.env.state.night, this.flash);
    this.ui.update(rdt);
  }
}
