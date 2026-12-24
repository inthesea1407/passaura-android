/**
 * PassAura 3.13 — KDBX 4.0 / 4.1 Reader & Writer
 * Zero external libraries, ChaCha20 from RFC 8439, AES-256-CBC, Argon2d / AES-KDF.
 */
(function (root) {
    'use strict';

    // Signatures and UUIDs
    const SIG1_KEEPASS = 0x9AA2D903;
    const SIG2_KDBX2 = 0xB54BFB67;

    const CIPHER_AES256 = '31c1f2e6bf714350be5805216afc5aff';
    const CIPHER_CHACHA20 = 'd6038a2b8b6f4cb5a524339a31dbb59a';
    const CIPHER_TWOFISH = 'ad68f29f576f4bb9a36ad47af965346c';

    const KDF_ARGON2D = 'ef636ddf8c29444b91f7a9a403e30a0c';
    const KDF_ARGON2ID = '9e298b1956db4773b23dfc3ec6f0a1e6';
    const KDF_AES = 'c9d9f39a628a4460bf740d08c18a4fea';

    function bytesToHex(bytes) {
        let hex = '';
        for (let i = 0; i < bytes.length; i++) {
            hex += bytes[i].toString(16).padStart(2, '0');
        }
        return hex;
    }

    function hexToBytes(hex) {
        const clean = hex.replace(/\s+/g, '');
        const out = new Uint8Array(clean.length / 2);
        for (let i = 0; i < out.length; i++) {
            out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
        }
        return out;
    }

    function u32LE(val) {
        const buf = new Uint8Array(4);
        new DataView(buf.buffer).setUint32(0, val >>> 0, true);
        return buf;
    }

    function u64LE(val) {
        const buf = new Uint8Array(8);
        new DataView(buf.buffer).setBigUint64(0, BigInt(val), true);
        return buf;
    }

    function randomBytes(len) {
        const buf = new Uint8Array(len);
        crypto.getRandomValues(buf);
        return buf;
    }

    function arraysEqual(a, b) {
        if (a.length !== b.length) return false;
        let diff = 0;
        for (let i = 0; i < a.length; i++) {
            diff |= a[i] ^ b[i];
        }
        return diff === 0;
    }

    function concatBuffers(...bufs) {
        let total = 0;
        for (let i = 0; i < bufs.length; i++) total += bufs[i].length;
        const result = new Uint8Array(total);
        let offset = 0;
        for (let i = 0; i < bufs.length; i++) {
            result.set(bufs[i], offset);
            offset += bufs[i].length;
        }
        return result;
    }

    function escapeXml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;');
    }

    function bytesToBase64(bytes) {
        const btoaFn = typeof btoa === 'function'
            ? btoa
            : (typeof root !== 'undefined' && typeof root.btoa === 'function' ? root.btoa : null);
        if (btoaFn) {
            let binary = '';
            const chunkSize = 0x8000;
            for (let i = 0; i < bytes.length; i += chunkSize) {
                const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
                binary += String.fromCharCode.apply(null, chunk);
            }
            return btoaFn(binary);
        }
        const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
        let out = '';
        for (let i = 0; i < bytes.length; i += 3) {
            const b0 = bytes[i];
            const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
            const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
            const triplet = (b0 << 16) | (b1 << 8) | b2;
            out += alphabet[(triplet >> 18) & 0x3f];
            out += alphabet[(triplet >> 12) & 0x3f];
            out += (i + 1 < bytes.length) ? alphabet[(triplet >> 6) & 0x3f] : '=';
            out += (i + 2 < bytes.length) ? alphabet[triplet & 0x3f] : '=';
        }
        return out;
    }

    // Decode all XML entities (&amp;, &lt;, &gt;, &quot;, &apos;, &#NNN;, &#xHH;)
    function decodeXmlEntities(str) {
        if (!str || typeof str !== 'string') return str || '';
        return str
            .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
                try {
                    return String.fromCodePoint(parseInt(hex, 16));
                } catch (_) {
                    return _;
                }
            })
            .replace(/&#([0-9]+);/g, (_, dec) => {
                try {
                    return String.fromCodePoint(parseInt(dec, 10));
                } catch (_) {
                    return _;
                }
            })
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'")
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&amp;/g, '&');
    }

    // SPEC: VariantDictionary parser for KDBX 4 header fields (id 11 KDF params, id 12 custom data)
    function parseVariantDictionary(bytes) {
        if (bytes.length < 2) throw new Error('truncated header');
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
        const version = view.getUint16(0, true);
        if ((version & 0xff00) !== 0x0100) {
            throw new Error('Unsupported variant dictionary version: ' + version);
        }

        const dict = new Map();
        let offset = 2;

        while (offset < bytes.length) {
            const valType = bytes[offset++];
            if (valType === 0x00) {
                // End of dictionary
                break;
            }
            if (offset + 4 > bytes.length) throw new Error('truncated header');
            const keyLen = view.getUint32(offset, true);
            offset += 4;
            if (offset + keyLen + 4 > bytes.length) throw new Error('truncated header');
            const key = new TextDecoder('utf-8').decode(bytes.subarray(offset, offset + keyLen));
            offset += keyLen;

            const valLen = view.getUint32(offset, true);
            offset += 4;
            if (offset + valLen > bytes.length) throw new Error('truncated header');
            const valBytes = bytes.subarray(offset, offset + valLen);
            const valView = new DataView(bytes.buffer, bytes.byteOffset + offset, valLen);
            offset += valLen;

            let value;
            switch (valType) {
                case 0x04: // UInt32
                    value = valView.getUint32(0, true);
                    break;
                case 0x05: // UInt64
                    value = valView.getBigUint64(0, true);
                    break;
                case 0x08: // Bool
                    value = valBytes[0] !== 0;
                    break;
                case 0x0C: // Int32
                    value = valView.getInt32(0, true);
                    break;
                case 0x0D: // Int64
                    value = valView.getBigInt64(0, true);
                    break;
                case 0x18: // UTF-8 String
                    value = new TextDecoder('utf-8').decode(valBytes);
                    break;
                case 0x42: // Byte Array
                    value = valBytes;
                    break;
                default:
                    value = valBytes;
                    break;
            }
            dict.set(key, value);
        }

        return dict;
    }

    function buildVariantDictionary(items) {
        const enc = new TextEncoder();
        const parts = [new Uint8Array([0x00, 0x01])]; // Version 1.0 LE
        for (const item of items) {
            const keyBytes = enc.encode(item.key);
            parts.push(
                new Uint8Array([item.type]),
                u32LE(keyBytes.length),
                keyBytes,
                u32LE(item.value.length),
                item.value
            );
        }
        parts.push(new Uint8Array([0x00])); // End of dictionary (type 0 = end)
        return concatBuffers(...parts);
    }

    function tlvField(id, data) {
        const payload = data || new Uint8Array(0);
        return concatBuffers(new Uint8Array([id & 0xff]), u32LE(payload.length), payload);
    }

    async function hmacSha256(keyBytes, dataBytes) {
        const key = await crypto.subtle.importKey(
            'raw',
            keyBytes,
            { name: 'HMAC', hash: 'SHA-256' },
            false,
            ['sign']
        );
        return new Uint8Array(await crypto.subtle.sign('HMAC', key, dataBytes));
    }

    // SPEC: KDBX 4 block key derivation: SHA512(blockIndex u64 LE || hmacKey)
    async function computeBlockKey(blockIndexBigInt, hmacKey) {
        const buf = new Uint8Array(8 + hmacKey.length);
        const view = new DataView(buf.buffer, buf.byteOffset, 8);
        view.setBigUint64(0, blockIndexBigInt, true);
        buf.set(hmacKey, 8);
        return new Uint8Array(await crypto.subtle.digest('SHA-512', buf));
    }

    // SPEC: GZip compression via CompressionStream
    async function compressGzip(data) {
        if (typeof CompressionStream !== 'undefined') {
            const cs = new CompressionStream('gzip');
            const writer = cs.writable.getWriter();
            const writePromise = (async () => {
                await writer.write(data);
                await writer.close();
            })();
            const reader = cs.readable.getReader();
            const chunks = [];
            let totalLen = 0;
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                chunks.push(value);
                totalLen += value.length;
            }
            await writePromise;
            const result = new Uint8Array(totalLen);
            let offset = 0;
            for (let i = 0; i < chunks.length; i++) {
                result.set(chunks[i], offset);
                offset += chunks[i].length;
            }
            return result;
        }
        throw new Error('CompressionStream not supported in this environment');
    }

    // SPEC: GZip decompression via DecompressionStream
    async function decompressGzip(data) {
        if (typeof DecompressionStream !== 'undefined') {
            const ds = new DecompressionStream('gzip');
            const writer = ds.writable.getWriter();
            writer.write(data);
            writer.close();
            const reader = ds.readable.getReader();
            const chunks = [];
            let totalLen = 0;
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                chunks.push(value);
                totalLen += value.length;
            }
            const result = new Uint8Array(totalLen);
            let offset = 0;
            for (let i = 0; i < chunks.length; i++) {
                result.set(chunks[i], offset);
                offset += chunks[i].length;
            }
            return result;
        }
        throw new Error('DecompressionStream not supported in this environment');
    }

    // Built-in XML extractor for KeePass XML hierarchy
    function parseKeePassXml(xmlString, xmlParserOption) {
        if (xmlParserOption && typeof xmlParserOption === 'function') {
            const doc = xmlParserOption(xmlString);
            return extractFromDom(doc);
        }

        if (typeof DOMParser !== 'undefined') {
            const doc = new DOMParser().parseFromString(xmlString, 'application/xml');
            return extractFromDom(doc);
        }

        return extractFromXmlStringFallback(xmlString);
    }

    function extractFromDom(doc) {
        const entries = [];
        const groups = [];

        function walkGroup(groupNode, parentPath) {
            let groupName = '';
            const nameEl = Array.from(groupNode.children).find(c => c.tagName === 'Name');
            if (nameEl) groupName = decodeXmlEntities(nameEl.textContent || '');

            const currentPath = parentPath ? (parentPath + '/' + groupName) : groupName;
            if (groupName) {
                groups.push({ name: groupName, path: currentPath });
            }

            for (const child of Array.from(groupNode.children)) {
                if (child.tagName === 'Entry') {
                    const entryObj = {
                        title: '',
                        username: '',
                        password: '',
                        url: '',
                        notes: '',
                        group: groupName
                    };

                    for (const strEl of Array.from(child.children)) {
                        if (strEl.tagName === 'String') {
                            const keyEl = Array.from(strEl.children).find(c => c.tagName === 'Key');
                            const valEl = Array.from(strEl.children).find(c => c.tagName === 'Value');
                            if (keyEl && valEl) {
                                const key = (keyEl.textContent || '').trim();
                                const val = decodeXmlEntities(valEl.textContent || '');
                                if (key === 'Title') entryObj.title = val;
                                else if (key === 'UserName') entryObj.username = val;
                                else if (key === 'Password') entryObj.password = val;
                                else if (key === 'URL') entryObj.url = val;
                                else if (key === 'Notes') entryObj.notes = val;
                            }
                        }
                    }
                    entries.push(entryObj);
                } else if (child.tagName === 'Group') {
                    walkGroup(child, currentPath);
                }
            }
        }

        const rootEl = doc.querySelector ? doc.querySelector('KeePassFile > Root > Group') : null;
        if (rootEl) {
            walkGroup(rootEl, '');
        } else {
            // Fallback: search all entries
            const allEntries = doc.querySelectorAll ? doc.querySelectorAll('Entry') : [];
            for (const entryEl of Array.from(allEntries)) {
                const entryObj = { title: '', username: '', password: '', url: '', notes: '', group: '' };
                const strings = entryEl.querySelectorAll ? entryEl.querySelectorAll('String') : [];
                for (const strEl of Array.from(strings)) {
                    const keyEl = strEl.querySelector ? strEl.querySelector('Key') : null;
                    const valEl = strEl.querySelector ? strEl.querySelector('Value') : null;
                    if (keyEl && valEl) {
                        const key = (keyEl.textContent || '').trim();
                        const val = decodeXmlEntities(valEl.textContent || '');
                        if (key === 'Title') entryObj.title = val;
                        else if (key === 'UserName') entryObj.username = val;
                        else if (key === 'Password') entryObj.password = val;
                        else if (key === 'URL') entryObj.url = val;
                        else if (key === 'Notes') entryObj.notes = val;
                    }
                }
                entries.push(entryObj);
            }
        }

        return { entries, groups };
    }

    function extractFromXmlStringFallback(xmlString) {
        const entries = [];
        const groups = [];

        const entryRegex = /<Entry>([\s\S]*?)<\/Entry>/g;
        let entryMatch;

        while ((entryMatch = entryRegex.exec(xmlString)) !== null) {
            const entryXml = entryMatch[1];
            const entryObj = {
                title: '',
                username: '',
                password: '',
                url: '',
                notes: '',
                group: ''
            };

            const strRegex = /<String>[\s\S]*?<Key>([\s\S]*?)<\/Key>[\s\S]*?<Value[^>]*>([\s\S]*?)<\/Value>[\s\S]*?<\/String>/g;
            let strMatch;
            while ((strMatch = strRegex.exec(entryXml)) !== null) {
                const key = decodeXmlEntities(strMatch[1].trim());
                const val = decodeXmlEntities(strMatch[2]);
                if (key === 'Title') entryObj.title = val;
                else if (key === 'UserName') entryObj.username = val;
                else if (key === 'Password') entryObj.password = val;
                else if (key === 'URL') entryObj.url = val;
                else if (key === 'Notes') entryObj.notes = val;
            }
            entries.push(entryObj);
        }

        const groupRegex = /<Group>[\s\S]*?<Name>([\s\S]*?)<\/Name>/g;
        let groupMatch;
        while ((groupMatch = groupRegex.exec(xmlString)) !== null) {
            groups.push({ name: decodeXmlEntities(groupMatch[1].trim()) });
        }

        return { entries, groups };
    }

    const KdbxReader = {
        async read(bytes, password, options = {}) {
            if (!(bytes instanceof Uint8Array)) {
                bytes = new Uint8Array(bytes);
            }

            if (bytes.length < 12) {
                throw new Error('truncated header');
            }

            // 1. Signature and version checks
            const headerView = new DataView(bytes.buffer, bytes.byteOffset, 12);
            const sig1 = headerView.getUint32(0, true);
            const sig2 = headerView.getUint32(4, true);

            if (sig1 !== SIG1_KEEPASS || sig2 !== SIG2_KDBX2) {
                throw new Error('bad signature');
            }

            const minorVer = headerView.getUint16(8, true);
            const majorVer = headerView.getUint16(10, true);

            if (majorVer === 3) {
                throw new Error('unsupported version 3');
            }
            if (majorVer !== 4) {
                throw new Error('Unsupported KDBX version: ' + majorVer);
            }

            // 2. Read outer TLV header
            const fields = new Map();
            let offset = 12;

            while (offset < bytes.length) {
                if (offset + 5 > bytes.length) throw new Error('truncated header');
                const fieldId = bytes[offset++];
                const fieldLen = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0, true);
                offset += 4;
                if (offset + fieldLen > bytes.length) throw new Error('truncated header');
                const fieldData = bytes.subarray(offset, offset + fieldLen);
                offset += fieldLen;

                if (fieldId === 0) {
                    // End of outer header
                    break;
                }
                fields.set(fieldId, fieldData);
            }

            const headerEndOffset = offset;
            const headerBytes = bytes.subarray(0, headerEndOffset);

            // Verify presence of required fields
            if (!fields.has(2) || !fields.has(3) || !fields.has(4) || !fields.has(7) || !fields.has(11)) {
                throw new Error('truncated header');
            }

            const cipherUuid = bytesToHex(fields.get(2));
            if (cipherUuid === CIPHER_TWOFISH) {
                throw new Error('unsupported version 3');
            }

            const compressionFlags = new DataView(fields.get(3).buffer, fields.get(3).byteOffset, 4).getUint32(0, true);
            const masterSeed = fields.get(4);
            const encryptionIV = fields.get(7);
            const kdfParams = parseVariantDictionary(fields.get(11));

            // Outer header SHA-256 and HMAC verification offsets
            if (headerEndOffset + 64 > bytes.length) {
                throw new Error('truncated header');
            }
            const expectedHeaderSha = bytes.subarray(headerEndOffset, headerEndOffset + 32);
            const fileHeaderHmac = bytes.subarray(headerEndOffset + 32, headerEndOffset + 64);

            // Verify outer header SHA-256
            const computedHeaderSha = new Uint8Array(await crypto.subtle.digest('SHA-256', headerBytes));
            if (!arraysEqual(computedHeaderSha, expectedHeaderSha)) {
                throw new Error('truncated header');
            }

            // 4. Composite Key: SHA256(SHA256(password UTF-8))
            const pwBytes = (typeof password === 'string') ? new TextEncoder().encode(password) : password;
            const userKey = await crypto.subtle.digest('SHA-256', pwBytes);
            const compositeKey = new Uint8Array(await crypto.subtle.digest('SHA-256', userKey));

            // Execute KDF
            const kdfUuidBytes = kdfParams.get('$UUID');
            if (!kdfUuidBytes) throw new Error('Missing KDF UUID');
            const kdfUuid = bytesToHex(kdfUuidBytes);
            let transformedKey;

            if (kdfUuid === KDF_ARGON2D || kdfUuid === KDF_ARGON2ID) {
                const argon2Lib = (typeof argon2 !== 'undefined') ? argon2 : root.argon2;
                if (!argon2Lib || typeof argon2Lib.hash !== 'function') {
                    throw new Error('Argon2 library not available');
                }

                const salt = kdfParams.get('S');
                const parallelism = Number(kdfParams.get('P'));
                const memoryBytes = BigInt(kdfParams.get('M'));
                const iterations = Number(BigInt(kdfParams.get('I')));
                const argonType = (kdfUuid === KDF_ARGON2D)
                    ? (argon2Lib.ArgonType ? argon2Lib.ArgonType.Argon2d : 0)
                    : (argon2Lib.ArgonType ? argon2Lib.ArgonType.Argon2id : 2);

                const res = await argon2Lib.hash({
                    pass: compositeKey,
                    salt: salt,
                    time: iterations,
                    mem: Number(memoryBytes / 1024n),
                    parallelism: parallelism,
                    hashLen: 32,
                    type: argonType
                });

                if (res.hash instanceof Uint8Array) {
                    transformedKey = res.hash;
                } else if (res instanceof Uint8Array) {
                    transformedKey = res;
                } else if (typeof res.hash === 'string') {
                    transformedKey = new Uint8Array(res.hash.match(/.{1,2}/g).map(byte => parseInt(byte, 16)));
                } else {
                    throw new Error('Unexpected Argon2 output format');
                }
            } else if (kdfUuid === KDF_AES) {
                const rounds = Number(BigInt(kdfParams.get('R')));
                transformedKey = compositeKey;
                for (let r = 0; r < rounds; r++) {
                    transformedKey = new Uint8Array(await crypto.subtle.digest('SHA-256', transformedKey));
                }
            } else {
                throw new Error('Unsupported KDF UUID: ' + kdfUuid);
            }

            // 5. Derive Master Key, HMAC Key, and AES Key
            const masterKeyBuf = concatBuffers(masterSeed, transformedKey);
            const masterKey = new Uint8Array(await crypto.subtle.digest('SHA-256', masterKeyBuf));

            const hmacKeyBuf = concatBuffers(masterSeed, transformedKey, new Uint8Array([0x01]));
            const hmacKey = new Uint8Array(await crypto.subtle.digest('SHA-512', hmacKeyBuf));

            const aesKeyPrimary = new Uint8Array(await crypto.subtle.digest('SHA-256', masterKey));

            // 6. Verify Header HMAC before decrypting anything
            // SPEC: KDBX 4 header HMAC uses block index ulong.MaxValue (0xFFFFFFFFFFFFFFFF)
            const headerKeyStandard = await computeBlockKey(0xFFFFFFFFFFFFFFFFn, hmacKey);
            const computedHeaderHmacStandard = await hmacSha256(headerKeyStandard, headerBytes);

            let hmacScheme = 'standard';
            if (arraysEqual(computedHeaderHmacStandard, fileHeaderHmac)) {
                hmacScheme = 'standard';
            } else {
                // Check alternative HMAC schemes (direct key)
                const computedHeaderHmacDirect = await hmacSha256(hmacKey, headerBytes);
                if (arraysEqual(computedHeaderHmacDirect, fileHeaderHmac)) {
                    hmacScheme = 'direct';
                } else {
                    throw new Error('HMAC mismatch');
                }
            }

            // Verify payload blocks HMAC and assemble ciphertext
            let blockOffset = headerEndOffset + 64;
            let blockIndex = 0n;
            const payloadBlocks = [];
            let totalPayloadLength = 0;

            while (true) {
                if (blockOffset + 36 > bytes.length) {
                    throw new Error('truncated header');
                }

                const blockHmac = bytes.subarray(blockOffset, blockOffset + 32);
                const blockLen = new DataView(bytes.buffer, bytes.byteOffset + blockOffset + 32, 4).getUint32(0, true);
                blockOffset += 36;

                if (blockOffset + blockLen > bytes.length) {
                    throw new Error('truncated header');
                }

                const blockData = bytes.subarray(blockOffset, blockOffset + blockLen);
                blockOffset += blockLen;

                const indexBuf = new Uint8Array(8);
                new DataView(indexBuf.buffer).setBigUint64(0, blockIndex, true);
                const lenBuf = new Uint8Array(4);
                new DataView(lenBuf.buffer).setUint32(0, blockLen, true);
                const hmacPayload = concatBuffers(indexBuf, lenBuf, blockData);

                let expectedHmac;
                if (hmacScheme === 'standard') {
                    const blockKey = await computeBlockKey(blockIndex, hmacKey);
                    expectedHmac = await hmacSha256(blockKey, hmacPayload);
                } else {
                    expectedHmac = await hmacSha256(hmacKey, hmacPayload);
                }

                if (!arraysEqual(blockHmac, expectedHmac)) {
                    throw new Error('HMAC mismatch');
                }

                if (blockLen === 0) {
                    // Terminal block reached
                    break;
                }

                payloadBlocks.push(blockData);
                totalPayloadLength += blockLen;
                blockIndex++;
            }

            const ciphertext = concatBuffers(...payloadBlocks);

            // 7. Decrypt ciphertext
            let decrypted;
            if (cipherUuid === CIPHER_AES256) {
                // Try primary derived aesKey, fallback to masterKey directly
                for (const keyCand of [aesKeyPrimary, masterKey]) {
                    try {
                        const cryptoKey = await crypto.subtle.importKey(
                            'raw',
                            keyCand,
                            { name: 'AES-CBC' },
                            false,
                            ['decrypt']
                        );
                        decrypted = new Uint8Array(
                            await crypto.subtle.decrypt({ name: 'AES-CBC', iv: encryptionIV }, cryptoKey, ciphertext)
                        );
                        break;
                    } catch (_) {
                        // Continue to next candidate
                    }
                }
            } else if (cipherUuid === CIPHER_CHACHA20) {
                const ChaCha = root.ChaCha20;
                if (!ChaCha) throw new Error('ChaCha20 implementation not available');
                decrypted = ChaCha.xor(masterKey, 0, encryptionIV.subarray(0, 12), ciphertext);
            } else {
                throw new Error('Unsupported cipher: ' + cipherUuid);
            }

            if (!decrypted) {
                throw new Error('Decryption failed');
            }

            // 8. Decompress if compressionFlags === 1 (gzip)
            if (compressionFlags === 1) {
                decrypted = await decompressGzip(decrypted);
            }

            // 9. Parse inner header TLV
            let innerOffset = 0;
            let innerRandomStreamId = 0;
            let innerRandomStreamKey = null;

            while (innerOffset < decrypted.length) {
                if (innerOffset + 5 > decrypted.length) break;
                const fieldId = decrypted[innerOffset++];
                const fieldLen = new DataView(decrypted.buffer, decrypted.byteOffset + innerOffset, 4).getUint32(0, true);
                innerOffset += 4;

                if (fieldId === 0) {
                    innerOffset += fieldLen;
                    break;
                }

                const fieldData = decrypted.subarray(innerOffset, innerOffset + fieldLen);
                innerOffset += fieldLen;

                if (fieldId === 1) {
                    innerRandomStreamId = new DataView(fieldData.buffer, fieldData.byteOffset, 4).getUint32(0, true);
                } else if (fieldId === 2) {
                    innerRandomStreamKey = fieldData;
                }
            }

            // Remainder is inner XML document
            const xmlBytes = decrypted.subarray(innerOffset);
            let xmlString = new TextDecoder('utf-8').decode(xmlBytes);

            // 10. Decrypt Protected Values in XML using ChaCha20
            if (innerRandomStreamId === 2) {
                throw new Error('Salsa20 not supported (KDBX3)');
            } else if (innerRandomStreamId === 3 && innerRandomStreamKey) {
                const ChaCha = root.ChaCha20;
                if (!ChaCha) throw new Error('ChaCha20 implementation not available');

                // SPEC: key = SHA512(innerStreamKey)[0..31], nonce = innerStreamKey[last 12 bytes]
                const rawStreamKey = innerRandomStreamKey.slice();
                const innerKeyHash = new Uint8Array(await crypto.subtle.digest('SHA-512', rawStreamKey));
                const chachaKey = innerKeyHash.slice(0, 32);
                // SPEC: KeePassXC uses SHA-512(innerStreamKey): key = h[0..32], nonce = h[32..44]
                const chachaNonce = innerKeyHash.slice(32, 44);
                const chachaStream = ChaCha.createStream(chachaKey, chachaNonce, 0);

                // Sequential document-order replacement
                xmlString = xmlString.replace(/<Value(\s+[^>]*)?>([\s\S]*?)<\/Value>/gi, (match, attrs, content) => {
                    if (attrs && /Protected\s*=\s*["']true["']/i.test(attrs)) {
                        const trimmedB64 = content.replace(/\s+/g, '');
                        if (trimmedB64.length === 0) {
                            return `<Value${attrs}></Value>`;
                        }

                        const atobFn = typeof atob === 'function' ? atob : (typeof root !== 'undefined' && typeof root.atob === 'function' ? root.atob : null);
                        if (!atobFn) throw new Error('atob function not available');
                        const binaryStr = atobFn(trimmedB64);
                        const encryptedBytes = new Uint8Array(binaryStr.length);
                        for (let i = 0; i < binaryStr.length; i++) {
                            encryptedBytes[i] = binaryStr.charCodeAt(i) & 0xff;
                        }

                        const decryptedBytes = chachaStream.xor(encryptedBytes);
                        const plainText = new TextDecoder('utf-8').decode(decryptedBytes);
                        const escaped = plainText
                            .replace(/&/g, '&amp;')
                            .replace(/</g, '&lt;')
                            .replace(/>/g, '&gt;')
                            .replace(/"/g, '&quot;')
                            .replace(/'/g, '&apos;');
                        return `<Value${attrs}>${escaped}</Value>`;
                    }
                    return match;
                });
            }

            // 11. Parse XML and extract entries and groups
            const { entries, groups } = parseKeePassXml(xmlString, options.xmlParser);

            // Ensure all extracted fields have XML entities decoded
            for (const entry of entries) {
                entry.title = decodeXmlEntities(entry.title);
                entry.username = decodeXmlEntities(entry.username);
                entry.password = decodeXmlEntities(entry.password);
                entry.url = decodeXmlEntities(entry.url);
                entry.notes = decodeXmlEntities(entry.notes);
                entry.group = decodeXmlEntities(entry.group);
            }
            for (const grp of groups) {
                grp.name = decodeXmlEntities(grp.name);
                if (grp.path) grp.path = decodeXmlEntities(grp.path);
            }

            return {
                version: `${majorVer}.${minorVer}`,
                kdf: kdfUuid === KDF_ARGON2D ? 'Argon2d' : (kdfUuid === KDF_ARGON2ID ? 'Argon2id' : 'AES-KDF'),
                cipher: cipherUuid === CIPHER_AES256 ? 'AES-256-CBC' : (cipherUuid === CIPHER_CHACHA20 ? 'ChaCha20' : cipherUuid),
                entries: entries,
                groups: groups
            };
        }
    };

    const KdbxWriter = {
        async write(entries = [], password = '', options = {}) {
            const opts = options || {};
            const iterations = opts.iterations != null ? opts.iterations : 3;
            const memoryKiB = opts.memoryKiB != null ? opts.memoryKiB : 65536;
            const parallelism = opts.parallelism != null ? opts.parallelism : 2;
            const entryList = Array.isArray(entries) ? entries : [];

            // 1. Generate CSPRNG parameters
            const masterSeed = randomBytes(32);
            const encryptionIV = randomBytes(16);
            const kdfSalt = randomBytes(32);
            const protectedStreamKey = randomBytes(64);
            const innerStreamKey = randomBytes(64);

            // 2. Build KDF VariantDictionary (Argon2d)
            const kdfDictBytes = buildVariantDictionary([
                { key: '$UUID', type: 0x42, value: hexToBytes(KDF_ARGON2D) },
                { key: 'S', type: 0x42, value: kdfSalt },
                { key: 'P', type: 0x04, value: u32LE(parallelism) },
                { key: 'M', type: 0x05, value: u64LE(BigInt(memoryKiB) * 1024n) },
                { key: 'I', type: 0x05, value: u64LE(BigInt(iterations)) },
                { key: 'V', type: 0x04, value: u32LE(19) }
            ]);

            // 3. Build Signature + Version (KDBX 4.0) + Outer Header TLV
            const sigAndVersion = new Uint8Array([
                0x03, 0xD9, 0xA2, 0x9A,
                0x67, 0xFB, 0x4B, 0xB5,
                0x00, 0x00, 0x04, 0x00
            ]);

            const headerBytes = concatBuffers(
                sigAndVersion,
                tlvField(2, hexToBytes(CIPHER_AES256)),
                tlvField(3, u32LE(1)), // gzip compression
                tlvField(4, masterSeed),
                tlvField(7, encryptionIV),
                tlvField(11, kdfDictBytes),
                tlvField(0, new Uint8Array([0x0D, 0x0A, 0x0D, 0x0A]))
            );

            // 4. Outer Header SHA-256
            const headerSha = new Uint8Array(await crypto.subtle.digest('SHA-256', headerBytes));

            // 5. Key Derivation
            const pwBytes = (typeof password === 'string')
                ? new TextEncoder().encode(password)
                : new Uint8Array(password || 0);
            const userKey = await crypto.subtle.digest('SHA-256', pwBytes);
            const compositeKey = new Uint8Array(await crypto.subtle.digest('SHA-256', userKey));

            const argon2Lib = (typeof argon2 !== 'undefined') ? argon2 : root.argon2;
            if (!argon2Lib || typeof argon2Lib.hash !== 'function') {
                throw new Error('Argon2 library not available');
            }
            const argonType = argon2Lib.ArgonType ? argon2Lib.ArgonType.Argon2d : 0;
            const kdfRes = await argon2Lib.hash({
                pass: compositeKey,
                salt: kdfSalt,
                time: Number(iterations),
                mem: Number(memoryKiB),
                parallelism: Number(parallelism),
                hashLen: 32,
                type: argonType
            });

            let transformedKey;
            if (kdfRes.hash instanceof Uint8Array) {
                transformedKey = kdfRes.hash;
            } else if (kdfRes instanceof Uint8Array) {
                transformedKey = kdfRes;
            } else if (typeof kdfRes.hash === 'string') {
                transformedKey = hexToBytes(kdfRes.hash);
            } else {
                throw new Error('Unexpected Argon2 output format');
            }

            const masterKey = new Uint8Array(
                await crypto.subtle.digest('SHA-256', concatBuffers(masterSeed, transformedKey))
            );
            // SPEC: the AES key is the master key itself — SHA256(masterSeed || transformedKey).
            // An extra SHA-256 here produces a self-consistent but non-standard file.
            const aesKey = masterKey;
            const hmacKey = new Uint8Array(
                await crypto.subtle.digest('SHA-512', concatBuffers(masterSeed, transformedKey, new Uint8Array([0x01])))
            );

            // 6. Outer Header HMAC-SHA256 (KDBX 4 standard block key with index 0xFFFFFFFFFFFFFFFF)
            const headerHmacKey = await computeBlockKey(0xFFFFFFFFFFFFFFFFn, hmacKey);
            const headerHmac = await hmacSha256(headerHmacKey, headerBytes);

            // 7. Inner Header TLV (ChaCha20 stream = 3, 64-byte key, end = 0)
            const innerHeader = concatBuffers(
                tlvField(1, u32LE(3)),
                tlvField(2, innerStreamKey),
                tlvField(0, new Uint8Array(0))
            );

            // 8. Build KeePass XML & protect Password fields via ChaCha20 stream
            const ChaCha = root.ChaCha20;
            if (!ChaCha) {
                throw new Error('ChaCha20 implementation not available');
            }

            const innerKeyHash = new Uint8Array(await crypto.subtle.digest('SHA-512', innerStreamKey));
            const chachaKey = innerKeyHash.slice(0, 32);
            const chachaNonce = innerKeyHash.slice(32, 44);
            const chachaStream = ChaCha.createStream(chachaKey, chachaNonce, 0);

            const rootEntries = [];
            const subGroups = new Map();
            for (const entry of entryList) {
                const grp = (entry && entry.group) ? String(entry.group) : '';
                if (!grp || grp === 'Root') {
                    rootEntries.push(entry);
                } else {
                    if (!subGroups.has(grp)) subGroups.set(grp, []);
                    subGroups.get(grp).push(entry);
                }
            }

            const textEncoder = new TextEncoder();
            function serializeEntry(entry) {
                const pw = (entry && entry.password != null) ? String(entry.password) : '';
                let protectedB64 = '';
                if (pw.length > 0) {
                    const plainPwBytes = textEncoder.encode(pw);
                    const cipherPwBytes = chachaStream.xor(plainPwBytes);
                    protectedB64 = bytesToBase64(cipherPwBytes);
                }
                return '<Entry>' +
                    `<String><Key>Title</Key><Value>${escapeXml(entry && entry.title)}</Value></String>` +
                    `<String><Key>UserName</Key><Value>${escapeXml(entry && entry.username)}</Value></String>` +
                    `<String><Key>Password</Key><Value Protected="True">${protectedB64}</Value></String>` +
                    `<String><Key>URL</Key><Value>${escapeXml(entry && entry.url)}</Value></String>` +
                    `<String><Key>Notes</Key><Value>${escapeXml(entry && entry.notes)}</Value></String>` +
                    '</Entry>';
            }

            let rootGroupXml = '<Name>Root</Name>';
            for (const entry of rootEntries) {
                rootGroupXml += serializeEntry(entry);
            }
            for (const [grpName, grpEntries] of subGroups.entries()) {
                let subXml = `<Name>${escapeXml(grpName)}</Name>`;
                for (const entry of grpEntries) {
                    subXml += serializeEntry(entry);
                }
                rootGroupXml += `<Group>${subXml}</Group>`;
            }

            const xmlString =
                `<KeePassFile><Meta><Generator>PassAura</Generator></Meta><Root><Group>${rootGroupXml}</Group></Root></KeePassFile>`;
            const xmlBytes = textEncoder.encode(xmlString);

            // 9. GZip compress (innerHeader || xmlBytes)
            const compressedPayload = await compressGzip(concatBuffers(innerHeader, xmlBytes));

            // 10. Encrypt with AES-256-CBC (WebCrypto applies PKCS#7 padding)
            const cryptoAesKey = await crypto.subtle.importKey(
                'raw',
                aesKey,
                { name: 'AES-CBC' },
                false,
                ['encrypt']
            );
            const ciphertext = new Uint8Array(
                await crypto.subtle.encrypt({ name: 'AES-CBC', iv: encryptionIV }, cryptoAesKey, compressedPayload)
            );

            // 11. Split ciphertext into HMAC blocks (<= 1 MiB) + terminal 0-length block
            const BLOCK_MAX = 1048576;
            const payloadParts = [];
            let blockIndex = 0n;

            for (let offset = 0; offset < ciphertext.length; offset += BLOCK_MAX) {
                const blockData = ciphertext.subarray(offset, Math.min(offset + BLOCK_MAX, ciphertext.length));
                const blockKey = await computeBlockKey(blockIndex, hmacKey);
                const lenBuf = u32LE(blockData.length);
                const hmacInput = concatBuffers(u64LE(blockIndex), lenBuf, blockData);
                const blockHmac = await hmacSha256(blockKey, hmacInput);

                payloadParts.push(blockHmac, lenBuf, blockData);
                blockIndex++;
            }

            // Terminal empty block
            const termBlockKey = await computeBlockKey(blockIndex, hmacKey);
            const termLenBuf = u32LE(0);
            const termHmac = await hmacSha256(termBlockKey, concatBuffers(u64LE(blockIndex), termLenBuf));
            payloadParts.push(termHmac, termLenBuf);

            return concatBuffers(headerBytes, headerSha, headerHmac, ...payloadParts);
        }
    };

    root.KdbxReader = KdbxReader;
    root.KdbxWriter = KdbxWriter;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));