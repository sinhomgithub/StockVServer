import { DataStatus, StockType } from './models.js';
import appHelper from './appHelper.js';

/**
* 用來抓取台股行情的爬蟲物件
*/
export class TwStockCrawler {

    /*
    * 建構式
    */
    constructor(options = {}) {    
    
    // 快取的內容:
    // [
    //     { 
    //          stockType:"TwStock", 
    //          stockId:"tes_2330.TW", 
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

    this._stockType = StockType.TwStock;    // 設定 StockType

    this._cacheList = [];       // 儲存查詢的結果, 用來當作資料快取

    this._isRunning = false;    // 程序是否正在被佔用

    // 紀錄最後一次 Query 的時間，避免被 Server 端 BAN (初始化時間設定為十分鐘前)
    this._lastQueryTime = new Date(Date.now() - 600 * 1000); 
    this._timerId = null;       // 程序用的 setTimeout() 的 TimerId，讓 Timer 可以被回收

    // 程序最後回報的時間，如果太久沒有回報就代表掛掉了，其他程序可以接手(如果是 null 代表沒有任何背景程序正在執行) (初始化時間設定為十分鐘前)
    this._reportTime = new Date(Date.now() - 600 * 1000);    

  }


  // 取得快取資料
  getCacheList(requestList = []) {
    // 參數格式範例:
    // requestList: [
    //     { stockType: "TwStock", stockId: "tse_0050.tw"},
    //     { stockType: "TwStock", stockId: "tse_2330.tw"},
    //     { stockType: "TwStock", stockId: "tse_00631L"}
    // ]

    // 如果不帶參數或者參數為 null，則回傳整個 cacheList
    if(!requestList) {
        return this._cacheList;
    }

    let retList = [];
    for(let i = 0; i < requestList.length; i++) {
        let req = requestList[i];
        if(req.stockType != StockType.TwStock)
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
    //     { stockType: "TwStock", stockId: "tse_0050.tw"},
    //     { stockType: "TwStock", stockId: "tse_2330.tw"},
    //     { stockType: "TwStock", stockId: "tse_00631L"}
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
    
    appHelper.consoleLog("[TwStockCrawler] _runProcess() : looping..." );

    // 如果還在 CD 時間內，則等待直到 CD 時間過，才繼續下一輪
    let cdMs = this._getCD();
    if(this._isRunning == true && (Date.now() - this._lastQueryTime) < cdMs) {
        let delayMs = cdMs - (Date.now() - this._lastQueryTime);    // 計算需要 CD 多少 ms

        appHelper.consoleLog(`[TwStockCrawler] _runProcess() : CD... wait for ${delayMs}ms`);
        await appHelper.sleep(delayMs);
    }

    //========== 從 _cacheList 取出需要更新的清單(最多 10 筆) ==========
    let stockIdList = [];    
    for(let i = 0 ; i < this._cacheList.length; i++) {
        let cache = this._cacheList[i];
        if(cache.dataStatus == DataStatus.Request) {
            stockIdList.push(cache.stockId);

            cache.dataStatus = DataStatus.Query;     // 改變狀態為查詢中            
            cache.queryTime = new Date();           // 標記查詢的時間            

            if(stockIdList.length >= 10)
                break;
        }        
    }

    // 如果已經沒有需要更新的 Cache 則終止背景工作
    if(stockIdList.length <= 0) {   
        this._reportTime = new Date();
        this._isRunning = false;
        appHelper.consoleLog("[TwStockCrawler] _runProcess() : All request task done, process end.");
        return;
    }
    
    // 非同步執行抓取任務
    if(stockIdList.length > 0) {        
        this._lastQueryTime = new Date();    // 紀錄最後一次查詢的時間
        this._reportTime = new Date();       // 設定回報時間
        this._fetchStockList(stockIdList);
    }  
        
    // 持續背景工作    
    await appHelper.sleep(100);
    this._runProcess();
  }


  // 取得股票清單的行情
  _fetchStockList(stockIdList) {

    //========== 執行非同步 fetch 抓取資料 ==========

    // stockIdList :
    // ["tse_0050.tw", "tse_t00.tw", "tse_2330.tw"]
    const exChParam = stockIdList.map(code => `${code}`).join('|');
    const twseUrl = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${exChParam}&json=1&delay=0`;

    appHelper.consoleLog("[TwStockCrawler] _fetchStockList() : twseUrl", twseUrl);

    // 隨機更換 UserAgent
    const userAgentList = [
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:160.0) Gecko/20100101 Firefox/160.0",      
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36 Edg/157.0.0.0"      
    ];
    let userAgentIndex = Math.floor(Math.random() * (userAgentList.length+1));
    let userAgent = userAgentList[userAgentIndex];      

    let fetchTask = fetch(twseUrl, {
        method: "GET",
        headers: {
            'User-Agent': userAgent
        }
    });
    
    // 射後不理
    fetchTask
        .then((res) => {
            // fetch 遇到 404、500 不會自動 reject，要自己檢查 res.ok
            if (!res.ok) {
                appHelper.consoleError(`[TwStockCrawler] 證交所 API 回應 HTTP 錯誤，狀態碼：${res.status}\r\n${res.text()}`, res);
                throw new Error(`[TwStockCrawler] 證交所 API 回應 HTTP 錯誤，狀態碼：${res.status}\r\n${res.text()}`);                
            }

            let textPromise = res.text();   // 輸出轉成 text

            // 正常的 Response
            return textPromise; // 回傳另一個 Promise，交給下一個 .then()
        })
        .then((data) => {

            var len = 0;
            if(data) 
                len = data.length;
            appHelper.consoleLog('[TwStockCrawler] _fetchStockList() : 資料取得成功, 資料長度 : ' + len);

            // 200 OK，成功取得 JSON 字串
            var txt = data;
            
            var resultList = this._parseResultData(txt);            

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

                    appHelper.consoleError(`[TwStockCrawler] _fetchStockList() : 沒有查詢結果 [${stockId}] !`);
                }
                else {
                    // 將查到的結果，回寫 Cache
                    cache.stockName = result.stockName;
                    cache.previousClosePrice = result.previousClosePrice;
                    cache.currentPrice = result.currentPrice;

                    appHelper.consoleLog(`[TwStockCrawler] _fetchStockList() : 解析完畢 [${stockId}] (${result.stockName}) ${result.currentPrice} !`);
                }
                
                // 工作完成，不管成功或失敗
                cache.dataStatus =  DataStatus.Completed;
                cache.completedTime = new Date();
                cache.timestamp = appHelper.getTimestamp();
                cache.lastTime = new Date();                
            }
                    
        })
        .catch((err) => {

            // 將失敗的查詢結果寫回到 cache
            for(let i = 0 ; i < stockIdList.length; i++) {
                let stockId = stockIdList[i];                
                let cache = this._cacheList.find((item) => item.stockId === stockId);
                
                // 如果快取不存在。。。理論上不可能。
                if(!cache)                
                    continue;
                
                // 請求失敗                
                cache.previousClosePrice = 0;
                cache.currentPrice = 0;

                cache.dataStatus = "Completed";
                cache.completedTime = new Date();                
                cache.errorMessage = err.message;                               
            }

            appHelper.consoleError('[TwStockCrawler] _fetchStockList() : 請求失敗：' + JSON.stringify(stockIdList), err.message);
        });

  }

  // 取得 Cooldown 的 ms (3000 ~ 3500)
  _getCD() {
    let cd = 3 * 1000 + Math.floor(Math.random() * 501);
    return cd;
  }

  

  // 將單一 Request 存入，如果 Cache 已經有結果，直接拿出結果
  _requestOne(request) {

    if(request.stockType != this._stockType) {
        throw new Error("[TwStockCrawler] _requestOne() : data stockType incorrect ! request:" + JSON.stringify(request));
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



  // Parse 遠端取回的 JSON 字串
  _parseResultData(jsonText) {

        var stockData = [];

        var jo = JSON.parse(jsonText);

        var msgArray = jo.msgArray;

        for (var i = 0; i < msgArray.length; i++) {
            var msg = msgArray[i];

            var id = msg.c;             // 代號, Ex: "2330"
            var name = msg.n;           // 名稱, Ex: "台積電"
            var fullName = msg.nf;      // 全名: Ex: "台灣積體電路製造股份有限公司"
            var openPrice = msg.o;      // 開盤價, Ex: 1470.0000
            var previousClosePrice = msg.y;     // 前一日收盤價, Ex: "1460.0000"
            var highPrice = msg.h;      // 當日最高價: Ex: "1485.0000"
            var lowPrice = msg.l;       // 當日最低價: Ex: "1465.0000"
            var currentPrice = msg.z;   // 盤中成交價: Ex: "-" or "1475.0000"  (如果為 - 則應該從 b 取得第一個價格)

            var totalValue = msg.v;     // 累積成交量: Ex: "19367"
            var time = msg.t;           // 報價時間: Ex: "13:24:35"

            var sellPrice = msg.a;      // 揭示賣價: Ex: "1485.0000_1490.0000_1495.0000_1500.0000_1505.0000_"
            var sellValue = msg.f;      // 揭示賣量: Ex: "315_1599_740_523_316_"

            var buyPrice = msg.b;       // 揭示買價: Ex: "1480.0000_1475.0000_1470.0000_1465.0000_1460.0000_"
            var buyValue = msg.g;       // 揭示買價: Ex: "739_931_1180_977_1467_"

            // Check 是否有股票代碼 Ex: "2330"
            if (typeof (msg.c) == "undefined" || msg.c == "")
                continue;

            //console.log("msg=" + JSON.stringify(msg));



            // 計算目前價格
            if (typeof (currentPrice) == "undefined" || currentPrice == "-") {
                
                // 如果從 z (盤中價格) 取不到價格, 則從 BUY 取出價格
                if (typeof (msg.b) != "undefined") {                    
                    var v = msg.b.split("_")[0];        // 取出第一個 BUY 價格
                    
                    // 如果是漲停第一個 B 會是 '0.0000'，所以取第二個 B 的值
                    if(v == '0.0000'){
                       v = msg.b.split('_')[1]; // 取出第二個 BUY 價格
                    }

                    currentPrice = v;
                }

                // 如果連漲停價都沒有，可能就是跌停價，則從 a 取出價格
                if(currentPrice == "" || currentPrice == "-") {
                    if( typeof(msg.a) != "undefined") {
                        var v = msg.a.split("_")[0];        // 取出第一個 A 價格

                        if(v == '0.0000') {
                            v = msg.a.split('_')[1];    // 如果跌停，則第一個 A 可能是 0.0000，所以取得第二個 A 的值
                        }

                        currentPrice = v;
                    }
                }

                // 如果沒有漲停價，也沒有跌停價，則從以昨天收盤價當作目前價格
                if ((typeof (currentPrice) == "undefined" || currentPrice == "-") && typeof (msg.y) != "undefined") {
                    currentPrice = msg.y;
                }
            }

            if (typeof (id) == "undefined" || id == "-") id = "";
            if (typeof (name) == "undefined" || name == "-") name = "";
            if (typeof (fullName) == "undefined" || fullName == "-") fullName = "";
            if (typeof (openPrice) == "undefined" || openPrice == "-") openPrice = "";
            if (typeof (previousClosePrice) == "undefined" || previousClosePrice == "-") previousClosePrice = "";
            if (typeof (highPrice) == "undefined" || highPrice == "-") highPrice = "";
            if (typeof (lowPrice) == "undefined" || lowPrice == "-") lowPrice = "";
            if (typeof (currentPrice) == "undefined" || currentPrice == "-") currentPrice = "";
            if (typeof (totalValue) == "undefined" || totalValue == "-") totalValue = "";
            if (typeof (time) == "undefined" || time == "-") time = "";

            var stockId = id;
            if(id) {
                stockId = "tse_" + id + ".tw";
            }
            
            var data = {};
            data.stockId = stockId;          // 必要
            data.stockName = name;      // 必要
            data.fullName = fullName;
            data.openPrice = openPrice != "" ? parseFloat(openPrice) : openPrice;
            data.previousClosePrice = previousClosePrice != "" ? parseFloat(previousClosePrice) : previousClosePrice;   // 必要
            data.highPrice = highPrice != "" ? parseFloat(highPrice) : highPrice;
            data.lowPrice = lowPrice != "" ? parseFloat(lowPrice) : lowPrice;
            data.currentPrice = currentPrice != "" ? parseFloat(currentPrice) : currentPrice;       // 必要
            data.totalValue = totalValue != "" ? parseFloat(totalValue) : totalValue;
            data.time = time;
            data.lastTime = new Date(); // 必要

            stockData.push(data);
            
            //console.log(data);
        }

        return stockData;
    }

  _getEmptyCache(stockId) {
    var o = {
            stockType: StockType.TwStock,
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