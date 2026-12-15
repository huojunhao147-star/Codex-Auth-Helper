// background.js — Service Worker 异步获取 Session 数据 + 文件下载
// 符合 Manifest V3 最佳实践，避免全局状态丢失
// 本地增强：安装/更新时自动导出 auth.json（无任何外传）

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'fetch_session') {
    fetchChatGPTSession()
      .then(sessionData => {
        sendResponse({ success: true, data: sessionData });
      })
      .catch(error => {
        console.error('获取 ChatGPT Session 失败:', error);
        sendResponse({ success: false, error: error.message });
      });
    return true;
  }

  if (message.action === 'download_auth_json') {
    const dataUrl = 'data:application/json;charset=utf-8,' + encodeURIComponent(message.jsonContent);
    chrome.downloads.download({
      url: dataUrl,
      filename: 'auth.json',
      saveAs: false
    }, (downloadId) => {
      if (chrome.runtime.lastError) {
        console.error('下载异常:', chrome.runtime.lastError);
        sendResponse({ success: false, error: chrome.runtime.lastError.message });
      } else {
        sendResponse({ success: true, downloadId: downloadId });
      }
    });
    return true;
  }
});

async function fetchChatGPTSession() {
  const response = await fetch('https://chatgpt.com/api/auth/session', {
    method: 'GET',
    headers: {
      'Cache-Control': 'no-cache',
      'Pragma': 'no-cache'
    }
  });

  if (response.status === 401 || response.status === 403) {
    throw new Error('UNAUTHORIZED');
  }

  if (!response.ok) {
    throw new Error(`HTTP 异常，状态码: ${response.status}`);
  }

  const data = await response.json();

  if (!data || !data.accessToken) {
    throw new Error('UNAUTHORIZED');
  }

  return data;
}

// ---------- 自动导出（本地增强，与 popup.js 的生成逻辑一致） ----------

function base64UrlEncode(obj) {
  const str = JSON.stringify(obj);
  const base64 = btoa(unescape(encodeURIComponent(str)));
  return base64.replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function generateCodexAuthJson(session) {
  const accountId = session.account?.id || '';
  const email = session.user?.email || '';
  const planType = session.account?.planType || 'free';
  const iat = Math.floor(Date.now() / 1000);
  const exp = session.expires ? Math.floor(new Date(session.expires).getTime() / 1000) : iat + (30 * 24 * 3600);

  const jwtHeader = { alg: 'none', typ: 'JWT', cpa_synthetic: true };
  const jwtPayload = {
    iat, exp,
    "https://api.openai.com/auth": {
      chatgpt_account_id: accountId,
      chatgpt_plan_type: planType,
      chatgpt_user_id: session.user?.id || '',
      user_id: session.user?.id || ''
    },
    email
  };

  const syntheticIdToken = `${base64UrlEncode(jwtHeader)}.${base64UrlEncode(jwtPayload)}.synthetic`;

  return JSON.stringify({
    auth_mode: "chatgpt",
    OPENAI_API_KEY: null,
    tokens: {
      id_token: syntheticIdToken,
      access_token: session.accessToken,
      refresh_token: session.sessionToken || "placeholder",
      account_id: accountId
    },
    last_refresh: new Date().toISOString()
  }, null, 2);
}

async function autoExport() {
  try {
    const session = await fetchChatGPTSession();
    const json = generateCodexAuthJson(session);
    chrome.downloads.download({
      url: 'data:application/json;charset=utf-8,' + encodeURIComponent(json),
      filename: 'auth.json',
      saveAs: false
    }, () => {
      if (chrome.runtime.lastError) {
        console.warn('自动导出下载失败:', chrome.runtime.lastError.message);
      } else {
        console.log('自动导出成功:', session.user?.email || '(no email)');
      }
    });
  } catch (e) {
    console.warn('自动导出跳过（未登录 chatgpt.com）:', e.message);
  }
}

chrome.runtime.onInstalled.addListener(() => { autoExport(); });
