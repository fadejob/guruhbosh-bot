/** Where things stand in the pictures, as [left, top, right, bottom] in parts of the picture. Written by scripts/escape-art together with the renders. */
export type Rect = [number, number, number, number];
export const RECT = {
  "archive": { globe: [0.2079, 0.4993, 0.3162, 0.8354] as Rect, desk: [0.3706, 0.6663, 0.6674, 0.7895] as Rect, lamp: [0.3999, 0.544, 0.4372, 0.5857] as Rect, wallmap: [0.4457, 0.2159, 0.5844, 0.5266] as Rect, orrery: [0.6481, 0.4004, 0.7678, 0.6378] as Rect },
  "workshop": { cabinet: [0.1218, 0.3508, 0.2523, 0.8251] as Rect, panel: [0.3811, 0.3029, 0.5404, 0.5878] as Rect, generator: [0.6449, 0.5402, 0.9311, 0.8988] as Rect, door: [0.7846, 0.3236, 0.9245, 0.7884] as Rect },
  "dome": { telescope: [0.4261, 0.2602, 0.6374, 0.9099] as Rect, atlas: [0.1014, 0.6823, 0.2645, 0.8903] as Rect },
  "control": { radio: [0.0825, 0.4072, 0.2702, 0.6485] as Rect, orion: [0.4, 0.4262, 0.5481, 0.6467] as Rect, telegraph: [0.2993, 0.6181, 0.3735, 0.661] as Rect, exit: [0.7144, 0.2251, 0.9105, 0.7908] as Rect },
  "c-wall": { niche: [0.2982, 0.3906, 0.7018, 0.6302] as Rect, nail: [0.5, 0.045, 0.5, 0.045] as Rect },
  "c-globe": { sphere: [0.2224, 0.0819, 0.7668, 0.5175] as Rect, drawer: [0.3273, 0.8805, 0.6568, 0.8988] as Rect },
  "c-orrery": { disc: [0.1757, 0.11, 0.8193, 0.6257] as Rect },
  "c-orrery-open": { disc: [0.1741, 0.1139, 0.815, 0.6253] as Rect, drawer: [0.2389, 0.7892, 0.7594, 0.8845] as Rect },
  "c-cabinet": { lock: [0.4784, 0.5356, 0.5216, 0.5701] as Rect },
  "c-cabinet-open": { shelves: [0.1661, 0.0722, 0.833, 0.7227] as Rect },
  "c-panel": { grid: [0.1142, 0.1173, 0.8858, 0.7346] as Rect },
  "c-atlas": { page: [0.1255, 0.2891, 0.5, 0.7455] as Rect },
  "c-radio": { scale: [0.1369, 0.4323, 0.8626, 0.5504] as Rect, meter: [0.1161, 0.6167, 0.3436, 0.7392] as Rect, knob: [0.454, 0.6261, 0.7414, 0.8555] as Rect, speaker: [0.1983, 0.0638, 0.8011, 0.2725] as Rect },
  "c-morse": { knob: [0.2835, 0.5261, 0.5368, 0.5857] as Rect },
  "c-exit": { lamps: [0.3337, 0.0805, 0.6663, 0.0805] as Rect, lampr: [0.4664, 0.0536, 0.5337, 0.1073] as Rect, wheel: [0.3641, 0.43, 0.6361, 0.6477] as Rect, key: [0.2855, 0.5326, 0.2855, 0.5326] as Rect, slot: [0.7141, 0.4671, 0.7143, 0.61] as Rect },
};
