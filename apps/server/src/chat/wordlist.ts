// ─────────────────────────────────────────────────────────────────────────────
//  Chat word list: edit freely. One entry per line, in quotes, with a comma.
//
//  How entries match (letters only; capitals, accents, l33tspeak like "sh1t"
//  or "@ss", stretched letters like "fuuuck" and s p a c e d letters are all
//  handled automatically):
//
//    "word"       the whole word only            ("ass" won't hit "class")
//    "word*"      any word starting with it      ("fuck*" hits "fucking")
//    "*word*"     anywhere inside a word         ("*fuck*" hits "motherfucker")
//    "two words"  those words in a row           ("kill yourself")
//
//  Matching words are replaced with ***** in everyone's chat. Changes apply
//  after the game server redeploys (Render does this on every push to main).
// ─────────────────────────────────────────────────────────────────────────────

/** Swearing, slurs and sexual words (English). */
export const ENGLISH: string[] = [
  "*fuck*",
  "*shit*",
  "bitch*",
  "cunt*",
  "dick",
  "dicks",
  "dickhead*",
  "cock",
  "cocks",
  "cocksucker*",
  "pussy",
  "pussies",
  "ass",
  "asshole*",
  "arse",
  "arsehole*",
  "bastard*",
  "wanker*",
  "twat*",
  "slut*",
  "whore*",
  "porn*",
  "nude",
  "nudes",
  "nudez",
  "sexy",
  "sex",
  "dildo*",
  "boob*",
  "tits",
  "titties",
  "horny",
  "rape",
  "raped",
  "rapist*",
  "*nigg*",
  "nigga*",
  "fag",
  "fags",
  "faggot*",
  "retard*",
  "tranny",
  "spic",
  "chink",
  "kike",
  "kys",
  "kill yourself",
  "kill urself",
  "go die",
];

/**
 * Nigerian English, Pidgin, Yoruba, Igbo and Hausa insults and vulgar words.
 * A starter list: add the terms your players actually use, and remove any that
 * are too strict for friendly banter (e.g. "mumu" is often playful).
 */
export const NIGERIAN: string[] = [
  "ashawo",
  "ashawos",
  "olosho",
  "oloshi",
  "werey",
  "weyrey",
  "olodo",
  "agbaya",
  "didirin",
  "mumu",
  "mugu",
  "maga",
  "toto",
  "nack",
  "knack",
  "your papa",
  "your mama",
  "ur papa",
  "ur mama",
  "ewu",
  "onye ara",
  "dan iska",
  "shege",
  // Add more here…
];

/**
 * Off-platform contact and scam bait. Hidden so nobody (especially younger
 * players) gets pulled into private chats or "free Nexium" scams elsewhere.
 */
export const OFF_PLATFORM: string[] = [
  "whatsapp",
  "whatsap",
  "watsapp",
  "telegram",
  "snapchat",
  "snap me",
  "instagram",
  "insta",
  "discord",
  "tiktok",
  "facebook",
  "dm me",
  "inbox me",
  "call me",
  "text me",
  "free nexium",
  "free robux",
];

export const BLOCKED_WORDS: string[] = [...ENGLISH, ...NIGERIAN, ...OFF_PLATFORM];
