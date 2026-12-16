// The scene plan: how long each scene lasts at least, and when each group of sentences starts (seconds into
// the scene). A voice that is longer than planned pushes the later groups and the end of its scene back.
export const FPS = 30;
export const PLAN = [
  { id: "S01", min: 3.6, say: [[1, 1.3]] },
  { id: "S02", min: 9.6, say: [[1, 0.5], [1, 4.9]] },
  { id: "S03", min: 9.6, say: [[1, 0.3]] },
  { id: "S04", min: 10.2, say: [[1, 0.5], [1, 3.1]] },
  { id: "S05", min: 10.4, say: [[1, 0.35], [1, 3.4], [1, 8.0]] },
  { id: "S06", min: 14.4, say: [[2, 0.5], [1, 5.3], [1, 11.0]] },
  { id: "S07", min: 14.6, say: [[1, 0.5], [1, 5.0], [1, 11.4]] },
  { id: "S08", min: 14.8, say: [[1, 0.5], [1, 5.3], [1, 9.6]] },
  { id: "S09", min: 12.4, say: [[2, 0.4], [1, 7.2]] },
  { id: "S10", min: 21.8, say: [[1, 0.4], [1, 2.4], [1, 7.2], [1, 11.2], [1, 14.2]] },
  { id: "S11", min: 12.2, say: [[1, 0.4], [1, 3.2], [1, 7.2]] },
  { id: "S12", min: 12, say: [[4, 0.4]] },
  { id: "S13", min: 10, say: [[2, 0.5]] },
  { id: "S14", min: 10.6, say: [[1, 0.6], [2, 5.9]] },
];
