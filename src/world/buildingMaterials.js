import * as THREE from 'three';
import { uniforms, GLSL_NOISE, withSnow, REFL_GLSL } from '../shared.js';
import { SKY_GLSL } from './skylight.js';
import { FACADE_TILE } from './facadeTex.js';

/**
 * Procedural facade material for building cells and fragments.
 * Per instance:
 *  aColor  facade colour, aColor2 trim/awning colour
 *  aStyle  x: window type, y: ground-floor shop flag, z: random seed, w: exterior face mask
 *  aFrag   xyz: offset inside the parent cell (-0.5..0.5), w: scale (1 = whole cell)
 *  aDmg    damage 0..1 (soot / broken glass)
 */
export function makeBlockMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0.0 });
  m.onBeforeCompile = (sh) => {
    withSnow(sh);
    Object.assign(sh.uniforms, { uNight: uniforms.uNight, uLit: uniforms.uLit, uSky: uniforms.uSky, uTime: uniforms.uTime, uSkyVis: uniforms.uSkyVis, uSkyHalf: uniforms.uSkyHalf, uFacTex: uniforms.uFacTex, uHorizon: uniforms.uHorizon, uDust: uniforms.uDust, uScarHalf: uniforms.uScarHalf });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aColor; attribute vec3 aColor2; attribute vec4 aStyle; attribute vec4 aFrag; attribute float aDmg; attribute vec3 aLife;
        varying vec3 vLocal; varying vec3 vONormal; varying vec3 vC1; varying vec3 vC2; flat varying vec4 vStyle; varying float vDmg; varying vec3 vLife; varying vec3 vWP; varying float vLoose;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        vWP = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
        #else
        vWP = (modelMatrix * vec4(position, 1.0)).xyz;
        #endif
        vLocal = position * aFrag.w + aFrag.xyz; vONormal = normal; vC1 = aColor; vC2 = aColor2; vStyle = aStyle; vLife = aLife;
        // a chunk broken off a storey: its glass is gone and its faces are scarred
        vLoose = step(aFrag.w, 0.75); vDmg = max(aDmg, vLoose * 0.5);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight; uniform float uLit; uniform vec3 uSky; uniform float uTime;
        varying vec3 vLocal; varying vec3 vONormal; varying vec3 vC1; varying vec3 vC2; flat varying vec4 vStyle; varying float vDmg; varying vec3 vLife; varying vec3 vWP; varying float vLoose;
        uniform sampler2D uFacTex; uniform sampler2D uDust; uniform float uScarHalf;
        ${SKY_GLSL}
        ${GLSL_NOISE}
        ${REFL_GLSL}`)
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', `
        vec4 diffuseColor = vec4( diffuse, opacity );
        vec3 n = vONormal;
        int bit = 0; vec2 uv = vec2(0.0); float along = 0.0;
        if (abs(n.x) > 0.5) { bit = n.x > 0.0 ? 0 : 1; uv = vec2(-vLocal.z * sign(n.x), vLocal.y); along = vLocal.x * sign(n.x); }
        else if (abs(n.y) > 0.5) { bit = n.y > 0.0 ? 2 : 3; uv = vLocal.xz; along = vLocal.y * sign(n.y); }
        else { bit = n.z > 0.0 ? 4 : 5; uv = vec2(vLocal.x * sign(n.z), vLocal.y); along = vLocal.z * sign(n.z); }
        int mask = int(vStyle.w + 0.5);
        bool boundary = along > 0.485;
        bool ext = boundary && ((mask >> bit) & 1) == 1;
        int wt = int(vStyle.x + 0.5);
        float seed = vStyle.z;
        float bsd = fract(vStyle.y) * 2.5; // the same for every cell of a building
        vec3 col = vC1;
        float glass = 0.0; vec3 emis = vec3(0.0); float rough = 0.86;
        float nz = vnoise(uv * vec2(9.0, 9.0) + seed * 17.0);
        float bumpH = 0.0; // relief in metres, turned into a bent normal further down
        // wall-plane coordinates in metres, and the facade detail texture (fetched outside any branch)
        vec2 wq = vec2(abs(n.x) > 0.5 ? vWP.z : vWP.x, vWP.y) / ${FACADE_TILE.toFixed(2)};
        vec4 ft = texture2D(uFacTex, wq);
        if (ext && bit != 2 && bit != 3) {
          // ---------- facade ----------
          // material: brick (by style or by a red-brown colour), concrete (offices, slabs, some plain blocks) or render
          bool isBrick = wt == 3 || vC1.r > 2.4 * vC1.g;
          bool isConc = !isBrick && (wt == 2 || wt == 6 || (wt != 1 && wt != 5 && fract(bsd * 13.7) < 0.35));
          float age = 0.45 + 0.9 * fract(bsd * 2.913);
          // every building weathered a little differently: lighter or darker, warmer or cooler
          float tw = fract(bsd * 7.137), tc = fract(bsd * 3.731) - 0.5;
          col *= (0.88 + 0.2 * tw) * vec3(1.0 + tc * 0.06, 1.0, 1.0 - tc * 0.06);
          if (isBrick) {
            float mortar = 1.0 - smoothstep(0.04, 0.3, ft.b);
            col *= 0.74 + 0.5 * ft.a;
            col = mix(col, vec3(0.4, 0.38, 0.35), mortar * 0.75);
            bumpH += ft.b * 0.022;
          } else if (isConc) {
            col *= 0.8 + 0.4 * ft.g;
            bumpH += ft.g * 0.008;
            // precast panel joints along the cell edges
            float joint = 1.0 - rectAA(uv, vec2(-0.488, -0.49), vec2(0.488, 0.49));
            col *= 1.0 - joint * 0.4;
            bumpH -= joint * 0.03;
          } else {
            col *= 0.84 + 0.32 * ft.r;
            bumpH += ft.r * 0.008;
          }
          float win = 0.0, frame = 0.0, trim = 0.0, dark = 0.0; vec3 neon = vec3(0.0);
          vec2 lo = vec2(0.0), hi = vec2(0.0);
          if (vStyle.y > 0.5) {
            // shop front
            win = rectAA(uv, vec2(-0.44, -0.5), vec2(0.44, 0.1));
            frame = rectAA(uv, vec2(-0.47, -0.5), vec2(0.47, 0.13)) - win;
            float aw = rectAA(uv, vec2(-0.5, 0.16), vec2(0.5, 0.36));
            float stripe = step(0.5, fract(uv.x * 5.0));
            col = mix(col, mix(vC2, vec3(0.95, 0.93, 0.88), stripe * 0.85), aw);
            bumpH += 0.18 * aw;
            col = mix(col, vec3(0.2, 0.2, 0.22), frame);
            float mull = 1.0 - rectAA(vec2(fract(uv.x * 3.0 + 0.5), 0.5), vec2(0.03, 0.0), vec2(0.97, 1.0));
            win *= 1.0 - mull * 0.8;
            dark = mull * rectAA(uv, vec2(-0.44, -0.5), vec2(0.44, 0.1));
            // a shop sign over some awnings: dark board, bright letters, neon at night (needs power)
            if (fract(seed * 7.31) < 0.6) {
              float sw = 0.2 + 0.22 * fract(seed * 3.17), sx = (fract(seed * 5.3) - 0.5) * (0.94 - 2.0 * sw);
              float board = rectAA(uv, vec2(sx - sw, 0.385), vec2(sx + sw, 0.475));
              vec2 lq = vec2((uv.x - sx + sw) / (2.0 * sw) * (5.0 + floor(fract(seed * 2.9) * 5.0)), (uv.y - 0.385) / 0.09);
              float letter = step(0.3, hash12(vec2(floor(lq.x), seed))) * rectAA(vec2(fract(lq.x), lq.y), vec2(0.14, 0.22), vec2(0.86, 0.78));
              float hu = fract(seed * 11.7);
              vec3 nc = hu < 0.2 ? vec3(1.0, 0.18, 0.32) : hu < 0.4 ? vec3(0.2, 0.75, 1.0) : hu < 0.58 ? vec3(1.0, 0.62, 0.15)
                      : hu < 0.74 ? vec3(0.3, 1.0, 0.45) : hu < 0.87 ? vec3(0.85, 0.3, 1.0) : vec3(1.0, 0.95, 0.85);
              col = mix(col, mix(vec3(0.07, 0.07, 0.08), nc * 0.75, letter), board);
              bumpH += 0.05 * board;
              float flick = fract(seed * 13.1) < 0.12 ? step(0.3, fract(sin(floor(uTime * 9.0) + seed) * 43758.5)) : 1.0;
              neon = nc * board * (letter + 0.08) * vLife.x * step(vDmg, 0.45) * flick * (0.15 + uNight * 2.6);
            }
          } else if (wt == 0) {
            lo = vec2(-0.2, -0.17); hi = vec2(0.2, 0.28);
            win = rectAA(uv, lo, hi);
            frame = rectAA(uv, lo - 0.035, hi + 0.035) - win;
            trim = rectAA(uv, vec2(-0.25, -0.25), vec2(0.25, -0.2));
          } else if (wt == 1) {
            lo = vec2(-0.13, -0.3); hi = vec2(0.13, 0.27);
            win = rectAA(uv, lo, hi);
            frame = rectAA(uv, lo - 0.03, hi + 0.03) - win;
            trim = rectAA(uv, vec2(-0.27, -0.3), vec2(-0.165, 0.27)) + rectAA(uv, vec2(0.165, -0.3), vec2(0.27, 0.27));
            trim += rectAA(uv, vec2(-0.2, 0.32), vec2(0.2, 0.37));
            float cross = rectAA(uv, vec2(-0.013, -0.3), vec2(0.013, 0.27)) + rectAA(uv, vec2(-0.13, 0.04), vec2(0.13, 0.065));
            dark = cross * 0.0; frame += cross;
          } else if (wt == 2) {
            lo = vec2(-0.5, -0.12); hi = vec2(0.5, 0.33);
            win = rectAA(uv, lo, hi);
            float mull = 1.0 - rectAA(vec2(fract(uv.x * 2.0 + 0.5), 0.5), vec2(0.025, 0.0), vec2(0.975, 1.0));
            frame = mull * win;
            win *= 1.0 - mull;
          } else if (wt == 3) {
            lo = vec2(-0.15, -0.24); hi = vec2(0.15, 0.25);
            win = rectAA(uv, lo, hi);
            frame = rectAA(uv, lo - 0.045, hi + 0.045) - win;
            float cross = rectAA(uv, vec2(-0.012, -0.24), vec2(0.012, 0.25)) + rectAA(uv, vec2(-0.15, 0.06), vec2(0.15, 0.085));
            frame += cross;
            trim = rectAA(uv, vec2(-0.21, 0.3), vec2(0.21, 0.36));
          } else if (wt == 5) {
            lo = vec2(-0.17, -0.16); hi = vec2(0.17, 0.2);
            win = rectAA(uv, lo, hi);
            frame = rectAA(uv, lo - 0.035, hi + 0.035) - win;
            float cross = rectAA(uv, vec2(-0.015, -0.16), vec2(0.015, 0.2)) + rectAA(uv, vec2(-0.17, 0.01), vec2(0.17, 0.04));
            frame += cross;
            trim = rectAA(uv, vec2(-0.27, -0.16), vec2(-0.2, 0.2)) + rectAA(uv, vec2(0.2, -0.16), vec2(0.27, 0.2));
          } else if (wt == 6) {
            // apartment with balcony
            lo = vec2(-0.3, -0.3); hi = vec2(0.3, 0.3);
            win = rectAA(uv, lo, hi);
            frame = rectAA(uv, lo - 0.03, hi + 0.03) - win;
            float door = rectAA(vec2(fract(uv.x * 2.0 + 0.5), 0.5), vec2(0.47, 0.0), vec2(0.53, 1.0)) * win;
            frame += door;
            float slab = rectAA(uv, vec2(-0.45, -0.5), vec2(0.45, -0.1));
            float rail = rectAA(uv, vec2(-0.45, -0.32), vec2(0.45, -0.1));
            float bars = step(0.5, fract(uv.x * 14.0));
            win *= 1.0 - rail;
            col = mix(col, vC2 * (0.85 + 0.15 * bars), rail);
            col = mix(col, vC2 * 0.8, slab * (1.0 - rail));
            bumpH += 0.22 * slab + 0.06 * rail;
            dark = rectAA(uv, vec2(-0.45, -0.5), vec2(0.45, -0.46)) * 0.6;
          }
          // relief: glass set back in the wall, frames just behind the face, sills and pilasters proud of it
          // soft-edged so the bent normal spreads over a few pixels instead of flickering along the edge
          float recess = (hi.x > lo.x)
            ? smoothstep(lo.x - 0.04, lo.x + 0.02, uv.x) * (1.0 - smoothstep(hi.x - 0.02, hi.x + 0.04, uv.x)) * smoothstep(lo.y - 0.04, lo.y + 0.02, uv.y) * (1.0 - smoothstep(hi.y - 0.02, hi.y + 0.04, uv.y))
            : clamp(win, 0.0, 1.0);
          bumpH = mix(bumpH, -0.12, recess) + 0.03 * clamp(trim, 0.0, 1.0); // glass is smooth
          // weathering, worse on older buildings: grime at the foot, streaks under the sills, drips from the parapet, water stains
          {
            float wall = 1.0 - clamp(win + frame, 0.0, 1.0);
            float gy = vWP.y - 0.15;
            float foot = 1.0 - smoothstep(0.0, 1.3, gy);
            col *= 1.0 - foot * (0.1 + 0.18 * vnoise(wq * vec2(14.0, 3.0))) * age * wall;
            col = mix(col, col * vec3(0.93, 0.88, 0.8), foot * 0.6);
            float under = (hi.x > lo.x) ? step(uv.y, lo.y - 0.02) * smoothstep(lo.x - 0.03, lo.x + 0.04, uv.x) * (1.0 - smoothstep(hi.x - 0.04, hi.x + 0.03, uv.x)) : 0.0;
            float fall = 1.0 - smoothstep(0.0, 0.5, lo.y - uv.y);
            float streak = vnoise(vec2(wq.x * 45.0, wq.y * 1.2));
            col *= 1.0 - under * fall * (0.06 + 0.22 * streak) * age * wall;
            if (((mask >> 2) & 1) == 1) col *= 1.0 - smoothstep(0.05, 0.5, uv.y) * vnoise(vec2(wq.x * 30.0, 2.0 + bsd)) * 0.2 * age * wall;
            float stain = smoothstep(0.55, 0.85, fbm(wq * 0.45 + bsd * 5.0));
            col *= 1.0 - stain * 0.14 * age * wall;
          }
          if (wt != 4) {
            col = mix(col, vC2, clamp(trim, 0.0, 1.0));
            col = mix(col, wt == 2 ? vec3(0.25, 0.27, 0.3) : vec3(0.95, 0.94, 0.9), clamp(frame, 0.0, 1.0));
            if (wt == 1 || wt == 3) col = mix(col, vC2 * 0.0 + vec3(0.93, 0.92, 0.88), clamp(frame, 0.0, 1.0));
            // floor band / cornice
            float band = 1.0 - smoothstep(0.0, 0.04, uv.y + 0.5);
            col *= 1.0 - band * 0.18;
            bumpH += band * 0.03;
          }
          col *= 1.0 - dark * 0.5;
          // glass
          float h = hash12(vec2(seed * 91.7 + float(bit) * 3.1, floor(uv.x * 2.0 + 0.5) * 0.37 + seed));
          float lit = step(h, uLit * vLife.x) * step(vDmg, 0.45);
          if (vStyle.y > 0.5) lit = max(lit, step(h, 0.75) * step(0.3, uNight) * vLife.x * step(vDmg, 0.45)); // shop windows stay lit after dark
          // grid is down but people are holed up inside: a few flickering candles
          float candle = (1.0 - vLife.x) * vLife.y * step(h, 0.22) * uNight * step(vDmg, 0.45);
          vec3 warm = mix(vec3(1.0, 0.68, 0.35), vec3(1.0, 0.86, 0.6), hash12(vec2(h, seed)));
          if (h > 0.82) warm = vec3(0.75, 0.82, 1.0);
          float curtain = 0.65 + 0.35 * vnoise(uv * vec2(6.0, 3.0) + h * 40.0);
          // ---- a room behind the pane (interior mapping: the view ray is followed into a box 3.6 m deep) ----
          vec3 Vw = normalize(vWP - cameraPosition);
          vec3 U = abs(n.x) > 0.5 ? vec3(0.0, 0.0, -sign(n.x)) : vec3(sign(n.z), 0.0, 0.0);
          vec3 rd = vec3(dot(Vw, U), Vw.y, max(-dot(Vw, n), 0.05));
          vec2 P0 = vec2(uv.x * 3.0, uv.y * 3.2);
          vec2 sg = vec2(rd.x >= 0.0 ? 1.0 : -1.0, rd.y >= 0.0 ? 1.0 : -1.0);
          vec2 rxy = sg * max(abs(rd.xy), vec2(1e-4));
          vec2 tR = (sg * vec2(1.45, 1.55) - P0) / rxy;
          float tb = 3.6 / rd.z;
          vec3 hp = vec3(P0, 0.0) + rd * min(min(tR.x, tR.y), tb);
          float rr = hash12(vec2(h * 53.1, seed + 2.0));
          vec3 wallC = rr < 0.4 ? vec3(0.78, 0.74, 0.66) : rr < 0.7 ? vec3(0.62, 0.67, 0.71) : vec3(0.74, 0.62, 0.54);
          vec3 room;
          if (tb <= tR.x && tb <= tR.y) {
            room = wallC;
            float fx = (rr - 0.5) * 1.6, fw = 0.55 + 0.45 * fract(rr * 3.1), fh = -0.85 + 0.9 * fract(rr * 7.3);
            room *= 1.0 - 0.5 * step(hp.y, fh) * step(abs(hp.x - fx), fw);                  // sofa, desk or shelves
            room *= 1.0 - 0.22 * step(abs(hp.x + fx * 0.8), 0.28) * step(abs(hp.y - 0.25), 0.3); // a picture or a door
          } else if (tR.y < tR.x) {
            room = rd.y < 0.0 ? (rr < 0.55 ? vec3(0.36, 0.26, 0.18) : vec3(0.4, 0.4, 0.42)) : vec3(0.86, 0.85, 0.82);
          } else room = wallC * 0.8;
          room *= 1.0 - 0.45 * clamp(hp.z / 3.6, 0.0, 1.0);
          // blinds pulled part way down in some windows
          float span = hi.y - lo.y;
          float drop = step(0.55, fract(rr * 5.7)) * (0.15 + 0.7 * fract(rr * 11.3));
          float blind = span > 0.0 ? smoothstep(hi.y - drop * span - 0.01, hi.y - drop * span, uv.y) : 0.0;
          room = mix(room, vec3(0.8, 0.78, 0.72) * curtain, blind);
          float dayL = (1.0 - uNight) * dot(uSky, vec3(0.3, 0.55, 0.15));
          vec3 inside = room * (0.32 * dayL + lit * 1.3 * warm * mix(1.0, curtain, blind));
          inside += room * candle * vec3(1.0, 0.5, 0.16) * (0.9 + 0.4 * sin(uTime * 7.0 + h * 40.0) + 0.25 * sin(uTime * 13.0 + h * 17.0));
          // ---- the sky in the glass, stronger at grazing angles and on coated office glazing ----
          float cs = clamp(-dot(Vw, n), 0.0, 1.0);
          float fmin = wt == 2 ? 0.32 : 0.12;
          float F = (fmin + (1.0 - fmin) * pow(1.0 - cs, 4.0)) * (1.0 - blind * 0.5);
          // the reveal shades the top and one side of the recessed pane
          float reveal = (hi.y > lo.y) ? max(smoothstep(hi.y - 0.09, hi.y, uv.y), 0.6 * smoothstep(lo.x + 0.06, lo.x, uv.x)) : 0.0;
          vec3 pane = (inside * (1.0 - F) + skyRefl(reflect(Vw, n)) * F) * (1.0 - 0.45 * reveal * (1.0 - lit));
          float broken = step(0.45, vDmg);
          pane = mix(pane, room * 0.18 * dayL, broken); // no glass left: just the gutted room
          col = mix(col, vec3(0.03), win);
          emis += win * pane + neon;
          glass = win * (1.0 - broken);
          // fire raging inside: flames behind the (broken) windows
          float fz = vLife.z * (0.65 + 0.25 * sin(uTime * 11.0 + seed * 7.0 + uv.x * 5.0) + 0.1 * sin(uTime * 27.0 + seed));
          emis += win * fz * mix(vec3(1.0, 0.32, 0.05), vec3(1.0, 0.75, 0.3), smoothstep(-0.3, 0.3, -uv.y)) * 3.2;
        } else if (ext && bit == 2) {
          // ---------- flat roof ----------
          // gravel, tar or membrane depending on the building; patched, stained, darker by the drains
          float rk = fract(bsd * 5.311);
          vec3 rc = rk < 0.45 ? vec3(0.3, 0.29, 0.27) : rk < 0.8 ? vec3(0.17, 0.17, 0.17) : vec3(0.4, 0.4, 0.39);
          vec2 wp = vWP.xz;
          col = rc * (0.84 + 0.18 * vnoise(wp * 1.3) + 0.1 * vnoise(wp * 6.0));
          col *= 0.86 + 0.24 * smoothstep(0.3, 0.7, fbm(wp * 0.12 + bsd * 9.0));
          col = mix(col, vC1 * 0.5, 0.12);
          float rim = 0.0;
          if (((mask >> 0) & 1) == 1) rim = max(rim, smoothstep(0.42, 0.45, vLocal.x));
          if (((mask >> 1) & 1) == 1) rim = max(rim, smoothstep(0.42, 0.45, -vLocal.x));
          if (((mask >> 4) & 1) == 1) rim = max(rim, smoothstep(0.42, 0.45, vLocal.z));
          if (((mask >> 5) & 1) == 1) rim = max(rim, smoothstep(0.42, 0.45, -vLocal.z));
          col = mix(col, vC1 * 1.05 + 0.05, rim);
          if (wt == 4) col = vC1 * (0.8 + 0.1 * nz);
        } else if (!boundary) {
          // fractured inner surface
          col = vec3(0.62, 0.6, 0.57) * (0.7 + 0.35 * vnoise(vLocal.xy * 14.0 + vLocal.zz * 9.0 + seed));
          col = mix(col, vC1 * 0.7, 0.3);
        } else {
          // exposed interior (room walls, floors, ceilings)
          if (bit == 2) col = vec3(0.55, 0.4, 0.28) * (0.8 + 0.25 * step(0.5, fract(uv.x * 8.0))); // floorboards
          else if (bit == 3) col = vec3(0.85, 0.84, 0.8);
          else {
            vec3 paper = 0.65 + 0.3 * vec3(hash12(vec2(seed, 1.0)), hash12(vec2(seed, 2.0)), hash12(vec2(seed, 3.0)));
            col = paper * (0.9 + 0.1 * step(0.5, fract(uv.x * 10.0)));
          }
          col *= 0.75 + 0.15 * nz;
        }
        // soot & damage
        float soot = smoothstep(0.35, 0.75, fbm(vLocal.xy * 2.3 + vLocal.zx * 1.7 + seed * 3.0) + vDmg * 0.55 - 0.3) * vDmg;
        col = mix(col, vec3(0.07, 0.06, 0.055), clamp(soot * 1.3, 0.0, 0.92));
        // concrete dust from collapses nearby: settles on ledges and tops, coats the lower floors
        // and buries the debris itself; broken chunks are always powdered
        {
          float du = texture2D(uDust, (vWP.xz + uScarHalf) / (2.0 * uScarHalf)).r;
          if (du + vLoose > 0.02) {
            vec3 gn = normalize(cross(dFdx(vWP), dFdy(vWP)));
            float upf = clamp(gn.y, 0.0, 1.0);
            float coat = clamp(du * 1.7, 0.0, 1.0) * mix(0.4, 1.0, upf) * (1.0 - smoothstep(5.0, 26.0, vWP.y));
            coat = max(coat, vLoose * (0.25 + 0.4 * upf) * (0.6 + 0.8 * hash12(floor(vWP.xz * 0.7) + seed)));
            coat *= smoothstep(0.25, 0.6, fbm(vWP.xz * 0.6 + vWP.y * 0.45 + seed) * 0.8 + coat * 0.55);
            vec3 dc = vec3(0.53, 0.51, 0.47) * (0.78 + 0.3 * vnoise(vWP.xz * 3.0 + vWP.y * 2.0));
            col *= 1.0 - vLoose * 0.25 * (1.0 - upf); // the undersides of the heap lie in its own gloom
            col = mix(col, dc, coat * 0.88);
            emis *= 1.0 - coat * 0.85; glass *= 1.0 - coat;
          }
        }
        emis += vLife.z * vec3(0.9, 0.25, 0.04) * 0.12 * (0.7 + 0.3 * sin(uTime * 6.0 + seed * 3.0)) * (1.0 - glass);
        diffuseColor.rgb = col;
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.18, glass);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { // relief from bumpH (screen-space bump), faded out with distance where it would only shimmer
          float bs = 1.0 - smoothstep(160.0, 420.0, length(vViewPosition));
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          float hx = dFdx(bumpH) * bs, hy = dFdy(bumpH) * bs;
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          vec3 grad = sign(det) * (hx * r1 + hy * r2);
          normal = normalize(abs(det) * normal - grad);
        }`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        { // baked sky light: walls darker low down in narrow streets, brightening towards the neighbours' roofs
          vec3 on = vONormal;
          vec2 sp = vWP.xz + (abs(on.y) < 0.5 ? normalize(on.xz) * 1.6 : vec2(0.0));
          vec2 sk = skyAt(sp);
          float up = smoothstep(0.0, max(sk.y, 3.0) * 0.95, vWP.y - 0.15);
          float sv = mix(sk.x, 1.0, up * (abs(on.y) < 0.5 ? 1.0 : 0.0) + step(0.5, on.y));
          reflectedLight.indirectDiffuse *= 0.35 + 0.65 * sv;
          reflectedLight.indirectSpecular *= 0.5 + 0.5 * sv;
          reflectedLight.directDiffuse *= 0.85 + 0.15 * sv;
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += emis;`);
  };
  m.customProgramCacheKey = () => 'blockmat';
  return m;
}

/** Gable roof prism material: shingles on slopes, facade on gable ends. */
export function makeRoofMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.0 });
  m.onBeforeCompile = (sh) => {
    withSnow(sh);
    Object.assign(sh.uniforms, { uNight: uniforms.uNight, uLit: uniforms.uLit });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aColor; attribute vec3 aColor2; attribute float aDmg; attribute float aSeed;
        varying vec3 vLocal; varying vec3 vONormal; varying vec3 vC1; varying vec3 vC2; varying float vDmg; varying float vSeed;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLocal = position; vONormal = normal; vC1 = aColor; vC2 = aColor2; vDmg = aDmg; vSeed = aSeed;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight; uniform float uLit;
        varying vec3 vLocal; varying vec3 vONormal; varying vec3 vC1; varying vec3 vC2; varying float vDmg; varying float vSeed;
        ${GLSL_NOISE}`)
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', `
        vec4 diffuseColor = vec4( diffuse, opacity );
        vec3 col; vec3 emis = vec3(0.0);
        if (abs(vONormal.x) > 0.9) {
          // gable end: facade colour with a small attic window
          vec2 uv = vec2(vLocal.z, vLocal.y);
          col = vC2 * (0.92 + 0.08 * vnoise(uv * 10.0));
          float w = rectAA(uv, vec2(-0.06, 0.18), vec2(0.06, 0.42));
          float lit = step(hash12(vec2(vSeed, 7.0)), uLit * 0.7);
          col = mix(col, vec3(0.95), rectAA(uv, vec2(-0.08, 0.15), vec2(0.08, 0.45)) - w);
          col = mix(col, mix(vec3(0.18, 0.2, 0.25), vec3(0.1), lit), w);
          emis += w * lit * vec3(1.0, 0.7, 0.4) * 2.0;
          col = mix(col, vC1 * 0.8, 1.0 - smoothstep(0.0, 0.03, (0.5 - abs(vLocal.z)) * 2.0 - vLocal.y));
        } else if (vONormal.y < -0.5) {
          col = vC1 * 0.4;
        } else {
          float s = vLocal.y;
          float rows = s * 9.0;
          float x = vLocal.x * 7.0 + step(1.0, mod(floor(rows), 2.0)) * 0.5;
          float edge = smoothstep(0.0, 0.12, fract(rows)) ;
          float tile = hash12(vec2(floor(x), floor(rows)) + vSeed * 13.0);
          col = vC1 * (0.78 + 0.22 * edge) * (0.9 + 0.18 * tile);
          col *= 1.0 - 0.12 * (1.0 - smoothstep(0.0, 0.04, fract(x)));
          // ridge cap
          col = mix(col, vC1 * 0.65, smoothstep(0.93, 0.96, s));
        }
        float soot = smoothstep(0.35, 0.75, fbm(vLocal.xz * 3.0 + vLocal.yy + vSeed) + vDmg * 0.5 - 0.3) * vDmg;
        col = mix(col, vec3(0.07, 0.06, 0.055), clamp(soot * 1.3, 0.0, 0.92));
        diffuseColor.rgb = col;
      `)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += emis;`);
  };
  m.customProgramCacheKey = () => 'roofmat';
  return m;
}

/** Triangular prism: length along X (-0.5..0.5), width along Z (-0.5..0.5), height 0..1 */
export function makePrismGeometry() {
  const P = [];
  const N = [];
  const push = (a, b, c, n) => { P.push(...a, ...b, ...c); N.push(...n, ...n, ...n); };
  const s = new THREE.Vector3(0, 0.5, 0.5).normalize(); // slope normal +z side
  const A = [-0.5, 0, 0.5], B = [0.5, 0, 0.5], C = [0.5, 1, 0], D = [-0.5, 1, 0];
  const E = [-0.5, 0, -0.5], F = [0.5, 0, -0.5];
  // +z slope
  push(A, B, C, [0, s.y, s.z]); push(A, C, D, [0, s.y, s.z]);
  // -z slope
  push(F, E, D, [0, s.y, -s.z]); push(F, D, C, [0, s.y, -s.z]);
  // ends
  push(B, F, C, [1, 0, 0]);
  push(E, A, D, [-1, 0, 0]);
  // bottom
  push(A, E, F, [0, -1, 0]); push(A, F, B, [0, -1, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  return g;
}
