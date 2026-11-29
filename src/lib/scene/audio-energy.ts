/**
 * Energia do áudio por janelas curtas (RMS em dBFS), calculada no navegador sobre o áudio
 * mixado da linha do tempo. Usada na R3 para não legendar silêncio (o Whisper às vezes
 * "ouve" frases em trechos mudos ou só com ruído) e base da detecção de silêncio da R4.
 * Puro: recebe amostras, devolve números.
 */

/** Piso: silêncio digital vira este valor, não -Infinity. */
export const SILENCE_FLOOR_DB = -100;

export type EnergyFrames = {
  /** dBFS de cada janela. */
  db: Float32Array;
  /** Segundos por janela. */
  frameSec: number;
};

/** RMS em dBFS de janelas consecutivas de `frameSec` (padrão 20 ms). */
export function frameEnergy(samples: Float32Array, sampleRate: number, frameSec = 0.02): EnergyFrames {
  if (!(sampleRate > 0) || !(frameSec > 0)) throw new Error("Taxa de amostragem e janela devem ser positivas.");
  const size = Math.max(1, Math.round(sampleRate * frameSec));
  const count = Math.ceil(samples.length / size);
  const db = new Float32Array(count);
  for (let frame = 0; frame < count; frame += 1) {
    const from = frame * size;
    const to = Math.min(samples.length, from + size);
    let sum = 0;
    for (let i = from; i < to; i += 1) sum += samples[i] * samples[i];
    const rms = Math.sqrt(sum / Math.max(1, to - from));
    db[frame] = rms > 0 ? Math.max(SILENCE_FLOOR_DB, 20 * Math.log10(rms)) : SILENCE_FLOOR_DB;
  }
  return { db, frameSec: size / sampleRate };
}

/** Maior energia (dBFS) entre `start` e `end` segundos. */
export function peakDb(energy: EnergyFrames, start: number, end: number): number {
  const from = Math.max(0, Math.floor(start / energy.frameSec));
  const to = Math.min(energy.db.length, Math.max(from + 1, Math.ceil(end / energy.frameSec)));
  let peak = SILENCE_FLOOR_DB;
  for (let i = from; i < to; i += 1) if (energy.db[i] > peak) peak = energy.db[i];
  return peak;
}

/**
 * Fração do tempo com som acima de `thresholdDb`. Abaixo de ~2% não há fala a transcrever
 * (vídeo mudo, só ruído de fundo), e a legenda fica com o roteiro.
 */
export function activeRatio(energy: EnergyFrames, thresholdDb: number): number {
  if (energy.db.length === 0) return 0;
  let active = 0;
  for (const value of energy.db) if (value > thresholdDb) active += 1;
  return active / energy.db.length;
}
