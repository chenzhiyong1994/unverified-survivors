import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SAMPLE_RATE = 44100;
const OUTPUT = fileURLToPath(new URL('../audio/generated/', import.meta.url));
mkdirSync(OUTPUT, { recursive: true });

function seededNoise(seed = 173) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296 * 2 - 1;
  };
}

function clamp(value) {
  return Math.max(-1, Math.min(1, value));
}

function writeWav(filename, samples) {
  const dataLength = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataLength);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataLength, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataLength, 40);
  samples.forEach((sample, index) => buffer.writeInt16LE(Math.round(clamp(sample) * 32767), 44 + index * 2));
  writeFileSync(join(OUTPUT, filename), buffer);
}

function render(duration, renderer) {
  const length = Math.floor(duration * SAMPLE_RATE);
  const samples = new Float32Array(length);
  for (let index = 0; index < length; index += 1) samples[index] = renderer(index / SAMPLE_RATE, index, length);
  return samples;
}

function envelope(t, duration, attack = 0.02, release = 0.2) {
  return Math.min(1, t / attack) * Math.min(1, (duration - t) / release);
}

function ambient() {
  const noise = seededNoise(9173);
  let lowNoise = 0;
  return render(42, (t) => {
    lowNoise += (noise() - lowNoise) * 0.004;
    const breathe = 0.72 + Math.sin(t * Math.PI / 6) * 0.18;
    const drone = Math.sin(2 * Math.PI * 43.65 * t) * 0.055
      + Math.sin(2 * Math.PI * 55 * t + Math.sin(t * 0.13)) * 0.035
      + Math.sin(2 * Math.PI * 65.41 * t) * 0.018;
    const electric = Math.sin(2 * Math.PI * 100 * t) * 0.007 * (0.6 + Math.sin(t * 0.41) * 0.4);
    const pulsePhase = t % 8.4;
    const ping = pulsePhase < 1.8
      ? Math.sin(2 * Math.PI * (610 - pulsePhase * 38) * pulsePhase) * Math.exp(-pulsePhase * 2.5) * 0.035
      : 0;
    const rain = lowNoise * 0.055 + noise() * 0.006;
    return (drone * breathe + electric + ping + rain) * envelope(t, 42, 2.5, 3.5);
  });
}

function click() {
  const noise = seededNoise(22);
  return render(0.11, (t) => {
    const env = Math.exp(-t * 48);
    return (Math.sin(2 * Math.PI * 920 * t) * 0.3 + noise() * 0.16) * env;
  });
}

function powerCycle() {
  const noise = seededNoise(130);
  let filtered = 0;
  return render(1.55, (t) => {
    filtered += (noise() - filtered) * 0.08;
    const frequency = 120 - t * 58;
    const hum = Math.sin(2 * Math.PI * frequency * t + Math.sin(t * 12) * 0.7) * 0.24;
    const crackle = filtered * 0.16 * Math.exp(-t * 2.1);
    return (hum + crackle) * envelope(t, 1.55, 0.01, 0.65);
  });
}

function alert() {
  return render(1.18, (t) => {
    const gate = Math.floor(t / 0.18) % 2 === 0 ? 1 : 0.12;
    const tone = Math.sin(2 * Math.PI * 410 * t) * 0.22 + Math.sin(2 * Math.PI * 205 * t) * 0.09;
    return tone * gate * envelope(t, 1.18, 0.015, 0.16);
  });
}

function lock() {
  const noise = seededNoise(88);
  return render(0.82, (t) => {
    const thud = Math.sin(2 * Math.PI * (82 - t * 28) * t) * Math.exp(-t * 7) * 0.48;
    const metal = Math.sin(2 * Math.PI * 780 * t) * Math.exp(-t * 13) * 0.16;
    return thud + metal + noise() * Math.exp(-t * 25) * 0.08;
  });
}

function revealHuman() {
  return render(1.25, (t) => {
    const first = Math.sin(2 * Math.PI * 293.66 * t) * 0.13;
    const second = Math.sin(2 * Math.PI * 440 * t) * 0.1 * Math.min(1, t * 2);
    return (first + second) * envelope(t, 1.25, 0.06, 0.52);
  });
}

function revealMimic() {
  const noise = seededNoise(401);
  let filtered = 0;
  return render(1.48, (t) => {
    filtered += (noise() - filtered) * 0.025;
    const wobble = Math.sin(2 * Math.PI * (73 + Math.sin(t * 19) * 8) * t) * 0.25;
    const dissonance = Math.sin(2 * Math.PI * 109.5 * t) * 0.15;
    return (wobble + dissonance + filtered * 0.13) * envelope(t, 1.48, 0.02, 0.58);
  });
}

const tracks = {
  'shelter-ambient.wav': ambient(),
  'ui-click.wav': click(),
  'power-cycle.wav': powerCycle(),
  'alert.wav': alert(),
  'lock.wav': lock(),
  'reveal-human.wav': revealHuman(),
  'reveal-mimic.wav': revealMimic(),
};

Object.entries(tracks).forEach(([filename, samples]) => writeWav(filename, samples));
console.log(`Generated ${Object.keys(tracks).length} original WAV files in audio/generated.`);
