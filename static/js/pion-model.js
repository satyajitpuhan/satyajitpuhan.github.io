// A schematic of the valence content of pi+. Positions, sizes and light are
// illustrative. The curves do not trace quark orbits or measured field lines.
export const quarks = [[-.414, -.214, .06], [.414, .214, -.06]];
// The frame leaves room around the cloud so no strand reaches the canvas edge.
export const halfWidth = 1.70;
export const halfHeight = 1.45;

// Interleaved position, emitted RGB, diameter. The same deterministic cloud
// supplies the WebGL scene and the poster shown without hardware acceleration.
export function makePion() {
  let seed = 87352;
  const random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
  const { sin, cos, sqrt, PI } = Math;
  const tau = 2 * PI;
  const noise = () => random() + random() + random() - 1.5;
  const pts = [];
  const ice = [.13, .64, 1], ocean = [.065, .47, .9], mint = [.09, .88, .95];
  const fire = [1, .329, .061], amber = [1, .60, .22];
  function point(x,y,z,color,power,width) {
    pts.push(x,y,z,color[0]*power,color[1]*power,color[2]*power,width);
  }
  // A dim, translucent surface, with irregular sheets of light at the limb.
  for (let i = 0; i < 29500; i++) {
    const u = random()*2-1, a = random()*tau;
    const r = .945 + noise()*.051 + .027*sin(4*a + 4*u)*sin(7*u);
    const d = sqrt(1-u*u)*r, x = d*cos(a), y = d*sin(a);
    point(x,y,r*u, y-x > .55 ? mint : ocean, .09+.37*random()**4, 1.8+2*random());
  }
  // Filament bundles wrap the cloud on oblique planes. Jitter varies along
  // each curve to keep a few sharp ridges inside each diffuse ribbon.
  for (let j = 0; j < 12; j++) {
    const tilt = [1.18,.42,-.67,1.03,1.29,-1.04,.66,.37,-.8,.11,1.09,-1.27][j];
    const rot = [.38,-.35,.56,-.37,.9,.35,.24,-.67,-.9,.18,.13,.7][j];
    const rad = [.99,.89,.94,.85,.84,1.25,.78,.93,1.03,.95,1.07,.94][j];
    const tint = [ice,ice,mint,ocean,amber,ice,mint,ocean,ice,ice,fire,mint][j];
    for (let k = 0; k < 13; k++) {
      const strand = noise(), scatter = k < 3 ? 0 : random()*.025;
      for (let i = 0; i < 720; i++) {
        const a = tau*(i+random())/720, wave = sin(a*3 + j);
        let r = rad + .042*wave + .02*cos(a*5-j) + strand*(.041+.046*wave) + scatter*noise();
        const x = r*cos(a), y = r*sin(a), z = .07*sin(2*a+j)+strand*.065;
        const h = y*cos(tilt)-z*sin(tilt);
        const power = (.1+.31*(.5+.5*cos(3*a+j))**2)*(k < 2 ? 2.5 : .6);
        point(x*cos(rot)-h*sin(rot), x*sin(rot)+h*cos(rot), y*sin(tilt)+z*cos(tilt), tint, power, 2.2+random());
      }
    }
  }
  // Twisted, changing cross-section between the quark and antiquark.
  for (let j = 0; j < 20; j++) {
    const phase = j*2.4, extent = .046 + random()**2*.42;
    for (let k = 0; k < 8; k++) {
      const off = noise()*.32, scatter = .002 + random()**3*.032;
      for (let i = 0; i < 270; i++) {
        const t = (i+random())/270, a = phase+off+t*(j%2 ? 5 : -4) + .33*sin(11*t+phase);
        const r = (extent*(1+off*.24) + .025*sin(15*t+j) + noise()*scatter)*sin(PI*t);
        const d = r*cos(a), p = 2*t-1;
        const col = j%4 === 0 ? amber : j%4 === 1 ? ice : t < .5+.17*sin(j) ? fire : mint;
        point(.414*p - d*.46, .214*p+d*.89, -.06*p+r*sin(a), col, .145+random()*.19, 1.9+random()*1.7);
      }
    }
  }
  // Cores with bright edges, a hot center and fine-grained coronae.
  quarks.forEach(([x,y,z], index) => {
    const hot = index ? mint : amber, cool = index ? ocean : fire;
    for (let i = 0; i < 15700; i++) {
      const u = random()*2-1, a = random()*tau;
      const r = i < 7600 ? .156 + noise()*.009 : .29*random()**1.6;
      const d = sqrt(1-u*u)*r;
      point(x+d*cos(a), y+d*sin(a), z+r*u, i%4 ? cool : hot, .2+.6*random()**3, 1.4+random()*2.3);
    }
    for (const [size,power] of [[725,.25],[392,.34],[185,.52],[78,.6]]) {
      point(x,y,z,cool,power,size);
    }
  });
  for (let i = 0; i < 3800; i++) {
    const a = random()*tau, r = .34+random()**.8*1.05;
    const x = r*cos(a), y = r*sin(a), z = noise()*1.7;
    const col = random() < .24 ? amber : ice;
    const lum = random()**6;
    point(x,y,z,col,.08+.85*lum,1.2+3*lum);
    if (lum > .68) point(x,y,z,col,.12,11+14*random());
  }
  return new Float32Array(pts);
}
