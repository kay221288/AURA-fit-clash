import { MOOD_FACES } from './closet2d.js';
import { closetLook } from './closetLooks.js';
// C.L.O.S.E.T. in 3D: <closet-3d mood="idle|ready|scanning|mismatch|verified|retake">.
// No dependencies. He is drawn by one shared WebGL context (a signed-distance-field shader) and
// copied into each element's own canvas, so repaints never pile up contexts or recompile.
// The element's child (a <closet-2d>, lib/closet2d.js) shows when WebGL is not available.

const VERT = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';

const FRAG = `precision highp float;
uniform vec2 uRes; uniform mat3 uRot; uniform float uTime, uMode, uLid, uTilt, uVee, uBeam, uSwing, uProp;
uniform vec2 uLook; uniform vec3 uBrow[5]; uniform vec3 uL[13]; uniform vec3 uR[13]; uniform vec3 uHang, uPropPos;
const vec3 HEAD=vec3(0.,.5,0.), EYE=vec3(.065,.45,.40), PIVOT=vec3(0.,.15,0.), BODY=vec3(0.,-.445,0.);
float sph(vec3 p,float r){return length(p)-r;}
float cap(vec3 p,vec3 a,vec3 b,float r){vec3 pa=p-a,ba=b-a;float h=clamp(dot(pa,ba)/max(dot(ba,ba),1e-5),0.,1.);return length(pa-ba*h)-r;}
float ell(vec3 p,vec3 r){float k0=length(p/r),k1=length(p/(r*r));return k0*(k0-1.)/k1;}
float torZ(vec3 p,float R,float r){return length(vec2(length(p.xy)-R,p.z))-r;}
float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
vec2 U(vec2 a,float d,float m){return d<a.x?vec2(d,m):a;}
float cone(vec3 p,vec3 a,vec3 b,float r,float q){vec3 pa=p-a,ba=b-a;float h=clamp(dot(pa,ba)/max(dot(ba,ba),1e-5),0.,1.);return length(pa-ba*h)-mix(r,q,h);}
// h: shoulder, elbow, wrist, thumb joint and tip, then joint and tip of each of the four fingers
float arm(vec3 p,vec3 h[13]){
  float d=min(cone(p,h[0],h[1],.072,.064),cone(p,h[1],h[2],.08,.047));
  d=min(d,min(sph(p-h[1],.078),sph(p-h[0],.085)));
  float far=length(p-h[2])-.64; if(far>.08) return min(d,far);
  float palm=cone(p,h[2],mix(h[2],h[3],.7),.056,.052);
  d=min(d,min(cone(p,mix(h[2],h[3],.7),h[3],.049,.039),cone(p,h[3],h[4],.038,.028)));
  for(int i=5;i<12;i+=2){
    vec3 k=mix(h[2],h[i],.6);
    palm=smin(palm,cone(p,h[2],k,.054,.043),.028);
    d=min(d,min(cone(p,k,h[i],.035,.031),cone(p,h[i],h[i+1],.030,.025)));
  }
  return min(d,palm);
}
// the thin dark joins between his gold segments
float join(vec3 p,vec3 a,vec3 b,float t){vec3 q=p-mix(a,b,t);return smoothstep(.009,.003,abs(dot(q,normalize(b-a+1e-4))))*step(length(q),.095);}
float joins(vec3 p,vec3 h[13]){
  float s=max(join(p,h[0],h[1],.55),max(join(p,h[1],h[2],.45),join(p,h[1],h[2],.93)));
  s=max(s,max(join(p,h[2],h[3],.97),join(p,h[3],h[4],.2)));
  for(int i=5;i<12;i+=2){ s=max(s,max(join(p,mix(h[2],h[i],.6),h[i],.08),join(p,h[i],h[i+1],.04))); }
  return s;
}
float box(vec3 p,vec3 b){vec3 q=abs(p)-b;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.);}
vec2 prop3d(vec3 p){
  if(uProp<.5) return vec2(1e5,0.);
  vec3 q=p-uPropPos;
  if(uProp<1.5){
    // 3D Pantone Swatch Fan in his left hand
    vec2 r=vec2(1e5,0.);
    for(int i=0;i<4;i++){
      float ang=(float(i)-1.5)*(.24+.06*sin(uTime*3.2));
      float c=cos(ang),s=sin(ang);
      vec3 cp=q-vec3(0.,0.,float(i)*.012);
      cp.xy=mat2(c,-s,s,c)*cp.xy;
      float d=box(cp-vec3(0.,.075,0.),vec3(.036,.075,.006))-.004;
      float m=i==0?6.:i==1?4.:i==2?2.:5.;
      r=U(r,d,m);
    }
    return U(r,sph(q,.016),2.);
  }
  if(uProp<2.5){
    // 3D Brass Loupe held up to inspect
    float rim=torZ(q,.095,.016);
    float handle=cap(q,vec3(.06,-.075,0.),vec3(.14,-.18,0.),.015);
    float lens=max(length(q.xy)-.082,abs(q.z)-.006);
    vec2 r=U(vec2(1e5,0.),min(rim,handle),2.);
    return U(r,lens,5.);
  }
  if(uProp<3.5){
    // 3D Tailor's Measuring Tape spool + ribbon
    float spool=torZ(q.xzy,.045,.016);
    float rib=box(q-vec3(.11,-.02-.018*sin(q.x*18.+uTime*2.),.01),vec3(.11,.014,.005))-.002;
    vec2 r=U(vec2(1e5,0.),spool,2.);
    return U(r,rib,5.);
  }
  // 3D Fashion-Show Garment Rack: brass rail + 4 hanging outfits that flip as his hand passes
  vec3 rp=p-vec3(-.66,-.20,.46);
  float rail=cap(rp,vec3(-.26,.24,0.),vec3(.24,.24,0.),.015);
  rail=min(rail,cap(rp,vec3(-.24,.24,0.),vec3(-.24,-.22,0.),.014));
  rail=min(rail,cap(rp,vec3(.22,.24,0.),vec3(.22,-.22,0.),.014));
  vec2 r=U(vec2(1e5,0.),rail,2.);
  float sweep=fract(uTime*.75)*4.;
  for(int i=0;i<4;i++){
    float fi=float(i);
    float gx=-.17+fi*.115;
    float push=exp(-pow(sweep-fi,2.)*3.5)*.45;
    vec3 gp=rp-vec3(gx,.23,0.);
    float c=cos(push),s=sin(push);
    gp.yz=mat2(c,-s,s,c)*gp.yz;
    gp.xz=mat2(c,-s,s,c)*gp.xz;
    r=U(r,torZ(gp-vec3(0.,-.015,0.),.02,.007),2.);
    float gar=cone(gp,vec3(0.,-.04,0.),vec3(0.,-.30,0.),.036,.072)-.006;
    float m=i==0?4.:i==1?5.:i==2?6.:4.;
    r=U(r,gar,m);
  }
  return r;
}
float hanger(vec3 p){
  vec3 q=p-uHang; float c=cos(uSwing),s=sin(uSwing); q.xy=mat2(c,-s,s,c)*q.xy;
  float d=torZ(q-vec3(0.,-.035,0.),.038,.013);
  d=min(d,cap(q,vec3(0.,-.07,0.),vec3(0.,-.12,0.),.016));
  vec3 m=vec3(abs(q.x),q.yz);
  d=min(d,smin(cap(m,vec3(0.,-.13,0.),vec3(.12,-.175,0.),.032),cap(m,vec3(.12,-.175,0.),vec3(.265,-.30,0.),.04),.05));
  return min(d,cap(m,vec3(0.,-.31,0.),vec3(.265,-.31,0.),.026));
}
// the lower edge of his collar: two broad points either side of the bow
float collarEdge(float x){float a=abs(x-.045);return a<.28?mix(-.13,-.32,a/.28):mix(-.32,-.06,clamp((a-.28)/.28,0.,1.));}
float lidShell(vec3 p){
  vec3 q=p-EYE; float c=cos(uTilt),s=sin(uTilt); vec2 r=mat2(c,-s,s,c)*q.xy;
  float edge=mix(.335,-.34,uLid)+uVee*(abs(r.x)*.72-.10);
  float cut=edge-r.y-.05*(r.x*r.x)*6.+.04;
  float shell=max(abs(length(q)-.322)-.017, cut);
  float lip=max(abs(length(q)-.328)-.024, abs(cut+.014)-.016);
  return max(min(shell,lip),.02-q.z);
}
vec2 map(vec3 p){
  vec2 r=vec2(1e5,0.);
  // head, with a socket for the eye
  float head=ell(p-HEAD,vec3(.62,.60,.58));
  head=max(head,-sph(p-vec3(.065,.45,.60),.355));
  r=U(r,head,1.);
  r=U(r,torZ(p-vec3(.065,.45,.515),.345,.045),2.);
  r=U(r,sph(p-EYE,.305),3.);
  r=U(r,lidShell(p),2.);
  float br=1e5; for(int i=0;i<4;i++) br=smin(br,cap(p,uBrow[i],uBrow[i+1],.046),.025);
  r=U(r,br,2.);
  // body, collar, bow tie
  r=U(r,ell(p-BODY,vec3(.615,.55,.52)),4.);
  r=U(r,max(ell(p-BODY,vec3(.648,.583,.558)),(collarEdge(p.x)-p.y)*.75),5.);
  vec3 b=p-vec3(.025,-.135,0.); vec3 m=vec3(abs(b.x),b.yz);
  float bow=smin(cap(m,vec3(.03,0.,.57),vec3(.20,.07,.55),.034),cap(m,vec3(.03,0.,.57),vec3(.205,-.075,.55),.034),.09);
  bow=min(bow,cap(m,vec3(.20,.06,.55),vec3(.205,-.065,.55),.034));
  r=U(r,min(bow,ell(b-vec3(0.,0.,.60),vec3(.05,.062,.045))),6.);
  r=U(r,arm(p,uL),2.);
  r=U(r,arm(p,uR),2.);
  r=U(r,hanger(p),2.);
  vec2 pr=prop3d(p); if(pr.x<r.x) r=pr;
  return r;
}
vec3 nrm(vec3 p){vec2 e=vec2(.0018,-.0018);return normalize(e.xyy*map(p+e.xyy).x+e.yyx*map(p+e.yyx).x+e.yxy*map(p+e.yxy).x+e.xxx*map(p+e.xxx).x);}
float ao(vec3 p,vec3 n){float o=0.,s=1.;for(int i=1;i<5;i++){float h=.035*float(i);o+=(h-map(p+n*h).x)*s;s*=.7;}return clamp(1.-2.6*o,0.,1.);}
vec3 env(vec3 d){
  vec3 c=mix(vec3(.16,.09,.07),vec3(.86,.83,.80),smoothstep(-.5,.8,d.y));
  c+=vec3(1.,.97,.92)*pow(max(dot(d,normalize(vec3(-.55,.65,.55))),0.),28.)*1.5;
  c+=vec3(1.,.86,.66)*pow(max(dot(d,normalize(vec3(.8,.15,.4))),0.),12.)*.55;
  return c;
}
float disc(float d,float r){return smoothstep(r+.025,r-.025,d);}
float band(float d,float r,float w){return smoothstep(w+.025,w-.025,abs(d-r));}
// the eye's face: 0 his own brown eye, 1 amber ring, 2 red reticle, 3 furious, 4 happy arch
void face(vec3 n,out vec3 base,out vec3 glow){
  vec2 q=n.xy/(uMode<.5?1.16:1.)-uLook; float d=length(q); glow=vec3(0.); base=vec3(.018,.014,.016);
  if(uMode<.5){
    base=mix(vec3(.88,.83,.75),vec3(.55,.45,.38),smoothstep(.5,1.,length(n.xy)));
    vec3 iris=mix(vec3(.62,.34,.09),vec3(.20,.085,.025),smoothstep(.12,.47,d));
    iris*=.9+.14*sin(atan(q.y,q.x)*34.);
    base=mix(base,iris,disc(d,.48)); base=mix(base,vec3(.08,.035,.015),band(d,.47,.025)); base=mix(base,vec3(.012),disc(d,.20));
    base=mix(base,vec3(1.),disc(length(q-vec2(.15,.16)),.075));
  } else if(uMode<1.5){
    float pulse=.9+.1*sin(uTime*2.4);
    glow=vec3(1.,.66,.14)*(band(d,.54,.065)+disc(d,.17))*pulse+vec3(1.,.55,.1)*exp(-8.*abs(d-.54))*.22;
  } else if(uMode<2.5){
    float cross=(smoothstep(.04,.015,min(abs(q.x),abs(q.y))))*step(.26,d)*step(d,.68);
    float sw=pow(fract((atan(q.y,q.x)/6.2832)-uTime*.55),5.)*disc(d,.56);
    glow=vec3(1.,.09,.08)*(band(d,.56,.022)+band(d,.36,.016)+cross+disc(d,.14)*1.3+sw*.45+exp(-5.*d)*.45);
  } else if(uMode<3.5){
    float fl=.92+.08*sin(uTime*17.);
    base=vec3(.05,.008,.004);
    glow=mix(vec3(1.,.55,.05),vec3(.85,.07,.02),smoothstep(.18,.62,d))*disc(d,.64)*fl;
    glow*=1.-disc(length(q*vec2(1.7,1.)),.27); glow+=vec3(1.,.7,.3)*disc(length(q-vec2(.1,.1)),.045);
  } else {
    base=vec3(.012,.04,.024);
    vec2 a=q-vec2(0.,-.23); float ad=length(a);
    float arc=band(ad,.55,.105)*smoothstep(.05,.13,a.y)+disc(length(vec2(abs(a.x)-.54,a.y-.10)),.105);
    glow=vec3(.22,1.,.46)*min(arc,1.)+vec3(.1,.8,.35)*exp(-6.*abs(ad-.55))*smoothstep(-.15,.2,a.y)*.28;
  }
}
vec3 shade(vec3 p,vec3 rd,float m){
  vec3 n=nrm(p), ref=reflect(rd,n); float occ=ao(p,n);
  vec3 L=normalize(vec3(-.5,.65,.6)); float dif=clamp(dot(n,L)*.62+.38,0.,1.);
  float fr=pow(1.-clamp(dot(-rd,n),0.,1.),4.); float spec=pow(max(dot(ref,L),0.),50.);
  vec3 col=vec3(0.);
  if(m<1.5){ col=vec3(.93,.85,.735)*mix(vec3(.56,.46,.40),vec3(1.03,1.01,.98),dif)*mix(.6,1.,occ)+env(ref)*vec3(1.,.9,.76)*(.035+.24*fr)+spec*.5; }
  else if(m<2.5){ vec3 gold=vec3(.84,.62,.32); col=gold*env(ref)*.82+gold*dif*.40+spec*vec3(1.,.9,.65)*.8; col*=mix(.45,1.,occ)*(1.-.5*max(joins(p,uL),joins(p,uR))); }
  else if(m<3.5){ vec3 b,g; face(normalize(p-EYE),b,g); col=b*(uMode<.5?dif*.85+.2:1.)*mix(.55,1.,occ)+g+env(ref)*(.035+.35*fr)+spec*.9; }
  else if(m<4.5){
    vec3 c=vec3(.31,.028,.062); float x=p.x-.06-.05*(p.y+.2), v=(p.y+.755)*.60;
    if(p.z>.1&&p.y>-.755&&abs(x)<v){ c=vec3(.89,.795,.66); c*=1.-.28*smoothstep(.016,.004,abs(abs(x)-v*.8)); c*=1.-.17*smoothstep(.008,.002,abs(x)); }
    else if(p.z>.1&&p.y>-.775&&abs(x)<v+.018) c=vec3(.13,.012,.028);
    c*=.965+.07*fract(sin(dot(floor(p.xy*190.),vec2(12.9,78.2)))*43758.5);
    col=c*(dif*1.02+.12)*mix(.4,1.,occ)*(.55+.45*smoothstep(0.,.075,collarEdge(p.x)-p.y))+fr*vec3(.5,.2,.2)*.35+spec*.06;
  }
  else if(m<5.5){ float st=smoothstep(.007,.003,abs(p.y-collarEdge(p.x)-.028))*step(.35,fract(p.x*34.));
    col=vec3(.87,.755,.61)*(1.-.28*st)*mix(vec3(.55,.45,.39),vec3(1.04,1.02,.99),dif)*mix(.5,1.,occ)+spec*.1; }
  else { col=vec3(.030,.026,.028)*(dif+.4)+env(ref)*(.05+.22*fr)+spec*.35; }
  return col;
}
void main(){
  vec2 uv=(gl_FragCoord.xy*2.-uRes)/uRes.y;
  vec3 ro=vec3(.13,.19,7.); vec3 rd=normalize(vec3(uv*1.40,-7.));
  vec3 o=uRot*(ro-PIVOT)+PIVOT, d=uRot*rd;
  vec3 bc=o-vec3(.13,.15,0.); float b=dot(bc,d), c=dot(bc,bc)-1.75*1.75, disc2=b*b-c;
  vec4 outc=vec4(0.); float tHit=1e5;
  if(disc2>0.){
    float t=max(-b-sqrt(disc2),0.), tEnd=-b+sqrt(disc2), near=1e5, nt=0.; float px=2.8/uRes.y/7.;
    vec2 h=vec2(1.);
    for(int i=0;i<90;i++){
      h=map(o+d*t); float k=h.x/(t*px); if(k<near){near=k;nt=t;}
      if(h.x<.0006){tHit=t;break;}
      t+=h.x*.86; if(t>tEnd)break;
    }
    float a=tHit<1e4?1.:clamp(1.-near,0.,1.);
    if(a>0.){ vec3 p=o+d*(tHit<1e4?tHit:nt); vec3 col=shade(p,d,map(p).y); outc=vec4(pow(clamp(col,0.,1.),vec3(.88))*a,a); }
  }
  if(uBeam>0.){
    // the scan beam: closest approach between the eye ray and a segment leaving the pupil
    vec3 s0=vec3(.065,.45,.71), s1=vec3(.55+.28*sin(uTime*2.6),-1.02,1.0);
    vec3 u=s1-s0, w=o-s0; float B=dot(d,u), C=dot(u,u), D=dot(d,w), E=dot(u,w);
    float s=clamp((E-B*D)/(C-B*B),0.,1.), tt=max(dot(s0+u*s-o,d),0.);
    float dist=length(o+d*tt-(s0+u*s));
    if(tt<tHit+.02){ float g=(exp(-dist*dist*9000.)+exp(-dist*38.)*.32+exp(-length(o+d*tt-s1)*26.))*uBeam;
      outc.rgb+=vec3(1.,.13,.14)*g; outc.a=min(1.,outc.a+g); }
  }
  gl_FragColor=min(outc,vec4(1.));
}`;

// ---- poses (model units; x is the viewer's right) ----
// Traced on the drawings, in their pixels: elbow, wrist, thumb joint and tip, then joint and tip
// of index, middle, ring and little. The four numbers before are depths: elbow, wrist, joints, tips.
function trace(side, ze, zw, zj, zt, text) {
  const n = text.split(' ').map(Number);
  const out = [[side * 0.54, -0.15, 0.16]];
  for (let i = 0; i < 12; i += 1) {
    const z = [ze, zw, zj, zt][i < 2 ? i : 2 + (i % 2)]; const k = (7 - z) / 7;
    out.push([0.13 + ((n[i * 2] - 349) / 227.5 - 0.13) * k, 0.19 + (0.5 - (n[i * 2 + 1] - 198) / 227.5 - 0.19) * k, z]);
  }
  return out;
}
const LEFT = {
  chest: trace(-1, .34, .58, .68, .70, '160 430 262 413 275 381 297 360 328 374 362 360 337 389 369 381 337 402 367 396 321 414 346 409'),
  point: trace(-1, .40, .64, .76, .74, '160 431 267 465 322 457 350 462 346 482 389 502 334 501 326 514 319 509 309 514 303 508 296 506'),
  chef: trace(-1, .42, .70, .82, .86, '163 431 264 382 297 353 325 313 301 298 327 309 285 289 307 282 265 291 282 273 249 295 259 267'),
  face: trace(-1, .55, .84, .90, .86, '185 384 292 312 305 267 318 236 346 250 381 231 361 265 397 251 368 282 398 274 361 298 385 294'),
};
const HOLD = trace(1, .28, .34, .40, .42, '507 401 524 310 560 303 607 313 598 268 621 300 586 261 612 288 573 258 598 276 561 261 581 269');

// lid: 0 open, 1 shut. tilt: radians. brow: three heights (left, middle, right).
export const MOODS = {
  idle: { mode: 0, lid: 0.36, tilt: 0.31, brow: [0.83, 1.01, 0.88], left: 'chest', beam: 0 },
  ready: { mode: 1, lid: 0.34, tilt: 0.05, brow: [0.83, 1.02, 0.88], left: 'chest', beam: 0 },
  scanning: { mode: 2, lid: 0.0, tilt: 0.0, brow: [0.87, 1.05, 0.92], left: 'chest', beam: 1 },
  mismatch: { mode: 3, lid: 0.40, tilt: 0, brow: [1.0, 0.76, 1.0], left: 'point', beam: 0, vee: 1, lidVee: 0.55 },
  verified: { mode: 4, lid: 0.0, tilt: 0.0, brow: [0.86, 1.05, 0.91], left: 'chef', beam: 0 },
  judging: { mode: 3, lid: 0.52, tilt: 0.18, brow: [0.96, 0.80, 0.92], left: 'point', beam: 0, vee: 0.7, lidVee: 0.35 },
  retake: { mode: 0, lid: 1.0, tilt: -0.05, brow: [0.70, 0.86, 0.74], left: 'face', beam: 0 },
};
// A furious lid is a V (lidVee): it dips in the middle.
MOODS.mismatch.tilt = 0;

function browPoints([l, m, r], vee) {
  const out = [];
  for (let i = 0; i < 5; i += 1) {
    const u = i / 4; const x = -0.33 + 0.76 * u;
    let y = vee ? (u < 0.5 ? l + (m - l) * u * 2 : m + (r - m) * (u - 0.5) * 2)
      : (1 - u) * (1 - u) * l + 2 * u * (1 - u) * (2 * m - (l + r) / 2) + u * u * r;
    y = Math.min(y, 1.065);
    const k = 1 - (x / 0.62) ** 2 - ((y - 0.5) / 0.60) ** 2;
    out.push(x, y, 0.58 * Math.sqrt(Math.max(k, 0.03)) + 0.025);
  }
  return out;
}
// reaching: his left arm is tucked inside the body, because the page draws a stretching one in its place.
const TUCKED = Array.from({ length: 13 }, () => [0, -0.44, 0]);
const targets = (name, reaching = false) => {
  const m = MOODS[name] || MOODS.idle;
  return [m.lid, m.tilt, m.beam, ...browPoints(m.brow, m.vee), ...(reaching ? TUCKED : LEFT[m.left]).flat(), ...HOLD.flat(), m.lidVee || 0];
};

// ---- habits and reactions: what he does with himself (never under reduced motion) ----
const ACTS = { polish: 2.6, tie: 1.8, twirl: 1.4, preen: 2.4, inspect: 2.2, swatch: 2.6, loupe: 2.4, tape: 2.5, rack: 3.8, gasp: 1, clap: 2.4, seal: 2.2, offended: 2.8 };
const HABITS = ['rack', 'swatch', 'loupe', 'tape', 'polish', 'tie', 'twirl', 'preen'];
const NAP = 60; // quiet seconds before he dozes
let stirred = 0; // when the player last tapped, typed or scrolled
const start = (s, act) => { s.act = act; s.t = 0; };

// Returns the face to wear now.
function behave(s, mood, reach, time, dt) {
  if (s.seen !== mood) {
    s.seen = mood; s.act = null;
    if (mood === 'mismatch') { start(s, 'gasp'); s.spin += 1.2; }
    if (mood === 'verified') start(s, 'clap');
  }
  if (s.act && (s.t += dt) > ACTS[s.act]) s.act = null;
  const free = !reach && (mood === 'idle' || mood === 'ready');
  const quiet = time - stirred;
  const dozing = free && quiet > NAP;
  if (s.dozing && !dozing) { s.blink = 0.99; s.spin += 1.4; } // wakes with a start
  s.dozing = dozing;
  if (!free || dozing || quiet < 3) s.next = 0;
  else if (!s.act) {
    if (!s.next) s.next = time + 5 + Math.random() * 12;
    else if (time > s.next) { const habits = model ? [...HABITS, 'preen'] : HABITS; s.next = 0; start(s, habits[Math.floor(Math.random() * habits.length)]); }
  }
  return s.act === 'offended' ? 'mismatch' : s.act === 'seal' ? 'verified' : dozing ? 'idle' : mood;
}

// Bends the target pose. His left hand's points start at 18 (0 shoulder, 1 elbow); the right's at 57.
function perform(goal, s, reach) {
  if (s.dozing) { goal[0] = 0.97; for (let i = 4; i < 18; i += 3) goal[i] -= 0.05; }
  if (!s.act) return;
  const t = s.t; const ease = Math.min(1, Math.sin(Math.PI * Math.min(1, t / ACTS[s.act])) * 2.2);
  const move = (from, dx, dy) => {
    for (let i = 3; i < 39; i += 3) {
      const hand = i > 3 ? 1 : 0;
      goal[18 + i] += (from[i] + dx * hand - goal[18 + i]) * ease;
      goal[19 + i] += (from[i + 1] + dy * (hand || 0.5) - goal[19 + i]) * ease;
      goal[20 + i] += (from[i + 2] - goal[20 + i]) * ease;
    }
  };
  if (s.act === 'gasp') { goal[0] = 0; for (let i = 4; i < 18; i += 3) goal[i] += 0.09 * ease; }
  if (s.act === 'preen') { goal[0] += (0.62 - goal[0]) * ease; for (let i = 4; i < 18; i += 3) goal[i] += 0.05 * ease; } // chin up, unimpressed
  if (s.act === 'inspect') {
    goal[0] += (0.14 - goal[0]) * ease; // eye widens to appraise
    goal[1] += (0.18 * Math.sin(t * 2.8) - goal[1]) * ease; // subtle head tilt
    goal[7] += 0.045 * ease; // curious brow arch
  }
  if (reach) return;
  if (s.act === 'polish') move(LEFT.face.flat(), Math.sin(t * 10) * 0.05, 0.2 + Math.cos(t * 10) * 0.035);
  if (s.act === 'tie') move(LEFT.chest.flat(), Math.sin(t * 14) * 0.025, 0.17);
  if (s.act === 'swatch') move(LEFT.chest.flat(), -0.14 + Math.sin(t * 4) * 0.03, 0.18);
  if (s.act === 'loupe') {
    goal[0] += (0.12 - goal[0]) * ease;
    move(LEFT.face.flat(), -0.08 + Math.sin(t * 3.5) * 0.03, 0.12);
  }
  if (s.act === 'tape') move(LEFT.chest.flat(), -0.12, 0.12 + Math.sin(t * 4) * 0.02);
  if (s.act === 'rack') {
    const scan = (t * 0.75) % 1;
    move(LEFT.chest.flat(), -0.32 + scan * 0.24, 0.06 + Math.sin(t * 10) * 0.03);
    goal[7] += 0.03 * ease; // focused brow while flipping through outfits
  }
  if (s.act === 'clap' || s.act === 'seal') {
    const near = ease * 0.19 * (0.5 - 0.5 * Math.cos(t * (s.act === 'seal' ? 10 : 8)));
    for (let i = 6; i < 39; i += 3) { goal[18 + i] += near; goal[57 + i] -= near; }
    if (s.act === 'seal') goal[7] += 0.045 * ease;
  }
}

const twirl = (s) => {
  if (s.act === 'twirl') { const p = s.t / ACTS.twirl; return p * p * (3 - 2 * p) * Math.PI * 4; }
  if (s.act === 'seal') { const p = Math.min(1, s.t / (ACTS.seal * 0.62)); return p * p * (3 - 2 * p) * Math.PI * 2; }
  return 0;
};

// ---- shared renderer ----
let R = null;
let webglLost = false;
let webglRetries = 0;
let webglRetryTimer = 0;
const MAX_WEBGL_RETRIES = 5;

function scheduleWebglRecovery() {
  if (webglRetryTimer || webglRetries >= MAX_WEBGL_RETRIES) return;
  if (typeof document !== 'undefined' && document.hidden) return; // visibilitychange will retry on return
  const delay = 1500 * (2 ** webglRetries);
  webglRetryTimer = setTimeout(() => {
    webglRetryTimer = 0;
    recoverWebGL();
  }, delay);
}

function recoverWebGL() {
  if (!webglLost || webglRetries >= MAX_WEBGL_RETRIES) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  clearTimeout(webglRetryTimer);
  webglRetryTimer = 0;
  webglRetries += 1;
  R = null;
  webglLost = false;
  if (!renderer()) {
    webglLost = true;
    scheduleWebglRecovery();
    return;
  }
  modelFailed = false;
  mounted.forEach((el) => { if (el.isConnected && !el.canvas) el.mount3d(); });
  ensureModel();
  schedule();
  // Reset backoff once the restored context stays healthy for 10s.
  const okAt = webglRetries;
  setTimeout(() => { if (!webglLost && R && webglRetries === okAt) webglRetries = 0; }, 10000);
}

function renderer() {
  if (webglLost) return false;
  if (R !== null) return R;
  R = false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) return R;
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(prog, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    const u = {};
    for (const n of ['uRes', 'uRot', 'uTime', 'uMode', 'uLid', 'uTilt', 'uVee', 'uBeam', 'uSwing', 'uProp', 'uLook', 'uBrow', 'uL', 'uR', 'uHang', 'uPropPos']) u[n] = gl.getUniformLocation(prog, n);
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      webglLost = true;
      R = null;
      live.forEach((el) => el.fallback());
      scheduleWebglRecovery();
    });
    canvas.addEventListener('webglcontextrestored', () => recoverWebGL(), { once: true });
    R = { canvas, gl, u };
  } catch (error) { console.warn('closet-3d: using the flat drawing.', error); }
  return R;
}

// Defaults to the 3D Blender model (closet.glb + 3D tentacle arm); ?closet=shader switches back.
// Until it loads, or if it can't, the shader draws him as before.
let model = null;
let modelLoading = false;
let modelFailed = false;
let modelRetries = 0;
let modelRetryTimer = 0;
let directHost = null;
function wantsModel() {
  if (typeof location === 'undefined') return false;
  const asked = new URLSearchParams(location.search).get('closet');
  try {
    if (asked) localStorage.setItem('aura.closet', asked);
    return (asked || localStorage.getItem('aura.closet')) !== 'shader';
  } catch { return asked !== 'shader'; }
}
function detachDirectHost() {
  if (!directHost) return;
  if (model?.canvas && model.canvas.parentNode === directHost.shadowRoot) model.canvas.remove();
  if (directHost.canvas) directHost.canvas.style.display = '';
  directHost = null;
}
function scheduleModelRecovery() {
  if (modelRetryTimer || modelRetries >= MAX_WEBGL_RETRIES) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  const delay = 1500 * (2 ** modelRetries);
  modelRetryTimer = setTimeout(() => {
    modelRetryTimer = 0;
    recoverModel();
  }, delay);
}
function recoverModel() {
  if (model || modelLoading || webglLost || modelRetries >= MAX_WEBGL_RETRIES) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  clearTimeout(modelRetryTimer);
  modelRetryTimer = 0;
  modelRetries += 1;
  modelFailed = false;
  ensureModel();
}
function ensureModel() {
  if (model || modelLoading || modelFailed || webglLost || !wantsModel()) return;
  modelLoading = true;
  import('./closetGlb.js').then((glb) => glb.loadCloset()).then((loaded) => {
    model = loaded;
    modelLoading = false;
    const okAt = modelRetries;
    setTimeout(() => { if (model === loaded && modelRetries === okAt) modelRetries = 0; }, 10000);
    loaded.canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      detachDirectHost();
      if (model === loaded) model = null;
      modelLoading = false;
      scheduleModelRecovery();
    });
    loaded.canvas.addEventListener('webglcontextrestored', () => recoverModel(), { once: true });
    live.forEach((el) => el.draw(performance.now() / 1000, 0));
  }).catch((error) => { modelLoading = false; modelFailed = true; console.warn('closet-3d: the model did not load.', error); });
}

let modelSchedule = 0;
function scheduleModelLoad() {
  if (model || modelLoading || modelFailed || webglLost || !wantsModel()) return;
  if (typeof document !== 'undefined' && document.readyState === 'complete') {
    if (modelSchedule) return;
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 120));
    modelSchedule = idle(() => { modelSchedule = 0; ensureModel(); }, { timeout: 600 });
    return;
  }
  if (modelSchedule) return;
  const kick = () => {
    if (!modelSchedule) return;
    clearTimeout(modelSchedule);
    modelSchedule = 0;
    requestAnimationFrame(() => ensureModel());
  };
  window.addEventListener('load', kick, { once: true });
  modelSchedule = setTimeout(kick, 1500);
}

const mounted = new Set();
const live = new Set();
const memory = new Map(); // keeps his pose across the app's innerHTML repaints
const pointer = { x: 0, y: 0, seen: false };
const still = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
let frame = 0; let last = 0;

export const canCloset3D = () => Boolean(renderer());
// Whether the guide can draw him as one 3D body, arm and all (?closet=glb, once it has loaded).
export const modelReady = () => Boolean(model);
// True while the 3D GLB model is available or still loading, so the guide never flashes a 2D SVG arm.
export const expectingModel = () => canCloset3D() && wantsModel() && !modelFailed;
export const preloadCloset3D = () => { if (canCloset3D()) scheduleModelLoad(); };

function visibleDirectCount() {
  let count = 0;
  for (const el of live) { if (el.visible && !el.guided) count += 1; }
  return count;
}

function loop(now) {
  frame = 0;
  if (now - last >= 32) { // ~30fps avoids burning battery and GPU on idle animations
    const dt = Math.min((now - last) / 1000, 0.1); last = now;
    live.forEach((el) => { if (el.visible && !(el.guided && model)) el.draw(now / 1000, dt); });
  }
  schedule();
}
function schedule() {
  if (!frame && !still.matches && !document.hidden && [...live].some((el) => el.visible)) frame = requestAnimationFrame(loop);
}

const Base = typeof HTMLElement === 'undefined' ? class {} : HTMLElement;
class Closet3D extends Base {
  static get observedAttributes() { return ['mood', 'reach']; }

  performHabit(act) {
    if (!this.state || still.matches || !ACTS[act]) return;
    stirred = performance.now() / 1000;
    start(this.state, act);
  }

  connectedCallback() {
    mounted.add(this);
    scheduleModelLoad();
    if (!renderer()) return;
    this.mount3d();
  }

  mount3d() {
    if (!this.isConnected || !renderer()) return;
    if (!this.canvas) {
      const root = this.shadowRoot || this.attachShadow({ mode: 'open' });
      root.innerHTML = '<style>:host{display:block;width:100%;height:100%}canvas{display:block;width:100%;height:100%;cursor:pointer;touch-action:pan-y}</style><canvas></canvas>';
      this.canvas = root.querySelector('canvas');
      this.ctx = this.canvas.getContext('2d');
      if (!this._boundPointer) {
        this._boundPointer = true;
        root.addEventListener('pointerdown', (event) => { if (event.target?.tagName === 'CANVAS') this.touch(event); });
      }
    }
    const key = this.getAttribute('data-who') || 'main';
    const kept = memory.get(key);
    this.state = kept || { v: targets(this.mood, this.hasAttribute('reach')), mode: (MOODS[this.mood] || MOODS.idle).mode, blink: 0, swing: 0, spin: 0, x: null, look: [0, 0], gone: null };
    memory.set(key, this.state);
    // A repaint swaps the element in the same instant; anything longer means he was away and is arriving.
    const arriving = !kept || (kept.gone !== null && performance.now() - kept.gone > 400);
    if (arriving && key === 'stage') this.enter(); // called, he drops in instead (closet.css)
    this.poke = 0; this.visible = true; live.add(this);
    this.io?.disconnect();
    if (typeof IntersectionObserver === 'function') {
      this.io = new IntersectionObserver(([entry]) => { this.visible = entry.isIntersecting; if (this.visible) { this.draw(performance.now() / 1000, 0); schedule(); } });
      this.io.observe(this);
    }
    this.ro?.disconnect();
    if (typeof ResizeObserver === 'function') { this.ro = new ResizeObserver(() => this.draw(performance.now() / 1000, 0)); this.ro.observe(this); }
    this.draw(performance.now() / 1000, 0); schedule();
  }

  disconnectedCallback() { if (directHost === this) detachDirectHost(); mounted.delete(this); live.delete(this); this.io?.disconnect(); this.ro?.disconnect(); if (this.state) this.state.gone = performance.now(); }

  // A poke tips him; three in three seconds offend him; a drag lets him drift a little and glide home.
  // Under reduced motion only the offended line is left.
  touch(event) {
    this.poke = 1;
    if (this.hasAttribute('reach')) return;
    const now = performance.now(); this.pokes = [...(this.pokes || []).filter((at) => now - at < 3000), now];
    if (this.pokes.length > 2) { this.pokes = []; if (!still.matches) start(this.state, 'offended'); this.dispatchEvent(new CustomEvent('closet-offended', { bubbles: true })); }
    if (still.matches) return; // reduced motion keeps what he says, not the movement
    const canvas = event.target?.tagName === 'CANVAS' ? event.target : this.canvas; const from = event.clientX;
    const top = event.clientY; const near = (v, most) => Math.max(-most, Math.min(most, v));
    const move = (ev) => { this.style.transform = `translate(${near(ev.clientX - from, 70)}px, ${near(ev.clientY - top, 36)}px)`; };
    const drop = () => {
      canvas.removeEventListener('pointermove', move);
      const was = this.style.transform; this.style.transform = '';
      if (was) this.animate?.([{ transform: was }, { transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.22,.8,.3,1)' });
    };
    canvas.setPointerCapture?.(event.pointerId);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('lostpointercapture', drop, { once: true });
  }

  // He flies in on a short arc from the lower right.
  enter() {
    const flyer = this.parentElement;
    if (still.matches || !flyer?.animate) return;
    this.state.x = null; this.state.swing = 0; this.state.spin = 0;
    flyer.animate([
      { transform: 'translate(48px, 72px) rotate(8deg)', opacity: 0 },
      { transform: 'translate(8px, 14px) rotate(2deg)', opacity: 1, offset: 0.6 },
      { transform: 'none', opacity: 1 },
    ], { duration: 600, easing: 'cubic-bezier(.22,.8,.3,1)', fill: 'backwards' });
  }

  // The guide drives him itself, on its own frames, with his arm out (model only).
  guide(time, dt, reach, scale) {
    this.guided = true; this.reaching = { reach, scale }; this.shot = null;
    this.draw(time, dt);
    this.reaching = null;
    return this.shot;
  }

  // Where his left shoulder is on screen right now, so a stretching arm can start there.
  shoulder() {
    const box = this.getBoundingClientRect(); const m = this.rot || [1, 0, 0, 0, 1, 0, 0, 0, 1];
    if (model) return model.shoulder(m, box);
    const p = [-0.56, -0.15 - 0.15, 0.2];
    // the shader turns the camera by m, so the model itself turns by its transpose
    const x = m[0] * p[0] + m[1] * p[1] + m[2] * p[2];
    const y = m[3] * p[0] + m[4] * p[1] + m[5] * p[2] + 0.15;
    const z = m[6] * p[0] + m[7] * p[1] + m[8] * p[2];
    const k = 7 / (7 - z) / 1.4;
    return { x: (x - 0.13) * k * box.height / 2, y: box.height / 2 - (y - 0.19) * k * box.height / 2 };
  }

  attributeChangedCallback() {
    if (!this.canvas) this.querySelector(':scope > closet-2d')?.setAttribute('name', MOOD_FACES[this.mood]); // no WebGL: the drawn one changes face
    if (this.isConnected && this.state) { this.draw(performance.now() / 1000, 0); schedule(); }
  }

  get mood() { const m = this.getAttribute('mood'); return MOODS[m] ? m : 'idle'; }

  fallback() { if (directHost === this) detachDirectHost(); live.delete(this); if (this.shadowRoot) this.shadowRoot.innerHTML = '<slot></slot>'; this.canvas = null; }

  draw(time, dt) {
    const r = renderer(); if (!r || !this.canvas) return;
    const box = this.getBoundingClientRect(); if (!box.width || !box.height) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(box.width * scale); const h = Math.round(box.height * scale);
    const s = this.state; const calm = still.matches; const reach = this.hasAttribute('reach');
    const face = calm ? this.mood : behave(s, this.mood, reach, time, dt);
    const mood = MOODS[face]; const goal = targets(face, reach);
    if (!calm) perform(goal, s, reach);
    // a change of face happens behind a blink
    if (s.mode !== mood.mode && !s.blink && !calm) s.blink = 1;
    if (calm) { s.v = goal; s.mode = mood.mode; s.blink = 0; }
    else {
      const k = 1 - Math.exp(-dt * 10); s.v = s.v.map((v, i) => v + (goal[i] - v) * k);
      if (s.blink > 0) { s.blink = Math.max(0, s.blink - dt * 3.6); if (s.blink <= 0.5) s.mode = mood.mode; }
      else if (dt && face !== 'retake' && !s.dozing && Math.random() < dt / 4.5) { s.blink = 0.99; }
      // he leans into a move and rights himself
      const cx = box.left + box.width / 2;
      if (s.x !== null && dt) s.spin += Math.max(-60, Math.min(60, cx - s.x)) * 0.025;
      s.x = cx;
      s.spin += (-s.swing * 30 - s.spin * 6.5) * dt; s.swing = Math.max(-0.2, Math.min(0.2, s.swing + s.spin * dt));
      let lx = 0; let ly = 0;
      if (this.gaze) { [lx, ly] = this.gaze; }
      else if (pointer.seen) { lx = Math.max(-1, Math.min(1, (pointer.x - cx) / 320)); ly = Math.max(-1, Math.min(1, (box.top + box.height * 0.4 - pointer.y) / 320)); }
      else { lx = Math.sin(time * 0.55) * 0.45; ly = Math.sin(time * 0.8) * 0.15; }
      s.look = [s.look[0] + (lx - s.look[0]) * k * 0.6, s.look[1] + (ly - s.look[1]) * k * 0.6];
      // the model's eye darts ahead and his body trails behind
      const quick = 1 - Math.exp(-dt * 24); const slow = 1 - Math.exp(-dt * 3.2);
      s.dart = (s.dart || s.look).map((v, i) => v + ([lx, ly][i] - v) * quick);
      s.trail = (s.trail || s.look).map((v, i) => v + (s.look[i] - v) * slow);
      if (this.poke > 0) { s.spin += 1.9; this.poke = 0; s.blink = 0.99; }
    }
    const v = s.v; const bob = calm ? 0 : Math.sin(time * 2) * 0.012;
    const blink = s.blink > 0 ? Math.sin((1 - s.blink) * Math.PI) : 0;
    const lid = v[0] + (1 - v[0]) * blink;
    const brow = v.slice(3, 18); const left = v.slice(18, 57); const right = v.slice(57, 96);
    for (let i = 1; i < 15; i += 3) brow[i] += bob * 0.8 - blink * 0.012;
    const sway = this.mood === 'verified' && !calm ? Math.sin(time * 5) * 0.018 : 0;
    if (!this.hasAttribute('reach')) for (let i = 7; i < 39; i += 3) left[i] += sway + bob;
    for (let i = 7; i < 39; i += 3) right[i] -= bob;
    const lean = (model && !calm && s.trail) || s.look;
    const yaw = -lean[0] * 0.30; const pitch = lean[1] * 0.07;
    const roll = s.swing + (s.dozing ? 0.09 : 0) + (calm ? 0 : Math.sin(time * 1.3) * 0.012) + (face === 'mismatch' && !calm ? Math.sin(time * 26) * 0.006 : 0);
    const [cy, sy, cp, sp, cz, sz] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
    // column-major: yaw * pitch * roll
    const rot = [cy * cz + sy * sp * sz, cp * sz, -sy * cz + cy * sp * sz,
      -cy * sz + sy * sp * cz, cp * cz, sy * sz + cy * sp * cz,
      sy * cp, -sp, cy * cp];
    this.rot = rot;
    if (model) {
      const chin = s.act === 'preen' ? Math.sin(Math.PI * Math.min(1, s.t / ACTS.preen)) : 0;
      const swing = calm ? 0 : -s.swing * 1.6 + Math.sin(time * 1.7) * 0.07 + twirl(s);
      const pose = { rot, time: calm ? 1 : time, dt, calm, rig: (s.rig ||= {}), look: s.look, dart: (!calm && s.dart) || s.look, chin, swing, shake: 0, lid, tilt: v[1], beam: v[2], mode: s.mode, brow, left, right, restLeft: LEFT.chest.flat(), restRight: HOLD.flat(), reach: this.hasAttribute('reach'), wear: closetLook() };
      if (this.guided) { detachDirectHost(); if (this.reaching) this.shot = model.guide({ ...pose, shake: calm ? 0 : this.reaching.reach.shake }, this.reaching.reach, this.reaching.scale); return; }
      // Mount the WebGL canvas directly when only one <closet-3d> is visible to avoid 2D drawImage ReadPixels GPU stalls.
      if (this.shadowRoot && visibleDirectCount() === 1) {
        if (directHost !== this) {
          detachDirectHost();
          this.canvas.style.display = 'none';
          this.shadowRoot.appendChild(model.canvas);
          directHost = this;
        }
        model.draw(pose, w, h, true);
        return;
      }
      detachDirectHost();
      const source = model.draw(pose, w, h);
      if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
      this.ctx.clearRect(0, 0, w, h);
      this.ctx.drawImage(source, 0, source.height - h, w, h, 0, 0, w, h);
      return;
    }
    const { canvas, gl, u } = r;
    if (canvas.width < w || canvas.height < h) { canvas.width = Math.max(canvas.width, w); canvas.height = Math.max(canvas.height, h); }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(u.uRes, w, h); gl.uniformMatrix3fv(u.uRot, false, rot);
    gl.uniform1f(u.uTime, calm ? 1 : time % 600); gl.uniform1f(u.uMode, s.mode);
    gl.uniform1f(u.uLid, lid); gl.uniform1f(u.uTilt, v[1]); gl.uniform1f(u.uBeam, v[2]); gl.uniform1f(u.uVee, v[96]);
    gl.uniform1f(u.uSwing, -s.swing * 1.6 + (calm ? 0 : Math.sin(time * 1.7) * 0.05 + twirl(s)));
    gl.uniform2f(u.uLook, s.look[0] * 0.17, s.look[1] * 0.12);
    gl.uniform3fv(u.uBrow, brow); gl.uniform3fv(u.uL, left); gl.uniform3fv(u.uR, right);
    gl.uniform3f(u.uHang, (right[12] + right[18]) / 2 + 0.012, (right[13] + right[19]) / 2, (right[14] + right[20]) / 2);
    const propKind = calm ? 0 : s.act === 'swatch' ? 1 : s.act === 'loupe' ? 2 : s.act === 'tape' ? 3 : s.act === 'rack' ? 4 : 0;
    gl.uniform1f(u.uProp, propKind);
    const px = propKind === 2 ? left[12] - 0.03 : left[12] - 0.14;
    const py = propKind === 2 ? left[13] + 0.04 : left[13] + 0.05;
    const pz = propKind === 2 ? left[14] + 0.06 : left[14] + 0.22;
    gl.uniform3f(u.uPropPos, px, py, pz);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    else this.ctx.clearRect(0, 0, w, h);
    this.ctx.drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, w, h);
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('closet-3d')) {
  customElements.define('closet-3d', Closet3D);
  addEventListener('pointermove', (ev) => { pointer.x = ev.clientX; pointer.y = ev.clientY; pointer.seen = true; }, { passive: true });
  addEventListener('pointerdown', (ev) => { pointer.x = ev.clientX; pointer.y = ev.clientY; pointer.seen = true; }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      if (webglLost) recoverWebGL();
      else if (!model && !modelLoading && modelRetries > 0) recoverModel();
    }
    schedule();
  });
  const stir = () => { stirred = performance.now() / 1000; };
  stir();
  for (const type of ['pointerdown', 'keydown', 'scroll']) addEventListener(type, stir, { passive: true, capture: true });
}
