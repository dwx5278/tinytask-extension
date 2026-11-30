function sendToActiveTab(action) {
  const msgEl = document.getElementById('msg');
  msgEl.textContent = '';
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    if (!tab || !tab.id) {
      msgEl.textContent = '未找到当前标签页';
      return;
    }
    chrome.tabs.sendMessage(tab.id, { action }, () => {
      if (chrome.runtime.lastError) {
        msgEl.textContent = '请先刷新当前网页，或切换到普通网页标签页（浏览器设置页不支持注入）。';
      } else {
        window.close();
      }
    });
  });
}

document.getElementById('open-panel').addEventListener('click', () => sendToActiveTab('show_panel'));
document.getElementById('rec').addEventListener('click', () => sendToActiveTab('toggle_record'));
document.getElementById('play').addEventListener('click', () => sendToActiveTab('toggle_play'));
