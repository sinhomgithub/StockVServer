import { DataStatus, StockType } from './models.js';
import appHelper from './appHelper.js';
import { YahooBrowserFetcher } from './YahooBrowserFetcher.js';

/**
* 用來抓取 Yahoo 股市商品行情的爬蟲物件
*/
export class YahooStockCrawler {

    /*
    * 建構式
    */
    constructor(options = {}) {    
    
    // 快取的內容:
    // [
    //     { 
    //          stockType:"YahooStock", 
    //          stockId: "https://tw.stock.yahoo.com/quote/2330.TW", 
    //          stockName: "台積電", 
    //          previousClosePrice: 2145, 
    //          currentPrice: 2180, 
    //          timestamp: "20261129231801", 
    //          lastTime: "2026-11-29T15:34:03.048Z",
    //          dataStatus: "Request",
    //          requestTime: "2026-11-29T15:34:03.048Z",
    //          queryTime: "2026-11-29T15:34:03.850Z",
    //          completedTime: "2026-11-29T15:34:05.144Z",
    //          errorMessage: ""
    //      }
    // ]
    // ps. dataStatus 代表資料目前的狀態，Request 代表資料被要求更新，Query 代表資料正在查詢中，Completed 代表資料查詢完畢。
    //     requestTime, queryTime, completedTime 則分別代表這些狀態的發生時間。
    //     當用戶端要求資料更新時， requestTime 被設定，而 queryTime 與 completedTime 會被清除成 null
    // ps. 當資料被更新完畢時，lastTime 與 timestamp 會被更新，用戶端的 timestamp 與 server 端不一致的話，則代表用戶端知道已經拿到更新的數據了。
    // ps. 不管成功或者失敗， dataStatus 都會是 Completed，completedTime 會被設定，但是失敗的話，errorMessage 會額外的被設定。

    this._stockType = StockType.YahooStock;    // 設定 StockType

    this._cacheList = [];       // 儲存查詢的結果, 用來當作資料快取

    this._isRunning = false;    // 程序是否正在被佔用

    // 紀錄最後一次 Query 的時間，避免被 Server 端 BAN (初始化時間設定為十分鐘前)
    this._lastQueryTime = new Date(Date.now() - 600 * 1000); 
    this._timerId = null;       // 程序用的 setTimeout() 的 TimerId，讓 Timer 可以被回收

    // 程序最後回報的時間，如果太久沒有回報就代表掛掉了，其他程序可以接手(如果是 null 代表沒有任何背景程序正在執行) (初始化時間設定為十分鐘前)
    this._reportTime = new Date(Date.now() - 600 * 1000);    

    // 用來抓取遠端網站 HTML 的讀取器
    this._client = new YahooBrowserFetcher({
        minDelayMs: 1000,
        jitterMs: 800,
    });

  }


  // 取得快取資料
  getCacheList(requestList = []) {
    // 參數格式範例:
    // requestList: [
    //     { stockType: "YahooStock", stockId: "https://tw.stock.yahoo.com/quote/0050.TW"},
    //     { stockType: "YahooStock", stockId: "https://tw.stock.yahoo.com/quote/2330.TW"},
    //     { stockType: "YahooStock", stockId: "https://tw.stock.yahoo.com/quote/BTC-USD"}
    // ]

    // 如果不帶參數或者參數為 null，則回傳整個 cacheList
    if(!requestList) {
        return this._cacheList;
    }

    let retList = [];
    for(let i = 0; i < requestList.length; i++) {
        let req = requestList[i];
        if(req.stockType != StockType.YahooStock)
            continue;
        let cache = this.getCache(req.stockId);
        retList.push(cache);
    }

    return retList;
  }

  



  // 根據 stockId 取得 Cache 值
  getCache(stockId) {
    let o = this._cacheList.find((item) => item.stockId == stockId);

    // 如果 Cache 不存在，則回應一個空的 Cache (理論上不可能，除非沒有先呼叫 requestStockList)
    if(o == null) {
        o = this._getEmptyCache(stockId);
    }

    return o;
  }


  // 要求資料更新
  requestStockList(requestList = []) {

    // 參數格式範例:
    // requestList: [
    //     { stockType: "YahooStock", stockId: "https://tw.stock.yahoo.com/quote/0050.TW"},
    //     { stockType: "YahooStock", stockId: "https://tw.stock.yahoo.com/quote/2330.TW"},
    //     { stockType: "YahooStock", stockId: "https://tw.stock.yahoo.com/quote/BTC-USD"}
    // ]

    // 將用戶端的 Request 先填入 _cacheList，讓背景工作慢慢消化
    var resultList = [];
    for(var i = 0 ; i < requestList.length; i++) {
        var req = requestList[i];
        var result = this._requestOne(req);
        resultList.push(result);
    }

    // 啟動背景工作
    this._checkRunProcess();

    // 先返回初步的資料給用戶端
    return resultList;
  }



  // 檢查是否啟動執行抓取資料的背景工作
  _checkRunProcess() {   
        
    // 如果背景正在執行，而且時間低於 2 min，則不須重新執行背景工作
    if(this._isRunning == true && (new Date() - this._reportTime) < 2*60*1000) {
        return;
    }      

    // 如果目前沒有背景工作
    if(this._isRunning == false) {
        // 進入背景工作獨佔模式
        this._isRunning = true;
        this._reportTime = new Date();
    }
   

    
    // 執行背景工作，直到所有查詢完成才自行結束
    this._isRunning = true;    
    this._runProcess();

  }

  // 執行背景抓取資料的遞迴，全部資料抓完，才會離開迴圈
  async _runProcess() {
    
    appHelper.consoleLog("[YahooStockCrawler] _runProcess() : looping..." );

    // 如果還在 CD 時間內，則等待直到 CD 時間過，才繼續下一輪
    let cdMs = this._getCD();
    if(this._isRunning == true && (Date.now() - this._lastQueryTime) < cdMs) {
        let delayMs = cdMs - (Date.now() - this._lastQueryTime);    // 計算需要 CD 多少 ms

        appHelper.consoleLog(`[YahooStockCrawler] _runProcess() : CD... wait for ${delayMs}ms`);
        await appHelper.sleep(delayMs);
    }

    //========== 從 _cacheList 取出需要更新的清單(最多 1 筆) ==========
    let stockIdList = [];    
    for(let i = 0 ; i < this._cacheList.length; i++) {
        let cache = this._cacheList[i];
        if(cache.dataStatus == DataStatus.Request) {
            stockIdList.push(cache.stockId);

            cache.dataStatus = DataStatus.Query;     // 改變狀態為查詢中            
            cache.queryTime = new Date();           // 標記查詢的時間            

            // YahooStock 一次抓一頁，只能處理一筆資料
            if(stockIdList.length >= 1)
                break;
        }        
    }

    // 如果已經沒有需要更新的 Cache 則終止背景工作
    if(stockIdList.length <= 0) {   
        this._reportTime = new Date();
        this._isRunning = false;
        appHelper.consoleLog("[YahooStockCrawler] _runProcess() : All request task done, process end.");
        return;
    }
    
    // 非同步執行抓取任務 (一次抓取一頁)    
    this._lastQueryTime = new Date();    // 紀錄最後一次查詢的時間
    this._reportTime = new Date();       // 設定回報時間
    
    let url = stockIdList[0];

    let result = await this._client.getHtml(url, { throwOnHttpError: true });

    let html = result.html;
    let status = result.status;
    let finalUrl = result.finalUrl;

    

    if(status != '200') {
        appHelper.consoleError(`[YahooStockCrawler] _runProcess() : getHtml() failed, status: ${status}, finalUrl: ${finalUrl} !`);
        let cache = this._cacheList.find( (item) => item.stockType == StockType.YahooStock && item.stockId == url)
        if(cache) {
            cache.dataStatus = DataStatus.Completed;
            cache.completedTime = new Date();
            cache.lastTime = new Date();
            cache.errorMessage = `response status: ${status} `;
        }
    }

    // 如果抓取成功
    if(status == '200') {
        // appHelper.consoleLog('[YahooStockCrawler] _runProcess() : getHtml() done.', html);

        let cache = this._cacheList.find( (item) => item.stockType == StockType.YahooStock && item.stockId == url)
        let items = this._parseStockFromHtml(html);        

        // 將取得的結果，寫回到 Cache
        if(cache && items) {
            let currentPrice = items[0];
            let previousClosePrice = items[1];
            let stockName = items[2];
            
            cache.stockName = stockName;
            cache.currentPrice = currentPrice;
            cache.previousClosePrice = previousClosePrice;
            cache.timestamp = appHelper.getTimestamp();
            cache.dataStatus = DataStatus.Completed;
            cache.completedTime = new Date();
            cache.lastTime = new Date();        
        }
    }
        
    // 持續背景工作    
    await appHelper.sleep(100);
    this._runProcess();
  }


  




  // 取得 Cooldown 的 ms (3000 ~ 3500)
  _getCD() {
    let cd = 3 * 1000 + Math.floor(Math.random() * 501);
    return cd;
  }

  

  // 將單一 Request 存入，如果 Cache 已經有結果，直接拿出結果
  _requestOne(request) {

    if(request.stockType != this._stockType) {
        throw new Error("[YahooStockCrawler] _requestOne() : data stockType incorrect ! request:" + JSON.stringify(request));
    }

    var result = null;
    for(var i = 0 ; i < this._cacheList.length ; i++) {
        var o = this._cacheList[i];
        if(request.stockId == o.stockId) {

            // 如果資料標示為已完成，則重新設定成 Request，等待背景工作重新查詢
            if(o.dataStatus == "Completed") {
                o.dataStatus = "Request";
                o.requestTime = new Date();
                o.queryTime = null;
                o.completedTime = null;
                o.errorMessage = "";
            }

            result = o;
            break;
        }
    }

    if(result == null) {
        result = {
            stockType: request.stockType,
            stockId: request.stockId,
            stockName: "",
            previousClosePrice: 0,
            currentPrice: 0,
            timestamp: "",
            lastTime: null,
            dataStatus: "Request",
            requestTime: new Date(),
            queryTime: null,
            completedTime: null,
            errorMessage: ""
        }
        this._cacheList.push(result);
    }

    return result;
  }



  
  _getEmptyCache(stockId) {
    var o = {
            stockType: StockType.YahooStock,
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


  // 從 HTML Parse 以取得 [currentPrice, previousClosePrice, stockName]
  _parseStockFromHtml(html) {

    let stockName = '';
    let currentPrice = 0;
    let previousClosePrice = 0;

     // Yahoo Stock HTML 抓取的 Token 清單
    let tokenList = [            
        "<title>",
        "$$STOCK_NAME$$",
        "(",
        "\">成交</span>",
        ">",
        "$$CURRENT_PRICE$$",
        "<",

        ">昨收</span>",
        ">",
        "$$PREVIOUS_CLOSE_PRICE$$",
        "<",
    ];
    
    let resultSl = this._parseFromHtml(html, tokenList);

    if(typeof(resultSl['$$STOCK_NAME$$']) != 'undefined' && resultSl['$$STOCK_NAME$$'] != null) {
        stockName = resultSl['$$STOCK_NAME$$'];
    }

    let currentPriceText = resultSl['$$CURRENT_PRICE$$'];
    if(typeof(currentPriceText) != 'undefined' && currentPriceText != null && currentPriceText != '-') {
        currentPrice = appHelper.parseFormattedNumber(currentPriceText);        
    }

    let previousClosePriceText = resultSl['$$PREVIOUS_CLOSE_PRICE$$'];
    if(typeof(previousClosePriceText) != 'undefined' && previousClosePriceText != null && previousClosePriceText != '-') {
        previousClosePrice = appHelper.parseFormattedNumber(previousClosePriceText);        
    }

    return [ currentPrice, previousClosePrice, stockName];
  }


  _parseFromHtml(html, tokenList) {

    let resultSl = {};
    let indexInt = 0;
    let paramName = "";

    for (let i = 0; i < tokenList.length; i++)
    {
        let token = tokenList[i];

        // 如果 token 是參數, Ex: $$CURRENT_PRICE$$        
        if (token.startsWith("$$") && token.endsWith("$$") && token.length > 4)
        {
            if (paramName != "")
            {
                appHelper.consoleError("Parameter near found, syntax error !");
                break;
            }

            paramName = token;
            continue;
        }

        // 尋找下一個 Token
        let s1 = html.indexOf(token, indexInt);
        if (s1 == -1)
        {
            appHelper.consoleLog(`token [${token}] not found, search failed !`);
            break;
        }

        // 如果正在抓取參數值
        if (paramName != "")
        {
            let len = s1 - indexInt;
            let paramValue = html.slice(indexInt, indexInt + len);
            //appHelper.consoleLog(`Found parameter ${paramName} = ${paramValue}`);

            // 存入結果
            resultSl[paramName] = paramValue;
            paramName = "";
        }

        //appHelper.consoleLog(`Find token[${token}] at ${s1}`);        

        // 將搜尋位置切到最後一個 Token 後面
        indexInt = s1 + token.length;
    }

    return resultSl;
}






}