const stockqHelper = {


     /**
     * 從 HTML 字串中解析指定 itemId 的現價與前收盤價
     * @param {string} html - HTML 內容
     * @param {string} itemId - 要搜尋的項目名稱（例如：美元/台幣、黃金）
     * @returns {number[]} - 回傳 [currentPrice, previousClosePrice, stockName]
     */
    getItemValueByUrl(html, itemId) {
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
        const currentPrice = this.renderValue(currentPriceEncode);  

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
            deltaPrice = this.renderValue(deltaPriceEncode);
            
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
    },



    /**
     * 從 HTML 字串中解析指定 itemId 的現價與前收盤價
     * @param {string} html - HTML 內容
     * @param {string} itemId - 要搜尋的項目名稱（例如：美元/台幣、黃金）
     * @returns {number[]} - 回傳 [currentPrice, previousClose]
     */
    getItemValue(html, itemId) {
        const emptyReturn = [0, 0];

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
        // 
        // 有時候是混合模式, 要看是否有 data-sq 屬性來決定
        //<tr class='row1'>
        //<td align='left' nowrap><a href="/commodity/COMMGOLD.php">黃金</a></td>
        //<td nowrap><span class="sq-obfuscated" data-sq="NTg1OTU3NzAzfC4zfDYwOHw0fDczNXwzOQ=="></span></td>
        //<td class="changeup" nowrap>5.70</td>
        //<td class="changeup" nowrap>0.12%</td>
        //<td nowrap>08/28</td>
        //</tr>

        // 1. 尋找 ItemName 所在位置
        const h0 = html.indexOf(`>${itemId}<`);
        if (h0 === -1) {
            return emptyReturn;
        }

        const h0_1 = html.indexOf('</tr>', h0 + 1);
        if (h0_1 === -1) {
            return emptyReturn;
        }

        // 只取有關的資料區段來 Parse
        const rowHtml = html.substring(h0, h0 + h0_1 - h0 + 1);  
        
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
        const currentPrice = this.renderValue(currentPriceEncode);  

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
            deltaPrice = this.renderValue(deltaPriceEncode);
            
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

        return [currentPriceDl, previousCloseDl];
    },



    renderValue(payload) {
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

export default stockqHelper;