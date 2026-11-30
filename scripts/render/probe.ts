/**
 * Lê o MP4 gerado no Node (Mediabunny, só leitura do contêiner, sem decodificar): o worker
 * confere o arquivo de verdade em vez de confiar no que a página relatou.
 */
import { ALL_FORMATS, BufferSource, Input } from "mediabunny";
import type { RenderProbe } from "../../src/lib/factory/render.ts";

export async function probeMp4(bytes: Uint8Array): Promise<RenderProbe> {
  const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    const stats = video ? await video.computePacketStats() : null;
    return {
      sizeBytes: bytes.byteLength,
      durationSeconds: await input.computeDuration(),
      width: video ? await video.getDisplayWidth() : 0,
      height: video ? await video.getDisplayHeight() : 0,
      videoCodec: video ? await video.getCodec() : null,
      frames: stats?.packetCount ?? 0,
      audioCodec: audio ? await audio.getCodec() : null,
      audioSampleRate: audio ? await audio.getSampleRate() : null,
    };
  } finally {
    input.dispose();
  }
}
