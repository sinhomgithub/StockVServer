import { DataStatus, StockType } from './models.js';
import appHelper from './appHelper.js';
import { YahooFinanceClient } from './YahooFinanceClient.js';

/**
* 用來抓取台股行情的爬蟲物件
*/
export class YahooFinaceCrawler {

    /*
    * 建構式
    */
    constructor(options = {}) {    
    
    // 快取的內容:
    // [
    //     { 
    //          stockType:"YahooFinance", 
    //          stockId:"APPL", 
    //          stockName: "APPLE", 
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

    this._stockType = StockType.YahooFinance;    // 設定 StockType

    this._cacheList = [];       // 儲存查詢的結果, 用來當作資料快取

    this._isRunning = false;    // 程序是否正在被佔用

    // 紀錄最後一次 Query 的時間，避免被 Server 端 BAN (初始化時間設定為十分鐘前)
    this._lastQueryTime = new Date(Date.now() - 600 * 1000); 
    this._timerId = null;       // 程序用的 setTimeout() 的 TimerId，讓 Timer 可以被回收

    // 程序最後回報的時間，如果太久沒有回報就代表掛掉了，其他程序可以接手(如果是 null 代表沒有任何背景程序正在執行) (初始化時間設定為十分鐘前)
    this._reportTime = new Date(Date.now() - 600 * 1000);    

    // 使用 YahooFinanceClient 抓取資料
    this._client = this._createClient();
    

  }


  // 取得快取資料
  getCacheList(requestList = []) {
    // 參數格式範例:
    // requestList: [
    //     { stockType: "YahooFinance", stockId: "AAPL"},
    //     { stockType: "YahooFinance", stockId: "TSM"},
    //     { stockType: "YahooFinance", stockId: "NVDA"}
    // ]

    // 如果不帶參數或者參數為 null，則回傳整個 cacheList
    if(!requestList) {
        return this._cacheList;
    }

    let retList = [];
    for(let i = 0; i < requestList.length; i++) {
        let req = requestList[i];
        if(req.stockType != StockType.YahooFinance)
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
    //     { stockType: "YahooFinance", stockId: "AAPL"},
    //     { stockType: "YahooFinance", stockId: "NVDA"},
    //     { stockType: "YahooFinance", stockId: "TSM"}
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

    // 如果上次回報時間超過 2 分鐘，則使用新的 Client 來抓資料
    if((new Date() - this._reportTime) > 2*60*1000) {
        this.client = this._createClient();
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
    
    appHelper.consoleLog("[YahooFinanceCrawler] _runProcess() : looping..." );

    // 如果還在 CD 時間內，則等待直到 CD 時間過，才繼續下一輪
    let cdMs = this._getCD();
    if(this._isRunning == true && (Date.now() - this._lastQueryTime) < cdMs) {
        let delayMs = cdMs - (Date.now() - this._lastQueryTime);    // 計算需要 CD 多少 ms

        appHelper.consoleLog(`[YahooFinanceCrawler] _runProcess() : CD... wait for ${delayMs}ms`);
        await appHelper.sleep(delayMs);
    }

    //========== 從 _cacheList 取出需要更新的 StockId (一次最多查詢 5 筆) ==========
    let stockIdList = [];    
    for(let i = 0 ; i < this._cacheList.length; i++) {
        let cache = this._cacheList[i];
        if(cache.dataStatus == DataStatus.Request) {
            stockIdList.push(cache.stockId);
            cache.dataStatus = DataStatus.Query;     // 改變狀態為查詢中
            cache.queryTime = new Date();           // 標記查詢的時間            

             if(stockIdList.length >= 5)
                break;
        }        
    }

    // 如果已經沒有需要更新的 Cache 則終止背景工作
    if(stockIdList.length <= 0) {   
        this._reportTime = new Date();
        this._isRunning = false;
        appHelper.consoleLog("[YahooFinanceCrawler] _runProcess() : All request task done, process end.");
        return;
    }
    
    // 非同步執行抓取任務
    if(stockIdList.length > 0) {        
        this._lastQueryTime = new Date();    // 紀錄最後一次查詢的時間
        this._reportTime = new Date();       // 設定回報時間
        
        // 抓取 StockId 清單        
        let resultList = [];
        try{
            resultList = await this._getQuotesBatch(stockIdList);
        } catch(ex) {
            appHelper.consoleError(`[YahooFinanceCrawler] _runProcess() : call _getQuotesBatch() failed !` + ex.toString(), stockIdList);
        }

        // 將查詢結果寫回到 cache
        for(let i = 0 ; i < stockIdList.length; i++) {
            let stockId = stockIdList[i];
            let result = resultList.find((item) => item.stockId === stockId);
            let cache = this._cacheList.find((item) => item.stockId === stockId);
                            
            // 如果快取不存在。。。理論上不可能。
            if(!cache)                
                continue;

            cache.errorMessage = '';

            // 如果沒有撈到結果 (失敗 ?)
            if(!result) {
                cache.previousClosePrice = 0;
                cache.currentPrice = 0;
                cache.errorMessage = 'Data not found';

                appHelper.consoleError(`[YahooFinanceCrawler] _runProcess() : 沒有查詢結果 [${stockId}] !`);
            }
            else {
                // 將查到的結果，回寫 Cache
                cache.stockName = result.stockName;
                cache.previousClosePrice = result.previousClosePrice;
                cache.currentPrice = result.currentPrice;

                appHelper.consoleLog(`[YahooFinanceCrawler] _runProcess() : 解析完畢 [${stockId}] (${cache.stockName}) ${cache.currentPrice} !`);
            }
            
            // 工作完成，不管成功或失敗
            cache.dataStatus =  DataStatus.Completed;
            cache.completedTime = new Date();
            cache.timestamp = appHelper.getTimestamp();
            cache.lastTime = new Date();                
        }
    }  
        
    // 持續背景工作    
    await appHelper.sleep(100);
    this._runProcess();
  }


  async _getQuotesBatch(stockIdList) {

    const userAgentList = [
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:160.0) Gecko/20100101 Firefox/160.0",      
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36 Edg/157.0.0.0"      
    ];
    let userAgentIndex = Math.floor(Math.random() * (userAgentList.length+1));
    let userAgent = userAgentList[userAgentIndex];      


    // 取出所有 stockId 的商品行情
    let resultList = [];

    for(let i = 0; i < stockIdList.length; i++) {

        // 先等待一點時間
        let delayMs = this._getCD();
        await appHelper.sleep(delayMs);

        let stockId = stockIdList[i];
        let encodedStockId = encodeURIComponent(stockId);
        
        let url =`https://query1.finance.yahoo.com/v8/finance/chart/${encodedStockId}?range=1d&interval=1d`;

        let result = {
            stockType: StockType.YahooFinance,
            stockId: stockId,
            stockName: '',
            currentPrice: 0,
            previousClosePrice: 0,
            message: ''
        };

        resultList.push(result);

        try {

            // 取出 YahooFinace 的 JSON
            let response = await fetch(url, {
                method: "GET",
                headers: {
                    'User-Agent': userAgent,
                    Accept: 'application/json,text/plain,*/*',
                    'Accept-Language': 'en-US,en;q=0.9,zh-TW;q=0.8',
                }
            });

            
            if (!response.ok) {
                appHelper.consoleError(`[YahooFinanceCrawler] _getQuotesBatch() : HTTP 錯誤：${response.status} ${response.statusText}`);            
                result.message = `[YahooFinanceCrawler] _getQuotesBatch() : HTTP 錯誤：${response.status} ${response.statusText}`;
                continue;
            }

            let json = await response.text();
            let jo = null;
            try {
                jo = JSON.parse(json);
            } catch(joEx) {
                appHelper.consoleError(`[YahooFinanceCrawler] _getQuotesBatch() : parse json failed !`, json);            
                result.message = `[YahooFinanceCrawler] _getQuotesBatch() : parse json failed !`;
                continue;
            }

            // Parse 出需要的資訊
            const data = jo;
            const chartResult = data?.chart?.result?.[0];
            const meta = chartResult?.meta;

            if (!meta) {
                const errMsg = data?.chart?.error?.description || '查無資料或回傳格式異常';
                result.message = errMsg;
                appHelper.consoleError(errMsg);
                continue;
            }

            const lastPrice = meta.regularMarketPrice ?? null;
            const prevClose = meta.previousClose ?? meta.chartPreviousClose ?? null;
            const longName = meta.longName ?? null;

            result.currentPrice = lastPrice;
            result.previousClosePrice = prevClose;
            result.stockName = longName;            
        } catch(ex) {            
            result.message = `[YahooFinanceCrawler] _getQuotesBatch() : parse json failed ! ${ex?.stack || ex}`;
            appHelper.consoleError('[YahooFinanceCrawler] _getQuotesBatch() : parse json failed !', ex?.stack || ex);
        }
    }

    return resultList;
  }



  // 建立一個 YahooFinanceClient
  _createClient() {
    let client = new YahooFinanceClient({
      delayMs: 700,        // 每檔之間基礎休息 0.7 秒
      jitterMs: 300,       // 加上最多 0.3 秒隨機抖動
      maxRetries: 4,       // 遇到 429 或 5xx 最多重試 4 次
      baseBackoffMs: 1500, // 第一次 429 等約 1.5 秒，之後倍增
    });
    return client;
  }

  
  // 取得 Cooldown 的 ms (2000 ~ 3000)
  _getCD() {
    let cd = 2000 + Math.floor(Math.random() * 1001);
    return cd;
  }

  

  // 將單一 Request 存入，如果 Cache 已經有結果，直接拿出結果
  _requestOne(request) {

    if(request.stockType != this._stockType) {
        throw new Error("[YahooFinanceCrawler] _requestOne() : data stockType incorrect ! request:" + JSON.stringify(request));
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
            stockType: StockType.YahooFinance,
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






}