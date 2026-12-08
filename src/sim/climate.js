import { rand } from '../util/rng.js';

export const DAY = 480;           // seconds per in-game day
export const SEASON_DAYS = 5;     // a compressed year: 20 days
export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
const BASE_T = [12, 24, 11, -3];  // mean temperature per season (°C)
const RAIN_P = [0.38, 0.16, 0.48, 0.36];

/**
 * Calendar and weather. The year starts in late summer; seasons last a few
 * days. Fronts come and go, summers can bring a drought, winters snow.
 * Everything here is smoothed so the sky and the ground change gradually.
 */
export class Climate {
  constructor(game) {
    this.game = game;
    const q = new URLSearchParams(location.search);
    this.force = q.get('weather');        // clear | rain | storm | snow (testing / screenshots)
    this.startDay = 8 + (+q.get('day') || 0); // day 8 of the year = third day of summer
    this.reset();
  }

  reset() {
    this.day = 0; this.prevHour = this.game.env.hour;
    this.front = 'clear'; this.frontT = DAY * (0.25 + rand() * 0.3);
    this.overcast = 0; this.rain = 0; this.snow = 0; this.cover = 0; this.wet = 0;
    this.dry = 1.5;                       // days since it last rained
    this.droughtUntil = -1;
    this.tOff = 0;
    this.update(0);
    if (this.force) { for (let k = 0; k < 12; k++) this.update(25); if (this.force === 'snow') this.cover = 1; }
  }

  get yearDay() { return this.day + this.startDay; }
  get season() { return Math.floor((this.yearDay % (SEASON_DAYS * 4)) / SEASON_DAYS); }
  get seasonName() { return SEASONS[this.season]; }
  get drought() { return this.season === 1 && this.dry > 2; }
  get growing() { return this.season < 3 && this.temp > 4; }

  update(dt) {
    const env = this.game.env;
    // count days when the clock wraps past midnight
    if (env.hour < this.prevHour - 12) {
      this.day++;
      // a summer may start with a dry spell of a few days
      if (this.yearDay % (SEASON_DAYS * 4) === SEASON_DAYS && rand() < 0.6) this.droughtUntil = this.day + 2 + ((rand() * 2) | 0);
    }
    this.prevHour = env.hour;
    const s = this.season;
    const next = (this.yearDay % SEASON_DAYS) / SEASON_DAYS; // drift towards the next season's mean
    const mean = BASE_T[s] + (BASE_T[(s + 1) % 4] - BASE_T[s]) * Math.max(0, next - 0.5);
    this.temp = mean + this.tOff + 5 * Math.sin(((env.hour - 9) / 24) * Math.PI * 2) - this.overcast * 2;

    // weather fronts
    this.frontT -= dt;
    if (this.frontT <= 0) {
      this.frontT = DAY * (0.15 + rand() * 0.35);
      const p = this.day < this.droughtUntil ? 0.02 : RAIN_P[s];
      const r = rand();
      this.front = r < p * 0.25 ? 'storm' : r < p ? 'rain' : r < p + 0.25 ? 'cloudy' : 'clear';
      // winter brings cold snaps: a few nights well below the season's mean
      this.tOff = s === 3 ? (rand() - 0.62) * 13 : (rand() - 0.5) * 6;
      const G = this.game;
      if (G.started && G.ui && this.front !== this.lastFront) {
        const cold = this.temp < 1;
        const msg = { storm: 'Severe thunderstorm warning: lightning and heavy rain', rain: cold ? 'Snow is on the way' : 'Rain moving in over the region', cloudy: 'Clouding over, dry for now', clear: this.drought ? 'Clear skies, still no rain: high risk of grass fires' : 'Skies clearing' }[this.front];
        G.ui.radio('weather', msg, this.front === 'storm');
      }
      this.lastFront = this.front;
    }
    let front = this.front;
    if (this.force) front = this.force === 'snow' ? 'rain' : this.force;
    if (this.force === 'snow') this.temp = Math.min(this.temp, -4);
    const wet = front === 'rain' || front === 'storm';
    const tOc = front === 'clear' ? 0.05 : front === 'cloudy' ? 0.45 : front === 'rain' ? 0.8 : 1;
    const tPr = front === 'rain' ? 0.6 : front === 'storm' ? 1 : 0;
    const cold = this.temp < 1;
    const k = Math.min(1, dt / 25);
    this.overcast += (tOc - this.overcast) * k;
    this.rain += ((wet && !cold ? tPr : 0) - this.rain) * k;
    this.snow += ((wet && cold ? tPr : 0) - this.snow) * k;
    if (dt > 0) {
      if (this.rain > 0.1) this.dry = 0; else this.dry += dt / DAY;
      this.wet = Math.max(0, Math.min(1, this.wet + (this.rain > 0.1 ? dt / 40 : -dt / (this.temp > 15 ? 180 : 400))));
      this.cover = Math.max(0, Math.min(1, this.cover + (this.snow > 0.1 ? dt * this.snow / 90 : this.temp > 1.5 ? -dt * (this.temp / 4) / 300 : 0)));
    }
  }

  /** e.g. "rain", for the clock */
  get weather() {
    if (this.snow > 0.15) return this.snow > 0.7 ? 'blizzard' : 'snow';
    if (this.rain > 0.15) return this.rain > 0.75 ? 'storm' : 'rain';
    if (this.drought) return 'drought';
    return this.overcast > 0.35 ? 'cloudy' : 'clear';
  }
}
