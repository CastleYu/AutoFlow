import { MessageType } from '../shared/constants.js';
import { findMatchingRules } from '../shared/matcher.js';
import { createScenarioTemplates, normalizeRule } from '../shared/schema.js';
import { Store } from '../shared/storage.js';

async function refreshBadgeForTab(tabId, url) {
  if (!tabId) return;
  try {
    const settings = await Store.getSettings();
    if (!settings.globalEnabled) {
      await chrome.action.setBadgeText({ tabId, text: 'OFF' });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: '#64748B' });
      return;
    }
    if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
      await chrome.action.setBadgeText({ tabId, text: '' });
      return;
    }
    const rules = await Store.getRules();
    const matched = findMatchingRules(url, rules, { onlyEnabled: true });
    await chrome.action.setBadgeText({
      tabId,
      text: matched.length > 0 ? String(matched.length) : ''
    });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: '#2563EB' });
  } catch {
    // Tab may have closed before badge update
  }
}

async function refreshActiveTabBadge() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) {
    await refreshBadgeForTab(tab.id, tab.url);
  }
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') {
    const existing = await Store.getRules();
    if (existing.length === 0) {
      const templates = createScenarioTemplates().map((r) => ({ ...r, enabled: false }));
      await Store.saveRules(templates);
    }
  }
  await refreshActiveTabBadge();
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' || changeInfo.url) {
    await refreshBadgeForTab(tabId, changeInfo.url || tab.url);
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    await refreshBadgeForTab(tabId, tab.url);
  } catch {
    // Ignore closed tabs
  }
});

chrome.storage.onChanged.addListener(async () => {
  await refreshActiveTabBadge();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case MessageType.RECORD_LOG: {
          if (message.payload) {
            await Store.appendLog(message.payload);
          }
          sendResponse({ ok: true });
          break;
        }
        case MessageType.ELEMENT_PICKED: {
          if (message.payload) {
            await Store.setLastPick({
              ...message.payload,
              url: sender.tab?.url || '',
              pickedAt: new Date().toISOString()
            });
          }
          sendResponse({ ok: true });
          break;
        }
        case MessageType.SAVE_RECORDED_RULE: {
          if (message.payload) {
            const rule = normalizeRule(message.payload);
            const all = await Store.getRules();
            await Store.saveRules([rule, ...all]);
            const url = chrome.runtime.getURL(`options/options.html?edit=${encodeURIComponent(rule.id)}`);
            await chrome.tabs.create({ url });
            sendResponse({ ok: true, id: rule.id });
          } else {
            sendResponse({ ok: false, error: 'Empty recorded rule' });
          }
          break;
        }
        case MessageType.UPDATE_BADGE: {
          if (sender.tab?.id) {
            await refreshBadgeForTab(sender.tab.id, sender.tab.url);
          }
          sendResponse({ ok: true });
          break;
        }
        case MessageType.CAPTURE_VISIBLE_TAB: {
          const winId = sender.tab?.windowId ?? chrome.windows.WINDOW_ID_CURRENT;
          const dataUrl = await chrome.tabs.captureVisibleTab(winId, { format: 'png' });
          sendResponse({ ok: true, dataUrl });
          break;
        }
        default:
          sendResponse({ ok: false, error: 'Unknown message type' });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();
  return true;
});
