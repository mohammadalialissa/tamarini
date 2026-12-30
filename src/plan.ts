/** جدول المستخدم كما كتبه. لا يُضاف ولا يُبدّل تمرين هنا إلا بطلبه. */

export type WeekType = 'machine' | 'free'

export interface Move {
  /** معرّف الحركة في مكتبة talktofit-3d-exercises. */
  id: string
  /** الأداة، كما تظهر في التطبيق. */
  tool: string
}

export interface Slot {
  id: string
  name: string
  /** أكثر من حركة تعني أن المستخدم يختار الأداة. */
  moves: Move[] | Record<WeekType, Move[]>
}

export interface Day {
  id: string
  name: string
  /** فارغ في يوم الراحة. */
  title: string
  /** الكلمة الضخمة خلف المجسم، إذا كان العنوان أطول من أن يكبر. */
  word?: string
  slots: Slot[]
}

const one = (id: string, tool: string): Move[] => [{ id, tool }]

/** من الأحد إلى السبت، بنفس ترتيب Date.getDay(). */
export const DAYS: Day[] = [
  {
    id: 'sun',
    name: 'الأحد',
    title: 'أرجل وبطن',
    word: 'أرجل',
    slots: [
      { id: 'leg-extension', name: 'رفرفة أمامية', moves: one('machine-leg-extension', 'جهاز') },
      { id: 'leg-press', name: 'دفع (دفش)', moves: one('machine-leg-press', 'جهاز') },
      { id: 'glutes', name: 'قلوتس', moves: one('barbell-romanian-deadlift', 'بار، رومانيان ديدلفت') },
      { id: 'leg-curl', name: 'رفرفة خلفية', moves: one('seated-leg-curl', 'جهاز') },
      { id: 'adduction', name: 'أفخاذ داخلية', moves: one('machine-hip-adduction', 'جهاز') },
      { id: 'abduction', name: 'أفخاذ خارجية', moves: one('machine-hip-abduction', 'جهاز') },
      { id: 'calves', name: 'بطات', moves: one('standing-calf-raise-machine', 'جهاز') },
      { id: 'abs', name: 'بطن', moves: one('kneeling-cable-crunch', 'كيبل، كرنش') },
    ],
  },
  {
    id: 'mon',
    name: 'الاثنين',
    title: 'صدر وكتف',
    word: 'صدر',
    slots: [
      {
        id: 'chest-flat',
        name: 'صدر مستوي',
        moves: {
          machine: one('machine-chest-press', 'جهاز'),
          free: [
            { id: 'barbell-bench-press', tool: 'بار' },
            { id: 'dumbbell-bench-press', tool: 'دمبل' },
          ],
        },
      },
      {
        id: 'chest-upper',
        name: 'صدر علوي',
        moves: {
          machine: one('incline-machine-chest-press', 'جهاز'),
          free: [
            { id: 'barbell-incline-bench-press', tool: 'بار' },
            { id: 'dumbbell-incline-bench-press', tool: 'دمبل' },
          ],
        },
      },
      {
        id: 'chest-lower',
        name: 'صدر سفلي',
        moves: {
          machine: one('decline-machine-chest-press', 'جهاز'),
          free: [
            { id: 'decline-barbell-bench-press', tool: 'بار' },
            { id: 'dumbbell-decline-bench-press', tool: 'دمبل' },
          ],
        },
      },
      {
        id: 'chest-fly',
        name: 'تفتيح',
        moves: { machine: one('machine-pec-fly', 'جهاز'), free: one('dumbbell-chest-fly', 'دمبل') },
      },
      {
        id: 'shoulder-press',
        name: 'ضغط كتف',
        moves: { machine: one('selectorized-overhead-press-machine', 'جهاز'), free: one('dumbbell-seated-overhead-press', 'دمبل، جالس') },
      },
    ],
  },
  { id: 'tue', name: 'الثلاثاء', title: '', slots: [] },
  {
    id: 'wed',
    name: 'الأربعاء',
    title: 'ظهر وبطن',
    word: 'ظهر',
    slots: [
      { id: 'pulldown', name: 'لات بول داون', moves: one('lat-pulldown', 'كيبل') },
      { id: 't-bar', name: 'تي بار', moves: one('machine-plate-loaded-t-bar-row', 'جهاز') },
      { id: 'cable-row', name: 'سحب أفقي ضيق', moves: one('machine-seated-cable-row', 'كيبل') },
      { id: 'lower-back', name: 'ظهر سفلي', moves: one('machine-45-degree-back-extension', 'كرسي مائل') },
      { id: 'shrug', name: 'ترابيس', moves: one('dumbbell-shrug', 'دمبل، شراق') },
      { id: 'knee-raise', name: 'بطن', moves: one('captains-chair-knee-raise', 'كرسي معلّق، رفع الركب') },
    ],
  },
  {
    id: 'thu',
    name: 'الخميس',
    title: 'أذرع',
    slots: [
      { id: 'biceps-dumbbell', name: 'باي دمبل', moves: one('dumbbell-incline-curl', 'دمبل، ذراعك خلف جسمك') },
      { id: 'biceps-machine', name: 'باي جهاز', moves: one('machine-preacher-curl', 'جهاز') },
      {
        id: 'triceps-1',
        name: 'تراي 1',
        moves: {
          machine: one('cable-rope-pushdown', 'كيبل، حبل لتحت'),
          free: one('dumbbell-seated-overhead-tricep-extension', 'دمبل فوق الرأس'),
        },
      },
      {
        id: 'triceps-2',
        name: 'تراي 2',
        moves: {
          machine: one('machine-tricep-extension', 'جهاز'),
          free: one('ez-bar-skullcrusher', 'بار زجزاج للجبهة'),
        },
      },
      {
        id: 'shoulder-side',
        name: 'كتف جانبي',
        moves: { machine: one('machine-lateral-raise', 'جهاز'), free: one('dumbbell-lateral-raise', 'دمبل') },
      },
      {
        id: 'shoulder-front',
        name: 'كتف أمامي',
        moves: { machine: one('cable-front-raise', 'كيبل'), free: one('dumbbell-front-raise', 'دمبل') },
      },
      {
        id: 'shoulder-rear',
        name: 'كتف خلفي',
        moves: { machine: one('reverse-pec-deck', 'جهاز'), free: one('dumbbell-rear-delt-fly', 'دمبل') },
      },
      {
        id: 'forearms',
        name: 'سواعد',
        moves: { machine: one('cable-wrist-curl', 'كيبل'), free: one('dumbbell-wrist-curl', 'دمبل') },
      },
    ],
  },
  { id: 'fri', name: 'الجمعة', title: '', slots: [] },
  { id: 'sat', name: 'السبت', title: '', slots: [] },
]

export const MUSCLES: Record<string, string> = {
  Quads: 'الفخذ الأمامي',
  Glutes: 'المؤخرة',
  Adductors: 'الفخذ الداخلي',
  Abductors: 'الفخذ الخارجي',
  Hamstrings: 'الفخذ الخلفي',
  Calves: 'البطات',
  Chest: 'الصدر',
  'Front Delts': 'الكتف الأمامي',
  'Side Delts': 'الكتف الجانبي',
  'Rear Delts': 'الكتف الخلفي',
  Triceps: 'الترايسبس',
  Biceps: 'البايسبس',
  Forearms: 'السواعد',
  Lats: 'المجنص',
  'Upper Back': 'أعلى الظهر',
  Traps: 'الترابيس',
  'Lower Back': 'أسفل الظهر',
  Core: 'البطن',
  'Hip Flexors': 'أعلى الفخذ',
  Obliques: 'الخواصر',
}

export const movesOf = (slot: Slot, week: WeekType) => (Array.isArray(slot.moves) ? slot.moves : slot.moves[week])

export const alternates = (day: Day) => day.slots.some((slot) => !Array.isArray(slot.moves))

export const allMoves = () =>
  DAYS.flatMap((day) => day.slots.flatMap((s) => (Array.isArray(s.moves) ? s.moves : [...s.moves.machine, ...s.moves.free])))
