import { LangType } from 'tongwen-core/dictionaries';
import type { PrefZhconvert } from '../../preference/types/v2';
import { i18n } from '../../service/i18n/i18n';
import { createNoti } from '../../service/notification/create-noti';
import { browser } from '../../service/browser';
import {
  ZHCONVERT_LOG_PORT_NAME,
  type ZhconvertLog,
  type ZhconvertLogMessage,
  type ZhconvertLogRequest,
} from '../../service/zhconvert/log';
import type { Runtime } from 'webextension-polyfill';

interface ZhconvertResponse {
  code: number;
  msg?: string;
  data?: {
    text?: string;
  };
}

let cooldownUntil = 0;
let notificationUntil = 0;
let activeRequests = 0;
const maxLogEntries = 300;
const logs: ZhconvertLog[] = [];
const logPorts = new Set<Runtime.Port>();

interface PendingRequest {
  config: PrefZhconvert;
  target: LangType;
  charCount: number;
  execute: () => Promise<string | undefined>;
  resolve: (value: string | undefined) => void;
}

interface RequestPayload {
  text: string;
  charCount: number;
  protectText?: string;
}

const pendingRequests: PendingRequest[] = [];

const converterFor = (target: LangType, config: PrefZhconvert) =>
  target === LangType.s2t ? config.s2tConverter : config.t2sConverter;

const createSafeToken = (texts: string[]): string => {
  let code = 0xe001;
  while (code <= 0xf8ff) {
    const token = `\uE000${String.fromCharCode(code)}`;
    if (texts.every(text => !text.includes(token))) {
      return token;
    }
    code += 1;
  }
  return `\uE000_${Date.now()}_${Math.random().toString(36).slice(2)}_`;
};

const postLogMessage = (port: Runtime.Port, message: ZhconvertLogMessage) => {
  try {
    port.postMessage(message);
  } catch {
    logPorts.delete(port);
  }
};

const broadcastLogMessage = (message: ZhconvertLogMessage) => {
  logPorts.forEach(port => postLogMessage(port, message));
};

const appendLog = (log: ZhconvertLog) => {
  logs.push(log);
  logs.length > maxLogEntries && logs.shift();
  broadcastLogMessage({ type: 'append', log });
};

const appendCooldownLog = (target: LangType, charCount: number) =>
  appendLog({
    time: Date.now(),
    durationMs: 0,
    charCount,
    target,
    status: 'cooldown',
    reason: i18n.getMessage('MSG_ZHCONVERT_LOG_COOLDOWN_REASON'),
  });

export const mountZhconvertLogListener = () => {
  browser.runtime.onConnect.addListener(port => {
    if (port.name !== ZHCONVERT_LOG_PORT_NAME) return;

    logPorts.add(port);
    postLogMessage(port, { type: 'snapshot', logs });
    port.onMessage.addListener((message: unknown) => {
      if ((message as ZhconvertLogRequest).type !== 'clear') return;
      logs.splice(0);
      broadcastLogMessage({ type: 'snapshot', logs });
    });
    port.onDisconnect.addListener(() => {
      logPorts.delete(port);
    });
  });
};

const request = async (target: LangType, payload: RequestPayload, config: PrefZhconvert): Promise<string> => {
  const time = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, config.timeoutMs);

  const params = new URLSearchParams({
    apiKey: config.apiKey,
    outputFormat: 'json',
    prettify: 'false',
    text: payload.text,
    converter: converterFor(target, config),
  });
  if (payload.protectText) {
    params.set('userProtectReplace', payload.protectText);
  }

  try {
    const response = await fetch(config.apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: params,
      signal: controller.signal,
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const result = (await response.json()) as ZhconvertResponse;
    if (result.code !== 0 || typeof result.data?.text !== 'string') {
      throw new Error(result.msg || 'zhconvert API error');
    }

    appendLog({
      time,
      durationMs: Date.now() - time,
      charCount: payload.charCount,
      target,
      status: 'success',
    });
    return result.data.text;
  } catch (error) {
    appendLog({
      time,
      durationMs: Date.now() - time,
      charCount: payload.charCount,
      target,
      status: 'failure',
      reason: error instanceof Error ? error.message : String(error),
    });
    throw error;
  } finally {
    clearTimeout(timer);
  }
};

const reportFailure = (config: PrefZhconvert) => {
  const now = Date.now();
  cooldownUntil = now + config.cooldownMs;
  if (now >= notificationUntil) {
    notificationUntil = cooldownUntil;
    void createNoti(i18n.getMessage('NT_ZHCONVERT_FAILED'), 3000, 'zhconvert-failed');
  }
  pendingRequests.splice(0).forEach(({ target, charCount, resolve }) => {
    appendCooldownLog(target, charCount);
    resolve(undefined);
  });
};

const drainRequests = () => {
  while (pendingRequests.length > 0 && activeRequests < pendingRequests[0].config.concurrency) {
    const pending = pendingRequests.shift()!;
    if (Date.now() < cooldownUntil) {
      appendCooldownLog(pending.target, pending.charCount);
      pending.resolve(undefined);
      continue;
    }

    activeRequests += 1;
    void pending
      .execute()
      .then(pending.resolve)
      .finally(() => {
        activeRequests -= 1;
        drainRequests();
      });
  }
};

const enqueueRequest = (
  target: LangType,
  charCount: number,
  config: PrefZhconvert,
  execute: () => Promise<string | undefined>,
) =>
  new Promise<string | undefined>(resolve => {
    pendingRequests.push({ config, target, charCount, execute, resolve });
    drainRequests();
  });

const convertRequest = async (
  target: LangType,
  payload: RequestPayload,
  config: PrefZhconvert,
): Promise<string | undefined> => {
  for (let attempt = 0; attempt < config.tryCount; attempt += 1) {
    if (Date.now() < cooldownUntil) {
      appendCooldownLog(target, payload.charCount);
      return undefined;
    }

    try {
      return await request(target, payload, config);
    } catch {
      // Retry immediately; the final failure falls back to the local converter.
    }
  }

  reportFailure(config);
  return undefined;
};

const sendPayload = (target: LangType, payload: RequestPayload, config: PrefZhconvert): Promise<string | undefined> => {
  if (payload.text === '') return Promise.resolve(undefined);
  if (Date.now() < cooldownUntil) {
    appendCooldownLog(target, payload.charCount);
    return Promise.resolve(undefined);
  }
  return enqueueRequest(target, payload.charCount, config, () => convertRequest(target, payload, config));
};

export const convertWithZhconvert = (
  target: LangType,
  text: string,
  config: PrefZhconvert,
): Promise<string | undefined> => {
  if (text === '') return Promise.resolve(undefined);
  return sendPayload(target, { text, charCount: Array.from(text).length }, config);
};

const convertChunk = async (
  target: LangType,
  texts: string[],
  charCount: number,
  config: PrefZhconvert,
): Promise<Array<string | undefined>> => {
  if (texts.length === 1) {
    const converted = await sendPayload(target, { text: texts[0], charCount }, config);
    return [converted];
  }

  const protectText = createSafeToken(texts);
  const delimiter = `\n${protectText}\n`;
  const converted = await sendPayload(target, { text: texts.join(delimiter), charCount, protectText }, config);
  if (converted === undefined) {
    return texts.map(() => undefined);
  }

  const parts = converted.split(delimiter);
  if (parts.length !== texts.length) {
    appendLog({
      time: Date.now(),
      durationMs: 0,
      charCount,
      target,
      status: 'failure',
      reason: 'Batch delimiter mismatch',
    });
    return texts.map(() => undefined);
  }

  return parts;
};

export const convertBatchWithZhconvert = async (
  target: LangType,
  texts: string[],
  config: PrefZhconvert,
): Promise<Array<string | undefined>> => {
  const uniqueTexts: string[] = [];
  const uniqueCharCounts: number[] = [];
  const textToUniqueIndex = new Map<string, number>();
  const itemIndices = texts.map(text => {
    if (text === '') return -1;
    const existing = textToUniqueIndex.get(text);
    if (existing !== undefined) return existing;
    const nextIndex = uniqueTexts.length;
    uniqueTexts.push(text);
    uniqueCharCounts.push(Array.from(text).length);
    textToUniqueIndex.set(text, nextIndex);
    return nextIndex;
  });

  if (uniqueTexts.length === 0) {
    return texts.map(() => '');
  }

  if (Date.now() < cooldownUntil) {
    const totalChars = uniqueCharCounts.reduce((sum, count) => sum + count, 0);
    appendCooldownLog(target, totalChars);
    return texts.map(text => (text === '' ? '' : undefined));
  }

  const chunks: number[][] = [];
  let currentChunk: number[] = [];
  let currentChars = 0;

  uniqueTexts.forEach((_, idx) => {
    const chars = uniqueCharCounts[idx];
    if (currentChunk.length > 0 && currentChars + chars > config.batchMaxChars) {
      chunks.push(currentChunk);
      currentChunk = [];
      currentChars = 0;
    }
    currentChunk.push(idx);
    currentChars += chars;
  });
  if (currentChunk.length > 0) {
    chunks.push(currentChunk);
  }

  const convertedUnique: Array<string | undefined> = new Array(uniqueTexts.length);
  await Promise.all(
    chunks.map(async chunkIndices => {
      const chunkTexts = chunkIndices.map(idx => uniqueTexts[idx]);
      const chunkChars = chunkIndices.reduce((sum, idx) => sum + uniqueCharCounts[idx], 0);
      const results = await convertChunk(target, chunkTexts, chunkChars, config);
      chunkIndices.forEach((uniqueIdx, pos) => {
        convertedUnique[uniqueIdx] = results[pos];
      });
    }),
  );

  return itemIndices.map(uniqueIdx => (uniqueIdx === -1 ? '' : convertedUnique[uniqueIdx]));
};
