
/**
 * Stock 的類型, 根據以後擴充的情況, 資料來源的類型會增加
 * @readonly
 * @enum {string}
 */
export const StockType = {
  TwStock: 'TwStock',
  StockQ: 'StockQ',
  YahooStock: 'YahooStock',
  YahooFinance: 'YahooFinance',
  TwExchange: 'TwExchange'
};

/**
 * Crawler 的快取狀態, Request 代表需要被更新, Query 代表已經發出請求, Completed 代表抓取完畢
 * @readonly
 * @enum {string}
 */
export const DataStatus = {
  Request: 'Request',
  Query: 'Query',
  Completed: 'Completed'
}


/**
 * @typedef {Object} StockOptions
 * @property {string} [stockType] Stock 的類型, 代表資料來源的種類
 * @property {string} [stockId] Stock 識別碼, 通常用來指示讓爬蟲定位資料
 * @property {string} [stockName] Stock 名稱
 * @property {number} [previousClosePrice] 上個交易日收盤價
 * @property {number} [currentPrice] 目前最新價格
 * @property {Date} [lastTime] 最後更新時間
 */
export class StockTick {

  /**
   * @param {Object} options 初始化設定物件
   * @param {string} [options.stockType=''] Stock 的類型, 代表資料來源的種類
   * @param {string} [options.stockId=''] Stock 識別碼, 通常用來指示讓爬蟲定位資料
   * @param {string} [options.stockName=''] Stock 名稱
   * @param {number} [options.previousClosePrice=0] 上個交易日收盤價
   * @param {number} [options.currentPrice=0] 上個交易日收盤價
   * @param {Date} [options.lastTime=null] 最後更新時間
   */
  constructor(options = {}) {
    this.stockType = options.stockType;
    this.stockId = options.stockId;
    this.stockName = options.stockName;
    this.previousClosePrice = options.previousClosePrice;
    this.currentPrice = options.currentPrice;    
    this.lastTime = options.lastTime;
  }  
  
}

