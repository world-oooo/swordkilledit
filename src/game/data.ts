// Game content: regions, swords, enemies, bosses, equipment, upgrades.

export type RegionId = 'forest' | 'ruins' | 'swamp' | 'volcano' | 'castle';
export type Behavior = 'chase' | 'charge' | 'tank' | 'shoot' | 'hop' | 'phase' | 'lob' | 'shell' | 'brute' | 'blink';

export interface Region {
  id: RegionId;
  index: number;
  name: string;
  sub: string;
  ambient: [number, number, number];
  clear: [number, number, number];
  tint: [number, number, number];
  saturation: number;
  mobs: [string, string];
  boss: string;
  music: string;
  particle: 'leaves' | 'ash' | 'spores' | 'embers' | 'void';
  obstacles: string[]; // solid props
  breakables: string[];
  decor: string[]; // walkable decals / small props
  lights: string[]; // props that emit light
  lightColor: [number, number, number];
}

export const REGIONS: Region[] = [
  {
    id: 'forest', index: 0, name: '속삭이는 숲', sub: '첫 번째 심지가 불탄 자리',
    ambient: [0.42, 0.5, 0.52], clear: [0.06, 0.09, 0.07], tint: [1.0, 1.02, 0.98], saturation: 1.08,
    mobs: ['goblin', 'wolf'], boss: 'grok', music: 'forest', particle: 'leaves',
    obstacles: ['forest.boulder', 'forest.log', 'forest.thorns', 'forest.bush', 'forest.mushroom', 'forest.shrine', 'forest.deadtree'],
    breakables: ['forest.crate', 'forest.barrel'], decor: ['forest.decal0', 'forest.decal1', 'forest.decal2', 'forest.decal3', 'forest.decal4', 'forest.decal5'],
    lights: ['forest.torch'], lightColor: [1, 0.62, 0.3],
  },
  {
    id: 'ruins', index: 1, name: '함락된 성벽도시 할데른', sub: '맹세를 저버린 왕국의 마지막 성벽',
    ambient: [0.4, 0.42, 0.55], clear: [0.06, 0.06, 0.09], tint: [0.98, 0.99, 1.04], saturation: 0.92,
    mobs: ['hollow', 'archer'], boss: 'raven', music: 'ruins', particle: 'ash',
    obstacles: ['ruins.pillar', 'ruins.rubble', 'ruins.cart', 'ruins.statue', 'ruins.well', 'ruins.sandbags', 'ruins.fountain', 'ruins.rack'],
    breakables: ['ruins.crate', 'ruins.barrel'], decor: ['ruins.decal0', 'ruins.decal1', 'ruins.decal2', 'ruins.decal3', 'ruins.decal4', 'ruins.decal5'],
    lights: ['ruins.lamp', 'ruins.candles'], lightColor: [1, 0.7, 0.4],
  },
  {
    id: 'swamp', index: 2, name: '침묵의 늪', sub: '결계를 붙든 사제가 가라앉은 호수',
    ambient: [0.34, 0.48, 0.42], clear: [0.04, 0.08, 0.07], tint: [0.96, 1.04, 0.98], saturation: 0.95,
    mobs: ['slime', 'wraith'], boss: 'niren', music: 'swamp', particle: 'spores',
    obstacles: ['swamp.tree', 'swamp.stump', 'swamp.mushroom', 'swamp.cauldron', 'swamp.bones', 'swamp.idol', 'swamp.boat', 'swamp.reeds'],
    breakables: ['swamp.crate', 'swamp.barrel'], decor: ['swamp.decal0', 'swamp.decal1', 'swamp.decal2', 'swamp.decal3', 'swamp.decal4', 'swamp.decal5'],
    lights: ['swamp.lantern', 'swamp.fungi'], lightColor: [0.55, 1, 0.6],
  },
  {
    id: 'volcano', index: 3, name: '칼데라 화구', sub: '첫 등불기사를 태워 나른 고룡의 둥지',
    ambient: [0.5, 0.36, 0.32], clear: [0.09, 0.04, 0.03], tint: [1.05, 0.98, 0.94], saturation: 1.05,
    mobs: ['imp', 'gargoyle'], boss: 'caldera', music: 'volcano', particle: 'embers',
    obstacles: ['volcano.crystal', 'volcano.column', 'volcano.skull', 'volcano.ribs', 'volcano.boulder', 'volcano.sword', 'volcano.gold', 'volcano.vent', 'volcano.egg'],
    breakables: ['volcano.crate', 'volcano.barrel'], decor: ['volcano.decal0', 'volcano.decal1', 'volcano.decal2', 'volcano.decal3', 'volcano.decal4', 'volcano.decal5'],
    lights: ['volcano.brazier'], lightColor: [1, 0.5, 0.2],
  },
  {
    id: 'castle', index: 4, name: '흑요성', sub: '천 년 동안 한 사람이 밤을 품은 곳',
    ambient: [0.36, 0.32, 0.48], clear: [0.05, 0.03, 0.07], tint: [1.0, 0.97, 1.05], saturation: 0.95,
    mobs: ['knight', 'fiend'], boss: 'baldak', music: 'castle', particle: 'void',
    obstacles: ['castle.pillar', 'castle.candelabra', 'castle.armor', 'castle.cage', 'castle.coffin', 'castle.banner', 'castle.gargoyle', 'castle.books', 'castle.skulls', 'castle.chandelier'],
    breakables: ['castle.crate'], decor: ['castle.decal0', 'castle.decal1', 'castle.decal2', 'castle.decal3', 'castle.decal4', 'castle.decal5'],
    lights: ['castle.brazier'], lightColor: [0.75, 0.45, 1],
  },
];

export interface SwordDef {
  id: number;
  frame: string;
  name: string;
  lore: string;
  dmg: number;
  rate: number; // swings per second
  range: number; // px from player centre
  arc: number; // radians
  color: [number, number, number];
  wave?: { dmg: number; speed: number; range: number };
  burn?: number; // dps for 2s
  heal?: boolean;
}

export const SWORDS: SwordDef[] = [
  { id: 0, frame: 'sword0', name: '연습용 목검', lore: '세계수의 마지막 가지를 서툰 손으로 깎은 목검. 손잡이에 베인 피가 배어 있고, 금 간 틈으로 아직 온기가 새어 나온다.', dmg: 3, rate: 2.3, range: 40, arc: 1.9, color: [1, 0.62, 0.3] },
  { id: 1, frame: 'sword1', name: '녹슨 철검', lore: '그록이 삼켰던 숲의 심지가 돌아오자 목검 껍질이 갈라졌다. 안에는 천 년 전 첫 등불기사가 쓰던 쇠가 숨어 있었다.', dmg: 5, rate: 2.4, range: 44, arc: 2.0, color: [1, 0.55, 0.3] },
  { id: 2, frame: 'sword2', name: '기사단의 강철검', lore: '등불기사단장 레이븐의 검. 서른 해 전 흑요성 문 앞에서 한 번 내려놓았던 검이다. 그는 이 검으로 세린에게 처음 검 쥐는 법을 가르쳤다.', dmg: 7, rate: 2.8, range: 48, arc: 2.1, color: [0.75, 0.88, 1] },
  { id: 3, frame: 'sword3', name: '룬이 깃든 마검', lore: '늪의 사제 니렌이 마지막까지 붙들고 있던 결계의 룬. 휘두를 때마다 룬이 떨어져 나가 앞으로 날아가고, 그때마다 흑요성의 봉인도 한 겹씩 얇아진다.', dmg: 9, rate: 2.7, range: 50, arc: 2.1, color: [0.35, 1, 0.85], wave: { dmg: 0.6, speed: 260, range: 150 } },
  { id: 4, frame: 'sword4', name: '용살의 화염검', lore: '칼데라의 심장 불꽃을 삼킨 검. 닿는 것을 태우고, 쥔 사람의 손은 태우지 않는다. 천 년 전 용은 같은 불로 첫 등불기사를 흑요성까지 날랐다.', dmg: 12, rate: 2.6, range: 54, arc: 2.2, color: [1, 0.45, 0.15], wave: { dmg: 0.7, speed: 280, range: 170 }, burn: 6 },
  { id: 5, frame: 'sword5', name: '빛의 성검 「에이렌」', lore: '천 년 동안 나무 속에서 잠들어 있던 빛. 이 검을 완성한 사람이 다음 그릇이 된다는 것이 옛 서약이었다. 세린은 그 서약을 다시 썼다.', dmg: 16, rate: 3.0, range: 60, arc: 2.4, color: [1, 0.92, 0.55], wave: { dmg: 0.9, speed: 320, range: 220 }, burn: 4, heal: true },
];

export interface MobDef {
  id: string;
  name: string;
  hp: number;
  speed: number;
  dmg: number;
  radius: number;
  behavior: Behavior;
  ember: [number, number];
  blood: [number, number, number];
  flying?: boolean;
  scale?: number;
}

export const MOBS: Record<string, MobDef> = {
  goblin: { id: 'goblin', name: '고블린 약탈자', hp: 8, speed: 78, dmg: 1, radius: 8, behavior: 'chase', ember: [1, 2], blood: [0.45, 0.7, 0.2] },
  wolf: { id: 'wolf', name: '잿빛 늑대', hp: 11, speed: 70, dmg: 1, radius: 10, behavior: 'charge', ember: [1, 3], blood: [0.7, 0.15, 0.1] },
  hollow: { id: 'hollow', name: '텅 빈 주민', hp: 26, speed: 34, dmg: 1, radius: 10, behavior: 'tank', ember: [2, 3], blood: [0.25, 0.22, 0.3] },
  archer: { id: 'archer', name: '근위대 해골 궁수', hp: 16, speed: 46, dmg: 1, radius: 9, behavior: 'shoot', ember: [2, 3], blood: [0.85, 0.82, 0.75] },
  slime: { id: 'slime', name: '늪 슬라임', hp: 30, speed: 50, dmg: 1, radius: 11, behavior: 'hop', ember: [2, 4], blood: [0.7, 0.9, 0.2] },
  wraith: { id: 'wraith', name: '물에 잠긴 망령', hp: 32, speed: 58, dmg: 1, radius: 9, behavior: 'phase', ember: [2, 4], blood: [0.4, 0.9, 0.95], flying: true },
  imp: { id: 'imp', name: '용암 임프', hp: 30, speed: 60, dmg: 1, radius: 8, behavior: 'lob', ember: [3, 4], blood: [1, 0.5, 0.15], flying: true },
  gargoyle: { id: 'gargoyle', name: '돌가죽 가고일', hp: 66, speed: 38, dmg: 2, radius: 13, behavior: 'shell', ember: [3, 5], blood: [0.4, 0.35, 0.33] },
  knight: { id: 'knight', name: '흑기사', hp: 110, speed: 44, dmg: 2, radius: 13, behavior: 'brute', ember: [4, 6], blood: [0.55, 0.25, 0.8] },
  fiend: { id: 'fiend', name: '그림자 마귀', hp: 60, speed: 70, dmg: 2, radius: 10, behavior: 'blink', ember: [4, 6], blood: [0.6, 0.2, 0.9], flying: true },
};

export interface BossDef {
  id: string;
  name: string;
  title: string;
  hp: number;
  radius: number;
  dmg: number;
}

export const BOSSES: Record<string, BossDef> = {
  grok: { id: 'grok', name: '그록', title: '심지를 삼킨 도끼 군주', hp: 340, radius: 26, dmg: 2 },
  raven: { id: 'raven', name: '레이븐', title: '문 앞에서 돌아선 기사단장', hp: 500, radius: 18, dmg: 2 },
  niren: { id: 'niren', name: '니렌', title: '결계를 놓지 못한 사제', hp: 950, radius: 18, dmg: 2 },
  caldera: { id: 'caldera', name: '칼데라', title: '첫 등불을 나른 고룡', hp: 950, radius: 40, dmg: 3 },
  baldak: { id: 'baldak', name: '발다크', title: '천 년의 그릇', hp: 3800, radius: 20, dmg: 3 },
};

export type Slot = 'boots' | 'armor' | 'helmet' | 'gloves' | 'cape' | 'ring';
export const SLOTS: Slot[] = ['helmet', 'armor', 'gloves', 'boots', 'cape', 'ring'];
export const SLOT_NAME: Record<Slot, string> = { boots: '신발', armor: '갑옷', helmet: '투구', gloves: '장갑', cape: '망토', ring: '반지' };
export const TIER_NAME = ['일반', '고급', '영웅', '전설'];
export const TIER_COLOR = ['#d8d2c4', '#5fb3ff', '#c27bff', '#ffa43a'];

export const EQUIP_NAMES: Record<Slot, string[]> = {
  boots: ['낡은 가죽 장화', '강철 징 장화', '질풍의 깃 장화', '용비늘 장화'],
  armor: ['누빔 천 갑옷', '근위대 사슬갑옷', '미스릴 흉갑', '태양의 흉갑'],
  helmet: ['가죽 모자', '철 투구', '기사단 투구', '잿불 왕관 투구'],
  gloves: ['무명 장갑', '강철 장갑', '광전사의 건틀릿', '용발톱 건틀릿'],
  cape: ['해진 여행자 망토', '푸른 양모 망토', '그림자 망토', '불사조 깃 망토'],
  ring: ['구리 반지', '사파이어 은반지', '보랏빛 눈의 반지', '세계수 반지'],
};

export const EQUIP_LORE: Record<Slot, string[]> = {
  boots: ['마을 신발장에서 가져온 장화. 밑창이 얇아 돌길에서 발바닥이 아프다.', '근위대가 행군할 때 신던 장화. 징이 박혀 미끄러지지 않는다.', '바람새의 깃을 엮어 단 장화. 발을 디딜 때마다 몸이 조금 가벼워진다.', '칼데라가 벗어 둔 비늘로 지은 장화. 잿더미 위를 걸어도 발이 데지 않는다.'],
  armor: ['솜을 누벼 만든 옷. 칼은 못 막아도 고블린 단검 정도는 버틴다.', '할데른 근위대의 사슬갑옷. 녹을 닦아 내자 푸른 휘장이 다시 보였다.', '가볍고 단단한 은빛 금속. 기사단 대장간의 마지막 작품이다.', '태양을 본뜬 문양이 새겨진 흉갑. 입으면 가슴께가 따뜻해진다.'],
  helmet: ['사냥꾼이 쓰던 가죽 모자. 비는 잘 막는다.', '평범한 철 투구. 머리를 지키는 데는 평범한 게 가장 낫다.', '레이븐의 부하들이 쓰던 투구. 보랏빛 술이 아직 바래지 않았다.', '잿불을 박아 넣은 투구. 쓰면 머릿속이 맑아지고 몸이 먼저 움직인다.'],
  gloves: ['헝겊 장갑. 손에 물집이 덜 잡힌다.', '손등에 쇠판을 댄 장갑. 검이 손에서 미끄러지지 않는다.', '전장의 광전사가 끼던 건틀릿. 휘두를수록 손이 빨라진다.', '용의 발톱을 그대로 손가락에 씌운 건틀릿. 검이 저절로 앞으로 나간다.'],
  cape: ['먼지와 비에 바랜 여행자의 망토.', '두꺼운 양모 망토. 화살 끝이 천에 걸려 빗나가곤 한다.', '그림자를 짜서 만든 망토. 맞는 순간 몸이 잠깐 흐려진다.', '불사조 깃으로 엮은 망토. 쓰러질 뻔한 순간에 한 번 더 일으켜 세운다.'],
  ring: ['녹이 슨 구리 반지. 행운을 빌던 누군가의 것.', '작은 사파이어가 박힌 은반지. 노리는 곳이 조금 더 잘 보인다.', '보랏빛 눈이 박힌 반지. 상대의 빈틈을 대신 봐 준다.', '살아 있는 나무로 된 반지. 베면 벨수록 손끝으로 생기가 돌아온다.'],
};

export interface Equip {
  slot: Slot;
  tier: number;
  plus: number;
}

export interface Stats {
  maxHp: number;
  maxShield: number;
  maxEnergy: number;
  speed: number; // multiplier
  atkSpeed: number; // multiplier
  dmg: number; // multiplier
  crit: number; // chance
  critDmg: number;
  dodge: number;
  dashCd: number; // multiplier
  lifesteal: number; // hits per heal (0 = none)
  shadowCape: boolean;
  phoenix: boolean;
  shieldRegen: number; // seconds per point
  dropRate: number;
}

export function equipBonus(e: Equip): Partial<Stats> & { label: string } {
  const k = 1 + e.plus * 0.25;
  const t = e.tier;
  switch (e.slot) {
    case 'boots': {
      const v = [0.06, 0.1, 0.14, 0.18][t] * k;
      return { speed: v, dashCd: t >= 2 ? -0.2 : 0, label: `이동 속도 +${Math.round(v * 100)}%${t >= 2 ? ', 대시 재사용 -20%' : ''}` };
    }
    case 'armor': {
      const v = Math.round([1, 2, 3, 4][t] * k);
      return { maxHp: v, label: `최대 체력 +${v}` };
    }
    case 'helmet': {
      const v = Math.round([1, 1, 2, 3][t] * k);
      return { maxShield: v, shieldRegen: t >= 2 ? -0.35 : 0, label: `최대 수호 +${v}${t >= 2 ? ', 수호 회복 빨라짐' : ''}` };
    }
    case 'gloves': {
      const v = [0.08, 0.14, 0.22, 0.3][t] * k;
      return { atkSpeed: v, label: `공격 속도 +${Math.round(v * 100)}%` };
    }
    case 'cape': {
      const v = [0.04, 0.07, 0.1, 0.12][t] * k;
      return { dodge: v, shadowCape: t >= 2, phoenix: t >= 3, label: `회피 +${Math.round(v * 100)}%${t === 2 ? ', 피격 후 무적 연장' : t === 3 ? ', 런마다 1회 부활' : ''}` };
    }
    case 'ring': {
      const v = [0.04, 0.07, 0.1, 0.12][t] * k;
      return { crit: v, critDmg: t >= 2 ? 0.3 : 0, lifesteal: t >= 3 ? 22 : 0, label: `치명타 +${Math.round(v * 100)}%${t >= 2 ? ', 치명타 피해 +30%' : ''}${t >= 3 ? ', 22회 적중마다 체력 1 회복' : ''}` };
    }
  }
}

export interface Upgrade {
  id: string;
  name: string;
  desc: string;
  costs: number[];
}

export const UPGRADES: Upgrade[] = [
  { id: 'heart', name: '단단한 심장', desc: '최대 체력 +1', costs: [3, 6, 10, 15] },
  { id: 'ward', name: '수호의 맹세', desc: '최대 수호 +1', costs: [4, 8, 13] },
  { id: 'whet', name: '숫돌질', desc: '모든 피해 +10%', costs: [3, 5, 8, 12, 16] },
  { id: 'stride', name: '가벼운 발걸음', desc: '이동 속도 +5%', costs: [3, 6, 10] },
  { id: 'ember', name: '불씨 주머니', desc: '최대 불씨 +20', costs: [4, 8] },
  { id: 'luck', name: '행운의 편자', desc: '장비가 더 자주, 더 좋게 나옴', costs: [5, 9, 14] },
  { id: 'flask', name: '하멜의 물약', desc: '런 시작 시 회복 물약 +1', costs: [6, 12] },
  { id: 'phoenix', name: '되살아나는 불씨', desc: '런마다 한 번, 쓰러질 때 체력 3으로 일어남', costs: [20] },
];

export const SHOP_ITEMS = [
  { id: 'potion', name: '회복 물약', desc: '체력 3 회복', price: 14, frame: 'pk.potion' },
  { id: 'mana', name: '불씨 병', desc: '불씨 60 회복', price: 9, frame: 'pk.mana' },
  { id: 'heart', name: '심장 결정', desc: '이번 런 동안 최대 체력 +1', price: 45, frame: 'pk.heart' },
  { id: 'gear', name: '피피의 꾸러미', desc: '고급 이상 장비 하나', price: 36, frame: 'pk.chest' },
];
