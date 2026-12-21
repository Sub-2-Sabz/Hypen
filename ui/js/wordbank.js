// Offline writer's word bank: stronger alternatives for words that are overused in fiction, grouped by nuance,
// plus ladders of intensity and body-language cues. Works with no internet.
// Format: key -> [[alternative, nuance], ...]
export const OVERUSED = {
  said: [['murmured', 'low, private'], ['muttered', 'under the breath, grudging'], ['whispered', 'hushed, secret'], ['replied', 'answering something'], ['snapped', 'sharp, angry'], ['offered', 'a suggestion'], ['admitted', 'reluctant honesty'], ['countered', 'pushing back'], ['ventured', 'tentative'], ['declared', 'firm, public']],
  asked: [['wondered', 'half to oneself'], ['pressed', 'insisting'], ['probed', 'digging for more'], ['queried', 'formal'], ['demanded', 'forceful'], ['ventured', 'carefully']],
  walked: [['strode', 'long, confident steps'], ['trudged', 'heavy, tired'], ['ambled', 'slow, relaxed'], ['marched', 'stiff, purposeful'], ['crept', 'quiet, careful'], ['stalked', 'angry, predatory'], ['wandered', 'aimless'], ['shuffled', 'dragging feet'], ['padded', 'soft, quiet'], ['staggered', 'unsteady']],
  ran: [['sprinted', 'full speed'], ['bolted', 'sudden, afraid'], ['dashed', 'quick, short'], ['jogged', 'steady, easy'], ['scrambled', 'clumsy, urgent'], ['fled', 'running from danger'], ['raced', 'against time']],
  looked: [['glanced', 'quick'], ['stared', 'fixed, long'], ['gazed', 'lingering, soft'], ['peered', 'straining to see'], ['glared', 'angry'], ['squinted', 'against light or doubt'], ['studied', 'carefully'], ['scanned', 'searching'], ['eyed', 'wary, appraising'], ['regarded', 'formal, weighing']],
  smiled: [['grinned', 'wide, playful'], ['smirked', 'smug'], ['beamed', 'radiant'], ['simpered', 'fake, silly'], ['allowed a smile', 'restrained'], ['mustered a smile', 'forced']],
  laughed: [['chuckled', 'soft, amused'], ['giggled', 'light, nervous'], ['roared', 'loud, hearty'], ['snorted', 'unrefined'], ['cackled', 'wild, wicked'], ['guffawed', 'booming']],
  cried: [['sobbed', 'heaving'], ['wept', 'quiet, sorrowful'], ['blubbered', 'messy'], ['whimpered', 'small, afraid'], ['wailed', 'loud grief']],
  shouted: [['yelled', 'plain, loud'], ['bellowed', 'deep, furious'], ['barked', 'short, commanding'], ['roared', 'wild'], ['hollered', 'across a distance'], ['thundered', 'booming, authoritative']],
  went: [['headed', 'toward a goal'], ['moved', 'neutral'], ['made for', 'determined'], ['retreated', 'backing away'], ['wandered', 'aimless'], ['slipped', 'unseen']],
  got: [['received', 'formal'], ['fetched', 'went and brought'], ['grabbed', 'quick'], ['obtained', 'effort'], ['became', 'changed state'], ['reached', 'arrived']],
  took: [['seized', 'forceful'], ['plucked', 'delicate, quick'], ['snatched', 'sudden'], ['accepted', 'willing'], ['claimed', 'rightful'], ['lifted', 'light']],
  saw: [['noticed', 'became aware'], ['spotted', 'picked out'], ['glimpsed', 'briefly'], ['witnessed', 'serious event'], ['made out', 'with effort'], ['caught sight of', 'suddenly']],
  felt: [['sensed', 'without proof'], ['registered', 'noticed a sensation'], ['was aware of', 'quietly'], ['bore', 'endured'], ['suffered', 'pain']],
  thought: [['wondered', 'curious'], ['reasoned', 'logical'], ['suspected', 'unproven'], ['mused', 'dreamily'], ['reckoned', 'casual'], ['realised', 'sudden clarity']],
  nodded: [['dipped her head', 'brief'], ['inclined his head', 'formal'], ['agreed with a nod', 'plain'], ['gave a curt nod', 'cold']],
  turned: [['spun', 'fast'], ['pivoted', 'sharp'], ['swivelled', 'on a seat'], ['wheeled', 'sudden, around'], ['twisted', 'awkward']],
  pulled: [['yanked', 'violent'], ['tugged', 'gentle'], ['hauled', 'heavy'], ['dragged', 'resisting'], ['drew', 'smooth']],
  good: [['excellent', 'high quality'], ['sound', 'reliable'], ['decent', 'acceptable'], ['wholesome', 'morally good'], ['splendid', 'delightful'], ['solid', 'dependable'], ['fine', 'satisfactory']],
  bad: [['dire', 'serious'], ['rotten', 'spoiled, unpleasant'], ['wretched', 'miserable'], ['shoddy', 'poor quality'], ['foul', 'disgusting'], ['grim', 'bleak']],
  big: [['vast', 'enormous in extent'], ['towering', 'tall and imposing'], ['hulking', 'heavy, menacing'], ['sprawling', 'spread out'], ['massive', 'heavy and huge'], ['immense', 'beyond scale']],
  small: [['tiny', 'very little'], ['slight', 'delicate'], ['cramped', 'too small to move'], ['petite', 'neat and small'], ['meagre', 'too little'], ['compact', 'neatly small']],
  happy: [['elated', 'high, thrilled'], ['content', 'quietly satisfied'], ['delighted', 'pleased'], ['buoyant', 'light-hearted'], ['jubilant', 'celebrating'], ['radiant', 'glowing']],
  sad: [['sorrowful', 'deep'], ['downcast', 'looking down, gloomy'], ['forlorn', 'abandoned'], ['wistful', 'longing'], ['crestfallen', 'sudden disappointment'], ['bereft', 'something lost']],
  angry: [['furious', 'intense'], ['livid', 'white-hot'], ['irritated', 'mild'], ['seething', 'held in'], ['indignant', 'offended'], ['incensed', 'provoked']],
  scared: [['terrified', 'extreme'], ['uneasy', 'mild'], ['petrified', 'frozen'], ['apprehensive', 'dreading'], ['rattled', 'shaken'], ['wary', 'on guard']],
  tired: [['exhausted', 'drained'], ['weary', 'worn down'], ['drained', 'empty'], ['spent', 'nothing left'], ['bleary', 'eyes heavy'], ['drowsy', 'half asleep']],
  beautiful: [['striking', 'catches the eye'], ['exquisite', 'delicate, perfect'], ['radiant', 'glowing'], ['graceful', 'elegant movement'], ['breathtaking', 'stops you'], ['lovely', 'warm, pleasant']],
  ugly: [['grotesque', 'distorted'], ['hideous', 'horrible'], ['unsightly', 'unpleasant to see'], ['misshapen', 'wrong shape'], ['drab', 'dull']],
  very: [['utterly', 'completely'], ['deeply', 'inwardly'], ['terribly', 'to a bad degree'], ['remarkably', 'surprisingly'], ['(drop it)', 'pick a stronger word instead']],
  suddenly: [['abruptly', 'without warning'], ['all at once', 'together'], ['without warning', 'plain'], ['in an instant', 'fast'], ['out of nowhere', 'startling']],
  quickly: [['swiftly', 'smooth'], ['hurriedly', 'rushed'], ['briskly', 'energetic'], ['in a flash', 'instant'], ['promptly', 'on time']],
  slowly: [['gradually', 'bit by bit'], ['cautiously', 'carefully'], ['leisurely', 'unhurried'], ['haltingly', 'stopping and starting'], ['steadily', 'even']],
  thing: [['object', 'a physical item'], ['matter', 'an issue'], ['detail', 'a small part'], ['device', 'a tool'], ['idea', 'a thought']],
  nice: [['kind', 'gentle'], ['pleasant', 'agreeable'], ['charming', 'winning'], ['gracious', 'courteous'], ['thoughtful', 'considerate']],
  stuff: [['belongings', 'owned'], ['supplies', 'for use'], ['clutter', 'messy'], ['gear', 'equipment'], ['odds and ends', 'small mixed']],
};

/** Emotion ladders: weak to strong, so a scene can climb. */
export const LADDERS = {
  Anger: ['annoyed', 'irritated', 'frustrated', 'angry', 'furious', 'livid', 'incandescent'],
  Fear: ['wary', 'uneasy', 'afraid', 'frightened', 'terrified', 'petrified'],
  Joy: ['pleased', 'cheerful', 'happy', 'delighted', 'elated', 'ecstatic'],
  Sadness: ['wistful', 'down', 'sad', 'sorrowful', 'grief-stricken', 'devastated'],
  Surprise: ['startled', 'surprised', 'astonished', 'stunned', 'thunderstruck'],
  Tired: ['sleepy', 'weary', 'worn out', 'exhausted', 'spent'],
  Cold: ['cool', 'chilly', 'cold', 'freezing', 'bitter'],
  Hot: ['warm', 'hot', 'sweltering', 'scorching'],
  Light: ['dim', 'faint', 'soft', 'bright', 'dazzling', 'blinding'],
  Noise: ['hush', 'murmur', 'chatter', 'din', 'clamour', 'roar'],
};

/** Show, don't tell: physical cues for an emotion. */
export const CUES = {
  Nervous: ['fingers drummed the table', 'a dry swallow', 'weight shifting foot to foot', 'palms damp against her sleeves', 'a laugh that came out too quick'],
  Angry: ['jaw tight enough to ache', 'knuckles whitening', 'a slow, careful breath through the nose', 'voice gone flat and quiet', 'the sharp scrape of a chair'],
  Sad: ['eyes fixed on nothing', 'a thumb worrying the hem', 'shoulders folding inward', 'the words caught somewhere behind his teeth', 'a smile that did not reach her eyes'],
  Afraid: ['skin prickling along the arms', 'breath held too long', 'heartbeat loud in the ears', 'a step back before the thought arrived', 'the sudden cold in the fingertips'],
  Happy: ['a grin she could not smooth away', 'lightness in the chest', 'laughter bubbling up unbidden', 'a spring in the step', 'warmth spreading up the neck'],
  Embarrassed: ['heat climbing the cheeks', 'eyes dropping to the floor', 'a hand raised to hide the face', 'a clumsy laugh', 'the urge to vanish'],
  Suspicious: ['eyes narrowing a fraction', 'head tilting', 'arms crossing slowly', 'a pause one beat too long', 'the question behind the question'],
  Tired: ['a yawn swallowed in a fist', 'eyelids heavy as wet coats', 'a slow blink', 'leaning on the nearest wall', 'thoughts moving like cold syrup'],
};

/** The five senses, for adding detail. */
export const SENSES = {
  Sight: ['gleaming', 'smudged', 'flickering', 'drab', 'mottled', 'glinting', 'hazy', 'stark'],
  Sound: ['creak', 'hiss', 'rumble', 'rustle', 'clatter', 'thrum', 'whine', 'echo'],
  Smell: ['musty', 'smoky', 'sharp', 'sweet', 'metallic', 'earthy', 'stale', 'briny'],
  Touch: ['rough', 'clammy', 'silky', 'gritty', 'prickly', 'slick', 'brittle', 'velvety'],
  Taste: ['bitter', 'tart', 'salty', 'sour', 'smoky', 'cloying', 'bland', 'rich'],
};

/** Search the bank. Returns groups: [{title, items:[{word, note}]}] */
export function searchBank(q) {
  q = String(q || '').trim().toLowerCase();
  if (!q) return [];
  const out = [];
  for (const [k, alts] of Object.entries(OVERUSED)) {
    if (!alts.length) continue;
    if (k === q || k.startsWith(q) || alts.some(([w]) => w.includes(q))) out.push({ title: `Instead of “${k}”`, items: alts.map(([word, note]) => ({ word, note })) });
  }
  for (const [k, steps] of Object.entries(LADDERS)) if (k.toLowerCase().startsWith(q) || steps.some(s => s.includes(q))) out.push({ title: `${k}, weak to strong`, items: steps.map(word => ({ word, note: '' })) });
  for (const [k, cues] of Object.entries(CUES)) if (k.toLowerCase().startsWith(q) || cues.some(c => c.includes(q))) out.push({ title: `Showing “${k.toLowerCase()}”`, items: cues.map(word => ({ word, note: '' })), phrases: true });
  for (const [k, ws] of Object.entries(SENSES)) if (k.toLowerCase().startsWith(q) || ws.some(w => w.startsWith(q))) out.push({ title: k, items: ws.map(word => ({ word, note: '' })) });
  return out;
}
export const bankGroups = () => [
  ...Object.keys(OVERUSED).filter(k => OVERUSED[k].length).map(k => ({ title: `Instead of “${k}”`, items: OVERUSED[k].map(([word, note]) => ({ word, note })) })),
  ...Object.entries(LADDERS).map(([k, s]) => ({ title: `${k}, weak to strong`, items: s.map(word => ({ word, note: '' })) })),
  ...Object.entries(CUES).map(([k, c]) => ({ title: `Showing “${k.toLowerCase()}”`, items: c.map(word => ({ word, note: '' })), phrases: true })),
  ...Object.entries(SENSES).map(([k, w]) => ({ title: k, items: w.map(word => ({ word, note: '' })) })),
];
