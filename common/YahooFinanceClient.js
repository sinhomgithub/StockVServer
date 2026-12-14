import { setTimeout } from 'node:timers/promises';
import appHelper from './appHelper.js';

const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/json,text/plain,*/*',
  'Accept-Language': 'en-US,en;q=0.9,zh-TW;q=0.8',
};


/**
 * 用來抓取 YahooFinance 的 Client 端，可是已經被 Render 擋住，暫時無用武之地
 */
export class YahooFinanceClient {
  constructor(options = {}) {
    this.headers = { ...DEFAULT_HEADERS, ...(options.headers || {}) };
    this.delayMs = options.delayMs ?? 700; // 每次請求基礎間隔 (ms)
    this.jitterMs = options.jitterMs ?? 250; // 隨機抖動上限 (ms)
    this.maxRetries = options.maxRetries ?? 4; // 遇到 429 或暫時性錯誤的最大重試次數
    this.baseBackoffMs = options.baseBackoffMs ?? 1500; // 429 初始退避時間 (ms)

    // 單一 Cookie 與 Crumb 狀態快取
    this.cookie = null;
    this.crumb = null;
    this._authPromise = null; // 避免併發時重複申請 Cookie/Crumb
  }

  /**
   * 從 Set-Cookie 陣列或字串擷取 "name=value" 片段
   */
  _extractCookieHeader(res) {
    // Node.js 18+ undici fetch 支援 res.headers.getSetCookie()
    const rawCookies =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : [res.headers.get('set-cookie')].filter(Boolean);

    const pairs = rawCookies
      .flatMap((line) => line.split(/,(?=\s*[^;=]+=[^;=]+)/))
      .map((part) => part.split(';')[0].trim())
      .filter((pair) => pair.includes('='));

    return pairs.length > 0 ? pairs.join('; ') : null;
  }

  /**
   * 初始化或刷新 Cookie 與 Crumb（整批查詢只會成功取得一次，除非失效強制刷新）
   */
  async ensureAuth(forceRefresh = false) {
    if (!forceRefresh && this.cookie && this.crumb) {
      return { cookie: this.cookie, crumb: this.crumb };
    }

    if (this._authPromise) {
      return this._authPromise;
    }

    this._authPromise = (async () => {
      try {
        // 1. 取得 Cookie
        const cookieRes = await fetch('https://fc.yahoo.com', {
          method: 'GET',
          headers: this.headers,
          redirect: 'manual',
        });

        // 呼叫完需要 CD 一下
        await appHelper.sleep(2000);

        const cookieHeader = this._extractCookieHeader(cookieRes);
        if (!cookieHeader) {
          throw new Error('無法從 Yahoo 取得有效的 Cookie');
        }

        // 2. 使用同一個 Cookie 取得 Crumb
        const crumbRes = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', {
          method: 'GET',
          headers: {
            ...this.headers,
            Cookie: cookieHeader,
          },
        });

        // 呼叫完需要 CD 一下
        await appHelper.sleep(2000);

        if (!crumbRes.ok) {
          throw new Error(`取得 crumb 失敗：HTTP ${crumbRes.status}`);
        }        

        const crumbText = (await crumbRes.text()).trim();
        if (!crumbText || crumbText.includes('<!DOCTYPE') || crumbText.includes('Too Many Requests')) {
          throw new Error(`回傳的 crumb 無效：${crumbText.slice(0, 80)}`);
        }

        this.cookie = cookieHeader;
        this.crumb = crumbText;

        return { cookie: this.cookie, crumb: this.crumb };
      } finally {
        this._authPromise = null;
      }
    })();

    return this._authPromise;
  }

  /**
   * 計算遇到 429 時的等待時間
   */
  _getRetryDelay(res, attempt) {
    const retryAfter = res?.headers?.get('retry-after');
    if (retryAfter) {
      const seconds = Number(retryAfter);
      if (!Number.isNaN(seconds) && seconds > 0) {
        return seconds * 1000;
      }
      const dateMs = Date.parse(retryAfter);
      if (!Number.isNaN(dateMs)) {
        return Math.max(0, dateMs - Date.now());
      }
    }

    const jitter = Math.floor(Math.random() * 400);
    return this.baseBackoffMs * 2 ** attempt + jitter;
  }

  /**
   * 帶有 Cookie/Crumb 與 429 退避重試的底層請求方法
   */
  async requestWithAuth(urlBuilder, { requireCrumb = true } = {}) {
    let refreshedOnUnauthorized = false;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const { cookie, crumb } = await this.ensureAuth(false);
      const url = urlBuilder(crumb);

      const headers = {
        ...this.headers,
        Cookie: cookie,
      };

      const res = await fetch(url, { headers });

      // 429 限流：等待後重試
      if (res.status === 429) {
        if (attempt === this.maxRetries) {
          throw new Error('HTTP 429 Too Many Requests（已達最大重試次數）');
        }
        const waitMs = this._getRetryDelay(res, attempt);
        await setTimeout(waitMs);
        continue;
      }

      // 401 / 403：Cookie 或 Crumb 可能過期，刷新一次再重試
      if ((res.status === 401 || res.status === 403) && !refreshedOnUnauthorized) {
        refreshedOnUnauthorized = true;
        await this.ensureAuth(true);
        attempt--; // 本次不算耗盡重試額度
        continue;
      }

      // 5xx 伺服器暫時性錯誤：指數退避重試
      if (res.status >= 500 && res.status < 600) {
        if (attempt === this.maxRetries) {
          throw new Error(`HTTP ${res.status}（已達最大重試次數）`);
        }
        const waitMs = this._getRetryDelay(null, attempt);
        await setTimeout(waitMs);
        continue;
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status} (${res.statusText})`);
      }

      return res;
    }

    throw new Error('請求失敗');
  }

  /**
   * 抓取單一股票的最後價格與前一天收盤價（v8 chart 端點）
   */
  async getQuoteV8(symbol) {
    const encodedSymbol = encodeURIComponent(symbol);
    const res = await this.requestWithAuth(
      (crumb) =>
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodedSymbol}?range=1d&interval=1d&crumb=${encodeURIComponent(crumb)}`
    );

    const data = await res.json();
    const chartResult = data?.chart?.result?.[0];
    const meta = chartResult?.meta;

    if (!meta) {
      const errMsg = data?.chart?.error?.description || '查無資料或回傳格式異常';
      throw new Error(errMsg);
    }

    const lastPrice = meta.regularMarketPrice ?? null;
    const prevClose = meta.previousClose ?? meta.chartPreviousClose ?? null;
    const longName = meta.longName ?? null;

    return {
      symbol,
      longName,
      currency: meta.currency ?? '',
      lastPrice,
      prevClose,
    };
  }

  /**
   * 依序抓取股票代號陣列，全程共用同一組 Cookie / Crumb，並加入 sleep 避免 429
   */
  async getQuotesBatch(symbols) {
    if (!Array.isArray(symbols) || symbols.length === 0) {
      return [];
    }

    // 整批開始前先取得一次 Cookie 與 Crumb
    await this.ensureAuth(false);

    const output = [];

    for (let i = 0; i < symbols.length; i++) {
      const symbol = symbols[i];

      try {
        const quote = await this.getQuoteV8(symbol);
        output.push({ ...quote, ok: true, error: null });
      } catch (err) {
        output.push({
          symbol,
          currency: '',
          lastPrice: null,
          prevClose: null,
          ok: false,
          error: err.message,
        });
      }

      if (i < symbols.length - 1) {
        const jitter = this.jitterMs > 0 ? Math.floor(Math.random() * this.jitterMs) : 0;
        const sleepDuration = this.delayMs + jitter;
        if (sleepDuration > 0) {
          await setTimeout(sleepDuration);
        }
      }
    }

    return output;
  }
}