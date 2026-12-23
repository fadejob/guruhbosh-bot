/** Every sound of the station is made here with WebAudio; there are no sound files. */
let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let muted = false;
try {
  muted = localStorage.getItem("escape:mute") === "1";
} catch {
  /* storage is blocked */
}

function audio(): { c: AudioContext; to: GainNode } | null {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      out = ctx.createGain();
      out.gain.value = muted ? 0 : 1;
      out.connect(ctx.destination);
    }
    if (ctx.state === "suspended") void ctx.resume();
    return { c: ctx, to: out! };
  } catch {
    return null;
  }
}
export const isMuted = () => muted;
export function setMuted(on: boolean) {
  muted = on;
  try {
    localStorage.setItem("escape:mute", on ? "1" : "0");
  } catch {
    /* storage is blocked */
  }
  if (ctx && out) out.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, 0.05);
}

let hiss: AudioBuffer | null = null;
function noise(c: AudioContext, loop = false) {
  if (!hiss) {
    hiss = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = hiss.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const n = c.createBufferSource();
  n.buffer = hiss;
  n.loop = loop;
  return n;
}
function burst(freq: number, q: number, ms: number, level: number, type: BiquadFilterType = "bandpass", delay = 0) {
  const a = audio();
  if (!a) return;
  const { c, to } = a;
  const t = c.currentTime + delay / 1000;
  const n = noise(c);
  const f = c.createBiquadFilter();
  const g = c.createGain();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  g.gain.setValueAtTime(level, t);
  g.gain.exponentialRampToValueAtTime(0.0005, t + ms / 1000);
  n.connect(f).connect(g).connect(to);
  n.start(t, Math.random());
  n.stop(t + ms / 1000 + 0.02);
}
function tone(freq: number, ms: number, level: number, type: OscillatorType = "sine", delay = 0, slide = 1) {
  const a = audio();
  if (!a) return;
  const { c, to } = a;
  const t = c.currentTime + delay / 1000;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide !== 1) o.frequency.exponentialRampToValueAtTime(freq * slide, t + ms / 1000);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(level, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0005, t + ms / 1000);
  o.connect(g).connect(to);
  o.start(t);
  o.stop(t + ms / 1000 + 0.02);
}

export const sound = {
  tick: () => burst(2600, 6, 26, 0.35),
  notch: () => (burst(1500, 4, 40, 0.5), tone(190, 60, 0.12, "triangle")),
  paper: () => burst(3400, 0.7, 170, 0.12, "highpass"),
  take: () => (tone(660, 120, 0.09, "triangle"), tone(990, 190, 0.07, "triangle", 70)),
  wrong: () => tone(130, 210, 0.16, "sawtooth", 0, 0.7),
  drawer: () => (burst(380, 1.2, 420, 0.5), tone(80, 200, 0.3, "sine", 330)),
  lock: () => (burst(1900, 5, 50, 0.6), burst(900, 3, 90, 0.7, "bandpass", 130), tone(110, 160, 0.25, "sine", 140)),
  spark: () => [0, 60, 90, 170, 260].forEach((d) => burst(5200, 1, 45, 0.5, "highpass", d)),
  power: () => (tone(45, 1500, 0.4, "sawtooth", 0, 2.1), tone(90, 1500, 0.12, "square", 0, 2.1), [900, 1300, 1700].forEach((d) => burst(700, 3, 90, 0.7, "bandpass", d))),
  boot: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 240, 0.07, "sine", i * 110)),
  found: () => [392, 523, 659].forEach((f, i) => tone(f, 420, 0.08, "triangle", i * 120)),
  door: () => (tone(52, 1600, 0.5, "sawtooth", 0, 0.7), burst(240, 1, 1500, 0.8), burst(900, 3, 120, 0.8, "bandpass", 1450)),
  message: () => (tone(880, 90, 0.05), tone(1175, 130, 0.05, "sine", 80)),
};

/** The storm outside, for as long as the game is on screen. */
export function storm(): () => void {
  const a = audio();
  if (!a) return () => undefined;
  const { c, to } = a;
  const n = noise(c, true);
  const f = c.createBiquadFilter();
  const g = c.createGain();
  const lfo = c.createOscillator();
  const depth = c.createGain();
  f.type = "lowpass";
  f.frequency.value = 420;
  lfo.frequency.value = 0.09;
  depth.gain.value = 210;
  lfo.connect(depth).connect(f.frequency);
  g.gain.setValueAtTime(0, c.currentTime);
  g.gain.linearRampToValueAtTime(0.075, c.currentTime + 3);
  n.connect(f).connect(g).connect(to);
  n.start();
  lfo.start();
  return () => {
    g.gain.setTargetAtTime(0, c.currentTime, 0.3);
    n.stop(c.currentTime + 1.5);
    lfo.stop(c.currentTime + 1.5);
  };
}

/** The receiver: noise that clears near the signal, and the repeating signal itself. */
export class Receiver {
  private n: AudioBufferSourceNode | null = null;
  private g: GainNode | null = null;
  private tone: GainNode | null = null;
  private o: OscillatorNode | null = null;
  /** strength 0..1, on: whether the tone sounds at this moment */
  set(strength: number, on: boolean) {
    const a = audio();
    if (!a) return;
    const { c, to } = a;
    if (!this.n) {
      this.n = noise(c, true);
      const f = c.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = 1700;
      f.Q.value = 0.5;
      this.g = c.createGain();
      this.g.gain.value = 0;
      this.n.connect(f).connect(this.g).connect(to);
      this.n.start();
      this.o = c.createOscillator();
      this.o.frequency.value = 720;
      this.tone = c.createGain();
      this.tone.gain.value = 0;
      this.o.connect(this.tone).connect(to);
      this.o.start();
    }
    this.g!.gain.setTargetAtTime(0.02 + 0.13 * (1 - strength), c.currentTime, 0.04);
    this.tone!.gain.setTargetAtTime(on ? 0.16 * strength : 0, c.currentTime, 0.008);
  }
  stop() {
    if (!ctx) return;
    this.g?.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    this.tone?.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
    this.n?.stop(ctx.currentTime + 0.4);
    this.o?.stop(ctx.currentTime + 0.4);
    this.n = this.g = this.tone = this.o = null;
  }
}

/** ORION speaks only where the phone has an Uzbek voice; elsewhere its words stay on the screen. */
export function speak(text: string) {
  try {
    if (muted || !("speechSynthesis" in window)) return;
    const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith("uz"));
    if (!voice) return;
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.95;
    u.pitch = 0.85;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch {
    /* no voice */
  }
}
