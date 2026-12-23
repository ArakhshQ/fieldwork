// landing/atlas.js: the night atlas (docs/design/DIRECTION.md, sections 6.7 and 8.2).
// The United States at night, where every light is a real open internship or paid summer program.
// Hand-written WebGL 1 (point sprites, additive light), a canvas 2D fallback, and 'none' (the CSS
// glow stays). It fetches nothing but /api/atlas. Every method is safe before ready and after destroy.
import { project, unproject, miles } from '../geo.js';

let memo = null;

/** GET /api/atlas once per page. Resolves the data or null; never throws. */
export function loadAtlasData({ signal } = {}) {
  if (!memo) {
    memo = fetch('/api/atlas', { signal, headers: { accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => (d && d.v === 1 && Array.isArray(d.cities) ? d : null))
      .catch(() => null)
      .then((data) => {
        if (!data) memo = null;
        return data;
      });
  }
  return memo;
}

// ---- Constants ------------------------------------------------------------------------------------

const KINDS = ['internship', 'program', 'lab'];
const COLOR = [[1, 0.945, 0.863], [1, 0.706, 0.361], [0.561, 0.702, 0.878]]; // --light-intern, -program, -lab
const SIZE = [1, 1.4, 0.6];
const KIND_GAIN = [1, 1, 0.95];
const MATCH = 1.3, DIM = 0.06, DIM_RESULTS = 0.14;
const RAD = Math.PI / 180;
const TOUCH = 28; // touch radius (CSS px)
const DARK_MILES = 60;
const RING = { x: 14, y: 24, rx: 390, ry: 240, z: 30 }; // the remote ring, floating over the country
const STATES = 'AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|PR Puerto Rico|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming';
const STATE_CODE = new Map();
for (const s of STATES.split('|')) STATE_CODE.set(s.slice(3).toLowerCase(), s.slice(0, 2)), STATE_CODE.set(s.slice(0, 2).toLowerCase(), s.slice(0, 2));
const stateOf = (v) => STATE_CODE.get(String(v || '').trim().toLowerCase()) || '';
const TOPIC_ALIAS = { dataai: 'data', ai: 'data', datascience: 'data', cs: 'software', computerscience: 'software', medicine: 'premed', health: 'premed', bio: 'biology' };

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const easeOut = (t) => 1 - (1 - t) ** 4; // close to cubic-bezier(.16,1,.3,1)
const easeIo = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2); // close to (.65,0,.35,1)
const hash = (i) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// ---- Data ---------------------------------------------------------------------------------------

/** Turn the payload into flat arrays: places in world units (x east, y north, the map's centre at 0). */
function decode(data) {
  const cities = [];
  const cityAt = new Map();
  for (const [i, c] of (data.cities || []).entries()) {
    const p = Array.isArray(c) ? project(c[0], c[1]) : null;
    const city = { i, lon: c?.[0], lat: c?.[1], name: String(c?.[2] || ''), st: String(c?.[3] || ''), x: p ? p[0] - 500 : 0, y: p ? 310 - p[1] : 0, ok: !!p, n: 0, k: [0, 0, 0], first: 0 };
    cities.push(city);
    cityAt.set(`${city.name.toLowerCase()}|${city.st}`, i);
  }
  let bin = '';
  try {
    bin = atob(data.points || '');
  } catch {
    bin = '';
  }
  const remote = Math.max(0, Number(data.totals?.remote) || 0);
  const ring = Math.min(remote, 240);
  const n = bin.length >> 2;
  const N = n + ring;
  const P = {
    n, N, ring,
    city: new Int32Array(N).fill(-1),
    kind: new Uint8Array(N),
    topic: new Uint8Array(N).fill(31),
    flags: new Uint8Array(N), // 1 fresh, 2 soon, 4 paid, 8 remote ring
    x: new Float32Array(N), y: new Float32Array(N), z: new Float32Array(N),
    w: new Float32Array(N).fill(1), // crowd weight: lights in dense metros carry less halo
  };
  const byte = (j) => bin.charCodeAt(j) & 255;
  for (let i = 0; i < n; i++) {
    const v = (byte(4 * i) | (byte(4 * i + 1) << 8) | (byte(4 * i + 2) << 16) | (byte(4 * i + 3) << 24)) >>> 0;
    const ci = v & 0x3fff;
    const c = cities[ci];
    if (!c || !c.ok) continue;
    P.city[i] = ci;
    P.kind[i] = Math.min(2, (v >>> 14) & 3);
    P.topic[i] = (v >>> 16) & 31;
    P.flags[i] = ((v >>> 21) & 1) | (((v >>> 22) & 1) << 1) | (((v >>> 23) & 1) << 2);
    c.n++;
    c.k[P.kind[i]]++;
  }
  // Metros: neighbouring cities share one glow (the Bay Area is 26 cities), biggest city first.
  const heads = [];
  for (const c of [...cities].sort((a, b) => b.n - a.n)) {
    if (!c.ok || !c.n) continue;
    const h = heads.find((x) => (x.x - c.x) ** 2 + (x.y - c.y) ** 2 < 16 * 16);
    if (h) (c.head = h.i), (h.metro += c.n);
    else (c.head = c.i), (c.metro = c.n), heads.push(c);
  }
  for (const c of cities) c.metro = cities[c.head ?? c.i]?.metro || c.n;
  for (let i = 0; i < n; i++) if (P.city[i] >= 0) P.w[i] = Math.min(1, 1.35 / (1 + 0.35 * Math.log2(1 + cities[P.city[i]].metro)));
  // Each light sits at its city, spread with seeded jitter that grows with the log of the count.
  const seen = new Int32Array(cities.length);
  for (let i = 0; i < n; i++) {
    const c = cities[P.city[i]];
    if (!c) continue;
    const k = seen[c.i]++;
    const spread = k === 0 ? 0 : 0.8 + 2.3 * Math.log2(1 + c.n);
    const u = Math.max(1e-4, hash(i * 3 + 1)), a = hash(i * 3 + 2) * Math.PI * 2;
    const r = spread * Math.min(2.2, Math.sqrt(-2 * Math.log(u)) * 0.58);
    P.x[i] = c.x + Math.cos(a) * r;
    P.y[i] = c.y + Math.sin(a) * r * 0.92;
  }
  // Remote openings have no place: they orbit the country on a ring, shown only when Remote is on.
  for (let j = 0; j < ring; j++) {
    const i = n + j, a = (j / ring) * Math.PI * 2 + hash(i) * 0.02;
    P.kind[i] = 0;
    P.flags[i] = 8;
    P.x[i] = RING.x + Math.cos(a) * RING.rx;
    P.y[i] = RING.y + Math.sin(a) * RING.ry;
    P.z[i] = RING.z + Math.sin(a * 3) * 2;
  }
  // The land texture: the same dot grid as /atlas/us.svg.
  const land = [];
  const L = data.land;
  if (L && L.bits && L.cols && L.rows) {
    let lb = '';
    try {
      lb = atob(L.bits);
    } catch {
      lb = '';
    }
    for (let cell = 0; cell < L.cols * L.rows; cell++)
      if ((lb.charCodeAt(cell >> 3) >> (cell & 7)) & 1) land.push(((cell % L.cols) + 0.5) * L.step - 500, 310 - (Math.floor(cell / L.cols) + 0.5) * L.step);
  }
  const landSet = new Set();
  if (L && L.step) for (let j = 0; j < land.length; j += 2) landSet.add(`${Math.floor((land[j] + 500) / L.step)},${Math.floor((310 - land[j + 1]) / L.step)}`);
  const topics = (data.topics || []).map(String);
  return { data, cities, cityAt, P, land: new Float32Array(land), landSet, step: L?.step || 6, topics, totals: data.totals || null };
}

// ---- Camera ---------------------------------------------------------------------------------------

function viewOf(c, W, H) {
  const asp = W / Math.max(1, H), f = 1 / Math.tan(c.fov / 2);
  const cp = Math.cos(c.pitch), sp = Math.sin(c.pitch), bx = Math.sin(c.yaw), by = -Math.cos(c.yaw);
  const eye = [c.tx + c.D * sp * bx, c.ty + c.D * sp * by, c.D * cp];
  const fw = [-sp * bx, -sp * by, -cp];
  const up = [-cp * bx, -cp * by, sp];
  const rt = [fw[1] * up[2] - fw[2] * up[1], fw[2] * up[0] - fw[0] * up[2], fw[0] * up[1] - fw[1] * up[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const near = c.D * 0.05, far = c.D * 4;
  const V = [rt[0], up[0], -fw[0], 0, rt[1], up[1], -fw[1], 0, rt[2], up[2], -fw[2], 0, -dot(rt, eye), -dot(up, eye), dot(fw, eye), 1];
  const Pm = [f / asp, 0, 0, 0, 0, f, 0, 0, -c.sx, -c.sy, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
  const m = new Float32Array(16);
  for (let col = 0; col < 4; col++)
    for (let row = 0; row < 4; row++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += Pm[k * 4 + row] * V[col * 4 + k];
      m[col * 4 + row] = s;
    }
  return { m, eye, fw, up, rt, f, asp, c, W, H };
}

/** World point to CSS pixels: [x, y, w] or null when behind the camera. */
function toScreen(v, x, y, z = 0) {
  const m = v.m;
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (w <= 1e-3) return null;
  const nx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w, ny = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
  return [(nx * 0.5 + 0.5) * v.W, (0.5 - ny * 0.5) * v.H, w];
}

/** CSS pixels to the map plane (world units), or null when the ray misses it. */
function toPlane(v, px, py) {
  const nx = (px / v.W) * 2 - 1 - v.c.sx, ny = 1 - (py / v.H) * 2 - v.c.sy;
  const a = (nx * v.asp) / v.f, b = ny / v.f;
  const d = [v.fw[0] + v.rt[0] * a + v.up[0] * b, v.fw[1] + v.rt[1] * a + v.up[1] * b, v.fw[2] + v.rt[2] * a + v.up[2] * b];
  if (d[2] >= -1e-4) return null;
  const t = -v.eye[2] / d[2];
  return [v.eye[0] + d[0] * t, v.eye[1] + d[1] * t];
}

// Where the country sits on screen (fractions of the host), and the lens for each mode.
const FRAMES = {
  wide: { pitch: 30, yaw: -3, fov: 30, box: [0.5, 0.985, 0.06, 0.56] },
  tall: { pitch: 44, yaw: 0, fov: 40, box: [-0.03, 1.03, 0.03, 0.37] },
  strip: { pitch: 14, yaw: 0, fov: 28, box: [0.01, 0.99, 0.02, 0.98] },
  column: { pitch: 40, yaw: 0, fov: 34, box: [0.05, 0.95, 0.12, 0.78] },
};

function fitCamera(spec, W, H, samples) {
  const c = { tx: 0, ty: 12, D: 1600, pitch: spec.pitch * RAD, yaw: spec.yaw * RAD, fov: spec.fov * RAD, sx: 0, sy: 0 };
  const [fx0, fx1, fy0, fy1] = spec.box;
  const dw = (fx1 - fx0) * 2, dh = (fy1 - fy0) * 2;
  const bounds = () => {
    const v = viewOf(c, W, H);
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    for (let j = 0; j < samples.length; j += 2) {
      const s = toScreen(v, samples[j], samples[j + 1]);
      if (!s) continue;
      const nx = (s[0] / W) * 2 - 1, ny = 1 - (s[1] / H) * 2;
      x0 = Math.min(x0, nx), x1 = Math.max(x1, nx), y0 = Math.min(y0, ny), y1 = Math.max(y1, ny);
    }
    return [x0, x1, y0, y1];
  };
  let lo = 150, hi = 20000;
  for (let it = 0; it < 26; it++) {
    c.D = Math.sqrt(lo * hi);
    const b = bounds();
    if (b[1] - b[0] <= dw && b[3] - b[2] <= dh) hi = c.D;
    else lo = c.D;
  }
  c.D = hi;
  const b = bounds();
  c.sx = (fx0 + fx1 - 1) - (b[0] + b[1]) / 2;
  c.sy = (1 - (fy0 + fy1)) - (b[2] + b[3]) / 2;
  return c;
}

// ---- WebGL ------------------------------------------------------------------------------------------

const VS_POINT = `
attribute vec3 p;attribute vec4 m;attribute vec2 b;attribute float w;
uniform mat4 vp;uniform float sc,t,tm,ig,mx,live;uniform vec3 lamp;uniform vec2 res;uniform vec3 c0,c1,c2;
varying vec3 vc;varying float va,vr,vw;
void main(){
vec4 q=vp*vec4(p,1.);gl_Position=q;vw=w;
float k=m.x,s=m.z,fl=m.w;
float br=mix(b.x,b.y,t);
float e=(1.-(p.x+500.)/1000.)*.8+s*.2;
br*=smoothstep(e,e+.05,ig)*(1.+1.3*exp(-pow((ig-e-.06)*20.,2.)));
float fresh=mod(fl,2.);float ring=step(2.,mod(fl,4.));
if(live>.5){
 if(abs(k-1.)<.5)br*=.84+.16*sin(tm*1.0472+s*6.2832);
 if(fresh>.5){float per=4.+4.*s;float ph=fract(tm/per+s*3.7);br*=1.+1.5*exp(-pow((ph-.5)*16.,2.));}
}
vec2 sp=(q.xy/q.w*.5+.5)*res;float d=distance(sp,lamp.xy)/lamp.z;
br*=1.+mx*1.5*exp(-d*d*2.6);
float z=m.y*sc/q.w*mix(1.,1.55,clamp((b.y-1.)*3.4,0.,1.)*t);
gl_PointSize=br<.003?0.:clamp(z,2.,128.);
va=br*min(1.,z*z/4.);vr=ring;
vc=k<.5?c0:(k<1.5?c1:c2);
}`;
const FS_POINT = `
precision mediump float;varying vec3 vc;varying float va,vr,vw;uniform float hal;
void main(){
vec2 q=gl_PointCoord*2.-1.;float d2=dot(q,q);if(d2>1.)discard;
float d=sqrt(d2);
float core=exp(-d2*mix(40.,24.,vw*vw))*mix(.36,1.15,vw);
float halo=(exp(-d2*9.)*.16+exp(-d*4.5)*.06)*hal*vw*vw+(exp(-d2*9.)*.05)*hal;
float ring=vr*exp(-pow((d-.62)/.07,2.))*.32;
vec3 c=(vc*(halo+ring)+mix(vc,vec3(1.),vc.b>vc.r?.12:.5)*core)*va;
gl_FragColor=vec4(c,max(c.r,max(c.g,c.b)));
}`;
const VS_GLOW = `
attribute vec3 p;attribute vec3 g;
uniform mat4 vp;uniform float sc,t;
varying float va;
void main(){vec4 q=vp*vec4(p,1.);gl_Position=q;float a=mix(g.x,g.y,t);
float z=g.z*sc/q.w;gl_PointSize=a<.003?0.:clamp(z,1.,512.);va=a;}`;
const FS_GLOW = `
precision mediump float;varying float va;uniform vec3 gc;
void main(){vec2 q=gl_PointCoord*2.-1.;float d2=dot(q,q);if(d2>1.)discard;
float v=(exp(-d2*5.)-.0067)*va;vec3 c=gc*v;gl_FragColor=vec4(c,max(c.r,max(c.g,c.b)));}`;
const VS_LAND = `
attribute vec2 p;uniform mat4 vp;uniform float sc,sz,mx;uniform vec3 lamp;uniform vec2 res;varying float vl;
void main(){vec4 q=vp*vec4(p,0.,1.);gl_Position=q;gl_PointSize=clamp(sz*sc/q.w,1.,6.);
float d=distance((q.xy/q.w*.5+.5)*res,lamp.xy)/lamp.z;vl=1.+mx*2.6*exp(-d*d*2.2);}`;
const FS_LAND = `
precision mediump float;uniform float la;varying float vl;
void main(){vec2 q=gl_PointCoord*2.-1.;float a=(1.-smoothstep(.35,1.,dot(q,q)))*la*vl;gl_FragColor=vec4(vec3(.953,.937,.906)*a,a);}`;

function glRenderer(canvas, A) {
  const opts = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power', preserveDrawingBuffer: false };
  const gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
  if (!gl) return null;
  const compile = (vs, fs) => {
    const pr = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) || 'shader');
      gl.attachShader(pr, sh);
    }
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr) || 'link');
    const u = {}, a = {};
    for (let i = 0; i < gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS); i++) {
      const n = gl.getActiveUniform(pr, i).name;
      u[n] = gl.getUniformLocation(pr, n);
    }
    for (let i = 0; i < gl.getProgramParameter(pr, gl.ACTIVE_ATTRIBUTES); i++) {
      const n = gl.getActiveAttrib(pr, i).name;
      a[n] = gl.getAttribLocation(pr, n);
    }
    return { pr, u, a };
  };
  let sp, sg, sl;
  try {
    sp = compile(VS_POINT, FS_POINT);
    sg = compile(VS_GLOW, FS_GLOW);
    sl = compile(VS_LAND, FS_LAND);
  } catch {
    return null;
  }
  const buf = (data, usage = gl.STATIC_DRAW) => {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    return b;
  };
  const { P, cities } = A;
  const pos = new Float32Array(P.N * 3), meta = new Float32Array(P.N * 4);
  for (let i = 0; i < P.N; i++) {
    pos.set([P.x[i], P.y[i], P.z[i]], i * 3);
    meta.set([P.kind[i], SIZE[P.kind[i]] * 9 * (P.flags[i] & 8 ? 0.8 : 1), hash(i * 7 + 3), P.flags[i]], i * 4);
  }
  const gpos = new Float32Array(cities.length * 3);
  cities.forEach((c, i) => gpos.set([c.x, c.y, 0], i * 3));
  const B = {
    pos: buf(pos), meta: buf(meta), crowd: buf(P.w), bright: buf(new Float32Array(P.N * 2), gl.DYNAMIC_DRAW),
    gpos: buf(gpos), glow: buf(new Float32Array(cities.length * 3), gl.DYNAMIC_DRAW),
    fpos: buf(new Float32Array(12), gl.DYNAMIC_DRAW), flare: buf(new Float32Array(12), gl.DYNAMIC_DRAW),
    land: buf(A.land),
  };
  const attrs = (prog, list) => {
    for (const [name, b, size] of list) {
      const loc = prog.a[name];
      if (loc === undefined || loc < 0) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    }
  };
  const done = (prog) => {
    for (const loc of Object.values(prog.a)) gl.disableVertexAttribArray(loc);
  };
  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE);
  gl.clearColor(0, 0, 0, 0);
  return {
    kind: 'webgl',
    gl,
    setBright(arr) {
      gl.bindBuffer(gl.ARRAY_BUFFER, B.bright);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW);
    },
    setGlow(arr) {
      gl.bindBuffer(gl.ARRAY_BUFFER, B.glow);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW);
    },
    draw(v, s) {
      const Wd = canvas.width, Hd = canvas.height;
      gl.viewport(0, 0, Wd, Hd);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const sc = (v.f * Hd) / 2;
      // Land
      gl.useProgram(sl.pr);
      gl.uniformMatrix4fv(sl.u.vp, false, v.m);
      gl.uniform1f(sl.u.sc, sc);
      gl.uniform1f(sl.u.sz, A.step * 0.36);
      gl.uniform1f(sl.u.la, s.land);
      gl.uniform1f(sl.u.mx, s.lamp[2]);
      gl.uniform3fv(sl.u.lamp, [s.lamp[0], Hd - s.lamp[1], s.lampR]);
      gl.uniform2fv(sl.u.res, [Wd, Hd]);
      attrs(sl, [['p', B.land, 2]]);
      gl.drawArrays(gl.POINTS, 0, A.land.length / 2);
      done(sl);
      // City glow, then flares
      gl.useProgram(sg.pr);
      gl.uniformMatrix4fv(sg.u.vp, false, v.m);
      gl.uniform1f(sg.u.sc, sc);
      gl.uniform1f(sg.u.t, s.t);
      gl.uniform3fv(sg.u.gc, s.glowColor);
      if (s.halo > 0) {
        attrs(sg, [['p', B.gpos, 3], ['g', B.glow, 3]]);
        gl.drawArrays(gl.POINTS, 0, cities.length);
      }
      if (s.flares.length) {
        const fp = new Float32Array(12), fg = new Float32Array(12);
        s.flares.slice(0, 4).forEach((f, i) => (fp.set([f.x, f.y, 0], i * 3), fg.set([f.a, f.a, f.r], i * 3)));
        gl.bindBuffer(gl.ARRAY_BUFFER, B.fpos);
        gl.bufferData(gl.ARRAY_BUFFER, fp, gl.DYNAMIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, B.flare);
        gl.bufferData(gl.ARRAY_BUFFER, fg, gl.DYNAMIC_DRAW);
        gl.uniform3fv(sg.u.gc, [1, 0.93, 0.82]);
        attrs(sg, [['p', B.fpos, 3], ['g', B.flare, 3]]);
        gl.drawArrays(gl.POINTS, 0, Math.min(4, s.flares.length));
      }
      done(sg);
      // Lights
      gl.useProgram(sp.pr);
      const u = sp.u;
      gl.uniformMatrix4fv(u.vp, false, v.m);
      gl.uniform1f(u.sc, sc);
      gl.uniform1f(u.t, s.t);
      gl.uniform1f(u.tm, s.time);
      gl.uniform1f(u.ig, s.ignite);
      gl.uniform1f(u.mx, s.lamp[2]);
      gl.uniform1f(u.live, s.live ? 1 : 0);
      gl.uniform1f(u.hal, s.halo);
      gl.uniform3fv(u.lamp, [s.lamp[0], Hd - s.lamp[1], s.lampR]);
      gl.uniform2fv(u.res, [Wd, Hd]);
      gl.uniform3fv(u.c0, COLOR[0]);
      gl.uniform3fv(u.c1, COLOR[1]);
      gl.uniform3fv(u.c2, COLOR[2]);
      attrs(sp, [['p', B.pos, 3], ['m', B.meta, 4], ['b', B.bright, 2], ['w', B.crowd, 1]]);
      gl.drawArrays(gl.POINTS, 0, P.N);
      done(sp);
    },
    lost: () => gl.isContextLost(),
    destroy() {
      for (const b of Object.values(B)) gl.deleteBuffer(b);
      for (const p of [sp, sg, sl]) gl.deleteProgram(p.pr);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

// ---- Canvas 2D fallback: one still frame plus a few twinkles ---------------------------------------

function sprite(rgb, size, glow) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  const col = (a, w = 0) => `rgba(${Math.round((rgb[0] + (1 - rgb[0]) * w) * 255)},${Math.round((rgb[1] + (1 - rgb[1]) * w) * 255)},${Math.round((rgb[2] + (1 - rgb[2]) * w) * 255)},${a})`;
  if (glow) g.addColorStop(0, col(0.5)), g.addColorStop(0.4, col(0.14)), g.addColorStop(1, col(0));
  else g.addColorStop(0, col(1, 0.6)), g.addColorStop(0.14, col(0.75, 0.3)), g.addColorStop(0.3, col(0.16)), g.addColorStop(1, col(0));
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
  return c;
}

function canvasRenderer(canvas, A) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const sprites = COLOR.map((c) => sprite(c, 48, false));
  const glowSprite = sprite([1, 0.72, 0.42], 64, true);
  const base = document.createElement('canvas');
  const { P, cities } = A;
  let key = '';
  let twinkle = [];
  return {
    kind: 'canvas',
    setBright() {
      key = '';
    },
    setGlow() {
      key = '';
    },
    draw(v, s, cur, glow) {
      const Wd = canvas.width, Hd = canvas.height, k = Wd / v.W;
      const sig = `${Wd}x${Hd}|${v.m.join(',')}|${s.ignite}|${s.version}`;
      if (sig !== key) {
        key = sig;
        base.width = Wd;
        base.height = Hd;
        const b = base.getContext('2d');
        b.clearRect(0, 0, Wd, Hd);
        b.fillStyle = `rgba(243,239,231,${s.land * 1.3})`;
        for (let j = 0; j < A.land.length; j += 2) {
          const p = toScreen(v, A.land[j], A.land[j + 1]);
          if (!p) continue;
          const r = clamp((A.step * 0.36 * v.f * Hd) / 2 / p[2], 1, 6);
          b.fillRect(p[0] * k - r / 2, p[1] * k - r / 2, r, r);
        }
        b.globalCompositeOperation = 'lighter';
        if (s.halo > 0)
          cities.forEach((c, i) => {
            const a = glow[i * 3 + 1];
            if (a < 0.004) return;
            const p = toScreen(v, c.x, c.y);
            if (!p) return;
            const r = (glow[i * 3 + 2] * v.f * Hd) / 2 / p[2];
            b.globalAlpha = clamp(a * 1.1, 0, 1);
            b.drawImage(glowSprite, p[0] * k - r / 2, p[1] * k - r / 2, r, r);
          });
        twinkle = [];
        for (let i = 0; i < P.N; i++) {
          const a = cur(i) * (0.4 + 0.6 * P.w[i]);
          if (a < 0.004) continue;
          const p = toScreen(v, P.x[i], P.y[i], P.z[i]);
          if (!p) continue;
          const r = clamp((SIZE[P.kind[i]] * 9 * v.f * Hd) / 2 / p[2], 2, 64);
          b.globalAlpha = clamp(a, 0, 1);
          b.drawImage(sprites[P.kind[i]], p[0] * k - r / 2, p[1] * k - r / 2, r, r);
          if (twinkle.length < 40 && hash(i * 13) < 0.06) twinkle.push([p[0] * k, p[1] * k, r, P.kind[i], hash(i * 5)]);
        }
        b.globalAlpha = 1;
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, Wd, Hd);
      ctx.drawImage(base, 0, 0);
      if (s.live) {
        ctx.globalCompositeOperation = 'lighter';
        for (const [x, y, r, kd, ph] of twinkle) {
          const a = Math.max(0, Math.sin((s.time / (3 + ph * 4) + ph) * Math.PI * 2)) ** 6;
          if (a < 0.02) continue;
          ctx.globalAlpha = a * 0.9;
          ctx.drawImage(sprites[kd], x - r, y - r, r * 2, r * 2);
        }
        ctx.globalAlpha = 1;
      }
    },
    lost: () => false,
    destroy() {
      base.width = base.height = 0;
    },
  };
}

// ---- Mount ------------------------------------------------------------------------------------------

/** Mount the atlas into host. Every method is safe before ready and after destroy. */
export function mountAtlas(host, opts = {}) {
  const mode = ['hero', 'strip', 'still'].includes(opts.mode) ? opts.mode : 'hero';
  const interactive = opts.interactive ?? mode !== 'still';
  const doc = typeof document !== 'undefined' ? document : null;
  let kinds = { internship: true, program: true, lab: false, ...(opts.kinds || {}) };
  let filter = { topic: null, remote: false };
  let results = null; // Map city index -> count
  let renderer = 'none';
  let A = null, R = null, canvas = null;
  let dead = false, paused = false, visible = true;
  let raf = 0, lastDraw = -1e9, lastTick = 0, tickAvg = 16, ticks = 0, low = false;
  let bFrom = null, bTo = null, bT0 = -1e9, bDur = 0, bBuf = null, version = 0;
  let gFrom = null, gTo = null, gBuf = null;
  let cam = null, home = null, flight = null, flownTo = null;
  let igniteT0 = null;
  const flares = [];
  const lamp = { x: -1e4, y: -1e4, on: 0, target: 0 };
  let hoverKey = '';
  const t0 = now();
  const listeners = [];
  const on = (el, type, fn, o) => {
    el.addEventListener(type, fn, o);
    listeners.push(() => el.removeEventListener(type, fn, o));
  };
  const emit = (type, detail) => {
    if (!dead && host && typeof host.dispatchEvent === 'function') host.dispatchEvent(new CustomEvent(type, { bubbles: true, detail }));
  };
  const rm = () => reducedMotion();
  const live = () => mode !== 'still' && !rm();

  let readyResolve;
  const ready = new Promise((r) => (readyResolve = r));
  const finish = (r) => {
    renderer = r;
    if (host) host.dataset.atlas = r;
    readyResolve({ renderer: r, totals: A?.totals || null });
    emit('atlas:ready', { renderer: r });
  };

  // What each light should be, for the current kinds, topic, remote and results.
  function computeTargets() {
    const P = A.P, out = new Float32Array(P.N);
    const ti = filter.topic == null ? -1 : A.topics.indexOf(filter.topic);
    const per = new Float32Array(A.cities.length);
    const warm = new Float32Array(A.cities.length); // the sodium haze comes from internships and programs, not labs
    let count = 0;
    for (let i = 0; i < P.N; i++) {
      const ring = P.flags[i] & 8;
      let b;
      if (ring) b = filter.remote && !results ? MATCH : 0;
      else if (!kinds[KINDS[P.kind[i]]]) b = 0;
      else if (results) b = results.has(P.city[i]) ? MATCH : DIM_RESULTS;
      else if (filter.remote) b = DIM;
      else if (filter.topic != null) b = P.topic[i] === ti ? MATCH : DIM;
      else b = 1;
      out[i] = b * KIND_GAIN[P.kind[i]];
      if (b >= 1 && !ring) count++, (per[P.city[i]] += 1), P.kind[i] < 2 && (warm[P.city[i]] += 1);
    }
    return { out, per, warm, count };
  }

  function glowTargets(per) {
    const g = new Float32Array(A.cities.length * 3);
    const sum = new Float32Array(A.cities.length);
    A.cities.forEach((c, i) => (sum[c.head ?? i] += results ? results.get(i) || 0 : per[i]));
    A.cities.forEach((c, i) => {
      const head = (c.head ?? i) === i;
      const lit = head ? sum[i] : 0;
      const n = results ? lit : c.metro;
      g[i * 3] = 0;
      g[i * 3 + 1] = lit > 0 ? clamp(0.04 + 0.036 * Math.log2(1 + lit), 0, 0.34) : 0;
      g[i * 3 + 2] = 18 + 12 * Math.log2(1 + n);
    });
    return g;
  }

  function apply(instant) {
    if (!A || !R) return { count: 0, top: [] };
    const tNow = now();
    const { out, per, warm, count } = computeTargets();
    const P = A.P;
    const k = progress(tNow);
    if (!bFrom) (bFrom = new Float32Array(P.N)), (bTo = new Float32Array(P.N)), (bBuf = new Float32Array(P.N * 2));
    const g = glowTargets(warm);
    if (!gFrom) (gFrom = new Float32Array(g.length)), (gTo = new Float32Array(g.length)), (gBuf = new Float32Array(g.length));
    for (let i = 0; i < P.N; i++) {
      bFrom[i] = instant ? out[i] : bFrom[i] + (bTo[i] - bFrom[i]) * k;
      bTo[i] = out[i];
      bBuf[i * 2] = bFrom[i];
      bBuf[i * 2 + 1] = bTo[i];
    }
    for (let i = 0; i < g.length; i += 3) {
      gFrom[i + 1] = instant ? g[i + 1] : gFrom[i + 1] + (gTo[i + 1] - gFrom[i + 1]) * k;
      gTo[i + 1] = g[i + 1];
      gBuf[i] = gFrom[i + 1];
      gBuf[i + 1] = gTo[i + 1];
      gBuf[i + 2] = g[i + 2];
    }
    bT0 = tNow;
    bDur = instant || rm() || R.kind !== 'webgl' ? 0 : 650;
    version++;
    R.setBright(bBuf);
    R.setGlow(gBuf);
    kick();
    const top = [...per.keys()]
      .filter((i) => per[i] > 0)
      .sort((a, b) => per[b] - per[a])
      .slice(0, 5)
      .map((i) => ({ city: A.cities[i].name, state: A.cities[i].st, count: per[i] }));
    return { count: filter.remote && !results ? Number(A.totals?.remote) || 0 : count, top };
  }
  const progress = (t) => (bDur ? easeOut(clamp((t - bT0) / bDur, 0, 1)) : 1);
  const cur = (i) => bFrom[i] + (bTo[i] - bFrom[i]) * progress(now());

  // ---- Camera
  function frameSpec() {
    const W = canvas?.clientWidth || host.clientWidth || 1, H = canvas?.clientHeight || host.clientHeight || 1;
    const spec = { ...(mode === 'strip' ? (W / H < 0.9 ? FRAMES.column : FRAMES.strip) : W / H >= 1.05 ? FRAMES.wide : FRAMES.tall), ...(opts.lens && typeof opts.lens === 'object' ? opts.lens : {}) };
    if (opts.frame && typeof opts.frame === 'object') spec.box = [opts.frame.x0 ?? spec.box[0], opts.frame.x1 ?? spec.box[1], opts.frame.y0 ?? spec.box[2], opts.frame.y1 ?? spec.box[3]];
    return { spec, W, H };
  }
  let samples = null;
  function rehome() {
    if (!A) return;
    if (!samples) {
      // The lower 48's outline points decide the framing (the insets may fall outside it).
      const s = [];
      for (let j = 0; j < A.land.length; j += 10) {
        const x = A.land[j] + 500, y = 310 - A.land[j + 1];
        if ((x < 400 && y > 440) || (x > 860 && y > 540)) continue;
        s.push(A.land[j], A.land[j + 1]);
      }
      samples = s.length ? s : [-450, 280, 450, 280, -450, -250, 450, -250];
    }
    const { spec, W, H } = frameSpec();
    // Phones: fit the northern tier; the south runs on under the words, as the country recedes.
    let fit = samples;
    if (spec.north) {
      fit = [];
      for (let j = 0; j < samples.length; j += 2) if (samples[j + 1] > -40) fit.push(samples[j], samples[j + 1]);
    }
    home = fitCamera(spec, W, H, fit);
    if (flownTo) cam = { ...target(flownTo.place, flownTo.zoom) };
    else cam = { ...home };
    flight = null;
  }
  function placeOf(place) {
    if (!A || !place) return null;
    if (Number.isFinite(place.lon) && Number.isFinite(place.lat)) {
      const p = project(place.lon, place.lat);
      return p ? { x: p[0] - 500, y: 310 - p[1], city: true } : null;
    }
    const st = stateOf(place.state);
    const name = String(place.city || '').trim().toLowerCase();
    if (name && st && A.cityAt.has(`${name}|${st}`)) {
      const c = A.cities[A.cityAt.get(`${name}|${st}`)];
      return { x: c.x, y: c.y, city: true, ci: c.i };
    }
    if (name && !st) {
      const c = A.cities.filter((x) => x.name.toLowerCase() === name).sort((a, b) => b.n - a.n)[0];
      if (c) return { x: c.x, y: c.y, city: true, ci: c.i };
    }
    if (st) {
      let sx = 0, sy = 0, w = 0;
      for (const c of A.cities) if (c.st === st && c.ok) (sx += c.x * c.n), (sy += c.y * c.n), (w += c.n);
      if (w) return { x: sx / w, y: sy / w, city: false };
    }
    return null;
  }
  function target(place, zoom) {
    const p = placeOf(place);
    if (!p || !home) return { ...home };
    const z = clamp(Number(zoom) || (p.city ? 2.6 : 1.7), 1, 8);
    return { ...home, tx: p.x, ty: p.y, D: home.D / z };
  }
  function camAt(t) {
    let c = cam;
    if (flight) {
      const k = easeIo(clamp((t - flight.t0) / flight.dur, 0, 1));
      const a = flight.from, b = flight.to;
      c = { ...b };
      for (const key of ['tx', 'ty', 'yaw', 'pitch', 'sx', 'sy']) c[key] = a[key] + (b[key] - a[key]) * k;
      c.D = Math.exp(Math.log(a.D) + (Math.log(b.D) - Math.log(a.D)) * k);
      if (k >= 1) (cam = { ...b }), (flight = null);
    }
    if (live() && mode === 'hero' && R?.kind === 'webgl') {
      const ph = ((t - t0) / 40000) * Math.PI * 2;
      c = { ...c, yaw: c.yaw + Math.sin(ph) * 1.1 * RAD, tx: c.tx + Math.sin(ph * 0.5) * 5, D: c.D * (1 + Math.sin(ph) * 0.006) };
    }
    return c;
  }

  // ---- Drawing
  function sizeCanvas() {
    if (!canvas) return false;
    const W = canvas.clientWidth, H = canvas.clientHeight;
    if (!W || !H) return false;
    const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 8;
    const dpr = Math.min(typeof devicePixelRatio === 'number' ? devicePixelRatio : 1, cores <= 4 ? 1.5 : 2);
    const w = Math.round(W * dpr), h = Math.round(H * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      return true;
    }
    return false;
  }
  function animating(t) {
    return (bDur && t - bT0 < bDur) || flight || (igniteT0 != null && t - igniteT0 < 1700) || flares.length || Math.abs(lamp.on - lamp.target) > 0.01;
  }
  function draw(t) {
    if (!R || !cam || !canvas.width) return;
    const c = camAt(t);
    const v = viewOf(c, canvas.clientWidth, canvas.clientHeight);
    lastView = v;
    lamp.on += (lamp.target - lamp.on) * (rm() ? 1 : 0.18);
    for (let i = flares.length - 1; i >= 0; i--) {
      const f = flares[i], k = (t - f.t0) / 900;
      if (k >= 1) flares.splice(i, 1);
      else f.a = Math.sin(Math.PI * Math.min(1, k * 2.2)) * 0.55 * (1 - k) + 0.02;
    }
    const k = progress(t);
    const dpr = canvas.width / Math.max(1, canvas.clientWidth);
    R.draw(
      v,
      {
        t: k,
        time: live() ? (t - t0) / 1000 : 0,
        ignite: igniteT0 == null ? 2 : clamp((t - igniteT0) / 1600, 0, 1) * 1.08,
        live: live(),
        halo: low ? 0 : 1,
        land: mode === 'strip' ? 0.11 : 0.095,
        lamp: [lamp.x * dpr, lamp.y * dpr, lamp.on],
        lampR: 140 * dpr,
        glowColor: [1, 0.76, 0.5],
        flares,
        version,
      },
      cur,
      R.kind === 'canvas' && gBuf ? glowNow(k) : null,
    );
    if (host && !host.classList.contains('is-lit')) host.classList.add('is-lit');
    placeTag(v);
  }
  let lastView = null;
  let tag = null;
  function placeTag(v) {
    const want = filter.remote && !results && A.P.ring > 0;
    if (!want) return tag && (tag.hidden = true);
    if (!tag) {
      tag = doc.createElement('span');
      tag.className = 'atlas-tag';
      host.appendChild(tag);
    }
    const s = toScreen(v, RING.x, RING.y + RING.ry, RING.z);
    tag.hidden = !s;
    if (!s) return;
    tag.textContent = `Remote · ${(Number(A.totals?.remote) || 0).toLocaleString('en-US')}`;
    tag.style.setProperty('--tx', `${Math.round(s[0])}px`);
    tag.style.setProperty('--ty', `${Math.round(s[1])}px`);
  }
  const glowNow = (k) => {
    const g = new Float32Array(gBuf.length);
    for (let i = 0; i < g.length; i += 3) (g[i + 1] = gBuf[i] + (gBuf[i + 1] - gBuf[i]) * k), (g[i + 2] = gBuf[i + 2]);
    return g;
  };
  function wanted() {
    return !dead && !paused && visible && !(doc && doc.hidden) && R;
  }
  function kick() {
    if (!raf && wanted() && typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(loop);
  }
  function loop(t) {
    raf = 0;
    if (!wanted()) return;
    if (R.lost()) return;
    // Frame governor: when the device can't keep up, halos go and the idle rate drops to 20 fps.
    if (lastTick) {
      const dt = t - lastTick;
      if (dt < 250) (tickAvg = tickAvg * 0.9 + dt * 0.1), ticks++;
      if (!low && ticks > 40 && tickAvg > 24 && R.kind === 'webgl') low = true;
    }
    lastTick = t;
    const busy = animating(t);
    const idleGap = R.kind === 'canvas' ? 80 : low ? 50 : 33;
    if (busy || t - lastDraw >= idleGap - 4) {
      draw(t);
      lastDraw = t;
    }
    if (busy || live()) raf = requestAnimationFrame(loop);
    else lastTick = 0;
  }

  // ---- Pointer: tap a lit city, tap the dark, hover with the flashlight
  function litCities() {
    const lit = new Uint8Array(A.cities.length);
    const P = A.P;
    for (let i = 0; i < P.n; i++) if (bTo && bTo[i] >= 0.5 && P.city[i] >= 0) lit[P.city[i]] = 1;
    if (results) for (const ci of results.keys()) lit[ci] = 1;
    return lit;
  }
  function nearest(px, py, radius) {
    if (!lastView) return null;
    const lit = litCities();
    // Within the touch radius, a big city beats a small town next to it (New York over Princeton).
    let best = null, bs = Infinity;
    for (const c of A.cities) {
      if (!lit[c.i] || !c.ok) continue;
      const s = toScreen(lastView, c.x, c.y);
      if (!s) continue;
      const d = Math.hypot(s[0] - px, s[1] - py);
      if (d > radius) continue;
      const score = d / (1 + 0.4 * Math.log2(1 + c.n));
      if (score < bs) (bs = score), (best = c);
    }
    return best;
  }
  const counts = (c) => ({ internship: c.k[0], program: c.k[1], lab: c.k[2] });
  const litCount = (c) => {
    let n = 0;
    const P = A.P;
    for (let i = 0; i < P.n; i++) if (P.city[i] === c.i && bTo[i] >= 0.5) n++;
    return n;
  };
  function tap(px, py) {
    if (!A || !lastView) return;
    const c = nearest(px, py, TOUCH);
    if (c) return emit('atlas:city', { city: c.name, state: c.st, lon: c.lon, lat: c.lat, counts: counts(c) });
    const w = toPlane(lastView, px, py);
    if (!w) return;
    const mx = w[0] + 500, my = 310 - w[1];
    const cx = Math.floor(mx / A.step), cy = Math.floor(my / A.step);
    let land = false;
    for (let dy = -1; dy <= 1 && !land; dy++) for (let dx = -1; dx <= 1 && !land; dx++) land = A.landSet.has(`${cx + dx},${cy + dy}`);
    const ll = land ? unproject(mx, my) : null;
    if (!ll) return;
    const lit = litCities();
    let best = null, bm = Infinity;
    for (const x of A.cities) {
      if (!lit[x.i] || !x.ok) continue;
      const m = miles(ll, [x.lon, x.lat]);
      if (m < bm) (bm = m), (best = x);
    }
    if (best && bm <= DARK_MILES) return emit('atlas:city', { city: best.name, state: best.st, lon: best.lon, lat: best.lat, counts: counts(best) });
    emit('atlas:dark', { lon: Math.round(ll[0] * 100) / 100, lat: Math.round(ll[1] * 100) / 100, nearest: best ? { city: best.name, state: best.st, miles: Math.round(bm) } : null });
  }
  function hover(px, py) {
    const c = px == null ? null : nearest(px, py, TOUCH);
    const key = c ? `${c.i}|${version}` : '';
    if (key === hoverKey) return;
    hoverKey = key;
    emit('atlas:hover', c ? { city: c.name, state: c.st, count: litCount(c) } : null);
  }
  function wire() {
    if (!interactive || !canvas) return;
    let down = null, hold = 0;
    const local = (e) => {
      const r = canvas.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const lampTo = (p, strength) => {
      lamp.x = p[0];
      lamp.y = p[1];
      lamp.target = strength;
      kick();
    };
    on(canvas, 'pointerdown', (e) => {
      const p = local(e);
      down = { p, t: now(), id: e.pointerId, held: false, type: e.pointerType };
      if (e.pointerType !== 'mouse') {
        clearTimeout(hold);
        hold = setTimeout(() => {
          if (!down) return;
          down.held = true;
          lampTo(down.p, 1);
          hover(...down.p);
        }, 380);
      }
    });
    on(canvas, 'pointermove', (e) => {
      const p = local(e);
      if (e.pointerType === 'mouse') {
        lampTo(p, 1);
        hover(...p);
      } else if (down && down.id === e.pointerId) {
        if (down.held) lampTo(p, 1), hover(...p);
        else if (Math.hypot(p[0] - down.p[0], p[1] - down.p[1]) > 10) clearTimeout(hold), (down = null);
      }
    });
    const end = (e, cancel) => {
      clearTimeout(hold);
      const d = down;
      down = null;
      if (!d || d.id !== e.pointerId) return;
      if (d.held) {
        lamp.target = 0;
        hover(null);
        kick();
        return;
      }
      if (cancel) return;
      const p = local(e);
      if (now() - d.t < 600 && Math.hypot(p[0] - d.p[0], p[1] - d.p[1]) < 10) tap(...p);
    };
    on(canvas, 'pointerup', (e) => end(e, false));
    on(canvas, 'pointercancel', (e) => end(e, true));
    on(canvas, 'pointerleave', (e) => {
      if (e.pointerType === 'mouse') (lamp.target = 0), hover(null), kick();
    });
    on(canvas, 'contextmenu', (e) => e.pointerType !== 'mouse' && e.preventDefault());
  }

  // ---- Start
  function start(data) {
    if (dead) return;
    if (!data) return finish('none');
    try {
      A = decode(data);
    } catch {
      return finish('none');
    }
    if (!host || !doc) return finish('none');
    canvas = doc.createElement('canvas');
    canvas.className = 'atlas-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    host.appendChild(canvas);
    host.classList.add('atlas', `atlas--${mode}`);
    const force = host.dataset.atlasRenderer; // 'canvas' forces the fallback (testing, weak devices)
    R = force === 'canvas' || force === 'none' ? null : glRenderer(canvas, A);
    if (!R && force !== 'none') R = canvasRenderer(canvas, A);
    if (!R) {
      canvas.remove();
      canvas = null;
      return finish('none');
    }
    sizeCanvas();
    rehome();
    apply(true);
    igniteT0 = opts.ignite && live() && R.kind === 'webgl' ? now() + 120 : null;
    wire();
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => {
        if (sizeCanvas() || !home) rehome();
        lastDraw = -1e9;
        kick();
        if (!live() && !animating(now())) draw(now());
      });
      ro.observe(canvas);
      listeners.push(() => ro.disconnect());
    } else on(window, 'resize', () => (sizeCanvas(), rehome(), kick()));
    if (typeof IntersectionObserver === 'function') {
      const io = new IntersectionObserver((en) => {
        visible = en.some((x) => x.isIntersecting);
        if (visible) kick();
      });
      io.observe(host);
      listeners.push(() => io.disconnect());
    }
    if (doc) on(doc, 'visibilitychange', () => !doc.hidden && kick());
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => {
      try {
        R = glRenderer(canvas, A) || canvasRenderer(canvas, A);
        apply(true);
        kick();
      } catch {
        /* stays dark; the CSS glow is still there */
      }
    });
    draw(now());
    lastDraw = now();
    kick();
    finish(R.kind);
  }
  Promise.resolve(opts.data !== undefined ? opts.data : loadAtlasData())
    .then((d) => d || (opts.data !== undefined ? loadAtlasData() : null))
    .then(start, () => finish('none'));

  const redraw = () => {
    if (!R) return;
    if (live() || animating(now())) kick();
    else draw(now());
  };

  const controller = {
    get renderer() {
      return renderer;
    },
    ready,
    setFilter({ topic = null, kinds: k, remote = false } = {}) {
      if (dead) return { count: 0, top: [] };
      let t = topic == null || topic === '' ? null : String(topic).toLowerCase().replace(/[^a-z]/g, '');
      if (t === 'remote') (t = null), (remote = true);
      if (t && TOPIC_ALIAS[t]) t = TOPIC_ALIAS[t];
      filter = { topic: t, remote: !!remote };
      if (k && typeof k === 'object') kinds = { ...kinds, ...k };
      results = null;
      const r = apply(false);
      redraw();
      return r;
    },
    /** Change which kinds are lit and keep the topic (the legend's lab switch). */
    setKinds(k) {
      if (dead || !k) return { count: 0, top: [] };
      kinds = { ...kinds, ...k };
      const r = apply(false);
      redraw();
      return r;
    },
    get kinds() {
      return { ...kinds };
    },
    showResults(items) {
      const list = Array.isArray(items) ? items : [];
      if (dead || !A) return { placed: 0, unplaced: list.length };
      const map = new Map();
      let placed = 0;
      for (const it of list) {
        const pl = placeFromItem(it);
        const ci = pl ? A.cityAt.get(`${pl.city.toLowerCase()}|${pl.state}`) : undefined;
        if (ci === undefined) continue;
        placed++;
        map.set(ci, (map.get(ci) || 0) + 1);
      }
      results = map.size ? map : null;
      apply(false);
      redraw();
      return { placed, unplaced: list.length - placed };
    },
    clearResults() {
      if (dead || !results) return;
      results = null;
      apply(false);
      redraw();
    },
    flyTo(place, { zoom } = {}) {
      if (dead || !home || !cam) return;
      flownTo = place ? { place, zoom } : null;
      const to = place ? target(place, zoom) : { ...home };
      if (rm()) {
        cam = to;
        flight = null;
      } else flight = { from: camAt(now()), to, t0: now(), dur: 1400 };
      redraw();
    },
    /** Where a place is on screen now, in CSS pixels inside the host: { x, y } or null. */
    screenOf(place) {
      const pl = !dead && lastView ? placeOf(place) : null;
      const s = pl && toScreen(lastView, pl.x, pl.y);
      return s ? { x: Math.round(s[0]), y: Math.round(s[1]) } : null;
    },
    pulse(place) {
      if (dead || !A) return;
      const p = placeOf(place);
      if (!p || rm()) return;
      flares.push({ x: p.x, y: p.y, t0: now(), a: 0, r: 46 });
      if (flares.length > 4) flares.shift();
      kick();
    },
    pause() {
      paused = true;
    },
    resume() {
      if (dead) return;
      paused = false;
      kick();
    },
    destroy() {
      if (dead) return;
      dead = true;
      if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
      raf = 0;
      for (const off of listeners.splice(0)) off();
      R?.destroy();
      R = null;
      canvas?.remove();
      canvas = null;
      tag?.remove();
      host?.classList.remove('is-lit');
    },
  };
  return controller;
}

/** Where a search result is: { city, state }, else its location text, else the place in its snippet. */
function placeFromItem(it) {
  if (!it || typeof it !== 'object') return null;
  if (it.city && it.state && stateOf(it.state)) return { city: String(it.city).trim(), state: stateOf(it.state) };
  const loc = String(it.location || '').split(/;|, or /)[0];
  let m = loc.match(/^\s*([^,]+),\s*([A-Za-z .]+)\s*$/);
  if (m && stateOf(m[2])) return { city: m[1].trim(), state: stateOf(m[2]) };
  m = String(it.snippet || '').match(/,\s*([A-Z][A-Za-z .'-]+),\s*([A-Z]{2})\./);
  if (m && stateOf(m[2])) return { city: m[1].trim(), state: m[2] };
  return null;
}

/**
 * The legend: what each colour means, with a switch for new labs. Landing places it.
 * Returns an element; the lab switch calls controller.setKinds().
 */
export function atlasLegend(controller, { labs = false } = {}) {
  const el = document.createElement('div');
  el.className = 'atlas-legend';
  const key = (kind, label) => {
    const s = document.createElement('span');
    s.className = `atlas-key atlas-key--${kind}`;
    s.textContent = label;
    return s;
  };
  el.append(key('internship', 'Internship'), key('program', 'Summer program'));
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'atlas-key atlas-key--lab atlas-switch';
  b.setAttribute('aria-pressed', String(!!labs));
  b.textContent = 'New labs';
  const hint = document.createElement('span');
  hint.className = 'atlas-switch-hint';
  hint.textContent = ' · no posting, you write to them';
  b.append(hint);
  b.addEventListener('click', () => {
    const next = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', String(next));
    controller?.setKinds?.({ lab: next });
  });
  const fine = document.createElement('p');
  fine.className = 'atlas-fine';
  fine.textContent = 'Lights are placed at the city, not the street address.';
  el.append(b, fine);
  return el;
}
