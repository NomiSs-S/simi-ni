'use strict';
/* Outil hôte « method » : contrôle de la méthode de Simon (check_method), cœur pur puis lecture du faux AE. */
const assert = require('assert');
const { loadHost, callHost, app } = require('./helpers');
const { FakeComp, FootageItem, SolidSource, FileSource, FakeFile } = require('./fake-ae');

function core() {
    const { S } = loadHost();
    const tool = S.getTool('method');
    if (!tool) throw new Error('outil hôte « method » non chargé');
    return tool._core;
}

const COMP = { id: 1, name: 'KIABI_84_CDC-1_9-16', frameDuration: 0.04, duration: 20, workAreaStart: 0, workAreaDuration: 15 };

/** Description de calque par défaut, comme readLayer la rend. */
function L(name, more) {
    return Object.assign({
        id: Math.floor(Math.random() * 1e6), index: 1, name, kind: 'shape', sourceName: '', sourceId: null,
        enabled: true, guide: false, isMatte: false, inPoint: 0, outPoint: 15, stretch: 100, frameBlending: false,
        audio: false, remap: null, missing: false, animated: false, animatedInside: false, parentAnimated: false,
        exprErrors: [], textEmpty: false,
    }, more || {});
}

const codes = (list) => list.map((x) => x.code);

function host() {
    const { sandbox } = loadHost();
    return (fn, args) => {
        const env = callHost(sandbox, 'mcp', fn, args);
        assert.strictEqual(env.ok, true, env.error && env.error.message);
        return env.data;
    };
}

module.exports = function (test) {
    test('méthode : une comp propre ne sort rien', () => {
        const c = core();
        const r = c.checkLayers(COMP, [L('FOND_CTA'), L('Voix', { kind: 'audio', audio: true, outPoint: 14.8 })], { duration: 15 });
        assert.deepEqual(r.totals, { errors: 0, warnings: 0, infos: 0, layers: 2 });
    });

    test('méthode : solide, vidéo étirée, mélange d\'images, son du rush sous la voix, métrage manquant, expression en erreur', () => {
        const c = core();
        const r = c.checkLayers(COMP, [
            L('Noir', { kind: 'solid' }),
            L('RUSH_1', { kind: 'video', stretch: 180, frameBlending: true, audio: true }),
            L('Logo', { kind: 'image', missing: true }),
            L('Titre', { kind: 'text', exprErrors: ['Position'] }),
            L('VOIX OFF', { kind: 'audio', audio: true }),
        ], {});
        assert.deepEqual(codes(r.errors), ['solid', 'stretch', 'frame-blending', 'rush-audio', 'missing-footage', 'expression-error']);
        assert.ok(/calque de forme à la bonne taille/.test(r.errors[0].text));
        assert.ok(/180 %/.test(r.errors[1].text) && /loopOut\("pingpong"\)/.test(r.errors[1].text));
        assert.strictEqual(r.errors[0].layer.name, 'Noir');
    });

    test('méthode : sans voix ni musique posée, le son d\'un rush n\'est pas une erreur ; une image fixe peut être étirée', () => {
        const c = core();
        const r = c.checkLayers(COMP, [L('RUSH_1', { kind: 'video', audio: true }), L('Photo', { kind: 'image', stretch: 50 })], {});
        assert.deepEqual(r.totals.errors, 0);
    });

    test('méthode : un asset du client ne change jamais de vitesse ; image tenue et ×1 permis', () => {
        const c = core();
        const rules = { clientAssets: ['OUTRO KIABI', 'intro kiabi'] };
        const ok = c.checkLayers(COMP, [L('OUTRO KIABI BLEU AVEC BASELINE.mov', { kind: 'video', remap: [[12, 0], [15, 3], [15.8, 3]] })], rules);
        assert.deepEqual(codes(ok.errors), [], 'remappage ×1 puis dernière image tenue');
        const slow = c.checkLayers(COMP, [L('outro', { kind: 'video', sourceName: 'OUTRO KIABI BLEU AVEC BASELINE.mov', stretch: 120 })], rules);
        assert.deepEqual(codes(slow.errors), ['client-asset-speed'], 'trouvé par le nom de la source, une seule erreur (pas aussi stretch)');
        assert.ok(/120 %/.test(slow.errors[0].text) && /coupe-le par la fin/.test(slow.errors[0].text));
        const remap = c.checkLayers(COMP, [L('INTRO KIABI BLEU + VIBRATION', { kind: 'video', remap: [[0, 0], [4, 3]] })], rules);
        assert.ok(/×0,75|×0.75/.test(remap.errors[0].text), remap.errors[0].text);
    });

    test('méthode : calques interdits trouvés sans accents ni casse, par le nom du calque ou de sa source', () => {
        const c = core();
        const r = c.checkLayers(COMP, [L('Kiabi  Overlay'), L('calque 3', { kind: 'image', sourceName: 'MOCK_UP_REELS (1)' }), L('FOND')], { forbidden: ['kiabi overlay', 'Mock up reels'] });
        assert.deepEqual(r.errors.map((e) => [e.code, e.layer.name]), [['forbidden-layer', 'Kiabi  Overlay'], ['forbidden-layer', 'calque 3']]);
    });

    test('méthode : le bloc prix doit s\'animer : lui, un parent ou son contenu ; absent, une information', () => {
        const c = core();
        const rules = { animated: ['bloc prix'] };
        assert.deepEqual(codes(c.checkLayers(COMP, [L('bloc prix', { kind: 'precomp' })], rules).errors), ['not-animated']);
        for (const more of [{ animated: true }, { animatedInside: true }, { parentAnimated: true }]) {
            assert.deepEqual(c.checkLayers(COMP, [L('bloc prix', Object.assign({ kind: 'precomp' }, more))], rules).totals.errors, 0, JSON.stringify(more));
        }
        const none = c.checkLayers(COMP, [L('FOND')], rules);
        assert.deepEqual(codes(none.infos), ['animated-absent']);
    });

    test('méthode : durée du brief comparée à la zone de travail, à une demi-image près', () => {
        const c = core();
        assert.deepEqual(codes(c.checkLayers(COMP, [], { duration: 15 }).errors), []);
        assert.deepEqual(codes(c.checkLayers(COMP, [], { duration: 15.01 }).errors), []);
        const r = c.checkLayers(Object.assign({}, COMP, { workAreaDuration: 16 }), [], { duration: 15 });
        assert.deepEqual(codes(r.errors), ['duration']);
        assert.ok(/16 s/.test(r.errors[0].text) && /15 s/.test(r.errors[0].text));
    });

    test('méthode : voix coupée par la fin, texte vide, calque éteint oublié (pas un cache ni un repère), morceaux bout à bout', () => {
        const c = core();
        const r = c.checkLayers(COMP, [
            L('KIA_VOIXOFF_15s.wav', { kind: 'audio', audio: true, outPoint: 15.6 }),
            L('Bulle', { kind: 'text', textEmpty: true }),
            L('[TEST] fond', { kind: 'shape', enabled: false }),
            L('Cache', { kind: 'shape', enabled: false, isMatte: true }),
            L('Repère', { kind: 'image', enabled: false, guide: true }),
            L('logo 1', { kind: 'image', sourceId: 7, inPoint: 0, outPoint: 4 }),
            L('logo 2', { kind: 'image', sourceId: 7, inPoint: 4, outPoint: 9 }),
            L('logo 3', { kind: 'image', sourceId: 7, inPoint: 11, outPoint: 13 }),
        ], {});
        assert.deepEqual(r.warnings.map((w) => [w.code, w.layer.name]), [
            ['voice-cut', 'KIA_VOIXOFF_15s.wav'], ['text-empty', 'Bulle'], ['hidden-layer', '[TEST] fond'], ['split-element', 'logo 2'],
        ]);
    });

    test('méthode : un calque hors de la zone de travail est une information', () => {
        const c = core();
        const r = c.checkLayers(COMP, [L('Vieux plan', { inPoint: 16, outPoint: 18 })], {});
        assert.deepEqual(codes(r.infos), ['outside-work-area']);
    });

    test('méthode : check_method lit le faux After (solide, rush étiré et sonore sous la voix, bloc prix figé, outro ralentie)', () => {
        const comp = new FakeComp(500, 'KIABI_84_CDC-1_9-16', { width: 1080, height: 1920 });
        comp.duration = 20; comp.workAreaDuration = 15;
        app.project.items.push(comp);
        app.project.activeItem = comp;
        const solid = new FootageItem('Noir uni 1', new SolidSource());
        const rush = new FootageItem('rush_ia.mp4', new FileSource(new FakeFile('/p/rush_ia.mp4'), false), { hasAudio: true });
        const outro = new FootageItem('OUTRO KIABI BLEU AVEC BASELINE.mov', new FileSource(new FakeFile('/p/outro.mov'), false));
        const voice = new FootageItem('KIA_VOIX OFF.wav', new FileSource(new FakeFile('/p/voix.wav'), false), { hasVideo: false, hasAudio: true });
        const blocSrc = new FakeComp(501, 'bloc prix', { width: 399, height: 381 });
        blocSrc.addLayer('bloc copie', { kind: 'shape' });
        comp.addLayer('VOIX', { source: voice, hasVideo: false, hasAudio: true, outPoint: 14.8 });
        comp.addLayer('Noir', { source: solid });
        comp.addLayer('RUSH', { source: rush, hasAudio: true, stretch: 200, frameBlending: 'FRAME_MIX' });
        comp.addLayer('bloc prix', { source: blocSrc });
        comp.addLayer('OUTRO', { source: outro, stretch: 125, inPoint: 12 });
        const call = host();
        const r = call('method', { compId: 500, duration: 15, clientAssets: ['outro kiabi'], animated: ['bloc prix'] });
        assert.deepEqual(r.errors.map((e) => [e.code, e.layer && e.layer.name]), [
            ['solid', 'Noir'], ['stretch', 'RUSH'], ['frame-blending', 'RUSH'], ['rush-audio', 'RUSH'],
            ['not-animated', 'bloc prix'], ['client-asset-speed', 'OUTRO'],
        ]);
        assert.deepEqual(r.comp, { id: 500, name: 'KIABI_84_CDC-1_9-16', duration: 20, workArea: [0, 15] });
        assert.deepEqual(r.rules.clientAssets, ['outro kiabi']);

        // Le bloc prix s'anime dans sa précomposition : plus d'erreur pour lui.
        blocSrc.layer(1).scale.setValueAtTime(0, [0, 0]);
        blocSrc.layer(1).scale.setValueAtTime(0.8, [100, 100]);
        const r2 = call('method', { compId: 500, animated: ['bloc prix'] });
        assert.ok(!r2.errors.some((e) => e.code === 'not-animated'), JSON.stringify(r2.errors));
    });

    test('méthode : check_method sans comp active ni compId : erreur claire', () => {
        app.project.activeItem = null;
        const { sandbox } = loadHost();
        const env = callHost(sandbox, 'mcp', 'method', {});
        assert.strictEqual(env.ok, false);
        assert.ok(/Aucune composition active/.test(env.error.message));
    });
};
