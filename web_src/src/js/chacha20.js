/**
 * PassAura 3.13 — ChaCha20 Stream Cipher (RFC 8439)
 * Strict implementation without modifications or external dependencies.
 */
(function (root) {
    'use strict';

    function rotl32(v, n) {
        return ((v << n) | (v >>> (32 - n))) >>> 0;
    }

    // RFC 8439 §2.1: ChaCha Quarter Round
    function quarterRound(x, a, b, c, d) {
        x[a] = (x[a] + x[b]) >>> 0;
        x[d] = rotl32(x[d] ^ x[a], 16);
        x[c] = (x[c] + x[d]) >>> 0;
        x[b] = rotl32(x[b] ^ x[c], 12);
        x[a] = (x[a] + x[b]) >>> 0;
        x[d] = rotl32(x[d] ^ x[a], 8);
        x[c] = (x[c] + x[d]) >>> 0;
        x[b] = rotl32(x[b] ^ x[c], 7);
    }

    // RFC 8439 §2.3: ChaCha20 Block Function
    function chacha20Block(key32, counterU32, nonce12) {
        if (!(key32 instanceof Uint8Array)) key32 = Uint8Array.from(key32);
        if (!(nonce12 instanceof Uint8Array)) nonce12 = Uint8Array.from(nonce12);
        if (!(key32 instanceof Uint8Array) || key32.length !== 32) {
            throw new Error('ChaCha20: Key must be 32 bytes Uint8Array');
        }
        if (!(nonce12 instanceof Uint8Array) || nonce12.length !== 12) {
            throw new Error('ChaCha20: Nonce must be 12 bytes Uint8Array');
        }

        const state = new Uint32Array(16);
        // Constants: "expand 32-byte k"
        state[0] = 0x61707865;
        state[1] = 0x3320646e;
        state[2] = 0x79622d32;
        state[3] = 0x6b206574;

        // Key words (8 words, little-endian)
        const keyView = new DataView(key32.buffer, key32.byteOffset, 32);
        for (let i = 0; i < 8; i++) {
            state[4 + i] = keyView.getUint32(i * 4, true);
        }

        // Counter (1 word, uint32)
        state[12] = counterU32 >>> 0;

        // Nonce (3 words, little-endian)
        const nonceView = new DataView(nonce12.buffer, nonce12.byteOffset, 12);
        state[13] = nonceView.getUint32(0, true);
        state[14] = nonceView.getUint32(4, true);
        state[15] = nonceView.getUint32(8, true);

        // Copy state for 20 rounds (10 column & diagonal pairs)
        const workingState = new Uint32Array(state);
        for (let i = 0; i < 10; i++) {
            // Column round
            quarterRound(workingState, 0, 4, 8, 12);
            quarterRound(workingState, 1, 5, 9, 13);
            quarterRound(workingState, 2, 6, 10, 14);
            quarterRound(workingState, 3, 7, 11, 15);
            // Diagonal round
            quarterRound(workingState, 0, 5, 10, 15);
            quarterRound(workingState, 1, 6, 11, 12);
            quarterRound(workingState, 2, 7, 8, 13);
            quarterRound(workingState, 3, 4, 9, 14);
        }

        // Add original state and serialize to 64 bytes little-endian
        const out = new Uint8Array(64);
        const outView = new DataView(out.buffer, out.byteOffset, 64);
        for (let i = 0; i < 16; i++) {
            outView.setUint32(i * 4, (workingState[i] + state[i]) >>> 0, true);
        }

        return out;
    }

    // RFC 8439 §2.4: ChaCha20 Encryption/Decryption Function
    function chacha20Xor(key32, counterU32, nonce12, data) {
        if (!(data instanceof Uint8Array)) {
            throw new Error('ChaCha20: Data must be Uint8Array');
        }

        const out = new Uint8Array(data.length);
        let counter = counterU32 >>> 0;
        let offset = 0;

        while (offset < data.length) {
            const keyStream = chacha20Block(key32, counter, nonce12);
            const blockSize = Math.min(64, data.length - offset);
            for (let i = 0; i < blockSize; i++) {
                out[offset + i] = data[offset + i] ^ keyStream[i];
            }
            offset += blockSize;
            counter = (counter + 1) >>> 0;
        }

        return out;
    }

    // Stateful stream decryptor for continuous stream across values
    function createStream(key32, nonce12, initialCounter = 0) {
        let counter = initialCounter >>> 0;
        let keyStreamBlock = new Uint8Array(64);
        let blockOffset = 64; // forces block generation on first read

        return {
            xor(data) {
                if (!(data instanceof Uint8Array)) {
                    throw new Error('ChaCha20 stream: Data must be Uint8Array');
                }
                const out = new Uint8Array(data.length);
                for (let i = 0; i < data.length; i++) {
                    if (blockOffset >= 64) {
                        keyStreamBlock = chacha20Block(key32, counter++, nonce12);
                        blockOffset = 0;
                    }
                    out[i] = data[i] ^ keyStreamBlock[blockOffset++];
                }
                return out;
            }
        };
    }

    // RFC 8439 §2.3.2 and §2.4.2 self-test
    function selfTest() {
        const failed = [];

        try {
            // §2.3.2 ChaCha20 Block Function Test
            const key232 = new Uint8Array(32);
            for (let i = 0; i < 32; i++) key232[i] = i;
            const nonce232 = new Uint8Array([0, 0, 0, 9, 0, 0, 0, 0x4a, 0, 0, 0, 0]);
            const counter232 = 1;
            const expected232 = new Uint8Array([
                0x10, 0xf1, 0xe7, 0xe4, 0xd1, 0x3b, 0x59, 0x15, 0x50, 0x0f, 0xdd, 0x1f, 0xa3, 0x20, 0x71, 0xc4,
                0xc7, 0xd1, 0xf4, 0xc7, 0x33, 0xc0, 0x68, 0x03, 0x04, 0x22, 0xaa, 0x9a, 0xc3, 0xd4, 0x6c, 0x4e,
                0xd2, 0x82, 0x64, 0x46, 0x07, 0x9f, 0xaa, 0x09, 0x14, 0xc2, 0xd7, 0x05, 0xd9, 0x8b, 0x02, 0xa2,
                0xb5, 0x12, 0x9c, 0xd1, 0xde, 0x16, 0x4e, 0xb9, 0xcb, 0xd0, 0x83, 0xe8, 0xa2, 0x50, 0x3c, 0x4e
            ]);
            const block232 = chacha20Block(key232, counter232, nonce232);
            let match232 = block232.length === expected232.length;
            for (let i = 0; i < expected232.length && match232; i++) {
                if (block232[i] !== expected232[i]) match232 = false;
            }
            if (!match232) {
                failed.push('RFC 8439 §2.3.2 block function mismatch');
            }

            // §2.4.2 ChaCha20 Encryption Test
            const key242 = new Uint8Array(32);
            for (let i = 0; i < 32; i++) key242[i] = i;
            const nonce242 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0x4a, 0, 0, 0, 0]);
            const counter242 = 1;
            const plaintext242 = new TextEncoder().encode(
                "Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it."
            );
            const expected242 = new Uint8Array([
                0x6e, 0x2e, 0x35, 0x9a, 0x25, 0x68, 0xf9, 0x80, 0x41, 0xba, 0x07, 0x28, 0xdd, 0x0d, 0x69, 0x81,
                0xe9, 0x7e, 0x7a, 0xec, 0x1d, 0x43, 0x60, 0xc2, 0x0a, 0x27, 0xaf, 0xcc, 0xfd, 0x9f, 0xae, 0x0b,
                0xf9, 0x1b, 0x65, 0xc5, 0x52, 0x47, 0x33, 0xab, 0x8f, 0x59, 0x3d, 0xab, 0xcd, 0x62, 0xb3, 0x57,
                0x16, 0x39, 0xd6, 0x24, 0xe6, 0x51, 0x52, 0xab, 0x8f, 0x53, 0x0c, 0x35, 0x9f, 0x08, 0x61, 0xd8,
                0x07, 0xca, 0x0d, 0xbf, 0x50, 0x0d, 0x6a, 0x61, 0x56, 0xa3, 0x8e, 0x08, 0x8a, 0x22, 0xb6, 0x5e,
                0x52, 0xbc, 0x51, 0x4d, 0x16, 0xcc, 0xf8, 0x06, 0x81, 0x8c, 0xe9, 0x1a, 0xb7, 0x79, 0x37, 0x36,
                0x5a, 0xf9, 0x0b, 0xbf, 0x74, 0xa3, 0x5b, 0xe6, 0xb4, 0x0b, 0x8e, 0xed, 0xf2, 0x78, 0x5e, 0x42,
                0x87, 0x4d
            ]);

            const ciphertext242 = chacha20Xor(key242, counter242, nonce242, plaintext242);
            let match242 = ciphertext242.length === expected242.length;
            for (let i = 0; i < expected242.length && match242; i++) {
                if (ciphertext242[i] !== expected242[i]) match242 = false;
            }
            if (!match242) {
                failed.push('RFC 8439 §2.4.2 encryption mismatch');
            }
        } catch (e) {
            failed.push(e.message || String(e));
        }

        return {
            passed: failed.length === 0,
            failed: failed
        };
    }

    const ChaCha20 = {
        block: chacha20Block,
        xor: chacha20Xor,
        createStream: createStream,
        selfTest: selfTest
    };

    root.ChaCha20 = ChaCha20;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));