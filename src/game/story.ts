// Script: opening, hub conversations, boss lines, ending.
// Speakers map to portrait frames ("pt.<id>") and display names.

export type Speaker = 'serin' | 'eiren' | 'hamel' | 'pipi' | 'grok' | 'raven' | 'niren' | 'caldera' | 'baldak' | 'baldak_spirit' | 'narration';
export interface Line {
  who: Speaker;
  text: string;
}

export const SPEAKER_NAME: Record<Speaker, string> = {
  serin: '세린',
  eiren: '에이렌',
  hamel: '대장장이 하멜',
  pipi: '떠돌이 상인 피피',
  grok: '그록',
  raven: '레이븐',
  niren: '니렌',
  caldera: '칼데라',
  baldak: '발다크',
  baldak_spirit: '발다크',
  narration: '',
};

const L = (who: Speaker, text: string): Line => ({ who, text });

export const OPENING: { image: string; lines: string[] }[] = [
  {
    image: 'story_1',
    lines: ['천 년 전, 세상을 덮으려던 어둠이 있었다.', '한 기사가 등불 하나를 들고 그 앞에 섰다.', '그는 어둠을 베는 대신, 자기 몸 안에 가두었다.'],
  },
  {
    image: 'story_2',
    lines: ['그리고 천 년이 흘렀다.', '흑요성의 봉인이 깨진 밤, 에이렌 왕국의 등불이 하나씩 꺼졌다.', '왕성은 무너졌고, 기사단은 성벽도시 할데른에서 돌아오지 못했다.'],
  },
  {
    image: 'story_3',
    lines: ['무너진 마을 사당에서, 견습 기사 세린은 목검 한 자루를 집어 들었다.', '금 간 나무 틈으로 작은 불씨가 숨을 쉬고 있었다.', '……들려? 아직 늦지 않았어.'],
  },
];

export const ENDING: string[] = [
  '흑요성을 덮었던 어둠은 새벽과 함께 걷혔다.',
  '세계수에 새 잎이 돋았고, 등불마을의 등불은 하나씩 다시 켜졌다.',
  '천 년을 홀로 버틴 기사는 그제야 등불을 내려놓았다.',
  '목검은 이제 아무것도 숨기지 않는다.',
  '세린은 그 검을 사당에 다시 꽂지 않았다.',
];

export const HUB_FIRST: Line[] = [
  L('hamel', '그 목검을 집었구나. 천 년 동안 사당에 꽂혀 있던 물건이다. 아무도 못 뽑았지.'),
  L('serin', '뽑은 게 아니에요. 집으려니까 그냥 손에 들어왔어요.'),
  L('hamel', '그게 더 이상하다는 거다. 숲 너머에서 그록 패거리가 또 내려오고 있어.'),
  L('hamel', '가려거든 북쪽 문으로 나가라. 장비는 길에서 주워 입고, 쓰러지면…… 뭐, 그때 가서 보자.'),
];

export const FIRST_DEATH: Line[] = [
  L('eiren', '괜찮아. 불씨가 꺼지기 전에 내가 여기로 끌고 왔어.'),
  L('serin', '……누구야? 어디서 말하는 거야?'),
  L('eiren', '에이렌. 네가 쥔 그 검 안에 살아. 아주 오래 기다렸어.'),
  L('hamel', '검이 말을 한다고? ……이 나이 먹고 놀랄 일이 아직 남았군.'),
  L('eiren', '쓰러질 때마다 이 화톳불로 데려올게. 그 대신, 다시 일어나 줘.'),
];

export interface Talk {
  id: string;
  who: 'hamel' | 'pipi' | 'eiren';
  /** game progress check */
  when: (s: StoryState) => boolean;
  lines: Line[];
  once?: boolean;
}

export interface StoryState {
  deaths: number;
  furthest: number; // highest region index reached
  bossesDown: string[]; // ever defeated
  cleared: boolean;
  seen: string[];
}

const down = (s: StoryState, b: string) => s.bossesDown.includes(b);

export const TALKS: Talk[] = [
  // ---- Hamel ----
  { id: 'h_hand', who: 'hamel', once: true, when: (s) => s.deaths >= 2, lines: [L('serin', '하멜 아저씨, 그 쇠손은 어쩌다가……'), L('hamel', '천 년 전 일은 아니다. 삼십 년 전에 흑요성 근처까지 간 적이 있지. 손 하나 두고 왔다.'), L('hamel', '그때 같이 갔던 놈이 레이븐이다. 녀석은 두 손 다 멀쩡히 들고 돌아왔고.')] },
  { id: 'h_raven', who: 'hamel', once: true, when: (s) => s.furthest >= 1 && !down(s, 'raven'), lines: [L('hamel', '할데른까지 갔었다고? 레이븐은…… 끝까지 성문을 지켰다더군.'), L('hamel', '만나거든 전해 다오. 하멜이 술값 아직 못 받았다고.')] },
  { id: 'h_raven2', who: 'hamel', once: true, when: (s) => down(s, 'raven'), lines: [L('serin', '레이븐 단장님이 검을 넘겨주셨어요.'), L('hamel', '……그래. 그 녀석답다. 술값은 그 검으로 받은 셈 치지.')] },
  { id: 'h_niren', who: 'hamel', once: true, when: (s) => s.furthest >= 2, lines: [L('hamel', '침묵의 늪은 원래 늪이 아니었다. 결계 사원이 있던 호수였지.'), L('hamel', '사제들이 결계를 붙들고 버티다가 물이 썩었다는 얘기가 있다. 거기 뭐가 남았는지는 나도 모른다.')] },
  { id: 'h_dragon', who: 'hamel', once: true, when: (s) => s.furthest >= 3, lines: [L('hamel', '칼데라를 봤다고? 용 비늘 하나만 주워 와라. 그걸로 망치를 만들면 평생 안 닳는다.'), L('serin', '목숨을 걸고 비늘을 주워 오라고요?'), L('hamel', '목숨은 이미 걸고 다니잖냐.')] },
  { id: 'h_whet', who: 'hamel', when: () => true, lines: [L('hamel', '숫돌은 거짓말을 안 한다. 갈아 둔 만큼 든다.')] },
  { id: 'h_rest', who: 'hamel', when: (s) => s.deaths >= 1, lines: [L('hamel', '쓰러지는 건 부끄러운 게 아니다. 같은 데서 두 번 쓰러지면 그건 좀 부끄럽고.')] },
  { id: 'h_soul', who: 'hamel', when: () => true, lines: [L('hamel', '영혼석을 가져오면 몸에 새겨 주마. 장비는 길에서 잃어도, 몸에 새긴 건 안 사라진다.')] },
  // ---- Pipi ----
  { id: 'p_hi', who: 'pipi', once: true, when: () => true, lines: [L('pipi', '어서 와요! 피피는 던전 안에서도 장사해요. 문 너머 어디든 가요.'), L('serin', '거기 위험한 거 몰라요?'), L('pipi', '위험한 곳일수록 물건이 잘 팔려요.')] },
  { id: 'p_ember', who: 'pipi', when: () => true, lines: [L('pipi', '잿불 조각 많이 모아 와요. 피피는 반짝이는 게 좋아요.')] },
  { id: 'p_gold', who: 'pipi', once: true, when: (s) => s.furthest >= 3, lines: [L('pipi', '용 둥지에 금화 산더미가 있다던데. 한 닢만 주워다 줄 수 있어요?'), L('pipi', '농담이에요. 절반은 진담이고요.')] },
  { id: 'p_tail', who: 'pipi', when: (s) => s.deaths >= 3, lines: [L('pipi', '또 왔네요? 피피 꼬리 만지면 운이 좋아진대요. 오늘만 공짜예요.')] },
  // ---- Eiren (after first death) ----
  { id: 'e_weight', who: 'eiren', once: true, when: (s) => s.deaths >= 1, lines: [L('eiren', '검이 무겁지? 처음부터 무거웠던 건 아니야. 네 손에 맞춰 무거워지는 중이야.')] },
  { id: 'e_carve', who: 'eiren', once: true, when: (s) => s.deaths >= 2, lines: [L('serin', '이 목검, 누가 만든 거야?'), L('eiren', '서툰 사람이. 깎다가 손을 몇 번이나 베였어. 그래도 끝까지 다 깎아 줬어.')] },
  { id: 'e_niren', who: 'eiren', once: true, when: (s) => down(s, 'niren'), lines: [L('eiren', '니렌은 나와 같은 빛을 섬기던 사제였어. 마지막까지 결계를 놓지 않았대.'), L('eiren', '이제 그 아이도 좀 쉴 수 있겠지.')] },
  { id: 'e_castle', who: 'eiren', once: true, when: (s) => down(s, 'caldera'), lines: [L('eiren', '다음은 흑요성이야.'), L('serin', '거기 있는 게 누군지 알아?'), L('eiren', '……응. 알아. 가 보면 너도 알게 될 거야.')] },
  { id: 'e_any', who: 'eiren', when: (s) => s.deaths >= 1, lines: [L('eiren', '불씨는 꺼지지 않았어. 네가 일어나는 동안은.')] },
  { id: 'e_after', who: 'eiren', when: (s) => s.cleared, lines: [L('eiren', '고마워, 세린. 오빠를 데려와 줘서.')] },
];

export interface BossScript {
  intro: Line[];
  repeat: Line[];
  phase: Line[];
  phase2?: Line[];
  defeat: Line[];
  after: Line[]; // Eiren / Serin after the kill
}

export const BOSS_LINES: Record<string, BossScript> = {
  grok: {
    intro: [L('grok', '나무 막대기 들고 왔냐? 좋아, 마침 장작이 모자랐거든!')],
    repeat: [L('grok', '또 왔냐? 꼬맹이 장작은 잘 마른다니까!')],
    phase: [L('grok', '이 불씨…… 따갑잖아! 진짜로 덤비는구나!')],
    defeat: [L('grok', '크윽…… 숲에 불 지른 거, 나도 시켜서 한 거라고……')],
    after: [L('eiren', '들려, 세린? 첫 번째 껍질이 벗겨졌어.')],
  },
  raven: {
    intro: [L('raven', '세린인가. 검 쥐는 손이 아직도 떨리는군.'), L('raven', '검을 들어라. 그분의 명령이다. 나는 거역할 수 없다.')],
    repeat: [L('raven', '다시 왔군. 몇 번이든 상관없다. 나는 멈출 수 없다.')],
    phase: [L('raven', '좋다. 내가 가르친 걸 잊지 않았구나.')],
    defeat: [L('raven', '제법이군…… 이 검, 이제 네게 맡기마.'), L('raven', '할데른의 성문은 끝내 열리지 않았다. 그것만 기억해 다오.')],
    after: [L('eiren', '그는 마지막까지 너를 베지 않으려고 했어.')],
  },
  niren: {
    intro: [L('niren', '빛이 자라고 있어…… 그 검, 위험해. 여기서 끝내야겠어.')],
    repeat: [L('niren', '또 그 빛이네. 눈이 따가워.')],
    phase: [L('niren', '결계를 붙든 손이 다 썩었어. 그래도 놓을 수가 없었어!')],
    defeat: [L('niren', '……에이렌? 너였구나.'), L('niren', '미안해. 나는 끝까지 못 버텼어.')],
    after: [L('eiren', '아니야, 니렌. 네가 버텨 준 덕분에 이 아이가 여기까지 왔어.')],
  },
  caldera: {
    intro: [L('caldera', '그 빛…… 봉인된 성검이로구나. 천 년 전의 그 기사처럼, 너도 재가 되어라!')],
    repeat: [L('caldera', '몇 번이고 다시 타오르는구나, 작은 불씨.')],
    phase: [L('caldera', '좋다! 하늘에서 쏟아지는 불도 맛보아라!')],
    defeat: [L('caldera', '……그 기사도 나를 베지 않았지. 너도 그렇구나.'), L('caldera', '가라. 그는 옥좌에서 아직도 기다리고 있다.')],
    after: [L('eiren', '이제 한 겹 남았어. 세린, 조금만 더.')],
  },
  baldak: {
    intro: [L('serin', '이 검은…… 처음부터 빛이었어.'), L('baldak', '성검이 깨어났다고? 천 년 묵은 봉인이…… 하필 이 순간에.')],
    repeat: [L('baldak', '또 그 불씨인가. 몇 번을 와도 결말은 같다.')],
    phase: [L('baldak', '천 년이다. 천 년 동안 이 어둠을 혼자 품었다. 너는 그 무게를 아느냐!')],
    phase2: [L('baldak', '보아라. 이것이 세상을 지킨 대가다!')],
    defeat: [L('baldak', '고작…… 나무검 따위가…… 나를……')],
    after: [
      L('baldak_spirit', '……그 목검. 내가 깎아 준 거였지.'),
      L('baldak_spirit', '동생이 검술을 배우고 싶다고 졸라서. 손을 몇 번이나 베였어.'),
      L('eiren', '오래 기다렸어, 오빠.'),
      L('baldak_spirit', '에이렌…… 너였구나. 이제야 등불을 내려놓을 수 있겠다.'),
    ],
  },
};

export const EVOLVE_LINES: Record<number, Line[]> = {
  1: [L('eiren', '나무 안에 쇠가 숨어 있었지? 아직 녹이 많아. 계속 휘둘러.')],
  2: [L('serin', '단장님의 검……. 이번엔 놓치지 않을게요.')],
  3: [L('eiren', '니렌의 룬이야. 이제 검기가 멀리까지 닿아.')],
  4: [L('eiren', '용의 불이 검에 깃들었어. 닿는 건 전부 타오를 거야.')],
  5: [L('eiren', '이게 이 검의 진짜 모습이야. 천 년 전, 그 사람이 나에게 쥐여 준 빛.')],
};

export const DEATH_TIPS = [
  '대시(Shift) 중에는 어떤 공격도 맞지 않아요.',
  '콤보를 이어 가면 피해가 최대 50%까지 올라요.',
  '불씨 해방(Space) 중에 적을 쓰러뜨리면 지속 시간이 늘어나요.',
  '빨간 표시가 나타난 곳에서는 곧 공격이 떨어져요.',
  '같은 등급 장비를 또 주우면 강화 수치가 올라요.',
  '영혼석은 쓰러져도 사라지지 않아요. 하멜에게 가져가세요.',
  '피피의 상점은 던전 안 어딘가에 있어요. 미니맵의 청록색 방을 찾아보세요.',
];
