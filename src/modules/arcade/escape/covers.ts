/** What everybody may know about the escape rooms before and during the game: no answers here, the phone reads this file. */
export const PART_IDS = ["qutb-7"] as const;
export type PartId = (typeof PART_IDS)[number];
export const PARTS: Record<PartId, { no: number; name: string; motto: string; blurb: string; level: string; minutes: number; cover: string }> = {
  "qutb-7": {
    no: 1,
    name: "QUTB-7: So'nggi signal",
    motto: "Tashlandiq rasadxona. Bo'ron. 22 daqiqa.",
    blurb: "Eshik ortingizdan qulflandi. Chiqish yo'lini faqat birga topasiz.",
    level: "O'rtacha",
    minutes: 22,
    cover: "/play/escape/qutb-7/cover.webp",
  },
};

export type RoomId = "archive" | "workshop" | "dome" | "control";
export const ROOM_IDS: RoomId[] = ["archive", "workshop", "dome", "control"];
export const ROOM_NAMES: Record<RoomId, string> = { archive: "Arxiv", workshop: "Ustaxona", dome: "Gumbaz", control: "Boshqaruv" };

export type SpotId = "desk" | "globe" | "wall" | "orrery" | "cabinet" | "panel" | "telescope" | "atlas" | "orion" | "radio" | "telegraph" | "exit";
export const SPOTS: Record<SpotId, { room: RoomId; name: string }> = {
  desk: { room: "archive", name: "Yozuv stoli" },
  globe: { room: "archive", name: "Globus" },
  wall: { room: "archive", name: "Devor xaritasi" },
  orrery: { room: "archive", name: "Uch halqali asbob" },
  cabinet: { room: "workshop", name: "Temir shkaf" },
  panel: { room: "workshop", name: "Taqsimot qutisi" },
  telescope: { room: "dome", name: "Teleskop" },
  atlas: { room: "dome", name: "Kuzatuv daftari" },
  orion: { room: "control", name: "ORION terminali" },
  radio: { room: "control", name: "Radio" },
  telegraph: { room: "control", name: "Telegraf kaliti" },
  exit: { room: "control", name: "Asosiy chiqish" },
};

export type ItemId = "lens" | "map_a" | "map_b" | "map_c" | "map" | "key" | "blueprint" | "cables";
export const ITEMS: Record<ItemId, { name: string; about: string }> = {
  lens: { name: "Mis lupa", about: "Mayda yozuvlarni o'qish uchun" },
  map_a: { name: "Xarita bo'lagi", about: "Bir cheti yirtilgan" },
  map_b: { name: "Xarita bo'lagi", about: "Ikki cheti yirtilgan" },
  map_c: { name: "Xarita bo'lagi", about: "Bir cheti yirtilgan" },
  map: { name: "Yulduz xaritasi", about: "Uch bo'lakdan tiklandi" },
  key: { name: "Jez kalit", about: "Og'ir, tishlari butun" },
  blueprint: { name: "Elektr chizmasi", about: "Kim kimga ulanishi ko'rsatilgan" },
  cables: { name: "Kabellar", about: "3 ta to'g'ri, 2 ta uch tomonli" },
};

/** The distribution board: 5 by 5, with the machines standing on it. */
export const GRID = 5;
export const DEVICES = { generator: [0, 2], radio: [2, 0], telescope: [4, 2], door: [3, 4] } as const;
export type DeviceId = keyof typeof DEVICES;
export const DEVICE_NAMES: Record<DeviceId, string> = { generator: "Generator", radio: "Radio", telescope: "Teleskop", door: "Eshik" };

/** The restored map is this large; its pieces are moved in the same units. */
export const MAP_SIZE = { w: 1800, h: 1200 };
export const PIECE_IDS = ["map_a", "map_b", "map_c"] as const;
export type PieceId = (typeof PIECE_IDS)[number];
/** Table on which the map is put together, a little larger than the map. */
export const TABLE = { w: 2200, h: 2300 };

export type Sign = "crescent" | "star" | "cross" | "sun" | "triangle" | "hourglass" | "arrow" | "ring";
/** What is engraved on the rings, clockwise from the top. */
export const RINGS: Sign[][] = [
  ["crescent", "star", "cross", "sun", "triangle", "hourglass", "arrow", "ring"],
  ["sun", "triangle", "ring", "arrow", "star", "crescent", "cross", "hourglass"],
  ["hourglass", "cross", "arrow", "ring", "crescent", "sun", "star", "triangle"],
];

/** The sky is this wide and one high; the eyepiece shows a circle of `VIEW / zoom` around its middle. */
export const SKY = { w: 1.5, h: 1, view: 0.36, zoom: [1, 4] } as const;
/** Where the four stars of the map stand in the eyepiece, in parts of its radius. */
export const TEMPLATE: [number, number][] = [[-0.64, 0.44], [-0.51, -0.22], [0.22, 0.085], [0.64, -0.44]];

export const BAND = { from: 88, to: 104 } as const;
export const HINT_COST = [10, 20, 30];
export type StageId = "archive" | "workshop" | "dome" | "control" | "exit";
