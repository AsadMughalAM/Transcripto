/** Scene starts in seconds. The music is 120 BPM, so whole even seconds fall on a bar. */
export const FPS = 30;
export const SCENES = {
  opening: 0,
  intro: 6,
  upload: 12,
  processing: 20.4,
  speech: 24,
  results: 32,
  benefits: 44,
  outro: 52,
  end: 58,
};
export const DURATION = SCENES.end * FPS;
export const f = (seconds: number) => Math.round(seconds * FPS);
