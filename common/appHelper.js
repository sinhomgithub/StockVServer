const appHelper = {

    consoleLog(msg, data) {

        var str = "["+ this.formatCurrentTime() + "] " + msg;

        if(typeof(data) != "undefined")
            console.log(str, data);
        else
            console.log(str);
    },

    consoleError(msg, data) {

        var str = "["+ this.formatCurrentTime() + "] " + msg;

        if(typeof(data) != "undefined")
            console.error(str, data);
        else
            console.error(str);
    },

    // 取得目前時間的字串, Ex: 20261202233005
    formatCurrentTime() {
        const now = new Date();

        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0'); // 月份從 0 開始，所以要 +1
        const day = String(now.getDate()).padStart(2, '0');
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const seconds = String(now.getSeconds()).padStart(2, '0');

        return `${year}/${month}/${day} ${hours}:${minutes}:${seconds}`;
    },

    // 取得時間戳記字串, Ex: 20261202233155123
    getTimestamp() {
        const now = new Date();
        
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const seconds = String(now.getSeconds()).padStart(2, '0');
        const milliseconds = String(now.getMilliseconds()).padStart(3, '0'); // 取得毫秒並補滿 3 碼

        return `${year}${month}${day}${hours}${minutes}${seconds}${milliseconds}`;
    },

    sleep(ms) { 
        return new Promise(resolve => setTimeout(resolve, ms)); 
    },

    htmlDecode(str) {
        const map = {
            '&amp;': '&',
            '&lt;': '<',
            '&gt;': '>',
            '&quot;': '"',
            '&#39;': "'",
            '&apos;': "'",
        };

        return str
            .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
            .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
            .replace(/&(?:amp|lt|gt|quot|#39|apos);/g, (entity) => map[entity]);
    },

    parseFormattedNumber(str) {
        if (typeof str === 'number') return str;
        if (!str) return NaN;

        // 移除除了數字(0-9)、小數點(.)、負號(-)以外的所有字元
        const cleaned = String(str).replace(/[^0-9.-]+/g, '');
        return parseFloat(cleaned);
    }

}

export default appHelper;