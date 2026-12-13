class CookieJar {
  constructor(maxCookiesPerDomain = 200) {
    this.maxCookiesPerDomain = maxCookiesPerDomain;
    // Map<domain, Map<name, { value, path, expires }>>
    this.store = new Map();
  }

  setFromResponse(response, requestUrl) {
    const url = new URL(requestUrl);
    const rawCookies =
      typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : [];

    for (const raw of rawCookies) {
      const parts = raw.split(';').map((s) => s.trim());
      const [nameValue, ...attrs] = parts;
      const eqIdx = nameValue.indexOf('=');
      if (eqIdx === -1) continue;

      const name = nameValue.slice(0, eqIdx).trim();
      const value = nameValue.slice(eqIdx + 1).trim();

      let domain = url.hostname.toLowerCase();
      let path = '/';
      let expires = null;

      for (const attr of attrs) {
        const lower = attr.toLowerCase();
        if (lower.startsWith('domain=')) {
          domain = attr.slice(7).trim().replace(/^\./, '').toLowerCase();
        } else if (lower.startsWith('path=')) {
          path = attr.slice(5).trim() || '/';
        } else if (lower.startsWith('expires=')) {
          const d = new Date(attr.slice(8).trim());
          if (!Number.isNaN(d.getTime())) expires = d;
        } else if (lower.startsWith('max-age=')) {
          const sec = Number(attr.slice(8).trim());
          if (!Number.isNaN(sec)) {
            expires = new Date(Date.now() + sec * 1000);
          }
        }
      }

      if (!this.store.has(domain)) {
        this.store.set(domain, new Map());
      }
      const domainMap = this.store.get(domain);

      // 若是刪除 Cookie（過期或 max-age <= 0），直接移除
      if (expires && expires <= new Date()) {
        domainMap.delete(name);
        continue;
      }

      // 若已存在同名 Cookie，先刪再設以更新順序
      if (domainMap.has(name)) {
        domainMap.delete(name);
      }
      domainMap.set(name, { value, path, expires });

      // 控管單一網域 Cookie 數量，避免長時間常駐無限膨脹
      while (domainMap.size > this.maxCookiesPerDomain) {
        const oldestKey = domainMap.keys().next().value;
        domainMap.delete(oldestKey);
      }
    }
  }

  getCookieHeader(targetUrl) {
    const url = new URL(targetUrl);
    const host = url.hostname.toLowerCase();
    const pathname = url.pathname || '/';
    const now = new Date();
    const pairs = [];

    for (const [domain, cookies] of this.store.entries()) {
      const domainMatch = host === domain || host.endsWith(`.${domain}`);
      if (!domainMatch) continue;

      for (const [name, cookie] of cookies.entries()) {
        if (cookie.expires && cookie.expires <= now) {
          cookies.delete(name);
          continue;
        }
        if (pathname.startsWith(cookie.path)) {
          pairs.push(`${name}=${cookie.value}`);
        }
      }
    }

    return pairs.join('; ');
  }

  clear() {
    this.store.clear();
  }
}

export class YahooBrowserFetcher {
  constructor(options = {}) {
    this.jar = new CookieJar(options.maxCookiesPerDomain ?? 200);
    this.lastUrl = null;
    this.lastRequestAt = 0;
    this.minDelayMs = options.minDelayMs ?? 800;
    this.jitterMs = options.jitterMs ?? 700;
    this.timeoutMs = options.timeoutMs ?? 15000;
    this.maxRedirects = options.maxRedirects ?? 10;

    this.baseHeaders = {
      'User-Agent':
        options.userAgent ??
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept':
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': options.acceptLanguage ?? 'zh-TW,zh;q=0.9,en-US;q=0.8,en;q=0.7',
      'Upgrade-Insecure-Requests': '1',
      ...(options.headers || {}),
    };
  }

  async #waitTurn() {
    const now = Date.now();
    const elapsed = now - this.lastRequestAt;
    const jitter = Math.floor(Math.random() * (this.jitterMs + 1));
    const targetGap = this.minDelayMs + jitter;

    if (elapsed < targetGap) {
      await new Promise((resolve) => setTimeout(resolve, targetGap - elapsed));
    }
    this.lastRequestAt = Date.now();
  }

  /**
   * 取得目標網址的 HTML 字串
   * @param {string} url
   * @param {{ referer?: string, headers?: Record<string, string>, throwOnHttpError?: boolean }} [opts]
   * @returns {Promise<{ html: string, status: number, finalUrl: string }>}
   */
  async getHtml(url, opts = {}) {
    await this.#waitTurn();

    let currentUrl = new URL(url).toString();
    let referer = opts.referer ?? this.lastUrl;
    let response = null;

    for (let hops = 0; hops <= this.maxRedirects; hops++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      const cookieHeader = this.jar.getCookieHeader(currentUrl);
      const headers = {
        ...this.baseHeaders,
        ...(opts.headers || {}),
        ...(referer ? { Referer: referer } : {}),
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      };

      try {
        response = await fetch(currentUrl, {
          method: 'GET',
          headers,
          redirect: 'manual',
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      this.jar.setFromResponse(response, currentUrl);

      const isRedirect =
        [301, 302, 303, 307, 308].includes(response.status) &&
        response.headers.get('location');

      // 釋放轉址回應 body
      if (isRedirect) {
        await response.arrayBuffer().catch(() => {});
        const nextUrl = new URL(response.headers.get('location'), currentUrl).toString();
        referer = currentUrl;
        currentUrl = nextUrl;
        continue;
      }

      break;
    }

    if (!response) {
      throw new Error(`無法取得回應: ${url}`);
    }

    const html = await response.text();
    this.lastUrl = currentUrl;

    if (opts.throwOnHttpError && !response.ok) {
      const err = new Error(`HTTP ${response.status} (${currentUrl})`);
      err.status = response.status;
      err.html = html;
      throw err;
    }

    return {
      html,
      status: response.status,
      finalUrl: currentUrl,
    };
  }

  resetSession() {
    this.jar.clear();
    this.lastUrl = null;
  }
}