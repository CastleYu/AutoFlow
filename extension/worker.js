chrome.runtime.onInstalled.addListener(({ reason }) => {
  console.info(chrome.runtime.getManifest().name, reason)
})
