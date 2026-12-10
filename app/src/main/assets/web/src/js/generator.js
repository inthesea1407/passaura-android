const PasswordGenerator = {
    pools: {
        upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
        lower: 'abcdefghijklmnopqrstuvwxyz',
        numbers: '0123456789',
        symbols: '!@#$%^&*()_+~`|}{[]:;?><,./-='
    },
    getSecureInt(max) {
        const array = new Uint32Array(1);
        const maxUint32 = 0xFFFFFFFF;
        const limit = maxUint32 - (maxUint32 % max);
        do { crypto.getRandomValues(array); } while (array[0] >= limit);
        return array[0] % max;
    },
    generate(options) {
        let guaranteed = '';
        let allChars = '';
        if (options.upper) { guaranteed += this.pools.upper[this.getSecureInt(this.pools.upper.length)]; allChars += this.pools.upper; }
        if (options.lower) { guaranteed += this.pools.lower[this.getSecureInt(this.pools.lower.length)]; allChars += this.pools.lower; }
        if (options.numbers) { guaranteed += this.pools.numbers[this.getSecureInt(this.pools.numbers.length)]; allChars += this.pools.numbers; }
        if (options.symbols) { guaranteed += this.pools.symbols[this.getSecureInt(this.pools.symbols.length)]; allChars += this.pools.symbols; }
        if (allChars === '') allChars = this.pools.lower + this.pools.numbers;
        let result = guaranteed;
        const remainingLength = options.length - guaranteed.length;
        for (let i = 0; i < remainingLength; i++) result += allChars[this.getSecureInt(allChars.length)];
        const arr = result.split('');
        for (let i = arr.length - 1; i > 0; i--) {
            const j = this.getSecureInt(i + 1);
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr.join('');
    },
    isWeak(password) {
        if (password.length < 8) return true;
        if (/^(.)\1+$/.test(password)) return true;
        const common = ['123456', '12345678', 'password', 'qwerty', 'admin', '123456789', '111111'];
        return common.includes(password.toLowerCase());
    }
};