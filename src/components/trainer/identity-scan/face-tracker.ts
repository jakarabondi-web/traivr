"use client";

export type TrackedFace = { box: { x: number; y: number; w: number; h: number }; points: Array<{ x: number; y: number }> };

let ready: Promise<(canvas: HTMLCanvasElement) => Promise<TrackedFace[]>> | null = null;

/**
 * Follows a face in the camera picture, on the trainer's own device, only to
 * guide them. No face comparison happens here and nothing is sent.
 */
export function faceTracker() {
  ready ??= (async () => {
    const api = await import("@vladmandic/face-api");
    const tf = api.tf as unknown as { setBackend(n: string): Promise<boolean>; ready(): Promise<void> };
    if (!(await tf.setBackend("webgl").catch(() => false))) await tf.setBackend("cpu");
    await tf.ready();
    await Promise.all([
      api.nets.tinyFaceDetector.loadFromUri("/vendor/identity/faces"),
      api.nets.faceLandmark68Net.loadFromUri("/vendor/identity/faces"),
    ]);
    const options = new api.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.4 });
    return async (canvas: HTMLCanvasElement) => {
      const found = await api.detectAllFaces(canvas, options).withFaceLandmarks();
      return found.map((f) => ({
        box: { x: f.detection.box.x, y: f.detection.box.y, w: f.detection.box.width, h: f.detection.box.height },
        points: f.landmarks.positions.map((p) => ({ x: p.x, y: p.y })),
      }));
    };
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}
