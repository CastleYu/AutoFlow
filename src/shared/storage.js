import { Limits, StorageKey } from './constants.js';
import { normalizeRule } from './schema.js';

export const DEFAULT_SETTINGS = Object.freeze({
  globalEnabled: true,
  showToast: true
});

export class Store {
  static async getRules() {
    const data = await chrome.storage.local.get(StorageKey.RULES);
    const list = data[StorageKey.RULES];
    return Array.isArray(list) ? list.map(normalizeRule) : [];
  }

  static async saveRules(rules) {
    const normalized = rules.map(normalizeRule);
    await chrome.storage.local.set({ [StorageKey.RULES]: normalized });
    return normalized;
  }

  static async getSettings() {
    const data = await chrome.storage.local.get(StorageKey.SETTINGS);
    return { ...DEFAULT_SETTINGS, ...(data[StorageKey.SETTINGS] || {}) };
  }

  static async saveSettings(patch) {
    const current = await Store.getSettings();
    const next = { ...current, ...patch };
    await chrome.storage.local.set({ [StorageKey.SETTINGS]: next });
    return next;
  }

  static async getLogs() {
    const data = await chrome.storage.local.get(StorageKey.LOGS);
    return Array.isArray(data[StorageKey.LOGS]) ? data[StorageKey.LOGS] : [];
  }

  static async appendLog(entry) {
    const logs = await Store.getLogs();
    const next = [entry, ...logs].slice(0, Limits.MAX_LOGS);
    await chrome.storage.local.set({ [StorageKey.LOGS]: next });
    return next;
  }

  static async clearLogs() {
    await chrome.storage.local.set({ [StorageKey.LOGS]: [] });
  }

  static async setLastPick(pick) {
    await chrome.storage.local.set({ [StorageKey.LAST_PICK]: pick });
  }

  static async getLastPick() {
    const data = await chrome.storage.local.get(StorageKey.LAST_PICK);
    return data[StorageKey.LAST_PICK] || null;
  }
}
