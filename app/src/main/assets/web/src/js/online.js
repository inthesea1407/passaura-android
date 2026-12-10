// PassAura online-feature gate.
// Local vault operations stay available offline. Features explicitly marked
// online must call requireInternet() before network work starts.
(function () {
    'use strict';
    const OnlineManager = {
        isOnline() {
            return navigator.onLine !== false;
        },
        // The app's Content-Security-Policy and native request filter only allow a few hosts, so the probe must use one of them.
        // api.pwnedpasswords.com/range/00000 is public, constant and carries no user data. ANY HTTP answer means the network works.
        async probe() {
            if (!this.isOnline()) return false;
            for (let attempt = 0; attempt < 2; attempt++) {
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 6000);
                try {
                    await fetch('https://api.pwnedpasswords.com/range/00000', {
                        method: 'GET', cache: 'no-store', signal: controller.signal, headers: { 'Add-Padding': 'true' }
                    });
                    clearTimeout(timer);
                    return true;
                } catch (_) {
                    clearTimeout(timer);
                }
            }
            return false;
        },
        async checkConnection() {
            if (!this.isOnline()) return false;
            return await this.probe();
        },
        requireInternet(featureKey) {
            if (this.isOnline()) return true;
            const message = typeof t === 'function'
                ? t('internetRequired', featureKey || t('onlineFeature'))
                : 'يجب الاتصال بالإنترنت لاستخدام هذه الميزة.';
            window.dispatchEvent(new CustomEvent('passaura:internet-required', { detail: { featureKey, message } }));
            return false;
        },
        statusText() {
            return this.isOnline()
                ? (typeof t === 'function' ? t('internetConnected') : 'متصل بالإنترنت')
                : (typeof t === 'function' ? t('internetOffline') : 'غير متصل بالإنترنت');
        }
    };
    window.PassAuraOnline = OnlineManager;
    const update = () => window.dispatchEvent(new CustomEvent('passaura:networkchange', { detail: { online: OnlineManager.isOnline() } }));
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    document.addEventListener('DOMContentLoaded', update);
})();
