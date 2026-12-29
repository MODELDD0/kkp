export interface GameVersionInfo {
  id: number;
  label: string;
}

export const GAME_VERSIONS: readonly GameVersionInfo[] = [
  { id: 30, label: "GALAXY WAVE DELTA" },
  { id: 29, label: "GALAXY WAVE" },
  { id: 28, label: "FUZZ-UP" },
  { id: 27, label: "HIGH-VOLTAGE" },
  { id: 26, label: "NEX+AGE" },
  { id: 25, label: "EXCHAIN" },
  { id: 24, label: "Matixx" },
  { id: 23, label: "Tri-Boost Re:EVOLVE" },
  { id: 22, label: "Tri-Boost" },
  { id: 21, label: "OverDrive" },
  { id: 20, label: "GITADORA" },
  { id: 19, label: "XG3" },
  { id: 18, label: "XG2 Groove to Live" },
  { id: 17, label: "XG" },
  { id: 16, label: "V6 BLAZING!!!!" },
  { id: 15, label: "V5 Rock to Infinity" },
  { id: 14, label: "V4 Яock×Rock" },
  { id: 13, label: "V3" },
  { id: 12, label: "V2" },
  { id: 11, label: "V" },
  { id: 10, label: "GF 11th / dm 10th" },
  { id: 9, label: "GF 10th / dm 9th" },
  { id: 8, label: "GF 9th / dm 8th" },
  { id: 7, label: "GF 8th / dm 7th" },
  { id: 6, label: "GF 7th / dm 6th" },
  { id: 5, label: "GF 6th / dm 5th" },
  { id: 4, label: "GF 5th / dm 4th" },
  { id: 3, label: "GF 4th / dm 3rd" },
  { id: 2, label: "GF 3rd / dm 2nd" },
  { id: 1, label: "GF 2nd / dm 1st" },
  { id: 0, label: "GF 1stMIX" },
];

export const VALID_VERSION_IDS = new Set(GAME_VERSIONS.map((item) => String(item.id)));
