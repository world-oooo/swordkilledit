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
    lines: ['천 년 전, 세상에 끝나지 않는 밤이 내렸다.', '한 기사가 등불 하나를 들고 그 앞에 섰다.', '그는 밤을 베는 대신, 자기 몸 안에 가두었다.', '왕국은 맹세했다. 그 짐을 그 혼자 지게 두지 않겠다고.'],
  },
  {
    image: 'story_2',
    lines: ['맹세는 천 년 동안 한 번도 지켜지지 않았다.', '흑요성의 봉인이 갈라진 밤, 왕국의 등불이 하나씩 꺼졌다.', '왕성은 무너졌고, 기사단은 성벽도시 할데른에서 돌아오지 못했다.'],
  },
  {
    image: 'story_3',
    lines: ['무너진 마을 사당에서, 견습 기사 세린은 목검 한 자루를 집어 들었다.', '금 간 나무 틈으로 작은 불씨가 숨을 쉬고 있었다.', '……들려? 아직 늦지 않았어.'],
  },
];

export const ENDING: string[] = [
  '흑요성을 덮었던 밤은 새벽과 함께 걷혔다.',
  '세린은 검에 깃든 어둠을 한 줌씩 나누어, 마을의 모든 등불에 담았다.',
  '어느 등불도 크게 어두워지지 않았다.',
  '세계수에 새 잎이 돋았고, 천 년을 홀로 버틴 기사는 그제야 등불을 내려놓았다.',
  '이제 그 밤은 아무도 혼자 지지 않는다.',
];

export const HUB_FIRST: Line[] = [
  L('hamel', '그 목검을 집었구나. 천 년 동안 사당에 꽂혀 있던 물건이다. 아무도 못 뽑았지.'),
  L('serin', '뽑은 게 아니에요. 검이 먼저 제 손을 잡았어요.'),
  L('hamel', '……서른 해 전에도 그 검이 누굴 불렀었지. 그 얘기는 나중에 하자.'),
  L('hamel', '숲 너머에서 그록 패거리가 사당 불씨를 노리고 내려온다. 가려거든 북쪽 문으로 나가라.'),
  L('hamel', '장비는 길에서 주워 입고, 쓰러지면…… 뭐, 그때 가서 보자.'),
];

export const FIRST_DEATH: Line[] = [
  L('eiren', '괜찮아. 불씨가 꺼지기 전에 내가 여기로 끌고 왔어.'),
  L('serin', '……누구야? 어디서 말하는 거야?'),
  L('eiren', '에이렌. 네가 쥔 그 검 안에 살아. 아주 오래 기다렸어.'),
  L('hamel', '검이 말을 한다고? ……서른 해 전엔 한마디도 없더니.'),
  L('eiren', '흑요성에 닿으려면 심지 네 개가 필요해. 숲, 할데른, 늪, 화구. 지키는 이들한테서 되찾아 줘.'),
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
  { id: 'v2_h_hand', who: 'hamel', once: true, when: (s) => s.deaths >= 2, lines: [L('serin', '하멜 아저씨, 그 쇠손은 어쩌다가……'), L('hamel', '서른 해 전에 흑요성 문턱까지 갔었다. 레이븐하고 둘이서.'), L('hamel', '손은 거기 두고 왔다. 나머지 얘기는 술이 좀 더 들어가야 나온다.')] },
  { id: 'v2_h_raven', who: 'hamel', once: true, when: (s) => s.furthest >= 1 && !down(s, 'raven'), lines: [L('hamel', '할데른에서 레이븐을 봤다고? ……그 녀석, 결국 다시 갔구나.'), L('serin', '다시요?'), L('hamel', '서른 해 전 그 문 앞에서 우리 둘 다 등을 돌렸다. 녀석은 그걸 한 번도 용서 못 했지.')] },
  { id: 'v2_h_oath', who: 'hamel', once: true, when: (s) => down(s, 'raven'), lines: [L('serin', '단장님이 아저씨한테 전해 달래요. 끌고 나와 줘서 고마웠다고.'), L('hamel', '……바보 같은 놈. 고마울 일이 아니었다.'), L('hamel', '등불서약이란 게 있었다. 왕국이 기사를 보내 그분 짐을 나눠 지기로 한 약속이지.'), L('hamel', '천 년 동안 아무도 안 갔다. 서른 해 전 우리가 처음이자 마지막으로 간 놈들이다.')] },
  { id: 'v2_h_niren', who: 'hamel', once: true, when: (s) => s.furthest >= 2, lines: [L('hamel', '침묵의 늪은 원래 늪이 아니었다. 결계 사원이 있던 호수였지.'), L('hamel', '서약이 안 지켜지니까 사제들이 대신 결계를 붙들었다. 그러다 물이 썩었다는 얘기가 있다.')] },
  { id: 'v2_h_dragon', who: 'hamel', once: true, when: (s) => s.furthest >= 3, lines: [L('hamel', '칼데라를 봤다고? 용 비늘 하나만 주워 와라. 그걸로 망치를 만들면 평생 안 닳는다.'), L('serin', '목숨을 걸고 비늘을 주워 오라고요?'), L('hamel', '목숨은 이미 걸고 다니잖냐.')] },
  { id: 'v2_h_secret', who: 'hamel', once: true, when: (s) => s.seen.includes('v2_e_truth') && !s.cleared, lines: [L('hamel', '정령이 숨긴 게 있었다며. 나도 숨긴 거 하나 있다.'), L('hamel', '서른 해 전 그릇이 될 사람은 레이븐이었다. 문 앞에서 녀석을 끌고 나온 게 나다.'), L('hamel', '그러니 네가 정해라. 어떻게 정하든, 끌고 나와 줄 사람은 여기 있다.')] },
  { id: 'v2_h_after', who: 'hamel', once: true, when: (s) => s.cleared, lines: [L('hamel', '마을 등불마다 검은 불씨가 하나씩 들었다더군.'), L('serin', '무겁지 않아요?'), L('hamel', '하나씩 드니까 별거 아니다. 진작 이렇게 했어야 했어.')] },
  { id: 'h_whet', who: 'hamel', when: () => true, lines: [L('hamel', '숫돌은 거짓말을 안 한다. 갈아 둔 만큼 든다.')] },
  { id: 'h_rest', who: 'hamel', when: (s) => s.deaths >= 1, lines: [L('hamel', '쓰러지는 건 부끄러운 게 아니다. 같은 데서 두 번 쓰러지면 그건 좀 부끄럽고.')] },
  { id: 'h_soul', who: 'hamel', when: () => true, lines: [L('hamel', '영혼석을 가져오면 몸에 새겨 주마. 장비는 길에서 잃어도, 몸에 새긴 건 안 사라진다.')] },
  // ---- Pipi ----
  { id: 'p_hi', who: 'pipi', once: true, when: () => true, lines: [L('pipi', '어서 와요! 피피는 던전 안에서도 장사해요. 문 너머 어디든 가요.'), L('serin', '거기 위험한 거 몰라요?'), L('pipi', '위험한 곳일수록 물건이 잘 팔려요.')] },
  { id: 'p_ember', who: 'pipi', when: () => true, lines: [L('pipi', '잿불 조각 많이 모아 와요. 피피는 반짝이는 게 좋아요.')] },
  { id: 'v2_p_lantern', who: 'pipi', once: true, when: (s) => s.furthest >= 1, lines: [L('pipi', '피피 가방에 등불이 몇 개 달렸게요? 열두 개요. 가는 마을마다 하나씩 나눠 줘요.'), L('serin', '그러다 다 없어지면요?'), L('pipi', '등불은 나눠 줘도 안 어두워져요. 장사랑 똑같죠.')] },
  { id: 'p_gold', who: 'pipi', once: true, when: (s) => s.furthest >= 3, lines: [L('pipi', '용 둥지에 금화 산더미가 있다던데. 한 닢만 주워다 줄 수 있어요?'), L('pipi', '농담이에요. 절반은 진담이고요.')] },
  { id: 'p_tail', who: 'pipi', when: (s) => s.deaths >= 3, lines: [L('pipi', '또 왔네요? 피피 꼬리 만지면 운이 좋아진대요. 오늘만 공짜예요.')] },
  { id: 'v2_p_after', who: 'pipi', once: true, when: (s) => s.cleared, lines: [L('pipi', '피피 등불에도 검은 불씨가 하나 들었어요. 좀 따끔하지만 참을 만해요.'), L('pipi', '대신 등불 값은 조금 올려 받을게요.')] },
  // ---- Eiren (after first death) ----
  { id: 'e_weight', who: 'eiren', once: true, when: (s) => s.deaths >= 1, lines: [L('eiren', '검이 무겁지? 처음부터 무거웠던 건 아니야. 네 손에 맞춰 무거워지는 중이야.')] },
  { id: 'v2_e_carve', who: 'eiren', once: true, when: (s) => s.deaths >= 2, lines: [L('serin', '이 목검, 누가 만든 거야?'), L('eiren', '서툰 사람이. 깎다가 손을 몇 번이나 베였어.'), L('eiren', '……그 사람 얘기는 나중에 할게. 지금 하면 네가 못 갈 것 같아.')] },
  { id: 'v2_e_lock', who: 'eiren', once: true, when: (s) => down(s, 'niren'), lines: [L('serin', '니렌이 그랬어. 심지를 뽑을수록 봉인이 약해진다고.'), L('eiren', '……맞아.'), L('serin', '알고 있었어?'), L('eiren', '응. 그래도 가야 해. 이유는…… 화구의 용이 말해 줄 거야. 내 입으로는 못 하겠어.')] },
  { id: 'v2_e_truth', who: 'eiren', once: true, when: (s) => down(s, 'caldera') && !s.cleared, lines: [L('eiren', '용이 한 말, 사실이야. 검이 완성되면 그 검을 든 사람이 다음 그릇이 돼.'), L('eiren', '천 년 전 오빠가 그랬고, 이번엔 네 차례였어. 알면서 너를 여기까지 데려왔어.'), L('serin', '……왜 말 안 했어?'), L('eiren', '말하면 네가 멈출까 봐. 오빠를 꺼내 주고 싶었어. 미안해, 세린.'), L('serin', '그럼 다른 방법을 찾자. 한 사람이 다 짊어지지 않는 방법.')] },
  { id: 'e_any', who: 'eiren', when: (s) => s.deaths >= 1, lines: [L('eiren', '불씨는 나눠도 줄어들지 않아. 네가 일어나는 동안은.')] },
  { id: 'e_after', who: 'eiren', when: (s) => s.cleared, lines: [L('eiren', '고마워, 세린. 오빠를 데려와 줘서. 그리고 혼자 짊어지지 않아 줘서.')] },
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
    intro: [L('grok', '나무 막대기 들고 왔냐? 좋아, 숲 심지 하나로는 배가 안 찼거든!'), L('grok', '어둠이 그러더라. 그 막대기까지 삼키면 숲은 전부 내 거라고!')],
    repeat: [L('grok', '또 왔냐? 꼬맹이 장작은 잘 마른다니까!')],
    phase: [L('grok', '이 불씨…… 따갑잖아! 진짜로 덤비는구나!')],
    defeat: [L('grok', '크윽…… 어둠 녀석, 숲 준다더니…… 거짓말이었어……')],
    after: [L('eiren', '그록이 삼킨 숲의 심지야. 첫 번째 껍질이 벗겨질 거야.')],
  },
  raven: {
    intro: [L('raven', '세린인가. 검 쥐는 손이 아직도 떨리는군.'), L('raven', '돌아가라. 그 검 끝에 뭐가 기다리는지 모르는 채로 오지 마라.')],
    repeat: [L('raven', '또 왔군. 몇 번이든 막겠다. 그 문 앞에 서는 게 어떤 건지 나는 안다.')],
    phase: [L('raven', '좋다. 내가 가르친 걸 잊지 않았구나. ……그래서 더 못 보내겠다!')],
    defeat: [L('raven', '서른 해 전 나는 그 문 앞에서 등을 돌렸다. 그 대가가 이 꼴이다.'), L('raven', '이 검을 가져가라. 하멜한테 전해 다오. 끌고 나와 줘서…… 고마웠다고.')],
    after: [L('eiren', '그는 마지막까지 너를 막으려고 했어. 베려는 게 아니라.')],
  },
  niren: {
    intro: [L('niren', '빛이 자라고 있어…… 그 검, 심지를 하나씩 먹고 있구나. 여기서 끝내야겠어.')],
    repeat: [L('niren', '또 그 빛이네. 한 겹만 더 벗겨지면 봉인이 버티지 못해.')],
    phase: [L('niren', '결계를 붙든 손이 다 썩었어. 그래도 놓을 수가 없었어!')],
    defeat: [L('niren', '……에이렌? 너였구나.'), L('niren', '알고 데려온 거지? 그 아이한테 말은 했어?')],
    after: [L('eiren', '……아직. 아직 못 했어, 니렌.'), L('serin', '무슨 얘기야?'), L('eiren', '화구에 가면 알게 될 거야.')],
  },
  caldera: {
    intro: [L('caldera', '그 빛…… 또 그 검이로구나. 천 년 전 그 검을 든 기사를 등에 태워 흑요성까지 날랐다.'), L('caldera', '이번 아이는 무엇을 알고 왔느냐. 증명해 보아라!')],
    repeat: [L('caldera', '몇 번이고 다시 타오르는구나, 작은 불씨.')],
    phase: [L('caldera', '좋다! 하늘에서 쏟아지는 불도 맛보아라!')],
    defeat: [L('caldera', '정령이 말하지 않았구나. 검이 완성되면, 그 검을 든 자가 다음 그릇이 된다.'), L('caldera', '천 년 전 그 기사도 그렇게 밤을 삼켰다. 가라. 그리고 네 손으로 정해라.')],
    after: [L('serin', '……에이렌, 사실이야?'), L('eiren', '……응. 마을에 돌아가면 다 말할게. 이번엔 숨기지 않아.')],
  },
  baldak: {
    intro: [L('serin', '이 검은…… 처음부터 빛이었어.'), L('baldak', '심지 넷을 다 모아 왔구나. 그럼 이제 네 차례다, 다음 그릇이여.')],
    repeat: [L('baldak', '또 그 불씨인가. 몇 번을 와도 같다. 누군가는 이 밤을 품어야 한다.')],
    phase: [L('baldak', '천 년이다. 천 년 동안 이 밤을 혼자 품었다. 너는 그 무게를 아느냐!')],
    phase2: [L('baldak', '보아라. 이것이 맹세를 혼자 지킨 대가다!')],
    defeat: [L('baldak', '어째서…… 받지 않는 거냐. 이 짐을……')],
    after: [
      L('serin', '안 받을 거예요. 혼자서는.'),
      L('serin', '우리 마을 사람들은 다 등불을 하나씩 들고 다녀요. 이 밤도 그렇게 나눠 들 거예요.'),
      L('baldak_spirit', '……나눠 든다라. 천 년 동안 그 생각을 한 번도 못 했구나.'),
      L('baldak_spirit', '그 목검. 내가 깎아 준 거였지. 동생이 검술을 배우고 싶다고 졸라서.'),
      L('eiren', '오래 기다렸어, 오빠.'),
      L('baldak_spirit', '에이렌…… 이제야 등불을 내려놓을 수 있겠다.'),
    ],
  },
};

export const EVOLVE_LINES: Record<number, Line[]> = {
  1: [L('eiren', '나무 안에 쇠가 숨어 있었지? 오빠가 쓰던…… 아, 아무것도 아니야. 계속 휘둘러.')],
  2: [L('serin', '단장님 검……. 이번엔 끝까지 들고 갈게요.')],
  3: [L('eiren', '니렌의 룬이야. 이제 검기가 멀리까지 닿아.'), L('serin', '……방금 흑요성 쪽에서 뭔가 갈라지는 소리 났지?'), L('eiren', '……신경 쓰지 마.')],
  4: [L('eiren', '용의 불이 검에 깃들었어. 이제 한 겹 남았어.')],
  5: [L('eiren', '이게 이 검의 진짜 모습이야. 세린, 이제 네가 정해.')],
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
