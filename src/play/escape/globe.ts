/** A lit globe in one small shader: the whole sphere is worked out in the fragment, so there is no model and no library. */
const VERT = "attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.,1.);}";
const FRAG = `precision highp float;varying vec2 v;uniform sampler2D t;uniform vec2 a;uniform float px;
void main(){float r=length(v);if(r>1.)discard;vec3 n=vec3(v,sqrt(1.-r*r));
float c=cos(a.y),s=sin(a.y);vec3 q=vec3(n.x,n.y*c-n.z*s,n.y*s+n.z*c);
float lon=atan(q.x,q.z)+a.x,lat=asin(clamp(q.y,-1.,1.));
vec2 uv=vec2(fract(lon/6.2831853+.5),.5-lat/3.1415926);
vec2 e1=vec2(.0003,.0006);vec3 k=(texture2D(t,uv+e1).rgb+texture2D(t,uv-e1).rgb+texture2D(t,uv+vec2(e1.x,-e1.y)).rgb+texture2D(t,uv+vec2(-e1.x,e1.y)).rgb)*.25;k=pow(k,vec3(2.2));
vec3 l=normalize(vec3(-.55,.62,.62)),b=normalize(vec3(.85,.35,.25));
float d=max(dot(n,l),0.),e=max(dot(n,b),0.);
vec3 h=normalize(l+vec3(0.,0.,1.));float g=pow(max(dot(n,h),0.),60.)*.32;
vec3 o=k*(vec3(1.25,.92,.62)*d+vec3(.16,.24,.4)*e+vec3(.035,.045,.05))+vec3(1.,.82,.55)*g;
o*=.45+.55*smoothstep(0.,.55,n.z);o=pow(o,vec3(1./2.2));
gl_FragColor=vec4(o,1.)*(1.-smoothstep(1.-px,1.,r));}`;

export interface Globe { draw(lon: number, tilt: number): void; stop(): void }
/** Null when the phone has no WebGL; the caller then shows a flat map instead. */
export function globe(el: HTMLCanvasElement, src: string, onReady: () => void): Globe | null {
  const gl = el.getContext("webgl", { premultipliedAlpha: true, antialias: false });
  if (!gl) return null;
  const p = gl.createProgram()!;
  for (const [type, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, text);
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
  gl.useProgram(p);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(p, "p");
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const angle = gl.getUniformLocation(p, "a");
  const px = gl.getUniformLocation(p, "px");
  let ready = false;
  let dead = false;
  const img = new Image();
  img.onload = () => {
    if (dead) return;
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
    // no mipmaps: the seam where the longitude jumps would show as a line
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    ready = true;
    onReady();
  };
  img.src = src;
  return {
    draw(lon, tilt) {
      if (!ready || gl.isContextLost()) return;
      const size = Math.round(el.clientWidth * Math.min(3, devicePixelRatio || 1));
      if (el.width !== size) el.width = el.height = size;
      gl.viewport(0, 0, size, size);
      gl.uniform2f(angle, (lon * Math.PI) / 180, (tilt * Math.PI) / 180);
      gl.uniform1f(px, 3 / size);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    stop() {
      dead = true;
    },
  };
}
