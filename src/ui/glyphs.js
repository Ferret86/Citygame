/**
 * Pictures for the virus screens: one glyph per mutation, special infected and perk.
 * Drawn on a 48 grid in the neon line style of the lab: strokes in currentColor,
 * a few faint fills for body and depth.
 */
const g = (d) => `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const F = 'fill="currentColor" fill-opacity=".16"', S = 'fill="currentColor" stroke="none"';

// ------------------------------------------------------------ building blocks
const head = (x, y, r = 6) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
const drop = (x, y, s = 1) => `<path d="M${x} ${y - 9 * s}c${4 * s} ${5.5 * s} ${6.5 * s} ${8.6 * s} ${6.5 * s} ${11.6 * s}a${6.5 * s} ${6.5 * s} 0 0 1-${13 * s} 0c0-${3 * s} ${2.5 * s}-${6.1 * s} ${6.5 * s}-${11.6 * s}z" ${F}/>`;
const virion = (x, y, r = 7) => {
  let d = `<circle cx="${x}" cy="${y}" r="${r}" ${F}/>`;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    d += `<path d="M${(x + c * r).toFixed(1)} ${(y + s * r).toFixed(1)}L${(x + c * (r + 4)).toFixed(1)} ${(y + s * (r + 4)).toFixed(1)}"/><circle cx="${(x + c * (r + 5)).toFixed(1)}" cy="${(y + s * (r + 5)).toFixed(1)}" r="1.3" ${S}/>`;
  }
  return d;
};
const zombie = (x = 24, y = 0) => `${head(x, y + 12, 6.5)}<path d="M${x - 2.5} ${y + 11}h.1M${x + 2.5} ${y + 11.5}h.1" stroke-width="3"/><path d="M${x - 2} ${y + 15.5}l1.3-1 1.4 1 1.3-1"/>
  <path d="M${x - 7} ${y + 22}c2-2.5 4.5-3.5 7-3.5s5 1 7 3.5l3 8M${x - 7} ${y + 22}l-2.5 9M${x - 4} ${y + 26}v18M${x + 4} ${y + 26}l1.5 18M${x + 7} ${y + 22}l10 3M${x + 3} ${y + 22}l13 6"/>`;

export const GLYPH = {
  // ============================================================ transmission
  jaw: g(`<path d="M8 20c0-7 7-12 16-12s16 5 16 12" ${F}/><path d="M8 20l4 6 4-6 4 6 4-6 4 6 4-6 4 6 4-6"/><path d="M8 30l4-6 4 6 4-6 4 6 4-6 4 6 4-6 4 6" opacity=".9"/><path d="M8 30c0 6 7 10 16 10s16-4 16-10" ${F}/>`),
  scratch: g(`<path d="M13 8c-2 10 0 22 6 32M22 6c-1 11 1 23 7 34M31 8c0 10 2 20 7 28"/><path d="M19 40l-1.5 4M29 40l-1 4M38 36l1 3" opacity=".7"/><circle cx="14" cy="44" r="1.4" ${S}/><circle cx="34" cy="43" r="1.1" ${S}/>`),
  blood: g(`${drop(22, 20, 1.25)}<circle cx="38" cy="10" r="2.2" ${S}/><circle cx="36" cy="36" r="1.6" ${S}/><circle cx="8" cy="12" r="1.6" ${S}/><path d="M18 30a6 6 0 0 0 5 4" opacity=".6"/>`),
  tend: g(`<path d="M6 30L30 6l12 12-24 24z" ${F}/><path d="M14 22l12 12M20 16l12 12M26 10l12 12" opacity=".75"/><path d="M22 28c1.4 2 2.2 3.4 2.2 4.4a2.2 2.2 0 0 1-4.4 0c0-1 .8-2.4 2.2-4.4z" ${S}/><path d="M12 38c2 3 3 4.6 3 6a3 3 0 0 1-6 0c0-1.4 1-3 3-6z" ${S}/>`),
  corpse: g(`<path d="M14 42V18a10 10 0 0 1 20 0v24" ${F}/><path d="M24 16v14M18 22h12"/><path d="M6 42h36"/><path d="M38 34c1.6 2 2.4 3.4 2.4 4.5a2.4 2.4 0 0 1-4.8 0c0-1.1.8-2.5 2.4-4.5z" ${S}/><path d="M10 42c0-3 2-4 4-4M34 42c0-2 1-3 3-3" opacity=".5"/>`),

  // ============================================================ stealth
  incub: g(`<path d="M13 6h22M13 42h22"/><path d="M15 6c0 9 9 12 9 18s-9 9-9 18M33 6c0 9-9 12-9 18s9 9 9 18"/><path d="M18 13h12l-6 7z" ${S} fill-opacity=".55"/><path d="M17 40c2-5 5-7 7-7s5 2 7 7z" ${S} fill-opacity=".55"/><path d="M24 24v6" stroke-dasharray="1 3"/>`),
  calm: g(`<path d="M24 6c9 0 15 6 15 16 0 11-7 20-15 20S9 33 9 22C9 12 15 6 24 6z" ${F}/><path d="M15 21c2-1.5 4-1.5 6 0M27 21c2-1.5 4-1.5 6 0"/><path d="M18 31h12"/><path d="M33 9l6-4M15 9L9 5" opacity=".5"/>`),
  hidden: g(`<rect x="7" y="17" width="34" height="14" rx="7" transform="rotate(-35 24 24)" ${F}/><rect x="17" y="19" width="14" height="10" rx="2" transform="rotate(-35 24 24)"/><circle cx="21" cy="25" r=".9" ${S}/><circle cx="24" cy="22.5" r=".9" ${S}/><circle cx="26.5" cy="26" r=".9" ${S}/><circle cx="23.5" cy="28" r=".9" ${S}/>`),
  lurk: g(`<path d="M4 36h40" opacity=".5"/><circle cx="10" cy="30" r="5" ${F}/><path d="M15 31l10-2 9 1 8 3M25 29l3 4M34 30l6-3"/><path d="M7.5 29.5h.1" stroke-width="3.5"/><path d="M10 12c3-2 6-2 9 0M27 10c3-2 6-2 9 0" opacity=".45"/><path d="M8 20c4-4 10-4 14 0M26 18c4-4 10-4 14 0" stroke-dasharray="2 3" opacity=".7"/>`),
  quiet: g(`<path d="M8 19h7l9-8v26l-9-8H8z" ${F}/><path d="M31 18l10 12M41 18L31 30"/>`),
  night: g(`<path d="M30 6a17 17 0 1 0 12 26A14 14 0 0 1 30 6z" ${F}/><path d="M14 27c3-3 7-3 10 0-3 3-7 3-10 0z"/><circle cx="19" cy="27" r="1.6" ${S}/><circle cx="40" cy="10" r="1.2" ${S}/><circle cx="34" cy="18" r=".9" ${S}/>`),

  // ============================================================ the dead
  cold: g(`<path d="M24 4v40M6.7 14l34.6 20M6.7 34l34.6-20"/><path d="M19 7l5 5 5-5M19 41l5-5 5 5M7 20l6.8-1.8L12 11M41 28l-6.8 1.8L36 37M7 28l6.8 1.8L12 37M41 20l-6.8-1.8L36 11"/><circle cx="24" cy="24" r="4" ${F}/>`),
  fast: g(`<path d="M18 8c6 0 10 4 10 10 0 5-2 8-2 12 0 4 3 6 3 9a5 5 0 0 1-10 0c0-4-3-7-4-12-1-6-2-19 3-19z" ${F}/><path d="M18 33h9"/><path d="M34 12l6 6-6 6M38 22l6 6-6 6" stroke-width="2.6"/>`),
  ears: g(`<path d="M17 36c-1-6-6-8-6-16a13 13 0 0 1 26 0c0 8-8 9-8 15a6 6 0 0 1-12 1z" ${F}/><path d="M18 20a6 6 0 0 1 12 0c0 4-4 5-4 8"/><path d="M40 10c3 3 4 6 4 10s-1 7-4 10M44 6" opacity=".7"/><path d="M6 10c-2 3-3 6-3 10" opacity=".4"/>`),
  sight: g(`<path d="M3 24s8-13 21-13 21 13 21 13-8 13-21 13S3 24 3 24z" ${F}/><circle cx="24" cy="24" r="7"/><circle cx="24" cy="24" r="2.5" ${S}/><path d="M24 4v6M24 38v6M4 24h0M44 24h0"/><path d="M24 12v4M24 32v4M12 24h4M32 24h4" opacity=".5"/>`),
  horde: g(`${head(12, 16, 5)}${head(36, 16, 5)}<circle cx="24" cy="13" r="6" ${F}/><path d="M3 40c1-8 5-13 9-13s7 3 8 6M45 40c-1-8-5-13-9-13s-7 3-8 6M13 42c1-9 6-15 11-15s10 6 11 15"/><path d="M22 12h.1M26 12.5h.1" stroke-width="2.6"/>`),
  pound: g(`<path d="M8 44V6h32v38" opacity=".45"/><path d="M6 14l36 8M6 26l14 3M28 31l14 3M6 38l36 6" stroke-width="3.2"/><path d="M20 29l3-4 2 5 3 1" /><path d="M24 20l2-5M30 24l5-2M18 22l-5-3" opacity=".8"/>`),
  tough: g(`<path d="M24 5l16 6v11c0 10-7 18-16 21C15 40 8 32 8 22V11z" ${F}/><path d="M16 17h16M15 23h18M16 29h16" /><path d="M24 12v26"/><path d="M33 33l7 7M40 33l-7 7" opacity=".7"/>`),
  fire: g(`<path d="M24 44c-8 0-13-5-13-12 0-7 5-11 7-16 1 3 3 5 5 6 0-6 3-11 8-15-1 6 1 9 4 13 2 3 3 6 3 9 0 9-6 15-14 15z" ${F}/><path d="M24 44c-3 0-6-2-6-6 0-3 2-5 4-8 1 2 2 3 3 3 1-2 2-4 2-6 2 2 3 5 3 8 0 5-3 9-6 9z"/><path d="M6 8l36 32" stroke-width="2.6" opacity=".8"/>`),
  rise: g(`<path d="M4 40h40"/><path d="M14 40v-4c0-3 1-6 3-8l1-9 2 8 1-12 2 11 1-10 2 10 1-7 1 9c2 2 3 5 3 8v4" ${F}/><path d="M34 14a8 8 0 1 0 8 8" opacity=".8"/><path d="M42 14v8h-8" opacity=".8"/>`),

  // ============================================================ resistance
  resist: g(`<path d="M8 40L32 16l6 6L14 46z" ${F} transform="translate(0 -4)"/><path d="M32 12l6-6 4 4-6 6"/><path d="M14 36l4 4M18 32l4 4M22 28l4 4" opacity=".55"/><path d="M38 30c2 3 3 5 3 6.5a3 3 0 0 1-6 0c0-1.5 1-3.5 3-6.5z" ${S}/><path d="M6 6l36 36" stroke-width="2.4" opacity=".75"/>`),
  antigen: g(`${virion(24, 24, 9)}<path d="M8 10a20 20 0 0 1 12-6M40 38a20 20 0 0 1-12 6" opacity=".8"/><path d="M20 4l-1 5-5-1M28 44l1-5 5 1" opacity=".8"/>`),
  labbug: g(`<path d="M18 4h12M20 4v12L8 38a4 4 0 0 0 3.5 6h25a4 4 0 0 0 3.5-6L28 16V4" ${F}/><path d="M12 32h24" opacity=".5"/><path d="M27 18l-3 6 4 3-3 7" stroke-width="2.6"/><circle cx="18" cy="36" r="2.2" ${S}/><circle cx="31" cy="39" r="1.4" ${S}/>`),

  // ============================================================ beyond the cordon
  travel: g(`<path d="M6 30l3-9c1-3 3-4 6-4h18c3 0 5 1 6 4l3 9v7H6z" ${F}/><path d="M6 30h36M11 23h26"/><circle cx="14" cy="38" r="4"/><circle cx="34" cy="38" r="4"/><path d="M2 12h10M6 18h6M36 8h10" opacity=".5"/>`),
  trace: g(`<circle cx="20" cy="20" r="12" ${F}/><path d="M29 29l13 13" stroke-width="3.4"/><path d="M15 15l10 10M25 15L15 25" opacity=".85"/>`),
  county: g(`<path d="M4 42h40"/><path d="M8 42V26l9-8 9 8v16" ${F}/><path d="M14 42v-8h6v8"/><path d="M26 42V30h14v12" ${F}/><path d="M24 30l9-7 9 7"/><path d="M33 36h.1" stroke-width="3"/><circle cx="38" cy="10" r="5" opacity=".6"/>`),
  nation: g(`<path d="M20 6L4 44M28 6l16 38" /><path d="M24 10v4M24 20v5M24 31v6M24 42v2" stroke-width="2.8"/><path d="M4 44h40" opacity=".5"/>${virion(36, 12, 4)}`),
  nation2: g(`<path d="M24 4c2 0 3 2 3 5v9l15 8v4l-15-4v9l5 4v3l-8-2-8 2v-3l5-4v-9L6 30v-4l15-8V9c0-3 1-5 3-5z" ${F}/>`),
  nation3: g(`<path d="M8 44V12h32v32" ${F}/><path d="M4 44h40"/><path d="M24 17v12M18 23h12" stroke-width="3"/><path d="M14 36h4M30 36h4M22 44v-7h4v7"/><path d="M38 6c2 2 2 4 0 6M42 4c3 4 3 8 0 12" opacity=".6"/>`),
  extinct: g(`<circle cx="24" cy="24" r="17" ${F}/><path d="M7 24h34M24 7c5 5 7 11 7 17s-2 12-7 17c-5-5-7-11-7-17s2-12 7-17z" opacity=".55"/><circle cx="24" cy="24" r="6"/><path d="M24 2v8M24 38v8M2 24h8M38 24h8" stroke-width="2.6"/><circle cx="24" cy="24" r="1.8" ${S}/>`),

  // ============================================================ special infected
  s3: g(`${head(32, 8, 4.5)}<path d="M30 14l-6 12 8 5-1 12M24 26l-10 2-6 9M29 16l8 6 7-3M27 17l-9-3-6 5"/><path d="M2 24h8M4 31h6M2 38h7" opacity=".6"/>`), // runner
  s2: g(`<path d="M14 10c0-3 3-5 8-5s8 2 8 5v10c0 4-2 6-4 8l-1 8h-6l-1-8c-2-2-4-4-4-8z" ${F}/><path d="M18 14h.1M26 14h.1" stroke-width="3"/><ellipse cx="22" cy="22" rx="3" ry="4" ${S} fill-opacity=".8"/><path d="M34 14c3 2 4 5 4 8s-1 6-4 8M39 9c4 4 6 8 6 13s-2 9-6 13" /><path d="M10 14c-2 2-3 5-3 8s1 6 3 8" opacity=".5"/>`), // screamer
  s1: g(`<circle cx="24" cy="9" r="4.5" ${F}/><path d="M10 18c3-3 8-4 14-4s11 1 14 4l3 12-5 2-2-8M10 18l-3 12 5 2 2-8M15 20c0 6 1 11 3 14l-2 12M33 20c0 6-1 11-3 14l2 12M18 34h12" /><path d="M22 8h.1M26 8h.1" stroke-width="2.6"/>`), // brute
  s6: g(`<path d="M34 4v40M44 4v40" opacity=".35"/><path d="M34 12h10M34 22h10M34 32h10M34 42h10" opacity=".35"/>${head(22, 12, 4.5)}<path d="M22 17l2 12-6 6-2 8M24 29l6 4 4-1M21 19l7-6 6 1M23 20l-9 2-4-4"/>`), // climber
  s5: g(`<circle cx="24" cy="9" r="4" /><ellipse cx="24" cy="27" rx="13" ry="12" ${F}/><path d="M17 22c1-1 3-1 4 0M27 30c1-1 3-1 4 0M20 32h.1M30 22h.1" stroke-width="2.6"/><path d="M15 38l-3 7M33 38l3 7M11 24l-6 6M37 24l6 6"/>`), // bloater
  s4: g(`<path d="M8 12c0-3 3-6 8-6s8 3 8 6v9c0 3-2 5-3 7l-1 6h-8l-1-6c-1-2-3-4-3-7z" ${F}/><path d="M12 15h.1M19 15h.1" stroke-width="3"/><path d="M20 22c3 0 5 1 7 2"/><circle cx="31" cy="24" r="2.2" ${S}/><circle cx="37" cy="21" r="2" ${S}/><circle cx="42" cy="25" r="1.6" ${S}/><circle cx="37" cy="28" r="1.3" ${S}/>`), // spitter
  s7: g(`<path d="M8 8h14v10c0 5-3 9-7 9s-7-4-7-9z" ${F}/><path d="M11 14c1-1 2-1 3 0M16 14c1-1 2-1 3 0M12 20c2 1.5 4 1.5 6 0"/><path d="M26 21h14v10c0 5-3 9-7 9s-7-4-7-9z"/><path d="M29 27h3M35 27h3M30 34l2-1 2 1 2-1"/><path d="M22 14c3 0 6 2 7 7" stroke-dasharray="2 3" opacity=".6"/>`), // mimic
  s8: g(`<path d="M12 18l3-10 5 6 4-8 4 8 5-6 3 10z" ${F}/><path d="M12 22h24"/><path d="M14 26c0 9 4 16 10 16s10-7 10-16" ${F}/><path d="M18 31l4 2M30 31l-4 2M21 38l1.5-1 1.5 1 1.5-1 1.5 1"/>`), // alpha
  brood: g(`<ellipse cx="16" cy="30" rx="8" ry="10" ${F}/><ellipse cx="32" cy="30" rx="8" ry="10" ${F}/><ellipse cx="24" cy="16" rx="7" ry="9" ${F}/><path d="M24 12l-2 4 3 2M14 28l3 3-1 3M33 26l-2 4 3 2" opacity=".8"/><path d="M6 44h36" opacity=".5"/>`),
  brood2: g(`<path d="M24 6l7 4v8l-7 4-7-4v-8zM11 22l7 4v8l-7 4-7-4v-8zM37 22l7 4v8l-7 4-7-4v-8zM24 30l7 4v8l-7 4-7-4v-8z" ${F}/><circle cx="24" cy="14" r="2" ${S}/><circle cx="11" cy="30" r="2" ${S}/><circle cx="37" cy="30" r="2" ${S}/><circle cx="24" cy="38" r="2" ${S}/>`),

  // ============================================================ perks of the strain lab
  start: g(`<path d="M30 6l12 12M36 12L18 30l-6 0 0-6L30 6" ${F}/><path d="M12 36l-6 6M15 33l-3 3"/><path d="M22 20l4 4M26 16l4 4" opacity=".6"/><path d="M38 32v10M33 37h10" stroke-width="2.8"/>`),
  seed: g(`${head(16, 13, 5)}${head(32, 13, 5)}<path d="M7 40c0-9 4-14 9-14s9 5 9 14M23 40c0-9 4-14 9-14s9 5 9 14" ${F}/><circle cx="40" cy="8" r="4" ${S} fill-opacity=".6"/>`),
  cheapseed: g(`${head(18, 12, 5)}<path d="M8 40c0-9 4-14 10-14s10 5 10 14" ${F}/><path d="M30 24l10 0 4 4-4 4H30z"/><circle cx="33.5" cy="28" r="1.2" ${S}/><path d="M36 40l6-6M37 34h5v5" opacity=".7"/>`),
  gain: g(`${virion(18, 26, 7)}<path d="M36 34V8M28 16l8-8 8 8" stroke-width="2.8"/>`),
  grace: g(`<path d="M24 41S7 31 7 18a9 9 0 0 1 17-4 9 9 0 0 1 17 4c0 13-17 23-17 23z" ${F}/><path d="M14 23h6l3-5 4 10 3-5h4"/>`),
  discount: g(`<path d="M8 22V8h14l20 20-14 14z" ${F}/><circle cx="15" cy="15" r="2.5"/><path d="M22 34l12-12M23 25h.1M33 31h.1" stroke-width="2.6"/>`),
  genome: g(`<path d="M14 4c0 10 20 10 20 20s-20 10-20 20M34 4c0 10-20 10-20 20s20 10 20 20"/><path d="M17 10h14M16 18h16M16 30h16M17 38h14" opacity=".55"/><circle cx="24" cy="24" r="4" ${S} fill-opacity=".7"/>`),
  redtape: g(`<path d="M10 4h20l8 8v32H10z" ${F}/><path d="M30 4v8h8M15 18h18M15 24h18M15 30h10"/><path d="M6 34l36-14" stroke-width="3.2" opacity=".9"/><circle cx="31" cy="36" r="5"/>`),
  cuts: g(`<circle cx="12" cy="36" r="5"/><circle cx="12" cy="12" r="5"/><path d="M16 15l26 21M16 33l26-21"/><path d="M30 40h12M36 34v12" opacity=".0"/>`),
  history: g(`<circle cx="24" cy="24" r="17" ${F}/><path d="M24 13v11l7 5"/><path d="M5 10v8h8" /><path d="M7 18a19 19 0 0 1 4-7"/>`),
};
// tiers reuse the picture of their base
for (const [a, b] of [['jaw2', 'jaw'], ['scratch2', 'scratch'], ['blood2', 'blood'], ['blood3', 'blood'], ['corpse2', 'corpse'], ['incub2', 'incub'], ['incub3', 'incub'], ['hidden2', 'hidden'],
  ['quiet2', 'quiet'], ['fast2', 'fast'], ['fast3', 'fast'], ['ears2', 'ears'], ['pound2', 'pound'], ['tough2', 'tough'], ['resist2', 'resist'], ['resist3', 'resist'], ['antigen2', 'antigen'], ['antigen3', 'antigen'],
  ['travel2', 'travel'], ['trace2', 'trace'], ['county2', 'county'],
  ['d_trans', 'discount'], ['d_stealth', 'discount'], ['d_dead', 'discount'], ['d_resist', 'discount'], ['d_beyond', 'discount'], ['d_spec', 'discount'],
  ['g_trans', 'genome'], ['g_stealth', 'genome'], ['g_dead', 'genome'], ['g_resist', 'genome'], ['g_beyond', 'genome'], ['g_end', 'extinct'], ['g_spec', 'brood2'],
  ['i_jaw', 'jaw'], ['i_incub', 'incub'], ['i_blood', 'blood'], ['i_hidden', 'hidden'], ['i_ears', 'ears'], ['i_travel', 'travel'], ['i_cold', 'cold'],
  ['bp_brute', 's1'], ['bp_climber', 's6'], ['bp_bloater', 's5'], ['bp_spitter', 's4'], ['bp_mimic', 's7'], ['bp_alpha', 's8']]) GLYPH[a] = GLYPH[b];

/** the tier of a mutation, from the number its id ends in */
export const tierOf = (id) => { const m = /(\d)$/.exec(id); return m && !/^s\d$/.test(id) ? +m[1] : 1; };
export const ROMAN = ['', 'I', 'II', 'III', 'IV'];
