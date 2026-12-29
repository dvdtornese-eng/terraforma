/**
 * Shader GLSL di Terraforma. Tutte le grandezze sono in metri; il terreno occupa x,z ∈ [-S/2, S/2].
 * Gli shader scrivono radianza lineare (HDR): esposizione, curva tonale e colore li applica il passo "post".
 */

// ------------------------------------------------------------------ blocchi comuni
export const GLSL_RUMORE = /* glsl */ `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p3){ p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float vrumore2(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y);
}
float vrumore3(vec3 p){
  vec3 i = floor(p), f = fract(p); vec3 u = f*f*(3.-2.*f);
  float a = hash13(i), b = hash13(i+vec3(1,0,0)), c = hash13(i+vec3(0,1,0)), d = hash13(i+vec3(1,1,0));
  float e = hash13(i+vec3(0,0,1)), g = hash13(i+vec3(1,0,1)), h = hash13(i+vec3(0,1,1)), k = hash13(i+vec3(1,1,1));
  return mix(mix(mix(a,b,u.x), mix(c,d,u.x), u.y), mix(mix(e,g,u.x), mix(h,k,u.x), u.y), u.z);
}
float fbm2(vec2 p, int o){
  float s = 0., a = .5, n = 0.;
  for (int i = 0; i < 8; i++){ if (i >= o) break; s += a * vrumore2(p); n += a; p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.3; a *= .5; }
  return s / n;
}
float fbm3(vec3 p, int o){
  float s = 0., a = .5, n = 0.;
  for (int i = 0; i < 6; i++){ if (i >= o) break; s += a * vrumore3(p); n += a; p = p * 2.03 + vec3(13.1, 7.7, 3.3); a *= .5; }
  return s / n;
}
`;

/** Campionamento delle mappe di elevazione con bilineare manuale (le texture float sono NEAREST ovunque). */
export const GLSL_TERRENO = /* glsl */ `
uniform sampler2D uAltezze;   // interno: altezze normalizzate (R)
uniform sampler2D uAltezzeE;  // orizzonte
uniform float uN, uNE;        // punti per lato
uniform float uLato, uLatoE;  // lato in metri
uniform float uHm;            // dislivello massimo (m)
uniform float uOrizzonte;     // 1 = c'è l'orizzonte

float hTex(sampler2D t, float n, vec2 uv){
  vec2 f = clamp(uv, 0., 1.) * (n - 1.);
  vec2 i = min(floor(f), vec2(n - 2.));
  vec2 w = f - i;
  ivec2 c = ivec2(i);
  float a = texelFetch(t, c, 0).r, b = texelFetch(t, c + ivec2(1,0), 0).r;
  float d = texelFetch(t, c + ivec2(0,1), 0).r, e = texelFetch(t, c + ivec2(1,1), 0).r;
  return mix(mix(a, b, w.x), mix(d, e, w.x), w.y);
}
// quota del suolo in metri in un punto qualsiasi (interno, poi orizzonte, poi "nessun suolo")
float quota(vec2 xz){
  vec2 uv = xz / uLato + .5;
  if (all(greaterThanEqual(uv, vec2(0.))) && all(lessThanEqual(uv, vec2(1.)))) return hTex(uAltezze, uN, uv) * uHm;
  if (uOrizzonte > .5){
    vec2 ue = xz / uLatoE + .5;
    if (all(greaterThanEqual(ue, vec2(0.))) && all(lessThanEqual(ue, vec2(1.)))) return hTex(uAltezzeE, uNE, ue) * uHm;
  }
  return -1e5;
}
`;

/** Luce e foschia condivise da terreno, acqua e alberi. */
export const GLSL_LUCE = /* glsl */ `
uniform vec3 uSoleDir, uSoleCol;     // direzione verso il sole, radianza del sole (già attenuata dall'atmosfera)
uniform vec3 uCieloSu, uCieloOr;     // irradianza del cielo / pi (normale verso l'alto, normale orizzontale)
uniform vec3 uOrVersoSole, uOrOpposto; // colore dell'orizzonte verso il sole e dal lato opposto
uniform float uMorbOmbra;            // durezza delle ombre morbide
uniform int uPassiOmbra;
uniform float uFoschiaD, uFoschiaH, uFoschiaSole, uFoschiaAuto;
uniform vec3 uFoschiaCol;
uniform float uNebbia, uNebbiaQ, uNebbiaS, uNebbiaD;
uniform vec3 uNebbiaCol;
uniform float uMare;                  // quota del livello del mare (m): l'atmosfera parte da lì
uniform float uRimbalzo;              // luce riflessa dal terreno circostante
// nuvole (per le ombre)
uniform float uNuvole, uNuvOmbre, uNuvCop, uNuvQuota, uNuvSpess, uNuvScala, uNuvMorb, uNuvDens;
uniform vec2 uNuvOff;

float ombraTerreno(vec3 p, vec3 L, float passoMin){
  if (L.y <= -0.02) return 0.;
  float ris = 1.;
  float t = passoMin * 1.5;
  float tMax = (uOrizzonte > .5 ? uLatoE * .5 : uLato * .75);
  float hCima = uHm * 1.05;
  for (int i = 0; i < 256; i++){
    if (i >= uPassiOmbra || t > tMax) break;
    vec3 q = p + L * t;
    if (q.y > hCima) break;
    float d = q.y - quota(q.xz);
    if (d < 0.) return 0.;
    ris = min(ris, uMorbOmbra * d / t);
    t += clamp(d * .45, passoMin * .7, tMax * .06);
  }
  return smoothstep(0., 1., ris);
}

float coperturaNuvole(vec2 xz){
  vec2 p = (xz + uNuvOff) / uNuvScala;
  float n = fbm2(p, 5);
  float soglia = 1. - uNuvCop;
  return clamp((n - soglia) / max(uNuvMorb * 2., .01), 0., 1.);
}
float ombraNuvole(vec3 p, vec3 L){
  if (uNuvole < .5 || uNuvOmbre <= 0. || L.y <= .01) return 1.;
  float hMezzo = uNuvQuota + uNuvSpess * .45;
  vec3 q = p + L * ((hMezzo - p.y) / max(L.y, .05));
  float c = coperturaNuvole(q.xz);
  float od = c * uNuvDens * uNuvSpess * .0035;
  return mix(1., exp(-od), uNuvOmbre);
}

vec3 luceCielo(vec3 n){ return mix(uCieloOr, uCieloSu, clamp(n.y * .5 + .5, 0., 1.)); }

float faseHG(float c, float g){ float g2 = g * g; return (1. - g2) / (4. * 3.14159265 * pow(1. + g2 - 2. * g * c, 1.5)); }

uniform vec3 uOrizz[16]; // colore dell'orizzonte in funzione dell'angolo dal sole (calcolato in JS alla quota della camera)
vec3 coloreOrizzonte(vec3 V){
  vec2 vh = normalize(V.xz + 1e-5), lh = normalize(uSoleDir.xz + 1e-5);
  float k = clamp(dot(vh, lh) * .5 + .5, 0., 1.) * 15.;
  int i = int(min(floor(k), 14.));
  return mix(uOrizz[i], uOrizz[i + 1], k - float(i));
}

// foschia esponenziale con l'altezza + nebbia di valle. col = radianza della superficie
vec3 foschia(vec3 col, vec3 pos, vec3 cam){
  vec3 d = pos - cam;
  float dist = length(d);
  vec3 V = d / max(dist, 1e-3);
  float y0 = max(cam.y - uMare, 0.), y1 = max(pos.y - uMare, 0.);
  float a = 1. / uFoschiaH;
  float dy = y1 - y0;
  float media = abs(dy) > 1. ? (exp(-a * y0) - exp(-a * y1)) / (a * dy) : exp(-a * y0);
  float od = uFoschiaD * 9e-5 * dist * media;
  vec3 T = exp(-od * vec3(.85, .95, 1.08));
  // la luce diffusa lungo il percorso è un misto fra orizzonte e cielo alto (più azzurro)
  vec3 colF = uFoschiaAuto > .5 ? mix(coloreOrizzonte(V), uCieloSu * 3.14159 * .55, .3) : uFoschiaCol * (uCieloSu * 1.6 + uSoleCol * .06);
  float c = dot(V, uSoleDir);
  colF += uSoleCol * uFoschiaSole * faseHG(c, .72) * .35;
  col = col * T + colF * (1. - T);

  if (uNebbia > .5){
    // integrazione numerica su 10 punti di un profilo di densità morbido
    float od2 = 0.;
    for (int i = 0; i < 10; i++){
      float y = mix(cam.y, pos.y, (float(i) + .5) / 10.);
      od2 += 1. - smoothstep(uNebbiaQ - uNebbiaS, uNebbiaQ, y);
    }
    od2 *= dist / 10. * uNebbiaD * .004;
    float Tn = exp(-od2);
    vec3 luceN = uNebbiaCol * (uSoleCol * max(uSoleDir.y, 0.) * .3 + uCieloSu * 2.2);
    col = col * Tn + luceN * (1. - Tn);
  }
  return col;
}
`;

const VERT_COMUNE = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
`;

// ------------------------------------------------------------------ TERRENO
export const TERRENO_VERT = /* glsl */ `
${VERT_COMUNE}
${GLSL_TERRENO}
attribute float aGonna; // 1 = vertice inferiore della "gonna" che chiude i bordi
varying vec3 vMondo;
void main(){
  vec3 p = position;
  #ifdef ESTERNO
    float h = hTex(uAltezzeE, uNE, p.xz / uLatoE + .5) * uHm;
  #else
    float h = hTex(uAltezze, uN, p.xz / uLato + .5) * uHm;
  #endif
  p.y = h - aGonna * uHm * .08;
  vec4 m = modelMatrix * vec4(p, 1.);
  vMondo = m.xyz;
  gl_Position = projectionMatrix * viewMatrix * m;
  #include <logdepthbuf_vertex>
}
`;

export const TERRENO_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${GLSL_RUMORE}
${GLSL_TERRENO}
${GLSL_LUCE}
uniform sampler2D uMappe; // r flusso, g deposito, b occlusione
uniform int uVista;       // 0 render, 1 argilla, 2 quota, 3 pendenza, 4 flussi, 5 normali, 6 albedo, 7 occlusione
uniform vec3 uRocciaA, uRocciaB;
uniform float uRocciaVarScala, uRocciaMix, uStrati, uStratiPasso, uStratiDist, uDettaglio, uDettScala, uRocciaLuc, uAOForza;
uniform vec3 uSupA[6], uSupB[6];
uniform vec4 uSupQ[6];   // qmin, qmax, sfumatura, attivo
uniform vec4 uSupP[6];   // pmin, pmax, sfumatura, relativo al mare
uniform vec4 uSupR[6];   // copertura, irregolarità, scala irregolarità, preferenza nord
uniform vec4 uSupF[6];   // flusso, deposito, lucentezza, -
uniform float uUmido, uUmidoRiva, uAcquaAttiva;
uniform float uBosco;    // intensità della tinta "sottobosco" dove ci sono alberi
varying vec3 vMondo;
#ifdef ESTERNO
uniform float uBuco;     // metà lato del terreno interno: qui l'orizzonte non si disegna
#endif

vec4 mappe(vec2 uv){
  vec2 f = clamp(uv, 0., 1.) * (uN - 1.);
  vec2 i = min(floor(f), vec2(uN - 2.));
  vec2 w = f - i; ivec2 c = ivec2(i);
  return mix(mix(texelFetch(uMappe, c, 0), texelFetch(uMappe, c + ivec2(1,0), 0), w.x),
             mix(texelFetch(uMappe, c + ivec2(0,1), 0), texelFetch(uMappe, c + ivec2(1,1), 0), w.x), w.y);
}

vec3 rampa(float t){
  t = clamp(t, 0., 1.);
  vec3 a = vec3(.18,.32,.55), b = vec3(.2,.55,.35), c = vec3(.85,.78,.45), d = vec3(.6,.38,.25), e = vec3(.97);
  if (t < .25) return mix(a, b, t / .25);
  if (t < .5) return mix(b, c, (t - .25) / .25);
  if (t < .75) return mix(c, d, (t - .5) / .25);
  return mix(d, e, (t - .75) / .25);
}

void main(){
  #include <logdepthbuf_fragment>
  vec3 P = vMondo;
  #ifdef ESTERNO
    if (abs(P.x) < uBuco && abs(P.z) < uBuco) discard;
    float lato = uLatoE, n = uNE;
    vec2 uv = P.xz / uLatoE + .5;
  #else
    float lato = uLato, n = uN;
    vec2 uv = P.xz / uLato + .5;
  #endif
  float cella = lato / (n - 1.);
  float e = 1. / (n - 1.);
  #ifdef ESTERNO
    float hL = hTex(uAltezzeE, n, uv - vec2(e, 0)), hR = hTex(uAltezzeE, n, uv + vec2(e, 0));
    float hD = hTex(uAltezzeE, n, uv - vec2(0, e)), hU = hTex(uAltezzeE, n, uv + vec2(0, e));
    vec4 M = vec4(0., 0., 1., 0.);
  #else
    float hL = hTex(uAltezze, n, uv - vec2(e, 0)), hR = hTex(uAltezze, n, uv + vec2(e, 0));
    float hD = hTex(uAltezze, n, uv - vec2(0, e)), hU = hTex(uAltezze, n, uv + vec2(0, e));
    vec4 M = mappe(uv);
  #endif
  vec3 N0 = normalize(vec3((hL - hR) * uHm, 2. * cella, (hD - hU) * uHm));
  float h = P.y;
  float dist = length(P - cameraPosition);

  // micro-rilievo: gradiente di un fBm 3D, sfumato con la distanza per non sfarfallare
  vec3 N = N0;
  float fDett = uDettaglio * (1. - smoothstep(uDettScala * 40., uDettScala * 400., dist));
  if (fDett > 0.001){
    vec3 q = P / uDettScala;
    float b0 = fbm3(q, 4);
    float ee = .25;
    vec3 g = vec3(fbm3(q + vec3(ee,0,0), 4) - b0, fbm3(q + vec3(0,ee,0), 4) - b0, fbm3(q + vec3(0,0,ee), 4) - b0) / ee;
    N = normalize(N0 - fDett * .9 * (g - dot(g, N0) * N0));
  }

  float pend = degrees(acos(clamp(N0.y, -1., 1.)));
  float flusso = M.r, depo = M.g, ao = mix(1., M.b, uAOForza);

  // ---- roccia di base con stratificazione
  float var = fbm3(P / uRocciaVarScala, 4);
  vec3 alb = mix(uRocciaA, uRocciaB, smoothstep(.5 - uRocciaMix * .5, .5 + uRocciaMix * .5, var));
  float ond = (fbm2(P.xz / (uStratiPasso * 30.), 3) - .5) * uStratiDist * 2.;
  float banda = sin((h + ond) / uStratiPasso * 6.2831);
  float banda2 = sin((h + ond * 1.3) / (uStratiPasso * .37) * 6.2831);
  alb *= 1. + uStrati * (.22 * banda + .1 * banda2) * smoothstep(20., 45., pend);
  alb *= mix(1., .8, smoothstep(38., 65., pend)); // pareti ripide più scure
  alb *= mix(.72, 1., M.b);                       // cavità e canaloni
  float luc = uRocciaLuc;

  // ---- strati di superficie (in ordine: l'ultimo copre i precedenti)
  float bosco = 0.;
  for (int i = 0; i < 6; i++){
    if (uSupQ[i].w < .5) continue;
    float hq = uSupP[i].w > .5 ? h - uMare : h;
    float sq = uSupQ[i].z;
    float wq = smoothstep(uSupQ[i].x - sq, uSupQ[i].x + sq, hq) * (1. - smoothstep(uSupQ[i].y - sq, uSupQ[i].y + sq, hq));
    float sp = uSupP[i].z;
    float wp = smoothstep(uSupP[i].x - sp, uSupP[i].x + sp, pend) * (1. - smoothstep(uSupP[i].y - sp, uSupP[i].y + sp, pend));
    float w = wq * wp;
    w *= 1. + uSupR[i].w * (-N0.z) * 1.5;           // versanti a nord (z negativo)
    w *= mix(1., clamp(flusso * 1.6, 0., 1.), uSupF[i].x);
    w *= mix(1., clamp(depo * 1.5, 0., 1.), uSupF[i].y);
    float r = fbm3(P / uSupR[i].z + float(i) * 7.1, 4);
    w = w * (1. + (r - .5) * 2. * uSupR[i].y);
    float soglia = 1. - uSupR[i].x;
    w = smoothstep(soglia, soglia + .18, w);
    if (w <= 0.) continue;
    float r2 = fbm3(P / (uSupR[i].z * .37) + 3.3, 3);
    vec3 c = mix(uSupA[i], uSupB[i], r2);
    alb = mix(alb, c, w);
    luc = mix(luc, uSupF[i].z, w);
    if (i == 2) bosco = w;
  }

  // ---- umidità: canali e rive più scuri
  float umido = clamp(flusso * 1.4, 0., 1.) * uUmido;
  if (uAcquaAttiva > .5) umido = max(umido, (1. - smoothstep(0., 6., h - uMare)) * uUmidoRiva);
  alb *= 1. - umido * .45;
  luc = mix(luc, .5, umido * .6);

  // ---- viste di controllo
  if (uVista == 2){ gl_FragColor = vec4(rampa((h) / uHm) * (.55 + .45 * max(dot(N, normalize(vec3(-.5,.8,-.3))), 0.)), 1.); return; }
  if (uVista == 3){ gl_FragColor = vec4(rampa(pend / 60.), 1.); return; }
  if (uVista == 4){ gl_FragColor = vec4(mix(vec3(.12), vec3(.2,.6,1.), flusso) + vec3(.9,.55,.2) * depo, 1.); return; }
  if (uVista == 5){ gl_FragColor = vec4(N * .5 + .5, 1.); return; }
  if (uVista == 6){ gl_FragColor = vec4(alb, 1.); return; }
  if (uVista == 7){ gl_FragColor = vec4(vec3(ao), 1.); return; }
  if (uVista == 1) { alb = vec3(.55); luc = .05; }

  // ---- luce
  vec3 L = uSoleDir;
  vec3 V = normalize(cameraPosition - P);
  float NL = max(dot(N, L), 0.);
  float ombra = NL > 0. ? ombraTerreno(P + N0 * cella * .6, L, cella) : 0.;
  ombra *= ombraNuvole(P, L);
  vec3 H = normalize(L + V);
  float esp = mix(8., 120., luc);
  float spec = luc * pow(max(dot(N, H), 0.), esp) * (esp + 8.) / 25.13 * (.04 + .96 * pow(1. - max(dot(H, V), 0.), 5.));
  vec3 diretta = uSoleCol * ombra * (NL * alb / 3.14159 + spec * NL);
  vec3 amb = luceCielo(N) * alb * ao;
  vec3 rimb = uSoleCol * max(L.y, 0.) * uRimbalzo * .25 * alb * clamp(.5 - .5 * N.y, 0., 1.) * ao;
  vec3 col = diretta + amb + rimb;
  col = foschia(col, P, cameraPosition);
  #ifdef ESTERNO
    // il bordo dell'orizzonte svanisce nel colore dell'orizzonte, senza un taglio netto
    float bordo = max(abs(P.x), abs(P.z)) / (uLatoE * .5);
    vec3 Vd = normalize(P - cameraPosition);
    col = mix(col, mix(coloreOrizzonte(Vd), uCieloSu * 3.14159 * .55, .3), smoothstep(.55, .98, bordo));
  #endif
  gl_FragColor = vec4(col, 1.);
}
`;

// ------------------------------------------------------------------ CIELO E NUVOLE
export const CIELO_VERT = /* glsl */ `
${VERT_COMUNE}
varying vec3 vDir;
void main(){
  vDir = position;
  vec4 m = modelMatrix * vec4(position, 1.);
  gl_Position = projectionMatrix * viewMatrix * m;
  gl_Position.z = gl_Position.w * .99999; // sempre sullo sfondo
  #include <logdepthbuf_vertex>
}
`;

/** Atmosfera a dispersione singola (Rayleigh + Mie), integrata numericamente. Stessa formula del JS in atmosfera.js. */
export const GLSL_ATMOSFERA = /* glsl */ `
uniform float uRayleigh, uMie, uMieG, uCieloI, uSoleI;
uniform int uPassiAtm;
const float RT = 6371e3, RA = 6471e3, HR = 8e3, HM = 1.2e3;
vec2 sferaRaggio(vec3 o, vec3 d, float r){
  float b = dot(o, d), c = dot(o, o) - r * r, h = b * b - c;
  if (h < 0.) return vec2(1e9, -1e9);
  h = sqrt(h); return vec2(-b - h, -b + h);
}
vec3 atmosfera(vec3 r, vec3 o, vec3 L){
  vec3 bR = vec3(5.5e-6, 13e-6, 22.4e-6) * uRayleigh;
  float bM = 21e-6 * uMie;
  vec2 p = sferaRaggio(o, r, RA);
  if (p.x > p.y) return vec3(0);
  p.y = min(p.y, sferaRaggio(o, r, RT).x > 0. ? sferaRaggio(o, r, RT).x : p.y);
  float t0 = max(p.x, 0.);
  int np = uPassiAtm, ns = max(uPassiAtm / 2, 4);
  float ds = (p.y - t0) / float(np);
  float t = t0;
  vec3 tR = vec3(0), tM = vec3(0);
  float oR = 0., oM = 0.;
  float mu = dot(r, L), mumu = mu * mu, gg = uMieG * uMieG;
  float fR = 3. / (16. * 3.14159) * (1. + mumu);
  float fM = 3. / (8. * 3.14159) * ((1. - gg) * (mumu + 1.)) / (pow(1. + gg - 2. * mu * uMieG, 1.5) * (2. + gg));
  for (int i = 0; i < 48; i++){
    if (i >= np) break;
    vec3 x = o + r * (t + ds * .5);
    float hh = length(x) - RT;
    float dR = exp(-hh / HR) * ds, dM = exp(-hh / HM) * ds;
    oR += dR; oM += dM;
    float dsL = sferaRaggio(x, L, RA).y / float(ns);
    float tL = 0., oRL = 0., oML = 0.;
    for (int j = 0; j < 24; j++){
      if (j >= ns) break;
      vec3 y = x + L * (tL + dsL * .5);
      float hL = length(y) - RT;
      oRL += exp(-hL / HR) * dsL; oML += exp(-hL / HM) * dsL;
      tL += dsL;
    }
    vec3 att = exp(-(bR * (oR + oRL) + bM * 1.1 * (oM + oML)));
    tR += dR * att; tM += dM * att;
    t += ds;
  }
  vec3 c = uSoleI * (fR * bR * tR + fM * bM * tM);
  // approssimazione della diffusione multipla: verso l'orizzonte il colore si sbianca e si raffredda
  float l = dot(c, vec3(.2126, .7152, .0722));
  return mix(c, l * vec3(.9, 1., 1.14), smoothstep(.2, 0., r.y) * .5);
}
`;

export const CIELO_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${GLSL_RUMORE}
${GLSL_TERRENO}
${GLSL_LUCE}
${GLSL_ATMOSFERA}
uniform float uDisco;     // raggio angolare del sole (rad)
uniform int uPassiNuv;
uniform float uNuvDett, uNuvAss, uNuvArg, uNuvAmb, uSeme;
varying vec3 vDir;

float densNuv(vec3 p, float dettaglio){
  float hh = (p.y - uNuvQuota) / uNuvSpess;
  if (hh < 0. || hh > 1.) return 0.;
  vec2 q = (p.xz + uNuvOff) / uNuvScala;
  float n = fbm2(q, 5);
  float prof = smoothstep(0., .18, hh) * (1. - smoothstep(.35, 1., hh));
  float v = n - (1. - uNuvCop) - (1. - prof) * .3;
  if (v < -.2) return 0.;
  if (dettaglio > 0.) v -= (fbm3(p / (uNuvScala * 90.), 4) - .45) * uNuvDett * .3 * dettaglio;
  return clamp(v / max(uNuvMorb, .01), 0., 1.) * uNuvDens;
}

void main(){
  #include <logdepthbuf_fragment>
  vec3 r = normalize(vDir);
  vec3 L = uSoleDir;
  float alt = max(cameraPosition.y - uMare, 1.);
  vec3 o = vec3(0., RT + alt, 0.);
  vec3 rr = r;
  if (rr.y < .002) rr = normalize(vec3(r.x, .002, r.z)); // sotto l'orizzonte: prosegue il colore dell'orizzonte
  vec3 col = atmosfera(rr, o, L) * uCieloI;
  // disco solare con oscuramento al bordo
  float c = dot(r, L);
  float cr = cos(uDisco);
  if (c > cr){
    float x = clamp((c - cr) / (1. - cr), 0., 1.);
    col += uSoleCol * 40. * smoothstep(0., .08, x) * (.6 + .4 * sqrt(x));
  }
  col += uSoleCol * .015 * pow(max(c, 0.), 600.); // piccolo alone

  // nuvole: marcia nel volume fra base e cima
  if (uNuvole > .5 && r.y > .0){
    float cy = cameraPosition.y;
    float t0 = (uNuvQuota - cy) / r.y, t1 = (uNuvQuota + uNuvSpess - cy) / r.y;
    if (cy > uNuvQuota) t0 = 0.;
    if (t1 > 0.){
      t0 = max(t0, 0.);
      t1 = min(t1, t0 + uNuvSpess * 8. + 12000.);
      float ds = (t1 - t0) / float(uPassiNuv);
      float t = t0 + ds * hash12(gl_FragCoord.xy + uSeme * 37.1);
      float T = 1.;
      vec3 acc = vec3(0);
      float fase = mix(faseHG(c, .65 * uNuvArg + .2), faseHG(c, -.2), .35) * 4.;
      vec3 amb = uCieloSu * 3.14159 * uNuvAmb;
      float sigma = .0035 * uNuvAss;
      for (int i = 0; i < 160; i++){
        if (i >= uPassiNuv || T < .02) break;
        vec3 p = cameraPosition + r * t;
        float d = densNuv(p, 1.);
        if (d > .002){
          float od = 0.;
          for (int k = 1; k <= 3; k++){ float s = float(k * k) * uNuvSpess * .06; od += densNuv(p + L * s, 0.) * s; }
          float luce = exp(-od * sigma * .9) * (1. - exp(-d * ds * sigma * 2.)) ;
          float hh = clamp((p.y - uNuvQuota) / uNuvSpess, 0., 1.);
          vec3 s = uSoleCol * fase * (exp(-od * sigma) + .25 * luce) + amb * (.45 + .55 * hh);
          float a = 1. - exp(-d * ds * sigma);
          acc += T * a * s;
          T *= 1. - a;
        }
        t += ds;
      }
      // le nuvole lontane si perdono nella foschia
      float f = exp(-t0 / 60000.);
      col = mix(col, col * T + acc, f);
    }
  }
  gl_FragColor = vec4(col, 1.);
}
`;

// ------------------------------------------------------------------ ACQUA
export const ACQUA_VERT = /* glsl */ `
${VERT_COMUNE}
varying vec3 vMondo;
void main(){
  vec4 m = modelMatrix * vec4(position, 1.);
  vMondo = m.xyz;
  gl_Position = projectionMatrix * viewMatrix * m;
  #include <logdepthbuf_vertex>
}
`;

export const ACQUA_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${GLSL_RUMORE}
${GLSL_TERRENO}
${GLSL_LUCE}
uniform vec3 uProfondo, uBasso;
uniform float uLimp, uRiflessi, uSoleRifl, uOndeScala, uOndeForza, uTempo, uSchiumaL, uSchiumaF;
varying vec3 vMondo;

float onde(vec2 p){
  float t = uTempo;
  return vrumore2(p + vec2(t * .31, t * .17)) * .5 + vrumore2(p * 2.1 - vec2(t * .23, -t * .29)) * .3 + vrumore2(p * 4.7 + vec2(t * .5, t * .1)) * .2;
}

void main(){
  #include <logdepthbuf_fragment>
  vec3 P = vMondo;
  float suolo = quota(P.xz);
  float prof = P.y - suolo;
  if (prof <= 0.) discard;
  float dist = length(P - cameraPosition);
  vec3 V = normalize(cameraPosition - P);

  // normale delle onde (attenuata in lontananza per evitare sfarfallio)
  vec2 q = P.xz / uOndeScala;
  float e = .05;
  float o0 = onde(q);
  vec2 g = vec2(onde(q + vec2(e, 0)) - o0, onde(q + vec2(0, e)) - o0) / e;
  float att = uOndeForza * (1. - smoothstep(uOndeScala * 20., uOndeScala * 400., dist));
  vec3 N = normalize(vec3(-g.x * att, 1., -g.y * att));

  float fres = .02 + .98 * pow(1. - max(dot(N, V), 0.), 5.);
  vec3 R = reflect(-V, N);
  R.y = abs(R.y);
  vec3 cielo = mix(coloreOrizzonte(R), uCieloSu * 3.14159 * .9, pow(R.y, .45)) * uRiflessi;
  float ombra = ombraTerreno(P + vec3(0, 1, 0), uSoleDir, uLato / (uN - 1.)) * ombraNuvole(P, uSoleDir);
  float sp = pow(max(dot(R, uSoleDir), 0.), 900.) * 60. + pow(max(dot(R, uSoleDir), 0.), 80.) * 1.5;
  vec3 sole = uSoleCol * sp * uSoleRifl * ombra;

  float trasm = exp(-prof / uLimp);
  vec3 corpo = mix(uProfondo, uBasso, exp(-prof / (uLimp * 2.5))) * (uSoleCol * max(uSoleDir.y, 0.) * ombra * .12 + uCieloSu * 1.2);
  float alfa = 1. - trasm;
  vec3 col = corpo;
  // schiuma sulla riva
  float sch = (1. - smoothstep(0., uSchiumaL, prof)) * uSchiumaF;
  sch *= smoothstep(.35, .7, vrumore2(P.xz / 2.5 + uTempo * .2) * .6 + vrumore2(P.xz / .9) * .4 + (1. - prof / max(uSchiumaL, .01)) * .3);
  vec3 bianco = (uSoleCol * max(uSoleDir.y, 0.) * ombra + uCieloSu * 3.14159) * .7 / 3.14159;
  col = mix(col, bianco, sch);
  alfa = max(alfa, sch);
  col = mix(col, cielo, fres * (1. - sch)) + sole;
  alfa = max(alfa, fres);
  alfa = clamp(alfa + sp * .3, 0., 1.);
  col = foschia(col, P, cameraPosition);
  gl_FragColor = vec4(col, alfa);
}
`;

// ------------------------------------------------------------------ ALBERI
export const ALBERO_VERT = /* glsl */ `
${VERT_COMUNE}
${GLSL_RUMORE}
${GLSL_TERRENO}
${GLSL_LUCE}
attribute float aAltezzaRel; // 0 alla base, 1 in cima
varying vec3 vMondo, vNorm, vCol;
varying float vOmbra, vAO;
void main(){
  vec4 m = modelMatrix * instanceMatrix * vec4(position, 1.);
  vMondo = m.xyz;
  vNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  vCol = instanceColor;
  vec3 base = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz;
  // ombra del terreno valutata una volta per vertice
  vOmbra = ombraTerreno(m.xyz + vec3(0, 1, 0), uSoleDir, uLato / (uN - 1.)) * ombraNuvole(m.xyz, uSoleDir);
  vAO = .35 + .65 * aAltezzaRel;
  gl_Position = projectionMatrix * viewMatrix * m;
  #include <logdepthbuf_vertex>
}
`;

export const ALBERO_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${GLSL_RUMORE}
${GLSL_TERRENO}
${GLSL_LUCE}
uniform int uVista;
varying vec3 vMondo, vNorm, vCol;
varying float vOmbra, vAO;
void main(){
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vNorm);
  vec3 alb = vCol;
  if (uVista == 1) alb = vec3(.5);
  if (uVista >= 2 && uVista != 6) { gl_FragColor = vec4(vec3(.15, .35, .15), 1.); return; }
  if (uVista == 6) { gl_FragColor = vec4(alb, 1.); return; }
  // diffusione "avvolgente" della chioma
  float NL = clamp((dot(N, uSoleDir) + .35) / 1.35, 0., 1.);
  vec3 col = uSoleCol * vOmbra * NL * alb / 3.14159 + luceCielo(N) * alb * vAO;
  col = foschia(col, vMondo, cameraPosition);
  gl_FragColor = vec4(col, 1.);
}
`;

// ------------------------------------------------------------------ POST
export const POST_VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }
`;

export const ACCUMULA_FRAG = /* glsl */ `
uniform sampler2D uNuovo, uPrima;
uniform float uPeso; // 1/(k+1)
varying vec2 vUv;
void main(){
  vec4 a = texture2D(uPrima, vUv), b = texture2D(uNuovo, vUv);
  gl_FragColor = mix(a, b, uPeso);
}
`;

export const SOGLIA_FRAG = /* glsl */ `
uniform sampler2D uSorg;
uniform float uMolt;
varying vec2 vUv;
void main(){
  vec3 c = texture2D(uSorg, vUv).rgb * uMolt;
  float l = dot(c, vec3(.2126, .7152, .0722));
  gl_FragColor = vec4(c * smoothstep(1., 4., l), 1.);
}
`;

export const SFOCA_FRAG = /* glsl */ `
uniform sampler2D uSorg;
uniform vec2 uDir; // passo in uv
varying vec2 vUv;
void main(){
  vec3 c = texture2D(uSorg, vUv).rgb * .227;
  c += (texture2D(uSorg, vUv + uDir * 1.385).rgb + texture2D(uSorg, vUv - uDir * 1.385).rgb) * .316;
  c += (texture2D(uSorg, vUv + uDir * 3.231).rgb + texture2D(uSorg, vUv - uDir * 3.231).rgb) * .07;
  gl_FragColor = vec4(c, 1.);
}
`;

export const POST_FRAG = /* glsl */ `
uniform sampler2D uSorg, uBloom;
uniform float uEsposizione, uContrasto, uSaturazione, uTemperatura, uTinta, uOmbre, uLuci;
uniform float uVignetta, uGrana, uAberrazione, uBagliore, uSemeGrana;
uniform int uCurva, uDiretto; // uDiretto: 1 = viste di controllo (nessuna correzione)
uniform vec4 uRiquadro;       // tassello nel fotogramma intero: offset xy, dimensione zw (in 0-1)
uniform vec2 uRisoluzione;    // pixel del fotogramma intero
varying vec2 vUv;

vec3 aces(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
vec3 agxContrasto(vec3 x){ vec3 x2 = x * x, x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + .4298 * x2 + .1191 * x - .00232; }
vec3 agx(vec3 v){
  const mat3 m = mat3(.842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104);
  const mat3 mi = mat3(1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116);
  v = m * v;
  v = clamp(log2(max(v, 1e-10)), -12.47393, 4.026069);
  v = (v + 12.47393) / 16.499;
  v = agxContrasto(v);
  v = mi * v;
  return pow(max(v, 0.), vec3(2.2));
}
vec3 aSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); }
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

void main(){
  vec2 uvF = uRiquadro.xy + vUv * uRiquadro.zw; // coordinate nel fotogramma intero
  vec3 c;
  if (uDiretto == 1){ gl_FragColor = vec4(aSRGB(clamp(texture2D(uSorg, vUv).rgb, 0., 1.)), 1.); return; }
  if (uDiretto == 2){ gl_FragColor = vec4(clamp(texture2D(uSorg, vUv).rgb, 0., 1.), 1.); return; }
  if (uAberrazione > 0.){
    vec2 d = (uvF - .5) * uAberrazione * .004 / uRiquadro.zw;
    c = vec3(texture2D(uSorg, vUv + d).r, texture2D(uSorg, vUv).g, texture2D(uSorg, vUv - d).b);
  } else c = texture2D(uSorg, vUv).rgb;
  c += texture2D(uBloom, vUv).rgb * uBagliore * .5;
  c *= uEsposizione;
  // bilanciamento del bianco semplice
  c *= vec3(1. + uTemperatura * .18 - uTinta * .05, 1. + uTinta * .1, 1. - uTemperatura * .18 - uTinta * .05);
  if (uCurva == 0) c = aces(c);
  else if (uCurva == 1) c = agx(c);
  else if (uCurva == 2) c = c / (1. + c);
  else c = clamp(c, 0., 1.);
  // contrasto attorno al grigio medio (in uno spazio percettivo), lift e gain
  c = pow(max(c, 0.), vec3(1. / 2.2));
  c = (c - .5) * uContrasto + .5;
  c = c * uLuci + uOmbre * (1. - c);
  float l = dot(c, vec3(.2126, .7152, .0722));
  c = mix(vec3(l), c, uSaturazione);
  c = pow(clamp(c, 0., 1.), vec3(2.2));
  // vignettatura e grana
  vec2 dv = (uvF - .5) * vec2(uRisoluzione.x / uRisoluzione.y, 1.);
  c *= 1. - uVignetta * smoothstep(.25, 1.1, length(dv) * 1.1) * .7;
  vec3 s = aSRGB(clamp(c, 0., 1.));
  s += (h12(uvF * uRisoluzione + uSemeGrana * 101.3) - .5) * uGrana;
  gl_FragColor = vec4(s, 1.);
}
`;
