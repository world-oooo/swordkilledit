import type { MobDef, Equip, Slot } from './data';
import type { PropPlace } from './dungeon';

export type RGB = [number, number, number];

export interface Player {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  face: 1 | -1;
  aim: number;
  hp: number;
  shield: number;
  energy: number;
  inv: number; // i-frame timer
  dashT: number;
  dashCd: number;
  dashX: number;
  dashY: number;
  swingT: number; // time since swing start
  swingCd: number;
  swingFrom: number;
  swingTo: number;
  swingSide: 1 | -1;
  swingId: number;
  walkT: number;
  hurtT: number;
  skillT: number;
  sinceHit: number;
  shieldAcc: number;
  alive: boolean;
  pose: '' | 'kneel' | 'raise' | 'front' | 'back';
  ghostT: number;
  stepT: number;
}

export interface Enemy {
  def: MobDef;
  x: number;
  y: number;
  vx: number;
  vy: number;
  kx: number; // knockback velocity
  ky: number;
  hp: number;
  maxHp: number;
  r: number;
  face: 1 | -1;
  state: 'spawn' | 'move' | 'windup' | 'attack' | 'recover' | 'dead';
  t: number;
  cd: number;
  flash: number;
  elite: boolean;
  scale: number;
  burn: number;
  burnT: number;
  frameT: number;
  alpha: number;
  z: number;
  ax: number; // attack aim
  ay: number;
  lastSwing: number;
  shell: number;
  small?: boolean;
  clone?: boolean;
  noLoot?: boolean;
  deadT: number;
}

export type BulletKind = 'orb' | 'arrow' | 'fire' | 'wave' | 'dark' | 'lob' | 'shard' | 'leaf';

export interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  dmg: number;
  life: number;
  max: number;
  friendly: boolean;
  kind: BulletKind;
  color: RGB;
  hit?: Set<object>;
  pierce?: boolean;
  turn?: number; // homing rad/s
  accel?: number;
  lob?: { sx: number; sy: number; tx: number; ty: number; dur: number; h: number };
  t: number;
  dead?: boolean;
  burst?: number; // on death: radial bullets
  ignoreWalls?: boolean;
}

export interface Tele {
  kind: 'circle' | 'line' | 'cone' | 'ring';
  x: number;
  y: number;
  r: number;
  ang: number;
  len: number;
  w: number;
  t: number;
  dur: number;
  color: RGB;
  done?: () => void;
  silent?: boolean;
}

export type PickupKind = 'ember' | 'gem' | 'heart' | 'mana' | 'potion' | 'equip' | 'chest' | 'goldchest' | 'portal' | 'shop';

export interface Pickup {
  kind: PickupKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number;
  vz: number;
  t: number;
  value: number;
  equip?: Equip;
  opened?: boolean;
  item?: string;
  price?: number;
  sold?: boolean;
  dead?: boolean;
  magnet?: boolean;
}

export interface PropInst {
  p: PropPlace;
  hp: number;
  flash: number;
  wob: number;
  dead: boolean;
}

export type NpcId = 'hamel' | 'pipi' | 'eiren';

export interface Npc {
  id: NpcId;
  x: number;
  y: number;
  face: 1 | -1;
  t: number;
  r: number;
  spirit?: boolean;
  talkT: number;
}

export interface RunState {
  stage: number; // sword stage
  equips: Partial<Record<Slot, Equip>>;
  embers: number;
  gems: number; // earned this run (already banked)
  potions: number;
  kills: number;
  time: number;
  bonusHp: number;
  phoenixUsed: boolean;
  combo: number;
  comboT: number;
  bestCombo: number;
  hits: number;
  region: number;
}
