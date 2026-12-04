'use strict';
/* Reprise des réglages de SIMING (js/migrate.js) : localStorage de l'ancienne extension relu sur le disque
 * (base LevelDB de Chromium : journal .log et tables .ldb), dossier de données recopié, une seule fois. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { CLIENT } = require('./helpers');

function load() {
    const ctx = { Buffer };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(CLIENT, 'js', 'migrate.js'), 'utf8'), ctx);
    return ctx.SIMINI.migrate;
}

// --- Fabrication d'une base LevelDB comme celle de Chromium ---------------------------------

const ORIGIN = Buffer.from('_file://\u0000', 'latin1');
function latin1(s) { return Buffer.concat([Buffer.from([1]), Buffer.from(s, 'latin1')]); }
function utf16(s) { return Buffer.concat([Buffer.from([0]), Buffer.from(s, 'utf16le')]); }
function lsKey(name, enc) { return Buffer.concat([ORIGIN, (enc || latin1)(name)]); }

function varint(n) {
    const out = [];
    do { let b = n & 0x7f; n = Math.floor(n / 128); if (n) b |= 0x80; out.push(b); } while (n);
    return Buffer.from(out);
}

/** Lot d'écritures : [{ key, value }] (value null = suppression). */
function batch(seq, ops) {
    const head = Buffer.alloc(12);
    head.writeUInt32LE(seq, 0); head.writeUInt32LE(0, 4); head.writeUInt32LE(ops.length, 8);
    const parts = [head];
    for (const op of ops) {
        parts.push(Buffer.from([op.value === null ? 0 : 1]), varint(op.key.length), op.key);
        if (op.value !== null) parts.push(varint(op.value.length), op.value);
    }
    return Buffer.concat(parts);
}

/** Journal : enregistrements découpés en blocs de 32 Ko (FULL, ou FIRST / MIDDLE / LAST). */
function logFile(records) {
    const BLOCK = 32768;
    const out = [];
    let offset = 0;
    for (const rec of records) {
        let pos = 0, first = true;
        while (first || pos < rec.length) {
            let left = BLOCK - (offset % BLOCK);
            if (left < 7) { out.push(Buffer.alloc(left)); offset += left; left = BLOCK; }
            const len = Math.min(rec.length - pos, left - 7);
            const last = pos + len === rec.length;
            const type = first && last ? 1 : first ? 2 : last ? 4 : 3;
            const h = Buffer.alloc(7);
            h.writeUInt16LE(len, 4); h[6] = type;
            out.push(h, rec.slice(pos, pos + len));
            offset += 7 + len; pos += len; first = false;
        }
    }
    return Buffer.concat(out);
}

/** Bloc de table (clés complètes, un seul point de reprise). */
function block(entries) {
    const parts = [];
    for (const e of entries) parts.push(varint(0), varint(e.key.length), varint(e.value.length), e.key, e.value);
    const tail = Buffer.alloc(8);
    tail.writeUInt32LE(0, 0); tail.writeUInt32LE(1, 4);
    return Buffer.concat(parts.concat([tail]));
}

/** Snappy en littéraux seuls (format valide, sans compression). */
function snappyLiteral(buf) {
    const parts = [varint(buf.length)];
    for (let i = 0; i < buf.length; i += 60) {
        const chunk = buf.slice(i, i + 60);
        parts.push(Buffer.from([(chunk.length - 1) << 2]), chunk);
    }
    return Buffer.concat(parts);
}

/** Table .ldb : [{ key, seq, value }] (value null = suppression), bloc de données compressé ou non. */
function tableFile(rows, compress) {
    const ikey = (r) => {
        const t = Buffer.alloc(8);
        const packed = r.seq * 256 + (r.value === null ? 0 : 1);
        t.writeUInt32LE(packed % 4294967296, 0); t.writeUInt32LE(Math.floor(packed / 4294967296), 4);
        return Buffer.concat([r.key, t]);
    };
    const data = block(rows.map((r) => ({ key: ikey(r), value: r.value || Buffer.alloc(0) })));
    const stored = compress ? snappyLiteral(data) : data;
    const trailer = Buffer.from([compress ? 1 : 0, 0, 0, 0, 0]);
    const index = block([{ key: ikey(rows[rows.length - 1]), value: Buffer.concat([varint(0), varint(stored.length)]) }]);
    const indexOffset = stored.length + 5;
    const meta = block([]);
    const metaOffset = indexOffset + index.length + 5;
    const handles = Buffer.concat([varint(metaOffset), varint(meta.length), varint(indexOffset), varint(index.length)]);
    const footer = Buffer.concat([handles, Buffer.alloc(40 - handles.length), Buffer.from('57fb808b247547db', 'hex')]);
    return Buffer.concat([stored, trailer, index, Buffer.alloc(5), meta, Buffer.alloc(5), footer]);
}

function tmpDir(name) {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'simini-migrate-' + name + '-'));
    return d;
}

function oldStore(root, folder, files) {
    const dir = path.join(root, folder, 'Local Storage', 'leveldb');
    fs.mkdirSync(dir, { recursive: true });
    for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), data);
    return dir;
}

function memoryStorage(init) {
    const m = new Map(Object.entries(init || {}));
    return {
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => m.set(k, String(v)),
        map: m,
    };
}

module.exports = function (test) {
    test('migration : snappy, littéral puis copie qui se recouvre', () => {
        const m = load();
        const buf = Buffer.from([12, 0x08, 0x61, 0x62, 0x63, 0x15, 0x03]);
        assert.strictEqual(m.snappy(buf).toString('latin1'), 'abcabcabcabc');
        assert.strictEqual(m.snappy(snappyLiteral(Buffer.from('x'.repeat(130)))).toString(), 'x'.repeat(130));
    });

    test('migration : journal .log, dernière écriture gagnante, suppression, UTF-16, enregistrement coupé', () => {
        const m = load();
        const root = tmpDir('log');
        const big = 'k'.repeat(40000);   // plus d'un bloc de 32 Ko : FIRST / MIDDLE / LAST
        const dir = oldStore(root, 'AEFT_26.2.1_com.siming.hub', {
            '000003.log': logFile([
                batch(1, [{ key: Buffer.from('VERSION'), value: Buffer.from('1') }]),
                batch(2, [{ key: lsKey('siming.lastTool'), value: latin1('toolbox') }, { key: lsKey('siming.old'), value: latin1('x') }]),
                batch(4, [{ key: lsKey('siming.lastTool'), value: latin1('animations') }]),
                batch(5, [{ key: lsKey('siming.old'), value: null }, { key: lsKey('siming.labels.rules'), value: utf16('{"logo":"Éclair ⚡"}') }]),
                batch(7, [{ key: lsKey('siming.big'), value: latin1(big) }]),
            ]),
            'LOG': 'texte de LevelDB', 'CURRENT': 'MANIFEST-000001\n', '._000003.log': 'ressource macOS',
        });
        const got = m.readLocalStorage(fs, path, dir);
        assert.strictEqual(got.get('siming.lastTool'), 'animations');
        assert.ok(!got.has('siming.old'), 'clé supprimée');
        assert.strictEqual(got.get('siming.labels.rules'), '{"logo":"Éclair ⚡"}');
        assert.strictEqual(got.get('siming.big'), big);
        assert.ok(!got.has('VERSION'));
    });

    test('migration : tables .ldb (avec ou sans snappy) puis journal plus récent', () => {
        const m = load();
        const root = tmpDir('ldb');
        const dir = oldStore(root, 'AEFT_26.2.1_com.siming.hub', {
            '000005.ldb': tableFile([
                { key: lsKey('siming.keys'), seq: 3, value: latin1('{"a":1}') },
                { key: lsKey('siming.toolOrder'), seq: 4, value: latin1('["unparent"]') },
            ], true),
            '000006.ldb': tableFile([{ key: lsKey('siming.hiddenTools'), seq: 6, value: latin1('["vfx"]') }], false),
            '000009.log': logFile([batch(10, [{ key: lsKey('siming.toolOrder'), value: latin1('["labels"]') }])]),
        });
        const got = m.readLocalStorage(fs, path, dir);
        assert.strictEqual(got.get('siming.keys'), '{"a":1}');
        assert.strictEqual(got.get('siming.hiddenTools'), '["vfx"]');
        assert.strictEqual(got.get('siming.toolOrder'), '["labels"]', 'le journal est plus récent que la table');
    });

    test('migration : dossiers de l\'ancienne extension, hub d\'abord, du plus ancien au plus récent', () => {
        const m = load();
        const root = tmpDir('dirs');
        const a = oldStore(root, 'AEFT_25.1_com.siming.hub', {});
        const b = oldStore(root, 'AEFT_26.2.1_com.siming.hub', {});
        const t = oldStore(root, 'AEFT_26.2.1_com.siming.tool.labels', {});
        oldStore(root, 'AEFT_26.2.1_com.autre.hub', {});
        fs.utimesSync(a, new Date(2026, 0, 1), new Date(2026, 0, 1));
        fs.utimesSync(b, new Date(2026, 5, 1), new Date(2026, 5, 1));
        assert.deepEqual(m.legacyDirs(fs, path, [root, path.join(root, 'absent')], ['com.siming.hub', 'com.siming.tool.labels']), [a, b, t]);
        assert.deepEqual(m.legacyDirs(fs, path, [root], ['com.siming.hub']), [a, b]);
        const roots = m.cacheRoots(path, { TEMP: 'C:\\T', LOCALAPPDATA: 'C:\\L' }, '/Users/x', '/tmp');
        assert.ok(roots.includes(path.join('/Users/x', 'Library', 'Caches', 'CSXS', 'cep_cache')));
        assert.ok(roots.includes(path.join('C:\\L', 'Temp', 'cep_cache')));
    });

    test('migration : réglages recopiés en simini.*, sans écraser ceux de Simi-ni', () => {
        const m = load();
        const store = memoryStorage({ 'simini.lastTool': 'labels' });
        const n = m.copySettings(new Map([['siming.lastTool', 'toolbox'], ['siming.keys', '{}'], ['autre', 'x']]), store);
        assert.strictEqual(n, 1);
        assert.strictEqual(store.getItem('simini.lastTool'), 'labels');
        assert.strictEqual(store.getItem('simini.keys'), '{}');
        assert.strictEqual(store.getItem('autre'), null);
    });

    test('migration : données de l\'utilisateur SIMING -> Simi-ni, fichiers absents seulement', () => {
        const m = load();
        const ud = tmpDir('data');
        const old = path.join(ud, 'SIMING');
        fs.mkdirSync(path.join(old, 'claude-history'), { recursive: true });
        fs.mkdirSync(path.join(old, 'claude-work'), { recursive: true });
        fs.writeFileSync(path.join(old, 'claude.json'), '{"enabled":true,"port":4580}');
        fs.writeFileSync(path.join(old, 'claude-thread.json'), '{"items":[]}');
        fs.writeFileSync(path.join(old, 'claude-history', 'a.json'), '{}');
        fs.writeFileSync(path.join(old, 'claude-work', 'brouillon.txt'), 'x');
        fs.mkdirSync(path.join(ud, 'Simi-ni'));
        fs.writeFileSync(path.join(ud, 'Simi-ni', 'claude-thread.json'), '{"items":[1]}');
        assert.strictEqual(m.copyUserData(fs, path, ud), 2);
        assert.strictEqual(fs.readFileSync(path.join(ud, 'Simi-ni', 'claude.json'), 'utf8'), '{"enabled":true,"port":4580}');
        assert.strictEqual(fs.readFileSync(path.join(ud, 'Simi-ni', 'claude-thread.json'), 'utf8'), '{"items":[1]}', 'pas écrasé');
        assert.ok(fs.existsSync(path.join(ud, 'Simi-ni', 'claude-history', 'a.json')));
        assert.ok(!fs.existsSync(path.join(ud, 'Simi-ni', 'claude-work')), 'dossier de travail de Claude Code ignoré');
        assert.ok(fs.existsSync(path.join(old, 'claude.json')), 'ancien dossier laissé tel quel');
        assert.strictEqual(m.copyUserData(fs, path, tmpDir('vide')), 0);
    });

    test('migration : run une seule fois par extension, panneau isolé après le hub, statut', () => {
        const m = load();
        const root = tmpDir('run');
        oldStore(root, 'AEFT_26.2.1_com.siming.hub', { '000003.log': logFile([batch(1, [
            { key: lsKey('siming.lastTool'), value: latin1('toolbox') }, { key: lsKey('siming.labels.tab'), value: latin1('rules') }])]) });
        oldStore(root, 'AEFT_26.2.1_com.siming.tool.labels', { '000003.log': logFile([batch(1, [
            { key: lsKey('siming.labels.tab'), value: latin1('layers') }])]) });
        const ud = tmpDir('run-data');
        fs.mkdirSync(path.join(ud, 'SIMING'));
        fs.writeFileSync(path.join(ud, 'SIMING', 'claude.json'), '{}');
        const cs = { getExtensionID: () => 'com.simini.tool.labels' };
        const store = memoryStorage();
        const r = m.run({ cs, req: require, storage: store, roots: [root], userData: ud });
        assert.strictEqual(r.keys, 2);
        assert.strictEqual(r.files, 1);
        assert.strictEqual(store.getItem('simini.lastTool'), 'toolbox');
        assert.strictEqual(store.getItem('simini.labels.tab'), 'rules', 'déjà repris du hub : pas écrasé');
        assert.ok(store.getItem('simini.migrated'));
        assert.strictEqual(m.statusText(r), 'Repris de SIMING : 2 réglages, 1 fichier de Claude');
        assert.strictEqual(m.run({ cs, req: require, storage: store, roots: [root], userData: ud }), null, 'une seule fois');
        assert.strictEqual(m.statusText({ keys: 0, files: 0 }), '');
        assert.strictEqual(m.run({ cs, req: null, storage: memoryStorage(), roots: [root] }), null, 'sans Node : rien');
        // Rien d'ancien : la marque est posée quand même (pas de nouvel essai à chaque lancement).
        const fresh = memoryStorage();
        const r2 = m.run({ cs: { getExtensionID: () => 'com.simini.hub' }, req: require, storage: fresh, roots: [tmpDir('rien')], userData: tmpDir('rien-data') });
        assert.strictEqual(r2.keys + r2.files, 0);
        assert.ok(fresh.getItem('simini.migrated'));
    });

    test('migration : chargée par les trois pages juste après js/simini.js', () => {
        for (const page of ['index.html', 'tool.html', 'claude.html']) {
            const html = fs.readFileSync(path.join(CLIENT, page), 'utf8');
            assert.ok(html.includes('<script src="js/simini.js"></script>\n<script src="js/migrate.js"></script>'), page);
        }
    });
};
