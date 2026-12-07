// ── Story — port of story.cpp / story.hpp (intro pages + death epilogue)

export const INTRO = [
  { zh: '隔离带失守那天，没有人被通知。',
    en: 'Nobody was told the day the quarantine line fell.' },
  { zh: '城市被划成二十五块。广播里只剩一句：向末日圣所靠拢。',
    en: 'The city was cut into twenty-five blocks. One line survived on the '
      + 'radio: head for the Last Sanctuary.' },
  { zh: '白天搜刮，入夜别再走动。你活得越久，它们跑得越快。',
    en: 'Scavenge by day; after dark, stop moving. The longer you last, the '
      + 'faster they run.' },
  { zh: '安全区会慢慢治好你，火把能撑半宿。别空手出门。',
    en: 'Safe zones mend you slowly, a torch buys half a night. Never leave '
      + 'empty-handed.' },
];

export function epilogueBand(days) {
  if (days >= 7) return 'Legend';
  if (days >= 3) return 'LongRun';
  return 'FirstNights';
}

const EPILOGUE = {
  Legend: { zh: '你走得很远。末日圣所的门，也许真的存在。',
    en: "You got far. Maybe the Last Sanctuary's door is real after all." },
  LongRun: { zh: '你撑过了几个夜晚。这里终究没有你的位置。',
    en: 'You outlasted a few nights. This place still had no room for you.' },
  FirstNights: { zh: '你没能熬过最初几夜。',
    en: 'You did not last the first nights.' },
};

export function epilogue(days, lang) {
  const band = EPILOGUE[epilogueBand(days)];
  return lang === 0 ? band.zh : band.en;
}
