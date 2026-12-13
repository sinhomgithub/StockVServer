
const twstockHelper = {


    requestStockList(stockIdList) {
        if(stockIdList.length <= 0)
            return [];

        // stockIdList :
        // ["tse_0050.tw", "tse_t00.tw", "tse_2330.tw"]

        const exChParam = stockIdList.map(code => `tse_${code}.tw`).join('|');
        const twseUrl = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${exChParam}&json=1&delay=0`;

        // 隨機更換 UserAgent
        var userAgentList = [
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:160.0) Gecko/20100101 Firefox/160.0",      
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36 Edg/157.0.0.0"      
        ];
        var userAgentIndex = Math.floor(Math.random() * (userAgentList.length+1));
        var userAgent = userAgentList[userAgentIndex];      



    },



    parseResultData(jsonText) {

        var stockData = {};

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


            var data = {};
            data.stockId = id;          // 必要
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

            stockData[data.stockId] = data;

            //console.log(data);
        }

        return stockData;
    }

}

export default twstockHelper;