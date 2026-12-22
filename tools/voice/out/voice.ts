// The commentator: short lines on the delivery and on the umpire's call, on screen (hud.say) and spoken. Every line
// below is recorded (a South Asian English commentator, the voice the user picked on 22 December 2026:
// tools/voice/build_voice.py, played by the sound module from voice.json). A line with no recording is spoken by the
// phone (the Web Speech API in a browser; in the Android app, the phone's TextToSpeech through UCAndroid.speak).
// Lines are picked so the same one doesn't come twice running.

export type Mood = 'good' | 'bad' | 'info';

interface AndroidVoice { speak?(text: string, pitch: number, rate: number, volume: number): void; stopSpeaking?(): void }
const android = () => (window as unknown as { UCAndroid?: AndroidVoice }).UCAndroid;

/** The recorded lines: speak() is true when the line has a recording (playing, or still loading), false when the
 *  phone should say it instead. */
export interface Clips { speak(text: string): boolean; hush(): void }

export interface Voice {
  /** Speak a line (cutting off the one before). */
  say(text: string, mood?: Mood): void;
  setVolume(v: number): void;
  stop(): void;
}

export function createVoice(clips?: Clips): Voice {
  const synth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
  let voice: SpeechSynthesisVoice | null = null;
  let volume = 0.8;
  // an English commentator's voice: British, Indian, Australian or South African English first
  const choose = () => {
    const all = synth?.getVoices() ?? [];
    const lang = (v: SpeechSynthesisVoice) => v.lang.replace('_', '-').toLowerCase();
    for (const want of ['en-gb', 'en-in', 'en-au', 'en-za', 'en-nz', 'en-ie', 'en-us']) {
      const of = all.filter((v) => lang(v) === want);
      const male = of.find((v) => /male|daniel|george|ryan|rishi|ravi|james|oliver|arthur/i.test(v.name) && !/female/i.test(v.name));
      if (of.length) { voice = male ?? of[0]; return; }
    }
    voice = all.find((v) => lang(v).startsWith('en')) ?? null;
  };
  if (synth) {
    choose();
    synth.addEventListener?.('voiceschanged', choose);
  }
  return {
    say(text, mood = 'info') {
      if (volume <= 0.01) return;
      if (clips?.speak(text)) return;
      const pitch = mood === 'bad' ? 0.82 : mood === 'good' ? 1.06 : 1;
      const rate = mood === 'bad' ? 0.97 : 1.07;
      const a = android();
      if (a?.speak) { a.speak(text, pitch, rate, volume); return; }
      if (!synth) return;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      if (voice) u.voice = voice;
      u.lang = voice?.lang ?? 'en-GB';
      u.pitch = pitch;
      u.rate = rate;
      u.volume = Math.min(1, volume * 1.15);
      synth.speak(u);
    },
    setVolume(v) { volume = v; },
    stop() {
      clips?.hush();
      synth?.cancel();
      android()?.stopSpeaking?.();
    },
  };
}

/** Pick one of the lines, not the one picked last time from the same list. */
const last = new WeakMap<readonly string[], number>();
export function line(of: readonly string[]): string {
  let i = Math.floor(Math.random() * of.length);
  if (of.length > 1 && i === last.get(of)) i = (i + 1) % of.length;
  last.set(of, i);
  return of[i];
}

// ---- what the commentator says ------------------------------------------------------------------------------
/** On the delivery, by what it did. */
export const ON_BALL = {
  inswing: ['Great inswing!', 'Swinging back in, late!', 'Hooping in!'],
  outswing: ['Lovely outswing!', 'Shaping away beautifully!', 'That one moved away late!'],
  reverse: ['Reverse swing, late and lethal!', 'The old ball is talking!'],
  seam: ['Jagged back off the seam!', 'Nipped off the seam!'],
  spin: ['Great spin!', 'Ripped it!', 'Big turn there!', 'That has spun a long way!'],
  wrong: ['The wrong one!', 'Beaten by the googly!', 'Turned the other way!'],
  skid: ['Skidded straight on!', 'Hurried on to him!'],
  slower: ['Lovely change of pace!', 'The slower ball, beautifully disguised!'],
  yorker: ['Right in the blockhole!', 'Toe-crusher!'],
  pace: ['Serious pace!', 'That was rapid!', 'Thunderbolt!'],
  any: ['What a delivery!', 'What a peach of a delivery!', 'Beauty!', 'Unplayable!', 'Top-class bowling!'],
  edge: ['Big appeal behind!', 'Was there a nick?', 'Beaten! Or was it?'],
  keeper: ['Lightning work from the keeper!', 'Quick hands behind the stumps!'],
  runout: ['Brilliant fielding!', 'This is going to be tight!', 'Lightning-quick work!'],
  direct: ['Direct hit!', 'What a throw! Direct hit!', 'Bullseye!'],
  backup: ["Straight back past the bowler!", "Did the bowler get a finger to that?", "Onto the stumps at the bowler's end!", 'Was he backing up too far?'],
} as const;

/** On the umpire's call. */
export const ON_CALL = {
  right: ['Excellent decision!', 'Spot on, umpire!', 'Superb call!', 'Textbook umpiring!', 'Could not have called it better!'],
  rightClose: ['Millimetres in it, and you nailed it!', 'Brave call, and a brilliant one!', 'Sharp eyes! Excellent decision!'],
  wrong: [
    // the user's lines (22 December 2026): their English ones, then their Urdu ones put into English
    'Bro, uninstall your eyes!', 'What a brainless decision!', 'Did you buy your umpire badge?',
    'Even the stumps are laughing at you!', "That's embarrassing, mate!", 'Have you ever watched cricket before?',
    "Go home, mate. You're done!", "Someone check this umpire's eyesight!", "Hey, are you blind? Can't you see?",
    'Did you leave your brain at home?', 'Are you an umpire, or is this a joke?', 'Put your glasses on first!',
    'Is that a decision, or just wishful thinking?', 'Are you asleep out there?', 'Have some shame, umpire!',
    'Are you here for cricket, or for a circus?', 'A monkey would make a better decision than that!',
    "Donate your eyes, you're not using them!", 'Brother, who made you an umpire?',
    'Look, even the wicket is laughing at you!', 'Use your brain, not the remote!',
    'Go home, brother. This job is beyond you!', 'Is this umpiring, or a lottery?',
    'Even a blind man could have seen that!', 'Oh dear, that is a shocker!', 'Were you watching the same game?',
    'That is a howler!', 'Time to book an eye test, umpire!', 'Terrible decision!', 'The crowd cannot believe it!',
  ],
  late: ['Too slow! The moment has gone!', 'Make a decision, umpire!'],
  /** A streak thrown away: the strongest of them. */
  streakLost: [
    'You have thrown it all away! Hand back the white coat!', 'Shocking! Is that the best you have got, umpire?',
    'That streak is gone, and so is your reputation!', 'Absolutely dreadful! You should be umpiring the car park!',
    'Disaster! The worst umpiring we have seen all season!',
  ],
  saved: ['A second chance! Do not waste it!', 'Back from the dead! Keep it going!'],
} as const;
