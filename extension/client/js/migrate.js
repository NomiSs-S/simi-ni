/*
 * Simi-ni : reprise des réglages de SIMING (l'ancien nom de l'extension, jusqu'à la 1.7.0).
 *
 * Le localStorage de CEP est rangé par identifiant d'extension (cep_cache/AEFT_<version>_<extension>) :
 * com.simini.hub ne voit pas celui de com.siming.hub. Au premier démarrage, chaque page de Simi-ni relit
 * donc sur le disque le localStorage de l'ancienne extension (base LevelDB de Chromium) et recopie les
 * clés « siming.* » en « simini.* » (raccourcis, ordre des outils, règles des libellés, réglages Claude…),
 * sans écraser un réglage déjà fait dans Simi-ni. Puis <données de l'utilisateur>/SIMING (réglages de
 * Claude Code, fil et historique de l'onglet Claude) est recopié dans <données de l'utilisateur>/Simi-ni.
 * Rien n'est effacé : l'ancien dossier reste tel quel.
 *
 *   SIMINI.migrate.run({ cs, req, storage? }) -> { keys, files, from } | null   (une seule fois par extension)
 *   SIMINI.migrate.readLocalStorage(fs, path, dir) -> Map(clé -> valeur)   (fonction de lecture, testée seule)
 *   SIMINI.migrate.legacyDirs(fs, path, roots, ids) -> [dossier leveldb…]   du plus ancien au plus récent
 *   SIMINI.migrate.copySettings(entries, storage) -> nombre de réglages repris
 *   SIMINI.migrate.copyUserData(fs, path, userData) -> nombre de fichiers recopiés
 *   SIMINI.migrate.snappy(buf) -> Buffer   (décompression des blocs des fichiers .ldb)
 */
(function (global) {
    'use strict';

    const SIMINI = global.SIMINI = global.SIMINI || {};
    const migrate = SIMINI.migrate = SIMINI.migrate || {};

    migrate.OLD_PREFIX = 'siming.';
    migrate.NEW_PREFIX = 'simini.';
    migrate.DONE_KEY = 'simini.migrated';
    migrate.OLD_BUNDLE = 'com.siming';
    migrate.NEW_BUNDLE = 'com.simini';
    migrate.OLD_DATA = 'SIMING';
    migrate.NEW_DATA = 'Simi-ni';

    // --- Lecture d'une base LevelDB (format de Chromium pour le localStorage) -----------------

    /** Classe Buffer de Node : globale dans les tests, celle des tampons lus dans CEP (contexte séparé). */
    function bufferClass(sample) {
        if (migrate.Buffer) return migrate.Buffer;
        if (typeof Buffer !== 'undefined') return Buffer;
        return sample && sample.constructor;
    }

    function varint(buf, pos) {
        let result = 0, shift = 0, b;
        do {
            if (pos.i >= buf.length) throw new Error('varint hors du fichier');
            b = buf[pos.i++];
            result += (b & 0x7f) * Math.pow(2, shift);
            shift += 7;
        } while (b & 0x80);
        return result;
    }

    /** Décompression Snappy (format brut, sans cadre), celle des blocs de LevelDB. */
    migrate.snappy = function (buf) {
        const pos = { i: 0 };
        const size = varint(buf, pos);
        const out = bufferClass(buf).alloc(size);
        let o = 0;
        while (pos.i < buf.length) {
            const tag = buf[pos.i++];
            const kind = tag & 3;
            if (kind === 0) {
                let len = tag >> 2;
                if (len >= 60) {
                    const n = len - 59;
                    len = 0;
                    for (let k = 0; k < n; k++) len += buf[pos.i++] * Math.pow(256, k);
                }
                len += 1;
                buf.copy(out, o, pos.i, pos.i + len);
                pos.i += len;
                o += len;
                continue;
            }
            let len, offset;
            if (kind === 1) {
                len = ((tag >> 2) & 7) + 4;
                offset = ((tag >> 5) << 8) | buf[pos.i++];
            } else if (kind === 2) {
                len = (tag >> 2) + 1;
                offset = buf.readUInt16LE(pos.i);
                pos.i += 2;
            } else {
                len = (tag >> 2) + 1;
                offset = buf.readUInt32LE(pos.i);
                pos.i += 4;
            }
            if (offset <= 0 || offset > o) throw new Error('snappy : copie hors des données');
            for (let k = 0; k < len; k++, o++) out[o] = out[o - offset];
        }
        if (o !== size) throw new Error('snappy : taille inattendue');
        return out;
    };

    /** Enregistrements du journal (.log) : 32 Ko par bloc, en-tête de 7 octets, morceaux à recoller. */
    function logRecords(buf) {
        const BLOCK = 32768;
        const records = [];
        let pending = null;
        let i = 0;
        while (i + 7 <= buf.length) {
            const left = BLOCK - (i % BLOCK);
            if (left < 7) { i += left; continue; }
            const len = buf.readUInt16LE(i + 4);
            const type = buf[i + 6];
            const data = buf.slice(i + 7, i + 7 + len);
            i += 7 + len;
            if (type === 1) { records.push(data); pending = null; }
            else if (type === 2) pending = [data];
            else if (type === 3 && pending) pending.push(data);
            else if (type === 4 && pending) { pending.push(data); records.push(bufferClass(buf).concat(pending)); pending = null; }
            else if (type === 0) { i += (BLOCK - (i % BLOCK)) % BLOCK; }
        }
        return records;
    }

    /** Écritures d'un lot (WriteBatch) : { key, seq, put, value }. */
    function batchEntries(rec, into) {
        if (rec.length < 12) return;
        const seq = rec.readUInt32LE(0) + rec.readUInt32LE(4) * 4294967296;
        const count = rec.readUInt32LE(8);
        const pos = { i: 12 };
        for (let n = 0; n < count && pos.i < rec.length; n++) {
            const tag = rec[pos.i++];
            const klen = varint(rec, pos);
            const key = rec.slice(pos.i, pos.i + klen);
            pos.i += klen;
            let value = null;
            if (tag === 1) {
                const vlen = varint(rec, pos);
                value = rec.slice(pos.i, pos.i + vlen);
                pos.i += vlen;
            }
            into.push({ key, seq: seq + n, put: tag === 1, value });
        }
    }

    function readBlock(buf, offset, size) {
        const raw = buf.slice(offset, offset + size);
        const type = buf[offset + size];
        return type === 1 ? migrate.snappy(raw) : raw;
    }

    /** Entrées (clé, valeur) d'un bloc de table. */
    function blockEntries(block) {
        const restarts = block.readUInt32LE(block.length - 4);
        const end = block.length - 4 - restarts * 4;
        const out = [];
        const pos = { i: 0 };
        const Buf = bufferClass(block);
        let last = Buf.alloc(0);
        while (pos.i < end) {
            const shared = varint(block, pos);
            const unshared = varint(block, pos);
            const vlen = varint(block, pos);
            const key = Buf.concat([last.slice(0, shared), block.slice(pos.i, pos.i + unshared)]);
            pos.i += unshared;
            const value = block.slice(pos.i, pos.i + vlen);
            pos.i += vlen;
            out.push({ key, value });
            last = key;
        }
        return out;
    }

    /** Entrées d'une table (.ldb / .sst) : { key, seq, put, value }. */
    function tableEntries(buf, into) {
        if (buf.length < 48) return;
        const foot = { i: buf.length - 48 };
        varint(buf, foot); varint(buf, foot);               // métaindex (inutile ici)
        const idxOffset = varint(buf, foot);
        const idxSize = varint(buf, foot);
        for (const h of blockEntries(readBlock(buf, idxOffset, idxSize))) {
            const p = { i: 0 };
            const off = varint(h.value, p);
            const size = varint(h.value, p);
            for (const e of blockEntries(readBlock(buf, off, size))) {
                if (e.key.length < 8) continue;
                const tail = e.key.slice(e.key.length - 8);
                const packed = tail.readUInt32LE(0) + tail.readUInt32LE(4) * 4294967296;
                into.push({ key: e.key.slice(0, e.key.length - 8), seq: Math.floor(packed / 256), put: (packed % 256) === 1, value: e.value });
            }
        }
    }

    /** Chaîne de Chromium : premier octet 1 = Latin-1, 0 = UTF-16LE. */
    function decodeString(b) {
        if (!b || !b.length) return '';
        const body = b.slice(1);
        if (b[0] === 0) return body.toString('utf16le');
        let s = '';
        for (let k = 0; k < body.length; k++) s += String.fromCharCode(body[k]);
        return s;
    }

    /** Clé « _<origine>\0<chaîne> » -> chaîne, ou null (VERSION, META:…). */
    function decodeKey(k) {
        if (!k.length || k[0] !== 0x5f) return null;
        const zero = k.indexOf(0);
        if (zero < 0) return null;
        return decodeString(k.slice(zero + 1));
    }

    /** localStorage d'un dossier leveldb : Map(clé -> valeur), dernière écriture gagnante. */
    migrate.readLocalStorage = function (fs, path, dir) {
        const entries = [];
        let names = [];
        try { names = fs.readdirSync(dir); } catch (e) { return new Map(); }
        for (const name of names) {
            if (name.startsWith('._')) continue;
            let buf;
            try { buf = fs.readFileSync(path.join(dir, name)); } catch (e) { continue; }
            try {
                if (/\.log$/.test(name)) for (const rec of logRecords(buf)) batchEntries(rec, entries);
                else if (/\.(ldb|sst)$/.test(name)) tableEntries(buf, entries);
            } catch (e) { /* fichier abîmé : on garde ce qui a été lu */ }
        }
        entries.sort((a, b) => a.seq - b.seq);
        const out = new Map();
        for (const e of entries) {
            const key = decodeKey(e.key);
            if (key === null) continue;
            if (e.put) out.set(key, decodeString(e.value));
            else out.delete(key);
        }
        return out;
    };

    // --- Où chercher -------------------------------------------------------------------------

    /** Dossiers cep_cache possibles (macOS, puis Windows : dossier temporaire de l'utilisateur). */
    migrate.cacheRoots = function (path, procEnv, homedir, tmpdir) {
        const roots = [];
        if (homedir) roots.push(path.join(homedir, 'Library', 'Caches', 'CSXS', 'cep_cache'));
        if (tmpdir) roots.push(path.join(tmpdir, 'cep_cache'));
        if (procEnv && procEnv.TEMP) roots.push(path.join(procEnv.TEMP, 'cep_cache'));
        if (procEnv && procEnv.LOCALAPPDATA) roots.push(path.join(procEnv.LOCALAPPDATA, 'Temp', 'cep_cache'));
        return roots.filter((r, i) => roots.indexOf(r) === i);
    };

    /** Dossiers leveldb des anciennes extensions `ids` (ex. com.siming.hub), toutes versions d'After
     *  Effects, du plus ancien au plus récent (le plus récent l'emporte). */
    migrate.legacyDirs = function (fs, path, roots, ids) {
        const found = [];
        for (const root of roots) {
            let names = [];
            try { names = fs.readdirSync(root); } catch (e) { continue; }
            for (const name of names) {
                const rank = ids.findIndex((id) => name.endsWith('_' + id));
                if (rank < 0) continue;
                const dir = path.join(root, name, 'Local Storage', 'leveldb');
                let time = 0;
                try { time = fs.statSync(dir).mtimeMs; } catch (e) { continue; }
                found.push({ dir, rank, time });
            }
        }
        found.sort((a, b) => (a.rank - b.rank) || (a.time - b.time));
        return found.map((f) => f.dir);
    };

    /** Recopie les « siming.* » absents en « simini.* ». */
    migrate.copySettings = function (entries, storage) {
        let n = 0;
        for (const [key, value] of entries) {
            if (!key.startsWith(migrate.OLD_PREFIX)) continue;
            const target = migrate.NEW_PREFIX + key.slice(migrate.OLD_PREFIX.length);
            if (storage.getItem(target) !== null) continue;
            storage.setItem(target, value);
            n++;
        }
        return n;
    };

    /** <données>/SIMING -> <données>/Simi-ni : fichiers absents seulement (claude.json, fil, historique). */
    migrate.copyUserData = function (fs, path, userData) {
        const from = path.join(userData, migrate.OLD_DATA);
        const to = path.join(userData, migrate.NEW_DATA);
        let n = 0;
        const copyDir = (src, dst, depth) => {
            let names = [];
            try { names = fs.readdirSync(src); } catch (e) { return; }
            for (const name of names) {
                if (name.startsWith('.') || name === 'claude-work') continue;   // dossier de travail de Claude Code : vide
                const s = path.join(src, name), d = path.join(dst, name);
                let st;
                try { st = fs.statSync(s); } catch (e) { continue; }
                if (st.isDirectory()) { if (depth < 2) copyDir(s, d, depth + 1); continue; }
                try {
                    fs.mkdirSync(dst, { recursive: true });
                    fs.copyFileSync(s, d, fs.constants.COPYFILE_EXCL);
                    n++;
                } catch (e) { /* déjà là (autre page en même temps) ou illisible */ }
            }
        };
        copyDir(from, to, 0);
        return n;
    };

    /** Reprise complète, une seule fois par extension (marque « simini.migrated »). Sans Node ni CEP : null. */
    migrate.run = function (opts) {
        const o = opts || {};
        const storage = o.storage || (function () { try { return global.localStorage; } catch (e) { return null; } })();
        const req = o.req || (SIMINI.nodeRequire ? SIMINI.nodeRequire() : null);
        if (!storage || !req) return null;
        try { if (storage.getItem(migrate.DONE_KEY) !== null) return null; } catch (e) { return null; }
        const report = { keys: 0, files: 0, from: [] };
        try {
            const fs = req('fs'), path = req('path'), os = req('os');
            try { migrate.Buffer = migrate.Buffer || req('buffer').Buffer; } catch (e) { /* repli : classe des tampons lus */ }
            let procEnv = {};
            try { procEnv = req('process').env || {}; } catch (e) { procEnv = {}; }
            // Extension de cette page : com.simini.hub, .mcp, .tool.<id> ; l'ancienne du même nom passe après le hub.
            let own = 'hub';
            try { own = String(o.cs.getExtensionID()).replace(/^com\.simini\./, '') || 'hub'; } catch (e) { own = 'hub'; }
            const ids = [migrate.OLD_BUNDLE + '.hub'];
            if (own !== 'hub') ids.push(migrate.OLD_BUNDLE + '.' + own);
            const roots = o.roots || migrate.cacheRoots(path, procEnv, os.homedir(), os.tmpdir());
            for (const dir of migrate.legacyDirs(fs, path, roots, ids)) {
                report.keys += migrate.copySettings(migrate.readLocalStorage(fs, path, dir), storage);
                report.from.push(dir);
            }
            let userData = o.userData || null;
            if (!userData && o.cs) { try { userData = o.cs.getSystemPath(global.SystemPath.USER_DATA); } catch (e) { userData = null; } }
            if (userData) report.files = migrate.copyUserData(fs, path, userData);
        } catch (e) {
            report.error = e.message;
        }
        try { storage.setItem(migrate.DONE_KEY, new Date().toISOString()); } catch (e) { /* pas de stockage */ }
        migrate.last = report;
        return report;
    };

    /** Texte du statut après une reprise, ou '' si rien n'a été repris. */
    migrate.statusText = function (report) {
        if (!report || (!report.keys && !report.files)) return '';
        const parts = [];
        if (report.keys) parts.push(report.keys + (report.keys === 1 ? ' réglage' : ' réglages'));
        if (report.files) parts.push(report.files + (report.files === 1 ? ' fichier de Claude' : ' fichiers de Claude'));
        return 'Repris de SIMING : ' + parts.join(', ');
    };

    // Dans After Effects seulement (CEP) : la reprise se fait au chargement de ce fichier, avant que la page
    // ne lise ses réglages (ce fichier est chargé juste après js/simini.js).
    if (global.__adobe_cep__ && global.CSInterface) {
        try { migrate.run({ cs: new global.CSInterface() }); } catch (e) { /* jamais bloquant */ }
    }
})(typeof window !== 'undefined' ? window : globalThis);
