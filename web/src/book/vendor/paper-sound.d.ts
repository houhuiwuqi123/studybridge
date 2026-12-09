/** paper-sound.js（papercraft，MIT）里图画书用到的部分 */
export class PaperSound {
  constructor(opts?: { spacing?: number; spacingJitter?: number; maxVoices?: number; falloff?: number; volume?: number; groupWindow?: number });
  volume: number;
  unlock(): AudioContext;
  setMuted(m: boolean): void;
  flap(opts?: { size?: number; up?: boolean; pan?: number; distance?: number; seed?: number | null; key?: string | null }): boolean;
}
