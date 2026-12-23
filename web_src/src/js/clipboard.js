const SecureClipboard = {
    clearAfterMs: 30000,
    timers: new Set(),
    sequence: 0,
    setClearAfter(ms) {
        const value = Number(ms);
        this.clearAfterMs = [15000, 30000, 60000].includes(value) ? value : 30000;
    },
    async copy(value) {
        const text = String(value == null ? '' : value);
        if (!text) return false;
        try {
            await navigator.clipboard.writeText(text);
            const sequence = ++this.sequence;
            const timer = setTimeout(async () => {
                this.timers.delete(timer);
                if (sequence !== this.sequence) return;
                try {
                    // Never erase a newer value copied by the user or another app.
                    const current = await navigator.clipboard.readText();
                    if (current === text) await navigator.clipboard.writeText('');
                } catch (_) {
                    // Android may deny clipboard reads in the background; fail closed without touching other content.
                }
            }, this.clearAfterMs);
            this.timers.add(timer);
            return true;
        } catch (_) {
            return false;
        }
    }
};

// Top-level const in a classic script: publish it, other files copy through window.SecureClipboard.
if (typeof window !== 'undefined') window.SecureClipboard = SecureClipboard;
