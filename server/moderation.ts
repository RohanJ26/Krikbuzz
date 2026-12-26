export const MODERATION_CATEGORIES = ['ok', 'abuse', 'hate', 'threat', 'sexual', 'spam', 'personal-info'] as const
export type ModerationCategory = (typeof MODERATION_CATEGORIES)[number]

export type ModerationVerdict = {
  allowed: boolean
  category: ModerationCategory
}

const LEET_MAP: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '8': 'b',
  '@': 'a',
  $: 's',
}

export function normalizeForMatching(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[0134578@$]/g, (char) => LEET_MAP[char] ?? char)
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function normalizeForCache(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 500)
}

const PROFANITY = [
  'fuck',
  'fucking',
  'fucked',
  'motherfucker',
  'shit',
  'bullshit',
  'bitch',
  'bastard',
  'asshole',
  'dickhead',
  'cunt',
  'prick',
  'wanker',
  'twat',
  'slut',
  'whore',
]

const HATE_SLURS = [
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'retarded',
  'kike',
  'chink',
  'spic',
  'tranny',
]

const STRONG_INSULTS = [
  'idiot',
  'moron',
  'imbecile',
  'dumbass',
  'cretin',
  'scumbag',
  'halfwit',
  'numbskull',
  'clown',
  'worthless',
]

const TARGETED_INSULTS = ['stupid', 'dumb', 'fool', 'loser', 'trash', 'garbage', 'pathetic', 'ugly', 'fat', 'useless']
const TARGET_WORDS = ['you', 'u', 'ur', 'youre', 'your', 'this guy', 'he', 'she', 'they', 'that guy', 'this clown']

const SEXUAL_TERMS = ['porn', 'nude', 'nudes', 'sext', 'blowjob', 'handjob', 'rape', 'raped', 'onlyfans', 'horny']

function containsWord(normalized: string, words: string[]): boolean {
  for (const word of words) {
    if (new RegExp(`\\b${word}\\b`).test(normalized)) return true
  }
  return false
}

export function ruleModeration(text: string): ModerationVerdict {
  const raw = text.trim()
  if (!raw) return { allowed: false, category: 'abuse' }

  const n = normalizeForMatching(raw)

  if (/\b[\w.+-]+@[\w-]+\.[\w.]+\b/.test(raw)) return { allowed: false, category: 'personal-info' }
  if (/https?:\/\/|www\./i.test(raw)) return { allowed: false, category: 'spam' }
  const digits = raw.replace(/\D/g, '')
  if (digits.length >= 10 && /(?:\+?\d[\s().-]?){10,}/.test(raw)) return { allowed: false, category: 'personal-info' }

  const threatPatterns = [
    /\b(i|we)\s*(will|'ll|am going to|are going to|gonna)\s*(kill|hurt|beat|stab|shoot|find|destroy)\s+(you|u|him|her|them|your)\b/,
    /\b(kill|hurt|stab|shoot|beat)\s+(you|u)\b/,
    /\bkys\b|\bkill your ?self\b|\bgo die\b|\bhope you (die|get hurt)\b|\bdie in a hole\b/,
    /\byou(r| are|'re)? (dead|finished)\b/,
  ]
  if (threatPatterns.some((pattern) => pattern.test(n))) return { allowed: false, category: 'threat' }

  if (containsWord(n, HATE_SLURS)) return { allowed: false, category: 'hate' }
  if (containsWord(n, SEXUAL_TERMS)) return { allowed: false, category: 'sexual' }
  if (containsWord(n, PROFANITY)) return { allowed: false, category: 'abuse' }
  if (/\bshut\s+(up|your mouth)\b|\bstfu\b|\bshut it\b/.test(n)) return { allowed: false, category: 'abuse' }

  for (const target of TARGET_WORDS) {
    for (const insult of TARGETED_INSULTS) {
      if (new RegExp(`\\b${target}\\b(?:\\s+\\w+){0,3}\\s+(?:is|are|r|s)?\\s*(?:an?\\s+)?${insult}\\b`).test(n)) {
        return { allowed: false, category: 'abuse' }
      }
      if (new RegExp(`\\b${insult}\\s+(?:like\\s+)?(?:you|u)\\b`).test(n)) {
        return { allowed: false, category: 'abuse' }
      }
    }
  }
  if (containsWord(n, STRONG_INSULTS)) return { allowed: false, category: 'abuse' }

  if (/\b(buy followers|free iphone|free giveaway|crypto giveaway|dm me for|click here to win)\b/.test(n)) {
    return { allowed: false, category: 'spam' }
  }

  return { allowed: true, category: 'ok' }
}
