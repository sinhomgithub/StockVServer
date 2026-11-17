import express from 'express';
import cors from 'cors'; 
import path from 'path';
import { fileURLToPath } from 'url'; // <--- 確保有這行

import appHelper from './common/appHelper.js';
import twstockHelper from './common/twstockHelper.js';
import stockqHelper from './common/stockqHelper.js';

import { isUint16Array } from 'util/types';


const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = new express();


app.use(cors());

// 【重要】Render 位於代理伺服器後面，必須開啟此設定才能正確取得客戶端真實 IP
app.set('trust proxy', true);

// 設定 Port（Render 會透過 process.env.PORT 動態指定埠號）
const PORT = process.env.PORT || 3000;

// 託管 public 資料夾，讓 index.html 可以直接被瀏覽器訪問
app.use(express.static(path.join(__dirname, 'public')));

// 解析 JSON 格式的 POST 資料
app.use(express.json());

// 💡 解析傳統 HTML 表單格式（URL-encoded）的 POST 資料
app.use(express.urlencoded({ extended: true }));


// 記錄上一次成功發動爬蟲的時間戳記 (Timestamp)
let lastFetchTime = 0;
let isRunning = false;
const COOLDOWN_MS = 3000; // 3 秒冷卻時間

// 簡單的 sleep 函式（毫秒）
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));


// 建立一個 API 路由，供前端呼叫
app.get('/api/info', (req, res) => {
    // 取得呼叫端 IP
    const clientIp = req.headers['x-forwarded-for'] || req.ip;
    
    // 取得伺服器目前時間（轉換為台灣時間格式）
    const serverTime = new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' });

    // 印在 Render 的主機 Console 上
    console.log(`[請求紀錄] 收到來自 IP: ${clientIp} 的請求，時間: ${serverTime}`);

    // 回傳 JSON 給前端
    res.json({
        ip: clientIp,
        time: serverTime,
        serverVersion: '0.0.3'
    });
});


// --- 處理 TwStock 的 POST 請求 (接收 JSON) ---
app.post('/api/twstock', async (req, res) => {
    // 透過 req.body 取得前端傳來的 JSON 資料
    const requestData = req.body;

    var stockIdList = requestData.stockIdList;

    // 取得資料
    // {
    //     "stockIdList":["t00","2330","0050"]
    // }
    
    try {
        // 1. 從 req.body 取得股票清單 (例如: { stocks: ["2330", "2317"] } 或直接傳陣列 ["2330", "2317"])
        const stockList = req.body.stockIdList || req.body;

        if (!Array.isArray(stockList) || stockList.length === 0) {
            return res.status(400).json({
                success: false,
                message: '請提供正確的股票代號陣列，例如: ["2330", "2317"]'
            });
        }

        // 等待前面的任務釋放執行權, 或者超過 15 秒 (確保同時間只有一個主程序在跑）
        do {            
            var dt = Date.now() - lastFetchTime;            
                        
            // 超過 15 秒，則放棄等待，直接執行 (避免某次 Request 卡死)
            if(dt > 15*1000) {
                break;
            }                    

            // 小於 3 秒，必須等待，不管是否為 Running
            if(dt < COOLDOWN_MS) {
                await sleep(1000); // 每秒檢查一次是否輪到自己
                continue;
            }

            // 大於 3 秒，才能檢查
            if(isRunning == false) {
                break;
            }
            
            await sleep(1000); // 每秒檢查一次是否輪到自己
        } while(true);

        isRunning = true;               // 標記為執行中...            
        lastFetchTime = Date.now();     // 更新最後抓取時間

        // 3. 組合證交所 (TWSE) 的查詢參數
        // TWSE API 需要的格式大致為 ex_ch=tse_2330.tw|tse_2317.tw
        const exChParam = stockList.map(code => `tse_${code}.tw`).join('|');
        const twseUrl = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${exChParam}&json=1&delay=0`;

        appHelper.consoleLog(`正在呼叫證交所 API: ${twseUrl}`);

        // 4. 發送請求給證交所 API
        // 註：證交所 API 通常需要帶 User-Agent，否則可能會被擋下

        var userAgentList = [
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:160.0) Gecko/20100101 Firefox/160.0",      
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36 Edg/157.0.0.0"      
        ];
        var userAgentIndex = Math.floor(Math.random() * (userAgentList.length+1));
        var userAgent = userAgentList[userAgentIndex];      // 隨機更換 UserAgent

        const twseResponse = await fetch(twseUrl, {
            headers: {
                'User-Agent': userAgent
            }
        });

        if (!twseResponse.ok) {
            throw new Error(`證交所 API 回應錯誤，狀態碼: ${twseResponse.status}`);
        }

        const stockData = await twseResponse.json();

        var json = JSON.stringify(stockData);

        //console.log("原始 JSON: ",json);
        
        // 將原始 JSON parse 為共用的返回格式    
        var resultList = twstockHelper.parseResultData(json);

        // 顯示呼叫結果
        var str = '';
        for(var i = 0; i < stockIdList.length; i++) {
            var currentPrice = "N/a";
            if(resultList[stockIdList[i]]) {
                currentPrice = resultList[stockIdList[i]].currentPrice;            
                resultList[stockIdList[i]].stockType = "TwStock";   // 補上 stockType
            }
            if(str != '')
                str += ",";
            str += stockIdList[i] + "=" + currentPrice;
        }
        appHelper.consoleLog("取得證交所 API 結果完成 : " + str);
                
        // 5. 把結果回傳給 Client 端
        res.json({
            success: true,
            message: '',
            data: resultList
        });

    } catch (error) {
        appHelper.consoleError('抓取股票行情失敗：', error);
        res.status(500).json({
            success: false,
            message: '伺服器內部錯誤',
            data: error.message
        });
    } finally {
        isRunning = false;  // 釋放同步鎖
    }
});


let stockqLastFetchTime = 0;
let stockqLastHtml = "";

// --- 處理 StockQ 的 POST 請求 (接收 JSON) ---
app.post('/api/stockq', async (req, res) => {
    // 透過 req.body 取得前端傳來的 JSON 資料
    const requestData = req.body;

    var stockIdList = requestData.stockIdList;

    // 取得資料
    // {
    //     "stockIdList":["t00","2330","0050"]
    // }
    
    try {
        // 1. 從 req.body 取得股票清單 (例如: { stocks: ["2330", "2317"] } 或直接傳陣列 ["2330", "2317"])
        const stockList = req.body.stockIdList || req.body;

        if (!Array.isArray(stockList) || stockList.length === 0) {
            return res.status(400).json({
                success: false,
                message: '請提供正確的商品代號陣列，例如: ["黃金", "美元/台幣", "道瓊工業"]'
            });
        }
      
        var dt = Date.now() - stockqLastFetchTime;

        // 如果快取超過 30 秒，或者快取為空值，則需要重抓資料
        if(dt > 30*1000 || stockqLastHtml == "") {

            const stockqUrl = `https://www.stockq.org`;
            appHelper.consoleLog(`正在呼叫 StockQ API: ${stockqUrl}`);

            // 4. 發送請求給 StockQ API
            // 註：StockQ API 通常需要帶 User-Agent，否則可能會被擋下
            var userAgentList = [
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:160.0) Gecko/20100101 Firefox/160.0",      
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36 Edg/157.0.0.0"      
            ];
            var userAgentIndex = Math.floor(Math.random() * (userAgentList.length+1));
            var userAgent = userAgentList[userAgentIndex];      // 隨機更換 UserAgent

            const stockqResponse = await fetch(stockqUrl, {
                headers: {
                    'User-Agent': userAgent
                }
            });

            if (!stockqResponse.ok) {
                throw new Error(`StockQ API 回應錯誤，狀態碼: ${stockqResponse.status}`);
            }

            const htmlData = await stockqResponse.text();

            stockqLastFetchTime = Date.now();   // 儲存最後呼叫間
            stockqLastHtml = htmlData;          // 保存呼叫結果
        }                     
        
        //console.log("原始 HTML: ", stockqLastHtml);
                
        // 建立回傳結果
        var resultList = {};

        var str = "";
        for(var i = 0; i < stockIdList.length; i++) {
            var stockId = stockIdList[i];
            var stockName = stockId;

            // 取出商品的 目前價格，跟前交易日收盤價
            var values = stockqHelper.getItemValue(stockqLastHtml, stockId);
            
            var currentPrice = values[0];
            var previousClosePrice = values[1];

            resultList[stockId] = {
                stockType: "StockQ",
                stockId: stockId,
                stockName: stockName,
                currentPrice: currentPrice,
                previousClosePrice: previousClosePrice
            };

            if(str != "")
                str += ",";
            str += stockId + "=" + currentPrice;
        }
        appHelper.consoleLog("取得 StockQ API 結果完成 : " + str);
                
        // 5. 把結果回傳給 Client 端
        res.json({
            success: true,
            message: '',
            data: resultList
        });

    } catch (error) {
        appHelper.consoleError('抓取 StockQ 商品行情失敗：', error);
        res.status(500).json({
            success: false,
            message: '伺服器內部錯誤',
            data: error.message
        });
    } finally {
        isRunning = false;  // 釋放同步鎖
    }
});




app.listen(PORT, () => {
    console.log(`伺服器已啟動，正在聆聽連接埠 ${PORT}`);
});