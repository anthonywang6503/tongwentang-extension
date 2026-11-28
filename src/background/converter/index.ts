import { createConverterMap, type Converter } from 'tongwen-core';
import { LangType, type DicObj, type SrcPack } from 'tongwen-core/dictionaries';
import type { PrefWord } from '../../preference/types/v2';
import { bgGetPref } from '../state/storage';
import { convertBatchWithZhconvert, convertWithZhconvert } from '../zhconvert';

const getDict = async (dir: LangType, type: 'char' | 'phrase') => {
  return fetch(`dictionaries/${dir}-${type}.min.json`).then(async r => r.json() as Promise<DicObj>);
};

const createSrcPack = async ({ default: def, custom }: PrefWord): Promise<SrcPack> => {
  return Promise.all([
    def.s2t.char ? getDict(LangType.s2t, 'char') : {},
    def.s2t.phrase ? getDict(LangType.s2t, 'phrase') : {},
    def.t2s.char ? getDict(LangType.t2s, 'char') : {},
    def.t2s.phrase ? getDict(LangType.t2s, 'phrase') : {},
  ]).then(([ss, sp, ts, tp]) => ({ s2t: [ss, sp, custom.s2t], t2s: [ts, tp, custom.t2s] }));
};

let converter: Converter | undefined = undefined;
let queue: Promise<Converter> | undefined = undefined;

export const getConverter = async (): Promise<Converter> => {
  return converter
    ? Promise.resolve(converter)
    : (queue ??
        (queue = bgGetPref()
          .then(async pref => createSrcPack(pref.word))
          .then(src => (converter = createConverterMap(src)))));
};

export const convertPhrase = async (target: LangType, text: string, word: PrefWord): Promise<string> => {
  if (word.default[target].zhconvert) {
    const converted = await convertWithZhconvert(target, text, word.zhconvert);
    if (converted !== undefined) return converted;
  }

  return getConverter().then(converter => converter.phrase(target, text));
};

export const convertPhrases = async (target: LangType, texts: string[], word: PrefWord): Promise<string[]> => {
  if (texts.length === 0) return [];

  if (word.default[target].zhconvert) {
    const converted = await convertBatchWithZhconvert(target, texts, word.zhconvert);
    if (converted.every((item): item is string => item !== undefined)) {
      return converted;
    }

    const localConverter = await getConverter();
    return converted.map((item, idx) => item ?? localConverter.phrase(target, texts[idx]));
  }

  const localConverter = await getConverter();
  return texts.map(text => localConverter.phrase(target, text));
};
