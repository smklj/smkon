/**
 * Ferramentas do teste de fumaça do render (R6), só no navegador headless do teste:
 * - gera vídeos de teste com o NÚMERO DO QUADRO gravado em barras (12 colunas = 12 bits:
 *   10 do quadro, 2 do vídeo de origem), para conferir cada quadro do MP4 renderizado;
 * - lê as barras de cada quadro do MP4 de saída.
 * Nenhum arquivo de terceiros: os vídeos nascem aqui.
 */
import * as mb from "mediabunny";

const BITS = 12;

function drawCode(ctx: CanvasRenderingContext2D, width: number, height: number, code: number) {
  const column = width / BITS;
  for (let bit = 0; bit < BITS; bit += 1) {
    ctx.fillStyle = (code >> bit) & 1 ? "#ffffff" : "#000000";
    ctx.fillRect(Math.floor(bit * column), 0, Math.ceil(column), height);
  }
}

/** Lê o código pela maioria de 7 linhas em cada coluna (textos da camada de cima tampam algumas). */
function readCode(ctx: CanvasRenderingContext2D, width: number, height: number): number {
  const column = width / BITS;
  const data = ctx.getImageData(0, 0, width, height).data;
  let code = 0;
  for (let bit = 0; bit < BITS; bit += 1) {
    const x = Math.floor(bit * column + column / 2);
    let votes = 0;
    for (let row = 1; row <= 7; row += 1) {
      const y = Math.floor((height * row) / 8);
      const i = (y * width + x) * 4;
      if ((data[i] + data[i + 1] + data[i + 2]) / 3 > 127) votes += 1;
    }
    if (votes >= 4) code |= 1 << bit;
  }
  return code;
}

declare global {
  interface Window {
    smokeMakeClip: (spec: { source: number; frames: number; width: number; height: number; tone: boolean; uploadUrl: string }) => Promise<number>;
    smokeReadFrames: (url: string) => Promise<Array<{ timestamp: number; code: number }>>;
    smokeAudioLevels: (url: string, windowSeconds: number) => Promise<number[]>;
  }
}

window.smokeMakeClip = async ({ source, frames, width, height, tone, uploadUrl }) => {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d") as unknown as CanvasRenderingContext2D;
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() });
  const video = new mb.CanvasSource(canvas as unknown as HTMLCanvasElement, { codec: "avc", quality: new mb.Quality({ bitrate: 6_000_000 }), keyFrameInterval: 1 });
  output.addVideoTrack(video, { frameRate: 30 });
  const audioCodec = (await mb.canEncodeAudio("opus")) ? "opus" : null;
  const audio = tone && audioCodec ? new mb.AudioBufferSource({ codec: audioCodec, quality: mb.QUALITY_HIGH }) : null;
  if (audio) output.addAudioTrack(audio);
  await output.start();
  for (let frame = 0; frame < frames; frame += 1) {
    drawCode(ctx, width, height, frame | (source << 10));
    await video.add(frame / 30, 1 / 30);
  }
  if (audio) {
    const rate = 48_000;
    const buffer = new AudioBuffer({ length: Math.round((frames / 30) * rate), numberOfChannels: 2, sampleRate: rate });
    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < data.length; i += 1) data[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / rate);
    }
    await audio.add(buffer);
  }
  await output.finalize();
  const bytes = (output.target as InstanceType<typeof mb.BufferTarget>).buffer!;
  const response = await fetch(uploadUrl, { method: "PUT", body: bytes });
  if (!response.ok) throw new Error(`upload do clipe falhou (${response.status})`);
  return bytes.byteLength;
};

window.smokeReadFrames = async (url) => {
  const input = new mb.Input({ source: new mb.UrlSource(url), formats: mb.ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error("MP4 sem vídeo");
  const width = await track.getDisplayWidth();
  const height = await track.getDisplayHeight();
  const sink = new mb.CanvasSink(track, { poolSize: 1 });
  const out: Array<{ timestamp: number; code: number }> = [];
  for await (const wrapped of sink.canvases()) {
    const ctx = (wrapped.canvas as HTMLCanvasElement).getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
    out.push({ timestamp: wrapped.timestamp, code: readCode(ctx, width, height) });
  }
  input.dispose();
  return out;
};

/** RMS (0–1) do áudio decodificado em janelas: confere que o som de cada clipe está no lugar. */
window.smokeAudioLevels = async (url, windowSeconds) => {
  const input = new mb.Input({ source: new mb.UrlSource(url), formats: mb.ALL_FORMATS });
  const track = await input.getPrimaryAudioTrack();
  if (!track) throw new Error("MP4 sem áudio");
  const sink = new mb.AudioBufferSink(track);
  const sums: number[] = [];
  const counts: number[] = [];
  for await (const { buffer, timestamp } of sink.buffers()) {
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) {
      const t = timestamp + i / buffer.sampleRate;
      if (t < 0) continue;
      const w = Math.floor(t / windowSeconds);
      sums[w] = (sums[w] ?? 0) + data[i] * data[i];
      counts[w] = (counts[w] ?? 0) + 1;
    }
  }
  input.dispose();
  return sums.map((sum, w) => Math.sqrt(sum / counts[w]));
};
