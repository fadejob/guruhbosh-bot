/**
 * A still picture of a scene that comes to life: with a map of distances near things move past far ones as the phone or the finger moves,
 * a torch follows the finger, lamps flicker, rain falls outside and curtains stir. One small WebGL canvas under the window of <Zoom>.
 * Where WebGL 2 is missing the ordinary picture simply stays.
 */
import { useEffect, useRef, type RefObject } from "react";
import type { CaseId } from "@/modules/arcade/cases/covers";
import { useGyro } from "./Look";

type Box = [number, number, number, number];
interface Living {
  /** x, y, radius, how restless */
  lamps?: [number, number, number, number][];
  tint?: [number, number, number];
  /** the world outside a window, in parts of the picture: the torch does not reach it */
  out?: Box;
  /** it rains there now; never where the case says that it does not */
  rain?: boolean;
  curtain?: Box;
}
const LIVING: Record<CaseId, Living> = {
  "blue-compass": { lamps: [[0.03, 0.42, 0.16, 0.25], [0.28, 0.42, 0.13, 0.9], [0.965, 0.36, 0.18, 0.3]], tint: [1, 0.76, 0.42] },
  "last-train": { lamps: [[0.27, 0.375, 0.12, 1], [0.39, 0.55, 0.16, 0.2], [0.855, 0.47, 0.1, 0.9]], tint: [1, 0.72, 0.38], out: [0.17, 0.17, 0.44, 0.56], rain: true },
  "locked-room": { lamps: [[0.635, 0.46, 0.13, 0.5]], tint: [1, 0.8, 0.55], out: [0.77, 0.19, 0.865, 0.68], curtain: [0.645, 0.13, 0.775, 0.74] },
  "lost-manuscript": { lamps: [[0.035, 0.46, 0.15, 0.8], [0.29, 0.475, 0.12, 0.2], [0.635, 0.46, 0.08, 0.3], [0.83, 0.47, 0.11, 0.3], [0.91, 0.46, 0.1, 0.6]], tint: [1, 0.78, 0.42], out: [0.81, 0.02, 0.925, 0.47], rain: true },
};

const VERT = "#version 300 es\nin vec2 a;out vec2 q;void main(){q=a*.5+.5;q.y=1.-q.y;gl_Position=vec4(a,0,1);}";
const FRAG = `#version 300 es
precision highp float;in vec2 q;out vec4 c;
uniform sampler2D pic,far;uniform vec4 view,lamp[5],outer,cloth;uniform vec3 tint;uniform vec2 shift,torch;uniform float t,dark,wet;
const vec2 A=vec2(1.7778,1.);
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(float x){float i=floor(x),f=fract(x);return mix(hash(vec2(i,3.)),hash(vec2(i+1.,3.)),f*f*(3.-2.*f));}
float inside(vec2 p,vec4 b,float e){vec2 s=smoothstep(b.xy-e,b.xy+e,p)*(1.-smoothstep(b.zw-e,b.zw+e,p));return b.z>b.x?s.x*s.y:0.;}
float motes(vec2 p,float n,float v){vec2 g=p*A*n+vec2(sin(t*.13+n)*.6,t*v);vec2 i=floor(g),f=fract(g)-.5;float h=hash(i+n);vec2 o=vec2(h-.5,fract(h*17.)-.5)*.7;float r=.02+.05*fract(h*31.);return smoothstep(r,0.,length(f-o))*step(.55,h)*(.5+.5*sin(t*(.6+h)+h*40.));}
void main(){
  vec2 u=mix(view.xy,view.zw,q);
  float s=1.,k=1./14.,d=0.,was=0.;vec2 p=u;
  for(int i=0;i<15;i++){p=u+shift*(s-.42);d=texture(far,p).r;if(d>=s)break;was=s-d;s-=k;}
  float over=d-s;s+=k*over/max(over+was,.0001);p=u+shift*(s-.42);
  float w=inside(p,cloth,.02);
  if(w>0.){float y=(p.y-cloth.y)/(cloth.w-cloth.y);p.x+=w*y*(sin(t*1.1+p.y*9.)*.0035+sin(t*.63+p.y*4.+p.x*30.)*.003);}
  vec3 o=texture(pic,p).rgb;d=texture(far,p).r;
  float l=length((u-torch)*A);
  float beam=smoothstep(.42,.03,l)*(.72+.28*d)+smoothstep(.13,.02,l)*.25;
  beam*=1.-.85*inside(p,outer,.006)*smoothstep(.42,.22,d); // the torch does not reach outside
  float lum=dot(o,vec3(.3,.59,.11));
  vec3 e=o*(dark+(1.45-dark*.55)*beam*mix(1.,.45,smoothstep(.45,.95,lum)))*mix(vec3(1),vec3(1.06,1.,.88),beam);
  for(int i=0;i<5;i++){if(lamp[i].z<=0.)continue;float m=smoothstep(lamp[i].z,0.,length((p-lamp[i].xy)*A));float f=noise(t*7.+float(i)*31.);f=mix(1.,smoothstep(.12,.5,f)*(.7+.3*noise(t*21.)),lamp[i].w);e+=tint*m*m*f*(.05+lum*.75)*(1.25-dark*.35);}
  float r=inside(p,outer,.006)*smoothstep(.42,.22,d);
  if(r*wet>0.){vec2 g=vec2((p.x*A.x+p.y*.09)*150.,p.y*7.-t*5.5);vec2 i=vec2(floor(g.x),floor(g.y+hash(vec2(floor(g.x),1.))*9.));float h=hash(i);float y=fract(g.y+hash(vec2(i.x,1.))*9.);e+=vec3(.6,.75,1.)*r*step(.72,h)*smoothstep(0.,.5,y)*smoothstep(1.,.7,y)*smoothstep(.5,.15,abs(fract(g.x)-.5))*.17;}
  float air=motes(u+shift*.9,16.,.05)+motes(u+shift*1.6,9.,.08)*.8;
  e+=vec3(1.,.9,.7)*air*(.05+beam*.42);
  c=vec4(min(e,1.),1.);
}`;

export function Alive({ id, box, dir, lit, onReady }: { id: CaseId; box: RefObject<HTMLDivElement | null>; dir: string; lit: boolean; onReady: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  const lean = useRef({ x: 0, y: 0 });
  const bright = useRef(lit);
  bright.current = lit;
  const ready = useRef(onReady);
  ready.current = onReady;
  const [has, setGyro] = useGyro((yaw, pitch) => {
    lean.current.x = Math.max(-1, Math.min(1, lean.current.x + yaw / 22));
    lean.current.y = Math.max(-1, Math.min(1, lean.current.y + pitch / 22));
  });
  useEffect(() => {
    // where the phone has to ask first, the finger alone is enough
    if (has === false && !("requestPermission" in DeviceOrientationEvent)) setGyro(true);
  }, [has]);

  useEffect(() => {
    const cv = el.current!.appendChild(document.createElement("canvas")); // a fresh one each time: a context that was let go never comes back
    const win = box.current!;
    const gl = cv.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "low-power" });
    if (!gl) return () => cv.remove();
    let gone = false;
    const stop: (() => void)[] = [];
    const shader = (type: number, code: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, code);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn("living picture:", gl.getProgramInfoLog(prog));
      return () => cv.remove();
    }
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(gl.getAttribLocation(prog, "a"));
    gl.vertexAttribPointer(gl.getAttribLocation(prog, "a"), 2, gl.FLOAT, false, 0, 0);
    const at = (n: string) => gl.getUniformLocation(prog, n);
    const [uView, uShift, uTorch, uT, uDark] = ["view", "shift", "torch", "t", "dark"].map(at);
    const L = LIVING[id];
    gl.uniform4fv(at("lamp"), Array.from({ length: 5 }, (_, i) => L.lamps?.[i] ?? [0, 0, 0, 0]).flat());
    gl.uniform3fv(at("tint"), L.tint ?? [1, 1, 1]);
    gl.uniform4fv(at("outer"), L.out ?? [0, 0, 0, 0]);
    gl.uniform1f(at("wet"), L.rain ? 1 : 0);
    gl.uniform4fv(at("cloth"), L.curtain ?? [0, 0, 0, 0]);
    gl.uniform1i(at("far"), 1);

    const load = async (src: string, unit: number, sharp: boolean) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      if (gone) return;
      let from: TexImageSource = img;
      const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
      if (img.naturalWidth > max) {
        const small = Object.assign(document.createElement("canvas"), { width: max, height: Math.round((max * img.naturalHeight) / img.naturalWidth) });
        small.getContext("2d")!.drawImage(img, 0, 0, small.width, small.height);
        from = small;
      }
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, from);
      if (sharp) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, sharp ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    };
    void Promise.all([load(`${dir}/scene-4k.webp`, 0, true), load(`${dir}/depth.webp`, 1, false)]).then(() => {
      if (gone) return;
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const size = () => {
        const k = Math.min(devicePixelRatio, 2.5);
        cv.width = Math.round(win.clientWidth * k);
        cv.height = Math.round(win.clientHeight * k);
        gl.viewport(0, 0, cv.width, cv.height);
      };
      const ro = new ResizeObserver(size);
      ro.observe(win);
      const seen = new IntersectionObserver(([e]) => (away = !e.isIntersecting));
      let away = false;
      seen.observe(win);
      // the torch points where the finger was last
      const aim = { x: 0.5, y: 0.5 };
      const now = { x: 0.5, y: 0.5, sx: 0, sy: 0, dark: bright.current ? 1 : 0.55 };
      let touched = 0;
      const point = (x: number, y: number) => {
        const r = win.getBoundingClientRect();
        aim.x = (x - r.left) / r.width;
        aim.y = (y - r.top) / r.height;
        touched = performance.now();
      };
      const mouse = (e: PointerEvent) => point(e.clientX, e.clientY);
      const touch = (e: TouchEvent) => point(e.touches[0].clientX, e.touches[0].clientY);
      win.addEventListener("pointermove", mouse);
      win.addEventListener("pointerdown", mouse);
      win.addEventListener("touchmove", touch, { passive: true });
      const start = performance.now();
      let last = 0;
      let raf = requestAnimationFrame(function draw(ms) {
        raf = requestAnimationFrame(draw);
        if (ms - last < 30 || document.hidden || away) return;
        const dt = Math.min(0.1, (ms - last) / 1000);
        last = ms;
        const t = calm ? 0 : (ms - start) / 1000;
        if (ms - touched > 6000 && !calm) { aim.x = 0.5 + 0.22 * Math.sin(t * 0.37); aim.y = 0.52 + 0.12 * Math.sin(t * 0.53); } // it wanders when nobody holds it
        const ease = 1 - Math.exp(-dt * 7);
        now.x += (aim.x - now.x) * ease;
        now.y += (aim.y - now.y) * ease;
        const wantX = lean.current.x + (now.x - 0.5) * 0.9 + (calm ? 0 : Math.sin(t * 0.45) * 0.22);
        const wantY = lean.current.y + (now.y - 0.5) * 0.7 + (calm ? 0 : Math.cos(t * 0.38) * 0.14);
        now.sx += (wantX - now.sx) * ease;
        now.sy += (wantY - now.sy) * ease;
        now.dark += ((bright.current ? 1 : 0.55) - now.dark) * (1 - Math.exp(-dt * 1.5));
        const [W, H] = [win.scrollWidth, win.scrollHeight];
        const v = [win.scrollLeft / W, win.scrollTop / H, (win.scrollLeft + win.clientWidth) / W, (win.scrollTop + win.clientHeight) / H];
        gl.uniform4f(uView, v[0], v[1], v[2], v[3]);
        gl.uniform2f(uShift, -now.sx * 0.017, now.sy * 0.012);
        gl.uniform2f(uTorch, v[0] + now.x * (v[2] - v[0]), v[1] + now.y * (v[3] - v[1]));
        gl.uniform1f(uT, t);
        gl.uniform1f(uDark, now.dark);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      });
      size();
      ready.current();
      stop.push(() => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        seen.disconnect();
        win.removeEventListener("pointermove", mouse);
        win.removeEventListener("pointerdown", mouse);
        win.removeEventListener("touchmove", touch);
      });
    }, () => undefined); // no picture, no life: the still one stays
    return () => {
      gone = true;
      stop.forEach((f) => f());
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      cv.remove();
    };
  }, [id, box, dir]);
  return <div ref={el} className="alive" aria-hidden />;
}
