import type { StoryState } from './story';

export interface Settings {
  master: number;
  music: number;
  sfx: number;
  shake: number; // 0..1
  flashes: boolean;
}

export interface SaveData {
  v: 1;
  gems: number;
  upgrades: Record<string, number>;
  story: StoryState;
  settings: Settings;
  stats: { runs: number; kills: number; bestRegion: number; clears: number; bestTime: number };
  seenOpening: boolean;
  seenBoss: string[];
}

const KEY = 'swordkill.save.v1';

export function freshSave(): SaveData {
  return {
    v: 1,
    gems: 0,
    upgrades: {},
    story: { deaths: 0, furthest: 0, bossesDown: [], cleared: false, seen: [] },
    settings: { master: 0.8, music: 0.55, sfx: 0.8, shake: 1, flashes: true },
    stats: { runs: 0, kills: 0, bestRegion: 0, clears: 0, bestTime: 0 },
    seenOpening: false,
    seenBoss: [],
  };
}

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return freshSave();
    const d = JSON.parse(raw) as Partial<SaveData>;
    const f = freshSave();
    return {
      ...f,
      ...d,
      story: { ...f.story, ...(d.story ?? {}) },
      settings: { ...f.settings, ...(d.settings ?? {}) },
      stats: { ...f.stats, ...(d.stats ?? {}) },
      upgrades: { ...(d.upgrades ?? {}) },
      seenBoss: d.seenBoss ?? [],
    } as SaveData;
  } catch {
    return freshSave();
  }
}

export function hasSave(): boolean {
  try {
    return !!localStorage.getItem(KEY);
  } catch {
    return false;
  }
}

export function writeSave(s: SaveData) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage full or blocked: the run still plays */
  }
}

export function wipeSave() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
