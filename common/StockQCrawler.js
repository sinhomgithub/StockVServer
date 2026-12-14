import { DataStatus, StockType } from './models.js';
import appHelper from './appHelper.js';

/**
* 用來抓取台股行情的爬蟲物件
*/
export class StockQCrawler {

    /*
    * 建構式
    */
    constructor(options = {}) {    
    
    // 快取的內容:
    // [
    //     { 
    //          stockType:"StockQ", 
    //          stockId:"https://www.stockq.org/forex/USDTWD.php", 
    //          stockName: "美元/台幣", 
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

    this._stockType = StockType.StockQ;    // 設定 StockType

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
    //     { stockType: "StockQ", stockId: "https://www.stockq.org/forex/USDTWD.php"},
    //     { stockType: "StockQ", stockId: "https://www.stockq.org/commodity/COMMGOLD.php"},
    //     { stockType: "StockQ", stockId: "https://www.stockq.org/index/TXF.php"}
    // ]

    // 如果不帶參數或者參數為 null，則回傳空陣列 (因為資訊過多，所以不能回傳全部)
    if(!requestList) {
        return [];
    }

    let retList = [];
    for(let i = 0; i < requestList.length; i++) {
        let req = requestList[i];
        if(req.stockType != StockType.StockQ)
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

        //appHelper.consoleLog('[StockQCrawler] getCache() : stockName=' + decodeItem[2] + ',dataStatus=' + this._dataStatus);
    }

    return o;
  }


  // 要求資料更新
  requestStockList(requestList = []) {

    // 參數格式範例:
    // requestList: [
    //     { stockType: "StockQ", stockId: "黃金"},
    //     { stockType: "StockQ", stockId: "美元/台幣"},
    //     { stockType: "StockQ", stockId: "台指期"}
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
      html = await this._fetchStockQ();
    } catch(ex) {
        appHelper.consoleError('[StockQCrawler] _checkRunProcess() : call _fetchStockQ() failed ! ' + ex.toString());
        return;
    }

    if(html == '') {
        this._dataStatus = DataStatus.Completed;        // 改變狀態為已完成            
        appHelper.consoleError('[StockQCrawler] _checkRunProcess() : call _fetchStockQ() failed without html !');
        return;
    }

    appHelper.consoleLog('[StockQCrawler] _checkRunProcess() : 抓取 HTML 成功, 字元長度: ', html.length );
    
    // 抓取成功設定新的時間戳記
    this._cacheHtml = html;    
    this._lastQueryTime = new Date();        
    this._dataStatus = DataStatus.Completed;        // 改變狀態為已完成    
    this._timestamp = appHelper.getTimestamp();     // 指定新的 timestamp
  }




  

    // 取得 StockQ 的網頁
    async _fetchStockQ() {

        //========== 執行非同步 fetch 抓取資料 ==========    
        const url = `https://www.stockq.org/`;

        appHelper.consoleLog("[StockQCrawler] _fetchStockQ() : Url", url);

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
                appHelper.consoleError(`[StockQCrawler] _fetchStockQ() : HTTP 錯誤：${response.status} ${response.statusText}`);
            }

            html = await response.text();   // 取得回應內容
            //appHelper.consoleLog('[StockQCrawler] _fetchStockQ() : 資料抓取成功');
        } catch(error) {
            if (error.name === 'AbortError') {
                appHelper.consoleError('[StockQCrawler] _fetchStockQ() : 抓取逾時，已中止請求', error);
            } else {
                appHelper.consoleError('[StockQCrawler] _fetchStockQ() : 抓取失敗：', error.message);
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
                stockType: StockType.StockQ,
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
     * 從 HTML 字串中解析指定 itemId 的現價與前收盤價
     * @param {string} html - HTML 內容
     * @param {string} itemId - 要搜尋的項目名稱（例如：美元/台幣、黃金）
     * @returns {number[]} - 回傳 [currentPrice, previousClosePrice, stockName]
     */
    _getItemValue(html, itemId) {
        const emptyReturn = [0, 0, ""];

        // Sample Data:           
        //
        //新的格式:
        //<tr class='row2'>
        //<td align='left' nowrap><a href="/forex/USDTWD.php">美元/台幣</a></td>
        //<td nowrap><span class="sq-obfuscated" data-sq="MTc5OTU1NTY3N3wuNjB8MzF8OTAwfDIwfDU2OA=="></span></td>
        //<td nowrap><span class="changedown"><span class="sq-obfuscated" data-sq="MTcwNzU0MTU1Nnw0ODV8MDd8MTEwfC18MC4="></span></span></td>
        //<td nowrap><span class="changedown"><span class="sq-obfuscated" data-sq="OTAxNjI0MDd8LTB8ODU2fDk2MHwyMXwu"></span></span>%</td>
        //<td nowrap>13:03</td>
        //</tr>
        // 新的格式 2:
        // <tr valign='top' class='row1'>
        // <td align='left' nowrap><a href="/index/TXF.php" target="_blank">台指期</a></td>
        // <td nowrap><span class="sq-obfuscated" data-sq="MTY0MjI2MTk0NnwxNDh8Mzg4OHw3LnwwMHw3NjE="></span></td>
        // <td nowrap><span class="changedown"><span class="sq-obfuscated" data-sq="MTY2MTExOTU2fDk3NnwwfC0xNzk1LnwwfDQ1MQ=="></span></span></td>
        // <td nowrap><span class="changedown"><span class="sq-obfuscated" data-sq="NzI4ODE1NzM0fDF8NDE2fDI5MHwtfDQuNA=="></span>%</span></td>
        // <td align='center' nowrap>12/07</td>
        // </tr>        
        // 
        // 有時候是混合模式, 要看是否有 data-sq 屬性來決定
        //<tr class='row1'>
        //<td align='left' nowrap><a href="/commodity/COMMGOLD.php">黃金</a></td>
        //<td nowrap><span class="sq-obfuscated" data-sq="NTg1OTU3NzAzfC4zfDYwOHw0fDczNXwzOQ=="></span></td>
        //<td class="changeup" nowrap>5.70</td>
        //<td class="changeup" nowrap>0.12%</td>
        //<td nowrap>08/28</td>
        //</tr>


        // itemId 可能為其中一種格式:
        //      https://www.stockq.org/forex/USDTWD.php
        //      /forex/USDTWD.php
        //      美元/台幣

        let rowHtml = '';

        if(itemId.lastIndexOf('.php') != -1){
            // https://www.stockq.org/commodity/COMMGOLD.php
            // 或者
            // /commodity/COMMGOLD.php

            if(itemId.startsWith('https://')) {
                // 將 https://www.stockq.org/commodity/COMMGOLD.php => /commodity/COMMGOLD.php
                itemId = itemId.substring('https://www.stockq.org/'.length-1);
            }            

            var pre0 = html.indexOf(itemId+'\"');
            if(pre0 == -1)
                return emptyReturn;

            var pre1 = html.indexOf('>', pre0);
            if(pre1 == -1)
                return emptyReturn;

            var pre2 = html.indexOf('</tr>', pre1 +1);
            if(pre2 == -1)
                return emptyReturn;
            
            rowHtml = html.substring(pre1+1, pre2);
            //console.log('rowHtml:', rowHtml);
        } else {
            
            // 美元/台幣
            var pre0 = html.indexOf('>' + itemId + '<');
            if(pre0 == -1)
                return emptyReturn;            

            var pre1 = pre0;
            if(pre1 == -1)
                return emptyReturn;

            var pre2 = html.indexOf('</tr>', pre1 +1);
            if(pre2 == -1)
                return emptyReturn;

            rowHtml = html.substring(pre1+1, pre2);
            //console.log('rowHtml:', rowHtml);            
        }
        

        const s0 = rowHtml.indexOf('<');
        if(s0 == -1)
            return emptyReturn;

        const stockName = rowHtml.substring(0, s0); // 取得 stockName
        //console.log('stockName:', stockName);
        
        // 2. 抓取第一個 data-sq="XXXX"（CurrentPrice）
        const s1 = rowHtml.indexOf('data-sq="', 1);
        if (s1 === -1) {
            return emptyReturn;
        }

        const s2 = rowHtml.indexOf('"', s1 + 1);
        if (s2 === -1) {
            return emptyReturn;
        }

        const s3 = rowHtml.indexOf('"', s2 + 1);
        if (s3 === -1) {
            return emptyReturn;
        }

        const currentPriceEncode = rowHtml.substring(s2 + 1, s2 + s3 - s2);
        const currentPrice = this._renderValue(currentPriceEncode);  

        // 3. 處理 DeltaPrice（可能為編碼或是明文）
        let deltaPrice = '';
        const s4 = rowHtml.indexOf('data-sq="', s3 + 1);

        if (s4 !== -1) {
            // 如果 DeltaPrice 使用的是編碼方式
            const s5 = rowHtml.indexOf('"', s4 + 1);
            if (s5 === -1) return emptyReturn;

            const s6 = rowHtml.indexOf('"', s5 + 1);
            if (s6 === -1) return emptyReturn;

            const deltaPriceEncode = rowHtml.substring(s5 + 1, s5 + s6 - s5);
            deltaPrice = this._renderValue(deltaPriceEncode);
            
        } else {
            // 如果 DeltaPrice 沒有編碼（明文）
            const s5 = rowHtml.indexOf('<td', s3 + 1);
            if (s5 === -1) return emptyReturn;

            const s6 = rowHtml.indexOf('>', s5 + 1);
            if (s6 === -1) return emptyReturn;

            const s7 = rowHtml.indexOf('<', s6 + 1);
            if (s7 === -1) return emptyReturn;

            deltaPrice = rowHtml.substring(s6 + 1, s6 + s7 - s6).trim();
        }

        // 4. 轉換數值並計算前收盤價
        let currentPriceDl = 0.0;
        let previousCloseDl = 0.0;

        try {
            currentPriceDl = parseFloat(currentPrice) || 0.0;
            const deltaPriceDl = parseFloat(deltaPrice) || 0.0;
            previousCloseDl = currentPriceDl - deltaPriceDl;
        } catch (e) {
            // 轉換失敗時保持 0
        }

        return [currentPriceDl, previousCloseDl, stockName];
    }


    _renderValue(payload) {
        try {
            // 1. Node.js 中沒有 window.atob，改用 Buffer 進行 Base64 解碼
            const decoded = Buffer.from(payload, 'base64').toString('utf8');
            const fields = decoded.split('|');

            if (fields.length !== 6) {
            return;
            }

            let z = parseInt(fields.shift(), 10);
            const a = [...fields]; // 複製一份陣列以免汙染原陣列

            // 偽隨機數產生器 (LCG)
            const random = function () {
            z = (z * 48271) % 2147483647;
            return z / 2147483647;
            };

            random();
            random();

            // 洗牌邏輯 (Fisher-Yates shuffle 變體)
            const order = [0, 1, 2];
            for (let i = 2; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            const temp = order[i];
            order[i] = order[j];
            order[j] = temp;
            }

            random();
            const fakePosition1 = Math.floor(random() * 4);
            random();
            const fakePosition2 = Math.floor(random() * 5);

            // 移除雜訊欄位
            a.splice(fakePosition2, 1);
            a.splice(fakePosition1, 1);

            // 重新排序並組合
            const value = ['', '', ''];
            for (let k = 0; k < 3; k++) {
            value[order[k]] = a[k];
            }

            return value.join('');
        } catch (error) {
            return;
        }
    }



}