import { timeStamp } from 'node:console';
import { setTimeout } from 'node:timers/promises';
import { StockType } from './models.js';
import { TwStockCrawler } from './TwStockCrawler.js';
import { StockQCrawler } from './StockQCrawler.js';
import stockqHelper from './stockqHelper.js';
import { YahooFinaceCrawler } from './YahooFinanceCrawler.js';
import { YahooStockCrawler } from './YahooStockCrawler.js';
import { TwExchangeCrawler } from './TwExchangeCrawler.js';

export class StockCrawler {


  constructor(options = {}) {
    
    
    // 快取的內容:
    // [
    //     { 
    //          stockType:"TwStock", 
    //          stockId:"2330.TW", 
    //          stockName: "台積電", 
    //          previousClosePrice: 2145, 
    //          currentPrice: 2180, 
    //          timestamp: "20261129231801", 
    //          lastTime: "2026-11-29T15:34:03.048Z",
    //          dataStatus: "request",
    //          requestTime: "2026-11-29T15:34:03.048Z",
    //          queryTime: "2026-11-29T15:34:03.850Z",
    //          completedTime: "2026-11-29T15:34:05.144Z"
    //      }
    // ]
    // ps. dataStatus 代表資料目前的狀態，Request 代表資料被要求更新，Query 代表資料正在查詢中，Completed 代表資料查詢完畢。
    //     requestTime, queryTime, completedTime 則分別代表這些狀態的發生時間。
    //     當用戶端要求資料更新時， requestTime 被設定，而 queryTime 與 completedTime 會被清除成 null
    // ps. 當資料被更新完畢時，lastTime 與 timestamp 會被更新，用戶端的 timestamp 與 server 端不一致的話，則代表用戶端知道已經拿到更新的數據了。


    this._twstockCrawler = new TwStockCrawler();            // TwStock 的爬蟲
    this._stockqCrawler = new StockQCrawler();              // StockQ 的爬蟲
    this._yahoofinanceCrawler = new YahooFinaceCrawler();   // YahooFinance 的爬蟲
    this._yahoostockCrawler = new YahooStockCrawler();      // YahooStock 的爬蟲
    this._twexchangeCrawler = new TwExchangeCrawler();      // TwExchange 的爬蟲
    
  }

  // 要求 Crawler 去抓取最新的商品行情
  requestStockList(requestList = []) {

    // 參數格式範例:
    // requestList: [
    //     { stockType: "TwStock", stockId: "0050.TW"},
    //     { stockType: "StockQ", stockId: "美元/台幣"},
    //     { stockType: "YahooFinance", stockId: "AAPL"},
    //     { stockType: "YahooStock", stockId: "https://tw.stock.yahoo.com/future/WTX%26"},
    //     { stockType: "YahooStock", stockId: "https://tw.stock.yahoo.com/quote/0050.TW"},
    //     { stockType: "TwExchange", stockId: "USD/TWD"},
    // ]
    //
    // 返回資料格式:
    // [
    //     {stockType:"TwStock", stockId:"2330.TW", stockName: "台積電", previousClosePrice: 2145, currentPrice: 2180, timestamp: "20261129231801", lastTime: "2026-11-29T15:34:03.048Z"},
	//     {stockType:"TwStock", stockId:"0050.TW", stockName: "元大台灣五十", previousClosePrice: 92.85, currentPrice: 92.40, timestamp: "20261129233541441", lastTime: "2026-11-29T15:35:41.451Z"},
	//     {stockType:"StockQ", stockId:"美元/台幣", stockName: "", previousClosePrice: 0, currentPrice: 0, timestamp: "", lastTime: null},
	//     {stockType:"YahooFinance", stockId:"TSM", stockName: "", previousClosePrice: 0, currentPrice: 0, timestamp: "", lastTime: null},
    //     {stockType:"YahooStock", stockId:"https://tw.stock.yahoo.com/quote/0050.TW", stockName: "元大台灣50", previousClosePrice: 0, currentPrice: 0, timestamp: "", lastTime: null},
    //     {stockType:"TwExchange", stockId:"USD/TWD", stockName: "USD/TWD", previousClosePrice: 0, currentPrice: 0, timestamp: "", lastTime: null},
    // ]
    // ps. timestamp 空值代表 Server 端還沒有取得過這個數據, 如果有數據更新，這個數值會更新
	// ps. lastTime 代表 Server 端讀取數據的時間，如果為 null 代表還沒有讀取
	// ps. stockName 代表商品名稱，如果為空字串代表還沒有讀取過
    

    // 分派 requestList
    let twstockRequestList = [];
    let stockqRequestList = [];
    let yahoofinanceRequestList = [];
    let yahoostockRequestList = [];
    let twexchangeRequestList = [];


    for(var i = 0 ; i < requestList.length; i++) {
        var req = requestList[i];
        if(req.stockType == StockType.TwStock) {
            twstockRequestList.push(req);
        }        

        if(req.stockType == StockType.StockQ) {
            stockqRequestList.push(req);
        }

        if(req.stockType == StockType.YahooFinance) {
            yahoofinanceRequestList.push(req);
        }

        if(req.stockType == StockType.YahooStock) {
            yahoostockRequestList.push(req);
        }

        if(req.stockType == StockType.TwExchange) {
            twexchangeRequestList.push(req);
        }
    }

    // 呼叫各個 Crawler
    var retList = [];

    if(twstockRequestList.length > 0) {
        let twstockRetList = this._twstockCrawler.requestStockList(twstockRequestList);
        retList.push(...twstockRetList);
    }

    if(stockqRequestList.length > 0) {
        let stockqRetList = this._stockqCrawler.requestStockList(stockqRequestList);
        retList.push(...stockqRetList);
    }

    if(yahoofinanceRequestList.length > 0) {
        let yahoofinanceRetList = this._yahoofinanceCrawler.requestStockList(yahoofinanceRequestList);
        retList.push(...yahoofinanceRetList);
    }

    if(yahoostockRequestList.length > 0) {
        let yahoostockRetList = this._yahoostockCrawler.requestStockList(yahoostockRequestList);
        retList.push(...yahoostockRetList);
    }

    if(twexchangeRequestList.length > 0) {
        let twexchangeRetList = this._twexchangeCrawler.requestStockList(twexchangeRequestList);
        retList.push(...twexchangeRetList);
    }
    
    return retList;
  }

  // 取出某個商品行情的快取資料
  getCache(stockType, stockId) {

    let cache = null;
    if(stockType == StockType.TwStock){
        cache = this._twstockCrawler.getCache(stockId);
    }

    if(stockType == StockType.StockQ){
        cache = this._stockqCrawler.getCache(stockId);
    }

    if(stockType == StockType.YahooFinance){
        cache = this._yahoofinanceCrawler.getCache(stockId);
    }

    if(stockType == StockType.YahooStock){
        cache = this._yahoostockCrawler.getCache(stockId);
    }

    if(stockType == StockType.TwExchange){
        cache = this._twexchangeCrawler.getCache(stockId);
    }

    return cache;
  }
  
  // 取出多個商品行情的快取資料
  getCacheList(requestList = []) {

    let twstockRequestList = [];
    let stockqRequestList = [];
    let yahoofinanceRequestList = [];
    let yahoostockRequestList = [];
    let twexchangeRequestList = [];
    for(var i = 0 ; i < requestList.length; i++) {
        var req = requestList[i];
        if(req.stockType == StockType.TwStock) {
            twstockRequestList.push(req);
        }

        if(req.stockType == StockType.StockQ) {
            stockqRequestList.push(req);
        }                

        if(req.stockType == StockType.YahooFinance) {
            yahoofinanceRequestList.push(req);
        }                

        if(req.stockType == StockType.YahooStock) {
            yahoostockRequestList.push(req);
        }                

        if(req.stockType == StockType.TwExchange) {
            twexchangeRequestList.push(req);
        }                

    }

     // 呼叫各個 Crawler
    var retList = [];
    if(twstockRequestList.length > 0) {
        let twstockRetList = this._twstockCrawler.getCacheList(twstockRequestList);        
        retList.push(...twstockRetList);
    }

    if(stockqRequestList.length > 0) {
        let stockqRetList = this._stockqCrawler.getCacheList(stockqRequestList);        
        retList.push(...stockqRetList);
    }

    if(yahoofinanceRequestList.length > 0) {
        let yahoofinanceRetList = this._yahoofinanceCrawler.getCacheList(yahoofinanceRequestList);        
        retList.push(...yahoofinanceRetList);
    }

    if(yahoostockRequestList.length > 0) {
        let yahoostockRetList = this._yahoostockCrawler.getCacheList(yahoostockRequestList);        
        retList.push(...yahoostockRetList);
    }

    if(twexchangeRequestList.length > 0) {
        let twexchangeRetList = this._twexchangeCrawler.getCacheList(twexchangeRequestList);        
        retList.push(...twexchangeRetList);
    }
    
    return retList;
  }

  


}