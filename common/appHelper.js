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


    formatCurrentTime() {
        const now = new Date();

        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0'); // 月份從 0 開始，所以要 +1
        const day = String(now.getDate()).padStart(2, '0');
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const seconds = String(now.getSeconds()).padStart(2, '0');

        return `${year}/${month}/${day} ${hours}:${minutes}:${seconds}`;
    }
}

export default appHelper;