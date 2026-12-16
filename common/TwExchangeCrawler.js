import { DataStatus, StockType } from './models.js';
import appHelper from './appHelper.js';

/**
* 用來抓取台股台灣銀行匯率的爬蟲物件
*/
export class TwExchangeCrawler {

    /*
    * 建構式
    */
    constructor(options = {}) {    
    
    // 快取的內容:
    // [
    //     { 
    //          stockType:"TwExchange", 
    //          stockId:"USD/TWD", 
    //          stockName: "USD/TWD", 
    //          previousClosePrice: 33.04, 
    //          currentPrice: 33.01, 
    //          timestamp: "20261207084544002", 
    //          lastTime: "2026-12-07T13:57:23.028Z",
    //          dataStatus: "Request",
    //          requestTime: "2026-12-07T13:56:01.048Z",
    //          queryTime: "2026-12-07T13:56:03.370Z",
    //          completedTime: "2026-12-07T13:56:04.672Z",
    //          errorMessage: ""
    //      }
    // ]
    // ps. dataStatus 代表資料目前的狀態，Request 代表資料被要求更新，Query 代表資料正在查詢中，Completed 代表資料查詢完畢。
    //     requestTime, queryTime, completedTime 則分別代表這些狀態的發生時間。
    //     當用戶端要求資料更新時， requestTime 被設定，而 queryTime 與 completedTime 會被清除成 null
    // ps. 當資料被更新完畢時，lastTime 與 timestamp 會被更新，用戶端的 timestamp 與 server 端不一致的話，則代表用戶端知道已經拿到更新的數據了。
    // ps. 不管成功或者失敗， dataStatus 都會是 Completed，completedTime 會被設定，但是失敗的話，errorMessage 會額外的被設定。

    this._stockType = StockType.TwExchange;    // 設定 StockType

    this._cacheHtml = '';       // 儲存快取的 HTML 內容

    
    // 紀錄最後一次 Query 的時間，避免被 Server 端 BAN (初始化時間設定為十分鐘前)
    this._dataStatus = DataStatus.Completed;
    this._requestTime =  new Date(Date.now() - 600 * 1000);
    this._lastQueryTime = new Date(Date.now() - 600 * 1000); 
    this._timestamp = '';   // 時間戳記
        
  }


  // 取得快取資料
  getCacheList(requestList = []) {
    // 參數格式範例:
    // requestList: [
    //     { stockType: "TwExchange", stockId: "TWD/JPY"},
    //     { stockType: "TwExchange", stockId: "USD/TWD"},
    //     { stockType: "TwExchange", stockId: "AUD/JPY"}
    // ]

    // 如果不帶參數或者參數為 null，則回傳空陣列 (因為資訊過多，所以不能回傳全部)
    if(!requestList) {
        return [];
    }

    let retList = [];
    for(let i = 0; i < requestList.length; i++) {
        let req = requestList[i];
        if(req.stockType != StockType.TwExchange)
            continue;

        let cache = this.getCache(req.stockId);
        retList.push(cache);
    }

    return retList;    
  }

  



  // 根據 stockId 取得 Cache 值
  getCache(stockId) {

    let o = this._getEmptyCache(stockId);
    if(this._cacheHtml != '') {
        let decodeItem = this._getItemValue(this._cacheHtml, stockId);
        let currentPrice = decodeItem[0];
        let previousClosePrice = decodeItem[1];
        let stockName = decodeItem[2];
        o.stockName = stockName;
        o.currentPrice = currentPrice;
        o.previousClosePrice = previousClosePrice;
        o.lastTime = this._lastQueryTime;
        o.timestamp = this._timestamp;
        o.dataStatus = this._dataStatus;
        o.requestTime = this._lastQueryTime;    
        o.queryTime = this._lastQueryTime;
        o.completedTime = this._lastQueryTime;

        //appHelper.consoleLog('[TwExchangeCrawler] getCache() : stockName=' + decodeItem[2] + ',dataStatus=' + this._dataStatus);
    }

    return o;
  }


  // 要求資料更新
  requestStockList(requestList = []) {

    // 參數格式範例:
    // requestList: [
    //     { stockType: "TwExchange", stockId: "USD/TWD"},
    //     { stockType: "TwExchange", stockId: "JPY/TWD"},
    //     { stockType: "TwExchange", stockId: "EUR/CHF"}
    // ]
    
    let resultList = this.getCacheList(requestList);

    // 變更狀態為 Request
    for(let i = 0 ; i < resultList.length ; i++){
        resultList[i].dataStatus = DataStatus.Request;
        resultList[i].requestTime = new Date();                

        // 要求背景更新資訊
        this.dataStatus = DataStatus.Request;
        this.requestTime = new Date();
    }

    // 執行背景抓取資料工作
    this._checkRunProcess();
  
        
    return resultList;
  }



  async _checkRunProcess() {

    // 檢查是否需要抓資料
    let needQuery = false;
    if(this._cacheHtml == '') {
        // 如果快取是空的
        needQuery = true;
    }
    else {
        // 如果快取不是空的
        
        if(new Date() - this._lastQueryTime > 30*1000) {
            // 如果快取資料已經超過 30 秒
            needQuery = true;
        }
        else {
            // 如果快取值在 30 秒以內，則不更新快取，但是更新 timestamp，以標示為伺服器有處理過的意思        
            this._dataStatus = DataStatus.Completed;            
            this._timestamp = appHelper.getTimestamp();
            return;
        }
    }

    if(needQuery == false)
        return;
    
    // 變成狀態為查詢中
    this._dataStatus = DataStatus.Query;
    this._lastQueryTime = new Date();
    this._requestTime = new Date();

    // 抓取資料
    let html = '';
    try {
      html = await this._fetchExchange();
    } catch(ex) {
        appHelper.consoleError('[TwExchangeCrawler] _checkRunProcess() : call _fetchExchange() failed ! ' + ex.toString());
        return;
    }
    
    if(html == '') {
        this._dataStatus = DataStatus.Completed;        // 改變狀態為已完成        
        appHelper.consoleError('[TwExchangeCrawler] _checkRunProcess() : call _fetchExchange() failed without html !');
        return;
    }

    // 檢查是否為預期的 *.csv 格式
    if(html.indexOf('幣別,匯率,現金,即期') == -1) {
        this._dataStatus = DataStatus.Completed;        // 改變狀態為已完成        
        appHelper.consoleError('[TwExchangeCrawler] _checkRunProcess() : call _fetchExchange() success, but format error !', html);
        return;
    }


    appHelper.consoleLog('[TwExchangeCrawler] _checkRunProcess() : 抓取 HTML 成功, 字元長度: ', html.length );
    
    // 抓取成功設定新的時間戳記
    this._cacheHtml = html;    
    this._lastQueryTime = new Date();        
    this._dataStatus = DataStatus.Completed;        // 改變狀態為已完成    
    this._timestamp = appHelper.getTimestamp();     // 指定新的 timestamp
  }




  

    // 取得 TwExchange 的網頁 (台銀匯率 *.csv)
    async _fetchExchange() {

        //========== 執行非同步 fetch 抓取資料 ==========    
        const url = `https://rate.bot.com.tw/xrt/flcsv/0/day`;

        appHelper.consoleLog("[TwExchangeCrawler] _fetchExchange() : fetch() ...", url);

        // 隨機更換 UserAgent
        const userAgentList = [
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:160.0) Gecko/20100101 Firefox/160.0",      
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36 Edg/157.0.0.0"      
        ];
        let userAgentIndex = Math.floor(Math.random() * (userAgentList.length+1));
        let userAgent = userAgentList[userAgentIndex];      

        let html = '';
        try{
            let response = await fetch(url, {
                method: "GET",
                headers: {
                    'User-Agent': userAgent
                }
            });

            if (!response.ok) {
                appHelper.consoleError(`[TwExchangeCrawler] _fetchExchange() : HTTP 錯誤：${response.status} ${response.statusText}`);
            }

            html = await response.text();   // 取得回應內容
            //appHelper.consoleLog('[TwExchangeCrawler] _fetchExchange() : 資料抓取成功', html);
        } catch(error) {
            if (error.name === 'AbortError') {
                appHelper.consoleError('[TwExchangeCrawler] _fetchExchange() : 抓取逾時，已中止請求', error);
            } else {
                appHelper.consoleError('[TwExchangeCrawler] _fetchExchange() : 抓取失敗：', error.message);
            }
        }

        return html;    
    }

    // 取得 Cooldown 的 ms (3000 ~ 3500)
    _getCD() {
        let cd = 3 * 1000 + Math.floor(Math.random() * 501);
        return cd;
    }

  
  
    _getEmptyCache(stockId) {
        var o = {
                stockType: StockType.TwExchange,
                stockId: stockId,
                stockName: "",
                previousClosePrice: 0,
                currentPrice: 0,
                timestamp: "",
                lastTime: null,
                dataStatus: "Completed",
                requestTime: new Date(),
                queryTime: null,
                completedTime: null,
                errorMessage: ""
            }
        return o;
    }





    /**
     * 從 HTML 字串中解析指定 itemId 的現價與前收盤價(目前只有現價有用)
     * @param {string} html - HTML 內容
     * @param {string} itemId - 要搜尋的項目名稱（例如：美元/台幣、黃金）
     * @returns {number[]} - 回傳 [currentPrice, previousClosePrice, stockName]     
     */
    _getItemValue(html, itemId) {
        const emptyReturn = [0, 0, ""];

        let pair = itemId;      // AUD/JPY, USD/TWD, EUR/USD ....
        let type = 'spot';      // 即期:spot, 現金:cache
        let side = 'mid';       // 中間價:mid, 買入價:buy, 賣出價: sell

        const [base, quote] = pair.trim().toUpperCase().split("/");
        if (!base || !quote) {
            appHelper.consoleError(`[TwExchangeCrawler] _getItemValue() : 無效的貨幣對格式: "${pair}"，請使用例如 "AUD/JPY"`);
            return emptyReturn;
        }

        const ratesMap = this._getMap(html);

        const pickRate = (code) => {
            const item = ratesMap[code];
            if (!item) {
                appHelper.consoleError(`[TwExchangeCrawler] _getItemValue() : 找不到幣別: ${code}`);
                return 0;
            }

            const buy = type === "cash" ? item.cashBuy : item.spotBuy;
            const sell = type === "cash" ? item.cashSell : item.spotSell;

            if (side === "buy") return buy;
            if (side === "sell") return sell;
            if (buy !== null && sell !== null) return (buy + sell) / 2;
            return buy ?? sell;
        };

        const baseToTwd = pickRate(base);
        const quoteToTwd = pickRate(quote);

        if (baseToTwd === null || quoteToTwd === null) {
            appHelper.consoleError(`[TwExchangeCrawler] _getItemValue() : ${base} 或 ${quote} 缺少可用的 ${type} 匯率`);
            return 0;
        }

        let rate = baseToTwd / quoteToTwd;  // 計算交叉匯率
              
        return [rate, rate, itemId];
    }

    _getMap(html) {

        const rawText = html;
        const lines = rawText.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
        const [headerLine, ...rows] = lines;
        const headers = headerLine.split(",").map((h) => h.trim());

        // 臺銀 CSV 標題：
        // 0: 幣別, 1: 匯率(本行買入), 2: 現金, 3: 即期, ... , 11: 匯率(本行賣出), 12: 現金, 13: 即期
        // 用標題位置動態定位，避免未來欄位微調
        const buyCashIdx = headers.indexOf("現金");
        const buySpotIdx = headers.indexOf("即期");
        const sellCashIdx = headers.lastIndexOf("現金");
        const sellSpotIdx = headers.lastIndexOf("即期");

        const toNum = (val) => {
            const n = Number(val);
            return Number.isFinite(n) && n > 0 ? n : null;
        };

        const map = {
            // 加入 TWD 本身（1:1），方便直接查詢 USD/TWD 或 TWD/JPY
            TWD: { cashBuy: 1, cashSell: 1, spotBuy: 1, spotSell: 1 },
        };

        for (const line of rows) {
            const cols = line.split(",").map((c) => c.trim());
            const currency = cols[0]?.toUpperCase();
            if (!currency) continue;

            map[currency] = {
                cashBuy: toNum(cols[buyCashIdx]),
                spotBuy: toNum(cols[buySpotIdx]),
                cashSell: toNum(cols[sellCashIdx]),
                spotSell: toNum(cols[sellSpotIdx]),
            };
        }

        return map;
    }


   
    

}