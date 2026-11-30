// Word tables for the multilingual command parser (English, Hindi, Kannada; Roman and native script).
// Entries are normalised by commandParser.js when the index is built, so casing, punctuation and
// zero-width joiners here do not matter. Multi-word entries are matched as phrases.

export const INTENT_WORDS = {
  CALL: ['call', 'auto call', 'dial', 'phone', 'lagao', 'lagao ji', 'call karo', 'call madi', 'call maadi', 'kare maadi',
    'ಕರೆ ಮಾಡಿ', 'कॉल करो', 'लगाओ', 'कॉल'],
  MERGE: ['merge', 'marge', 'merge karo', 'merge madi', 'merge maadi', 'join', 'conference', 'ವಿಲೀನ', 'जोड़ो', 'मर्ज'],
  HOLD: ['hold', 'wait', 'hold karo', 'hold madi', 'ruko', 'nillisu', 'ನಿಲ್ಲಿಸು', 'रुको'],
  RESUME: ['resume', 'unhold', 'wapas', 'continue'],
  ADD: ['add', 'jodo', 'serisi', 'add karo'],
  DROP: ['drop', 'remove', 'hata do', 'hatao', 'tegedu'],
  HANGUP: ['hang up', 'hangup', 'end call', 'end', 'cut', 'cut call', 'disconnect', 'kaat do', 'katt', 'mugisu'],
  RETRY: ['retry', 'again', 'dobara', 'mattomme', 'phir se'],
  CANCEL: ['cancel', 'stop', 'leave it', 'rehne do'],
  YES: ['yes', 'yeah', 'yep', 'yup', 'haan', 'haa', 'han', 'ha', 'ji haan', 'houdu', 'hauda', 'sari', 'ok', 'okay', 'theek hai', 'ಹೌದು', 'हाँ'],
  NO: ['no', 'nahi', 'nahin', 'beda', 'illa', 'cancel', 'mat karo', 'ಬೇಡ', 'नहीं'],
  SKIP: ['skip', 'later', 'baad mein'],
};

// Words that mean "join". With a slot ("jodo lineman 2") they mean ADD; alone they mean MERGE.
export const JOIN_WORDS = ['join', 'jodo', 'जोड़ो'];

export const ROLE_WORDS = {
  operator: ['operator', 'operater', 'opretor', 'ऑपरेटर', 'ओपरेटर', 'ಆಪರೇಟರ್'],
  lineman: ['lineman', 'line man', 'linemen', 'line', 'लाइनमैन', 'ಲೈನ್\u200cಮ್ಯಾನ್'],
};

// Digits (any length) are handled by the parser. 1 to 4 are slot numbers; up to 20 are feeder numbers.
export const NUMBER_WORDS = {
  1: ['one', 'first', 'ek', 'ondu', 'onde', 'एक', 'ಒಂದು'],
  2: ['two', 'second', 'do', 'eradu', 'दो', 'ಎರಡು'],
  3: ['three', 'third', 'teen', 'mooru', 'moru', 'तीन', 'ಮೂರು'],
  4: ['four', 'fourth', 'chaar', 'char', 'naalku', 'nalku', 'चार', 'ನಾಲ್ಕು'],
  5: ['five', 'paanch', 'panch', 'aidu', 'पाँच'],
  6: ['six', 'chhe', 'chhah', 'aaru', 'छह'],
  7: ['seven', 'saat', 'elu', 'सात'],
  8: ['eight', 'aath', 'entu', 'आठ'],
  9: ['nine', 'nau', 'ombattu', 'नौ'],
  10: ['ten', 'das', 'hattu', 'दस'],
  11: ['eleven'], 12: ['twelve'], 13: ['thirteen'], 14: ['fourteen'], 15: ['fifteen'],
  16: ['sixteen'], 17: ['seventeen'], 18: ['eighteen'], 19: ['nineteen'], 20: ['twenty'],
};

// Sound-alikes Android/Chrome returns for the digits 1 to 4 ("2" often arrives as "to", "4" as "for").
// They map straight to the number with NO "did you mean" question. They score slightly below exact words (0.9).
export const WEAK_NUMBER_WORDS = {
  won: 1, want: 1, wan: 1,
  to: 2, too: 2, tu: 2,
  tree: 3, free: 3,
  for: 4, fore: 4,
};

export const FEEDER_WORDS = ['f', 'eff', 'ef', 'feeder', 'feder'];

export const STATUS_WORDS = {
  tripped: ['tripped', 'tripp', 'stripped', 'trip', 'ट्रिप'],
  underLC: ['under lc', 'under l c', 'lc', 'line clear', 'under el see', 'el see'],
  charged: ['charged', 'charge', 'test charged', 'charging', 'on'],
};

// Dropped before matching: politeness, noise, and Hindi/Kannada particles.
export const FILLER_WORDS = ['please', 'pls', 'plz', 'ji', 'sir', 'madam', 'ko', 'ge', 'ke', 'ki', 'ka', 'ne', 'na',
  'uh', 'uhh', 'um', 'umm', 'hmm', 'er', 'ah', 'the', 'a', 'an', 'me', 'my', 'number', 'karo', 'madi', 'maadi', 'kare',
  'kijiye', 'करो', 'को', 'ಮಾಡಿ', 'ಗೆ', 'st', 'nd', 'rd', 'th']; // st/nd/rd/th: "1st", "2nd" split by the normaliser

export const INTENT_LABEL = {
  CALL: 'call', MERGE: 'merge', HOLD: 'hold', RESUME: 'resume', ADD: 'add', DROP: 'drop', HANGUP: 'hang up',
  RETRY: 'retry', CANCEL: 'cancel', YES: 'yes', NO: 'no', SKIP: 'skip',
};
