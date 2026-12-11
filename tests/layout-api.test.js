'use strict';
/* API de l'outil hôte « layout » (scenes), appelée comme par le pont (SIMINI.call), sur le faux AE. */
const assert = require('assert');
const { loadHost, callHost, filmScene, app } = require('./helpers');
const { FakeComp, LayerRef } = require('./fake-ae');

function host() {
    const { sandbox } = loadHost();
    const call = (fn, args) => {
        const env = callHost(sandbox, 'layout', fn, args);
        assert.strictEqual(env.ok, true, env.error && env.error.message);
        return env.data;
    };
    return { call, sandbox };
}

/** Une expression qui fait bouger la position : la valeur change sans qu'il y ait de keyframe. */
function moveWith(handle, fn) {
    handle.position._state.exprFn = fn;
    handle.position.expression = 'value';
}

module.exports = function (test) {
    test('layout scenes : deux textes, deux scènes ; le nul de T2 bouge à 6 s : un repos avant, un après, jamais « moving »', () => {
        const f = filmScene();
        const { call } = host();
        const r = call('scenes', { compId: 500 });
        assert.deepEqual(r.comp, { id: 500, name: 'Film', width: 1080, height: 1080, duration: 10, frameRate: 25 });
        assert.strictEqual(r.step, 0.08, 'par défaut : 2 images');
        assert.strictEqual(r.capped, false);
        assert.deepEqual(r.unmeasured, []);
        assert.strictEqual(r.scenes.length, 2);
        assert.deepEqual(r.scenes.map((s) => [s.index, s.from, s.to]), [[1, 0, 4], [2, 4, 10]]);
        assert.deepEqual(r.scenes[0].texts, [{ id: f.T1.id, name: 'T1', text: 'Bonjour' }]);
        assert.deepEqual(r.scenes[0].texts.map((t) => t.name), ['T1']);
        assert.deepEqual(r.scenes[1].texts.map((t) => t.name), ['T2']);
        const m0 = r.scenes[0].moments[0];
        assert.deepEqual([m0.from, m0.to], [0, 4]);
        assert.deepEqual(m0.layers, [f.T1.id, f.F.id], 'les calques visibles, de haut en bas ; le nul n\'y est pas');
        assert.deepEqual([m0.instants.entry, m0.instants.exit], [0.08, 3.92]);
        const inst = r.scenes[1].moments[0].instants;
        const rest = inst.rest;
        assert.strictEqual(rest.length, 2);                       // avant et après le mouvement du nul
        assert.ok(rest[0] > 4 && rest[0] < 6 && rest[1] > 6.6 && rest[1] < 10, 'repos : ' + rest);
        assert.strictEqual(inst.moving, false);
        // un repos tombe sur une image (25 i/s)
        for (const t of rest) assert.ok(Math.abs(t / 0.04 - Math.round(t / 0.04)) < 1e-6, t + ' n\'est pas sur une image');
        assert.strictEqual(r.scenes[0].moments[0].instants.rest.length, 1, 'rien ne bouge dans la scène 1');
    });

    test('layout scenes : un intervalle de moins de 0,2 s est fondu dans le précédent, le premier dans le suivant', () => {
        const f = filmScene();
        f.comp.addLayer('Bref', { inPoint: 4.1 });                // coupe [4 ; 4,1] : 0,1 s
        const { call } = host();
        let r = call('scenes', { compId: 500 });
        assert.deepEqual(r.scenes.map((s) => [s.from, s.to]), [[0, 4.1], [4.1, 10]], 'fondu dans le précédent');
        assert.deepEqual(r.scenes[0].moments.map((m) => [m.from, m.to]), [[0, 4.1]]);
        f.comp.layers.pop();
        f.comp.addLayer('Intro', { outPoint: 0.1 });              // coupe [0 ; 0,1] : au début
        r = call('scenes', { compId: 500 });
        assert.deepEqual(r.scenes.map((s) => [s.from, s.to]), [[0, 4], [4, 10]], 'le premier se fond dans le suivant');
        assert.deepEqual(r.scenes[0].moments.map((m) => [m.from, m.to]), [[0, 4]]);
    });

    test('layout scenes : un calque sans texte coupe le moment, pas la scène (une scène peut avoir plusieurs moments)', () => {
        const f = filmScene();
        f.comp.addLayer('Logo', { inPoint: 2, outPoint: 3 });     // ni texte ni nul : coupe le moment, pas la scène
        const { call } = host();
        const r = call('scenes', { compId: 500 });
        assert.strictEqual(r.scenes.length, 2);
        assert.deepEqual(r.scenes[0].moments.map((m) => [m.from, m.to]), [[0, 2], [2, 3], [3, 4]]);
        assert.deepEqual([r.scenes[0].from, r.scenes[0].to], [0, 4]);
    });

    test('layout scenes : un marqueur d\'un calque visible coupe la plage stable : deux repos dans [0 ; 4] au lieu d\'un', () => {
        const f = filmScene();
        const { call } = host();
        assert.strictEqual(call('scenes', { compId: 500 }).scenes[0].moments[0].instants.rest.length, 1);
        f.L(f.T1).property('ADBE Marker').setValueAtTime(1, { comment: 'accent' });
        const rest = call('scenes', { compId: 500 }).scenes[0].moments[0].instants.rest;
        assert.strictEqual(rest.length, 2);
        assert.ok(rest[0] > 0 && rest[0] < 1 && rest[1] > 1 && rest[1] < 4, 'repos : ' + rest);
    });

    test('layout scenes : une expression qui bouge sans keyframe interdit le repos pendant qu\'elle bouge', () => {
        const f = filmScene();
        moveWith(f.L(f.T1), (t) => [100 + (t < 1 ? 0 : (t > 2 ? 100 : (t - 1) * 100)), 100]);
        const { call } = host();
        const inst = call('scenes', { compId: 500 }).scenes[0].moments[0].instants;
        assert.strictEqual(inst.rest.length, 2);
        assert.ok(inst.rest[0] < 1 && inst.rest[1] > 2, 'aucun repos entre 1 s et 2 s : ' + inst.rest);
        assert.strictEqual(inst.moving, false);
    });

    test('layout scenes : tout bouge tout le temps : « moving » et un seul instant, le milieu du moment', () => {
        const f = filmScene();
        moveWith(f.L(f.T1), (t) => [100 + t * 40, 100]);
        const { call } = host();
        const inst = call('scenes', { compId: 500 }).scenes[0].moments[0].instants;
        assert.deepEqual(inst.rest, [2]);
        assert.strictEqual(inst.moving, true);
    });

    test('layout scenes : un calque 3D et une précomposition sont listés dans « unmeasured » avec leur raison, sans casser la mesure', () => {
        const f = filmScene();
        const t3 = f.comp.addLayer('Titre 3D', { threeD: true });
        const pre = f.comp.addLayer('Précomp', { source: new FakeComp(9, 'Précomp') });
        const { call } = host();
        const r = call('scenes', { compId: 500 });
        assert.deepEqual(r.unmeasured, [{ id: t3.id, name: 'Titre 3D', why: '3D' }, { id: pre.id, name: 'Précomp', why: 'précomposition' }]);
        assert.ok(r.scenes[0].moments[0].layers.indexOf(t3.id) >= 0, 'ils comptent comme calques visibles');
        assert.strictEqual(r.scenes[1].moments[0].instants.rest.length, 2, 'le mouvement du nul se voit toujours');
    });

    test('layout scenes : un calque dont sourceRectAtTime lève une erreur est sauté, sans exception', () => {
        const f = filmScene();
        const casse = f.comp.addLayer('Casse', { kind: 'text', text: 'Fragile', rectThrows: true });
        const { call } = host();
        const r = call('scenes', { compId: 500 });
        assert.deepEqual(r.scenes.map((s) => s.texts.map((t) => t.name)), [['T1', 'Casse'], ['T2', 'Casse']]);
        assert.strictEqual(r.scenes[1].moments[0].instants.rest.length, 2);
        // Vague de corrections (I6) : sauté mais listé, avec le premier instant où sa boîte manque (avant : unmeasured vide)
        assert.deepEqual(r.unmeasured, [{ id: casse.id, name: 'Casse', why: 'sans boîte', time: 0 }]);
    });

    test('layout scenes : une comp sans texte donne une seule scène, texts vide', () => {
        const comp = new FakeComp(510, 'Muet');
        app.project.items.push(comp);
        comp.addLayer('Fond');
        const { call } = host();
        const r = call('scenes', { compId: 510 });
        assert.strictEqual(r.scenes.length, 1);
        assert.deepEqual(r.scenes[0].texts, []);
        assert.deepEqual([r.scenes[0].from, r.scenes[0].to], [0, 10]);
        assert.strictEqual(r.scenes[0].moments.length, 1);
        assert.deepEqual(r.scenes[0].moments[0].instants.rest, [5]);
        assert.strictEqual(r.scenes[0].moments[0].instants.moving, false);
    });

    test('layout scenes : plus de 2000 échantillons, le pas est élargi et « capped » est vrai', () => {
        filmScene();
        const { call } = host();
        const r = call('scenes', { compId: 500, step: 0.001 });
        assert.strictEqual(r.capped, true);
        assert.ok(r.step >= 0.005, 'pas élargi : ' + r.step);
        assert.ok(10 / r.step <= 2000 + 5, 'tient dans la limite : ' + r.step);
        assert.strictEqual(call('scenes', { compId: 500, step: 0.2 }).capped, false);
        assert.strictEqual(call('scenes', { compId: 500, step: 0.2 }).step, 0.2, 'un pas raisonnable est gardé');
    });

    /** Compte les boîtes demandées (une par calque mesurable et par échantillon) pendant fn. */
    function countBoxes(fn) {
        const proto = LayerRef.prototype, orig = proto.sourceRectAtTime;
        let n = 0;
        proto.sourceRectAtTime = function (...a) { n++; return orig.apply(this, a); };
        try { fn(); } finally { proto.sourceRectAtTime = orig; }
        return n;
    }

    test('layout scenes : plus de 2000 marqueurs sur un calque visible : la réponse revient, « capped », moins de 2000 échantillons', () => {
        const comp = new FakeComp(520, 'Repères');
        app.project.items.push(comp);
        const st = comp.addLayer('M');
        for (let k = 1; k <= 2100; k++) comp.layer(1).property('ADBE Marker').setValueAtTime(k * 0.004, { comment: 'm' + k });
        const { call } = host();
        let r;
        const boxes = countBoxes(() => { r = call('scenes', { compId: 520 }); });
        assert.strictEqual(r.capped, true);
        assert.ok(boxes <= 2000, 'échantillons : ' + boxes);
        assert.ok(boxes > 0);
        assert.ok(r.scenes[0].moments[0].instants.rest.length >= 1);
        assert.ok(st);
    });

    test('layout scenes : plus de 1000 moments : les intervalles sont élargis, « capped », moins de 2000 échantillons', () => {
        const comp = new FakeComp(530, 'Rafale');
        comp.duration = 600;
        app.project.items.push(comp);
        for (let k = 0; k < 1100; k++) comp.addLayer('L' + k, { inPoint: k * 0.5, outPoint: k * 0.5 + 0.5 });
        const { call } = host();
        let r;
        const boxes = countBoxes(() => { r = call('scenes', { compId: 530 }); });
        assert.strictEqual(r.capped, true);
        assert.ok(boxes <= 2000, 'échantillons : ' + boxes);
        assert.deepEqual([r.scenes[0].from, r.scenes[r.scenes.length - 1].to], [0, 600], 'toute la comp est couverte');
    });

    test('layout scenes : from et to bornent l\'analyse ; intervalle vide refusé', () => {
        const f = filmScene();
        const { call, sandbox } = host();
        const r = call('scenes', { compId: 500, from: 5, to: 8 });
        assert.deepEqual(r.scenes.map((s) => [s.from, s.to]), [[5, 8]]);
        assert.deepEqual(r.scenes[0].texts.map((t) => t.name), ['T2']);
        assert.strictEqual(r.scenes[0].moments[0].instants.rest.length, 2);
        assert.strictEqual(r.scenes[0].moments[0].instants.entry, 5.08);
        assert.strictEqual(r.scenes[0].moments[0].instants.exit, 7.92);
        const bad = callHost(sandbox, 'layout', 'scenes', { compId: 500, from: 5, to: 5 });
        assert.strictEqual(bad.ok, false);
        assert.ok(/intervalle/i.test(bad.error.message), bad.error.message);
        assert.ok(f);
    });

    test('layout scenes : même réponse quelle que soit la tête de lecture et la comp active', () => {
        const f = filmScene();
        const { call } = host();
        const first = call('scenes', { compId: 500 });
        f.comp.time = 3.3;
        const other = new FakeComp(600, 'Autre');
        app.project.items.push(other);
        app.project.activeItem = other;
        assert.deepEqual(call('scenes', { compId: 500 }), first);
    });

    test('layout scenes : compId inconnu = enveloppe d\'erreur « Composition introuvable » ; sans compId, la comp active', () => {
        filmScene();
        const { call, sandbox } = host();
        const env = callHost(sandbox, 'layout', 'scenes', { compId: 999 });
        assert.strictEqual(env.ok, false);
        assert.ok(/Composition introuvable/.test(env.error.message), env.error.message);
        assert.strictEqual(call('scenes', {}).comp.id, 500, 'la comp active par défaut');
        app.project.activeItem = null;
        const none = callHost(sandbox, 'layout', 'scenes', {});
        assert.strictEqual(none.ok, false);
        assert.ok(/Aucune composition active/.test(none.error.message), none.error.message);
    });

    // ------------------------------------------------------------------------
    //  check : une paire « Src » 1920 × 1080 / « Dst » 1080 × 1080, mêmes calques, mêmes noms
    // ------------------------------------------------------------------------

    const SRC = 700, DST = 710;
    const rectOf = (w, h) => ({ top: 0, left: 0, width: w, height: h });

    /** Comp d'une paire : TXT (texte 200 × 50 en [100 ; 100]), BANDEAU (300 × 100 en [50 ; 75], centré sur TXT), FOND (plein cadre) ;
     *  `extra(comp, add)` ajoute d'autres calques. */
    function makeComp(id, name, width, extra) {
        const comp = new FakeComp(id, name, { width, height: 1080 });
        app.project.items.push(comp);
        const st = {};
        st.txt = comp.addLayer('TXT', { kind: 'text', text: 'Bonjour', rect: rectOf(200, 50) });
        st.band = comp.addLayer('BANDEAU', { rect: rectOf(300, 100) });
        st.fond = comp.addLayer('FOND', { rect: rectOf(width, 1080) });
        if (extra) extra(comp, st);
        const L = (s) => comp.layer(comp.layers.indexOf(s) + 1);
        L(st.txt).position.setValue([100, 100]);
        L(st.band).position.setValue([50, 75]);
        return { comp, st, L };
    }

    function pair(extra) {
        const src = makeComp(SRC, 'Src', 1920, extra);
        const dst = makeComp(DST, 'Dst', 1080, extra);
        app.project.activeItem = dst.comp;
        return { src, dst };
    }

    const codesAt = (r, i) => r.instants[i].errors.map((e) => e.code);
    const CHECK = { compId: DST, sourceCompId: SRC, times: [1] };

    test('layout check : un texte dont le bord gauche est à 30 px est hors marge (54 − 4), à 51 px dans la tolérance, à −10 px hors cadre seulement', () => {
        const { dst } = pair();
        const { call } = host();
        dst.L(dst.st.txt).position.setValue([30, 100]);
        let r = call('check', { compId: DST, times: [1] });
        assert.deepEqual(codesAt(r, 0), ['text-out-of-margin']);
        assert.deepEqual(r.margin, { x: 54, y: 54 });
        assert.strictEqual(r.tolerance, 4);
        assert.deepEqual(r.comp, { id: DST, name: 'Dst', width: 1080, height: 1080 });
        assert.strictEqual(r.source, null);
        const e = r.instants[0].errors[0];
        assert.deepEqual(e.layer, { id: dst.st.txt.id, name: 'TXT' });
        assert.deepEqual(e.px, { left: 24, top: 0, right: 0, bottom: 0 }, 'dépassement de la marge, par côté');
        assert.ok(/TXT/.test(e.text) && /24/.test(e.text) && /gauche/.test(e.text) && /54/.test(e.text), e.text);
        assert.strictEqual(r.totals.errors, 1);
        dst.L(dst.st.txt).position.setValue([51, 100]);
        assert.strictEqual(call('check', { compId: DST, times: [1] }).totals.errors, 0, 'à 3 px de la marge : dans la tolérance');
        dst.L(dst.st.txt).position.setValue([-10, 100]);
        r = call('check', { compId: DST, times: [1] });
        assert.deepEqual(codesAt(r, 0), ['text-out-of-frame'], 'hors cadre seulement, pas les deux codes');
        assert.deepEqual(r.instants[0].errors[0].px, { left: 10, top: 0, right: 0, bottom: 0 });
        assert.ok(/10/.test(r.instants[0].errors[0].text) && /gauche/.test(r.instants[0].errors[0].text));
    });

    test('layout check : hors cadre de 1 px ou moins ne compte pas ; marge à droite et en bas ; tolérance et marge réglables', () => {
        const { dst } = pair();
        const { call } = host();
        dst.L(dst.st.txt).position.setValue([-1, 100]);
        assert.deepEqual(codesAt(call('check', { compId: DST, times: [1], margin: 0 }), 0), [], 'dépasse d\'1 px : toléré par le cadre, marge 0');
        dst.L(dst.st.txt).position.setValue([850, 1030]);                 // boîte [850 ; 1030] → [1050 ; 1080]
        const r = call('check', { compId: DST, times: [1] });
        assert.deepEqual(codesAt(r, 0), ['text-out-of-margin']);
        assert.deepEqual(r.instants[0].errors[0].px, { left: 0, top: 0, right: 24, bottom: 54 });
        assert.deepEqual(codesAt(call('check', { compId: DST, times: [1], tolerance: 60 }), 0), [], 'tolérance de 60 px');
        const wide = call('check', { compId: DST, times: [1], margin: 0.1 });
        assert.deepEqual(wide.margin, { x: 108, y: 108 });
        assert.strictEqual(wide.instants[0].errors[0].px.right, 78);
        assert.deepEqual(codesAt(call('check', { compId: DST, times: [1], margin: 0 }), 0), [], 'marge 0 : tout est dans le cadre');
    });

    test('layout check : un calque visible dans Src et entièrement hors du cadre de Dst (y = 1260) : layer-lost ; un texte a aussi son hors cadre', () => {
        const { src, dst } = pair((comp, st) => {
            st.logo = comp.addLayer('LOGO', { rect: rectOf(100, 100) });
            st.mention = comp.addLayer('MENTION', { kind: 'text', text: 'Mention légale', rect: rectOf(200, 50) });
        });
        const { call } = host();
        src.L(src.st.logo).position.setValue([500, 500]);
        src.L(src.st.mention).position.setValue([100, 900]);
        dst.L(dst.st.logo).position.setValue([500, 500]);
        dst.L(dst.st.mention).position.setValue([100, 900]);
        assert.strictEqual(call('check', CHECK).totals.errors, 0, 'rien de perdu au départ');
        dst.L(dst.st.logo).position.setValue([500, 1260]);
        let r = call('check', CHECK);
        assert.deepEqual(codesAt(r, 0), ['layer-lost']);
        assert.deepEqual(r.instants[0].errors[0].layer, { id: dst.st.logo.id, name: 'LOGO' });
        assert.ok(/LOGO/.test(r.instants[0].errors[0].text) && /1260/.test(r.instants[0].errors[0].text), r.instants[0].errors[0].text);
        dst.L(dst.st.logo).position.setValue([500, 500]);
        dst.L(dst.st.mention).position.setValue([100, 1260]);               // le texte : entièrement dehors, donc perdu
        r = call('check', CHECK);
        // Calibrage P3 : un texte entièrement hors du cadre n'a plus de text-out-of-frame, layer-lost dit la perte (avant : ['text-out-of-frame', 'layer-lost'])
        assert.deepEqual(codesAt(r, 0), ['layer-lost']);
        assert.ok(r.source && r.source.id === SRC && r.source.width === 1920);
        // perdu seulement si le jumeau se voit dans Src : ici il sort aussi du cadre de Src (y = 1300)
        src.L(src.st.mention).position.setValue([100, 1300]);
        // Vague de corrections (I9) : garé hors cadre, en bas, des deux côtés : plus de text-out-of-frame (avant : ['text-out-of-frame'])
        assert.deepEqual(codesAt(call('check', CHECK), 0), [], 'déjà hors cadre dans la source, du même côté : ni perdu ni hors cadre par la déclinaison');
    });

    test('layout check : bandeau décalé de 41 px de son texte dans Dst : background-detached avec l\'écart des centres', () => {
        const { dst } = pair();
        const { call } = host();
        assert.strictEqual(call('check', CHECK).totals.errors, 0, 'Src et Dst pareils : rien');
        dst.L(dst.st.band).position.setValue([50, 85]);                     // 10 px plus bas : le texte reste dans le bandeau
        assert.strictEqual(call('check', CHECK).totals.errors, 0);
        dst.L(dst.st.band).position.setValue([50, 116]);                    // 41 px plus bas : 68 % du texte seulement dans le bandeau
        const r = call('check', CHECK);
        assert.deepEqual(codesAt(r, 0), ['background-detached']);
        const e = r.instants[0].errors[0];
        assert.deepEqual(e.layer, { id: dst.st.band.id, name: 'BANDEAU' });
        assert.deepEqual(e.px, { x: 0, y: 41 });
        assert.ok(/BANDEAU/.test(e.text) && /TXT/.test(e.text) && /41/.test(e.text), e.text);
    });

    test('layout check : fond de Src plein cadre réduit à 900 de large dans Dst : cover-lost', () => {
        const { dst } = pair();
        const { call } = host();
        dst.st.fond.rect = rectOf(900, 1080);
        const r = call('check', CHECK);
        assert.deepEqual(codesAt(r, 0), ['cover-lost']);
        assert.deepEqual(r.instants[0].errors[0].layer, { id: dst.st.fond.id, name: 'FOND' });
        assert.ok(/FOND/.test(r.instants[0].errors[0].text) && /83/.test(r.instants[0].errors[0].text), r.instants[0].errors[0].text);
        dst.st.fond.rect = rectOf(1075, 1080);                              // 99,5 % : couvre encore
        assert.strictEqual(call('check', CHECK).totals.errors, 0);
    });

    test('layout check : échelle 0 → 100 dans Src et 80 → 80 dans Dst : keys-flattened (global) ; 0 → 75 : rien', () => {
        const { src, dst } = pair();
        const { call } = host();
        src.L(src.st.txt).scale.setValueAtTime(0, [0, 0]);
        src.L(src.st.txt).scale.setValueAtTime(1, [100, 100]);
        dst.L(dst.st.txt).scale.setValueAtTime(0, [80, 80]);
        dst.L(dst.st.txt).scale.setValueAtTime(1, [80, 80]);
        const r = call('check', CHECK);
        assert.deepEqual(r.global.errors.map((e) => e.code), ['keys-flattened']);
        assert.deepEqual(r.global.errors[0].layer, { id: dst.st.txt.id, name: 'TXT' });
        assert.ok(/TXT/.test(r.global.errors[0].text) && /chelle/.test(r.global.errors[0].text), r.global.errors[0].text);
        assert.strictEqual(r.totals.errors, 1);
        dst.L(dst.st.txt).scale.setValueAtTime(0, [0, 0]);
        dst.L(dst.st.txt).scale.setValueAtTime(1, [75, 75]);
        assert.deepEqual(call('check', { compId: DST, sourceCompId: SRC, times: [1], resetSource: true }).global.errors, [], '0 → 75 : l\'animation vit');
    });

    test('layout check : keys-flattened : cible sans clé, une seule clé, opacité, rotation, position ; source immobile ou sans clé : rien', () => {
        const { src, dst } = pair();
        const { call } = host();
        const run = () => call('check', { compId: DST, sourceCompId: SRC, times: [1], resetSource: true }).global.errors;
        src.L(src.st.band).opacity.setValueAtTime(0, 0);
        src.L(src.st.band).opacity.setValueAtTime(1, 100);
        assert.strictEqual(run().length, 1, 'cible sans clé');
        assert.ok(/pacité/.test(run()[0].text), run()[0].text);
        dst.L(dst.st.band).opacity.setValueAtTime(0, 0);
        assert.strictEqual(run().length, 1, 'une seule clé dans la cible : aussi plat que sans clé');
        src.L(src.st.band).opacity.removeKey(1);
        src.L(src.st.band).opacity.removeKey(1);
        src.L(src.st.band).opacity.setValueAtTime(0, 50);
        src.L(src.st.band).opacity.setValueAtTime(1, 50);
        assert.strictEqual(run().length, 0, 'source à deux clés égales : rien ne bouge là non plus');
        src.L(src.st.fond).rotation.setValueAtTime(0, 0);
        src.L(src.st.fond).rotation.setValueAtTime(1, 10);
        dst.L(dst.st.fond).rotation.setValueAtTime(0, 5);
        dst.L(dst.st.fond).rotation.setValueAtTime(1, 5.0004);
        assert.strictEqual(run().length, 1, 'rotation : écart sous 0,001, aplatie');
        assert.ok(/otation/.test(run()[0].text));
        src.L(src.st.txt).position.setValueAtTime(0, [0, 0]);
        src.L(src.st.txt).position.setValueAtTime(1, [200, 0]);
        assert.strictEqual(run().length, 2, 'position : cible sans clé');
    });

    test('layout check : keys-flattened : échelle 0 → 100 dans Src, une seule clé à 80 dans Dst', () => {
        const { src, dst } = pair();
        const { call } = host();
        src.L(src.st.txt).scale.setValueAtTime(0, [0, 0]);
        src.L(src.st.txt).scale.setValueAtTime(1, [100, 100]);
        dst.L(dst.st.txt).scale.setValueAtTime(0, [80, 80]);
        const r = call('check', CHECK);
        assert.deepEqual(r.global.errors.map((e) => e.code), ['keys-flattened']);
        assert.ok(/chelle/.test(r.global.errors[0].text) && /une seule clé/.test(r.global.errors[0].text), r.global.errors[0].text);
    });

    test('layout check : keys-flattened : la position est jugée comme un seul canal, séparée ou non, d\'un côté ou de l\'autre', () => {
        const { src, dst } = pair();
        const { call } = host();
        const run = () => call('check', { compId: DST, sourceCompId: SRC, times: [1], resetSource: true });
        // (b) X séparé et animé dans Src, Position unifiée sans clé dans Dst : aplatie, une seule ligne
        src.L(src.st.txt).position.dimensionsSeparated = true;
        src.L(src.st.txt).transform.property('ADBE Position_0').setValueAtTime(0, 100);
        src.L(src.st.txt).transform.property('ADBE Position_0').setValueAtTime(1, 500);
        let r = run();
        assert.deepEqual(r.global.errors.map((e) => e.code), ['keys-flattened']);
        assert.ok(/position X/.test(r.global.errors[0].text), r.global.errors[0].text);
        assert.strictEqual(r.totals.errors, 1);
        // Dst séparée aussi, mais Y animé seulement : le canal bouge, rien n'est aplati
        dst.L(dst.st.txt).position.dimensionsSeparated = true;
        dst.L(dst.st.txt).transform.property('ADBE Position_1').setValueAtTime(0, 100);
        dst.L(dst.st.txt).transform.property('ADBE Position_1').setValueAtTime(1, 140);
        dst.L(dst.st.txt).transform.property('ADBE Position_0').setValue(100);
        assert.deepEqual(run().global.errors, [], 'les deux séparées, le mouvement existe dans la cible');
        // Dst séparée sans aucune clé : aplatie
        dst.L(dst.st.txt).transform.property('ADBE Position_1').removeKey(2);
        dst.L(dst.st.txt).transform.property('ADBE Position_1').removeKey(1);
        r = run();
        assert.deepEqual(r.global.errors.map((e) => e.code), ['keys-flattened'], 'séparée des deux côtés, cible immobile');
        assert.ok(/position X/.test(r.global.errors[0].text));
    });

    test('layout check : keys-flattened : Position unifiée animée dans Src, séparée avec X animé dans Dst : rien', () => {
        const { src, dst } = pair();
        const { call } = host();
        src.L(src.st.txt).position.setValueAtTime(0, [0, 100]);
        src.L(src.st.txt).position.setValueAtTime(1, [200, 100]);
        dst.L(dst.st.txt).position.dimensionsSeparated = true;
        dst.L(dst.st.txt).transform.property('ADBE Position_0').setValueAtTime(0, 100);
        dst.L(dst.st.txt).transform.property('ADBE Position_0').setValueAtTime(1, 300);
        dst.L(dst.st.txt).transform.property('ADBE Position_1').setValue(100);
        const r = call('check', CHECK);
        assert.deepEqual(r.global.errors, []);
        assert.strictEqual(r.totals.errors, 0);
    });

    test('layout check : source-changed : une clé de Src modifiée entre deux appels ; plus rien avec resetSource', () => {
        const { src, dst } = pair();
        const { call } = host();
        for (const side of [src, dst]) {
            side.L(side.st.txt).position.setValueAtTime(0, [100, 100]);
            side.L(side.st.txt).position.setValueAtTime(1, [120, 100]);
        }
        assert.strictEqual(call('check', CHECK).totals.errors, 0, 'premier contrôle : l\'empreinte est gardée');
        assert.deepEqual(call('check', CHECK).global.errors, [], 'rien n\'a changé');
        src.L(src.st.txt).position.setValueAtKey(2, [130, 100]);
        const r = call('check', CHECK);
        assert.deepEqual(r.global.errors.map((e) => e.code), ['source-changed']);
        assert.ok(/Src/.test(r.global.errors[0].text) && /resetSource/.test(r.global.errors[0].text), r.global.errors[0].text);
        assert.strictEqual(call('check', CHECK).global.errors.length, 1, 'tant qu\'on ne la reprend pas, le signalement reste');
        const reset = call('check', Object.assign({ resetSource: true }, CHECK));
        assert.deepEqual(reset.global.errors, [], 'resetSource : la source actuelle devient la référence');
        assert.deepEqual(call('check', CHECK).global.errors, []);
    });

    test('layout check : une expression de Src dont la valeur change avec comp.time ne déclenche pas source-changed', () => {
        const { src } = pair();
        const { call } = host();
        src.st.txt.transform.children.find((c) => c.matchName === 'ADBE Position').exprFn = (t) => [src.comp.time * 10 + t, 100];
        src.L(src.st.txt).position.expression = 'wiggle(2, 10)';
        assert.strictEqual(call('check', CHECK).global.errors.length, 0);
        src.comp.time = 4.2;
        assert.deepEqual(call('check', CHECK).global.errors, [], 'la tête de lecture a bougé, pas la source');
        src.L(src.st.txt).position.expression = 'wiggle(5, 10)';
        assert.deepEqual(call('check', CHECK).global.errors.map((e) => e.code), ['source-changed'], 'le texte de l\'expression, lui, compte');
    });

    test('layout check : calque ajouté dans Dst sans jumeau, calque hors cadre sans jumeau : aucune erreur de comparaison', () => {
        const { dst } = pair();
        const { call } = host();
        dst.comp.addLayer('NOUVEAU', { rect: rectOf(100, 100) });
        const out = dst.comp.addLayer('HORS', { rect: rectOf(100, 100) });
        dst.comp.layer(dst.comp.layers.indexOf(out) + 1).position.setValue([2000, 2000]);
        const r = call('check', CHECK);
        assert.strictEqual(r.totals.errors, 0);
        assert.deepEqual(r.instants[0].errors, []);
    });

    test('layout check : deux calques « FOND_TXT » sont mariés dans l\'ordre de la pile', () => {
        const extra = (comp, st) => {
            st.f1 = comp.addLayer('FOND_TXT', { rect: rectOf(comp.width, 1080) });
            st.f2 = comp.addLayer('FOND_TXT', { rect: rectOf(100, 100) });
        };
        const { src, dst } = pair(extra);
        const { call } = host();
        // Calibrage P5 : cover-lost demande un cadre vraiment découvert ; FOND (plein cadre) est éteint des deux côtés pour que seul FOND_TXT couvre
        for (const side of [src, dst]) side.L(side.st.fond).enabled = false;
        assert.strictEqual(call('check', CHECK).totals.errors, 0, 'plein cadre avec plein cadre, petit avec petit');
        dst.st.f1.rect = rectOf(500, 1080);                                // le premier doublon perd son plein cadre
        const r = call('check', CHECK);
        assert.deepEqual(codesAt(r, 0), ['cover-lost']);
        assert.strictEqual(r.instants[0].errors[0].layer.id, dst.st.f1.id, 'le premier de la cible se compare au premier de la source');
    });

    test('layout check : une précomposition et un calque 3D sont dans « unmeasured », sans erreur', () => {
        const extra = (comp, st) => {
            st.t3 = comp.addLayer('Titre 3D', { threeD: true });
            st.pre = comp.addLayer('Précomp', { source: new FakeComp(9, 'Précomp') });
        };
        const { dst } = pair(extra);
        const { call } = host();
        dst.comp.layer(dst.comp.layers.indexOf(dst.st.pre) + 1).position.setValue([5000, 5000]);
        const r = call('check', CHECK);
        assert.strictEqual(r.totals.errors, 0);
        assert.deepEqual(r.unmeasured, [
            { id: dst.st.t3.id, name: 'Titre 3D', why: '3D', scale: { source: [100, 100, 100], target: [100, 100, 100] } },
            { id: dst.st.pre.id, name: 'Précomp', why: 'précomposition', scale: { source: [100, 100], target: [100, 100] } }
        ]);
    });

    test('layout check : une entrée de « unmeasured » qui a un jumeau porte scale { source, target } (son échelle dans les deux comps au premier instant) ; sans jumeau ou sans source, pas de scale', () => {
        const extra = (comp, st) => { st.pre = comp.addLayer('Précomp', { source: new FakeComp(9, 'Précomp') }); };
        const { dst } = pair(extra);
        const { call } = host();
        const P = dst.comp.layer(dst.comp.layers.indexOf(dst.st.pre) + 1);
        P.scale.setValueAtTime(0, [100, 100]);
        P.scale.setValueAtTime(4, [20, 20]);
        const seul = dst.comp.addLayer('Seule 3D', { threeD: true });
        const r = call('check', { compId: DST, sourceCompId: SRC, times: [2, 3] });
        assert.deepEqual(r.unmeasured.find((u) => u.id === dst.st.pre.id).scale, { source: [100, 100], target: [60, 60] }, 'à 2 s, le premier instant');
        assert.ok(!('scale' in r.unmeasured.find((u) => u.id === seul.id)), 'sans jumeau : pas de scale');
        const alone = call('check', { compId: DST, times: [2] });
        assert.ok(alone.unmeasured.every((u) => !('scale' in u)), 'sans source : pas de scale');
    });

    test('layout check : totals = somme des listes (global + instants)', () => {
        const { src, dst } = pair();
        const { call } = host();
        src.L(src.st.fond).opacity.setValueAtTime(0, 0);
        src.L(src.st.fond).opacity.setValueAtTime(1, 100);
        dst.L(dst.st.txt).position.setValue([30, 100]);
        const r = call('check', { compId: DST, sourceCompId: SRC, times: [1, 2, 3] });
        assert.deepEqual(r.global.errors.map((e) => e.code), ['keys-flattened']);
        assert.deepEqual(r.instants.map((i) => i.time), [1, 2, 3]);
        assert.deepEqual(r.instants.map((i) => i.errors.length), [1, 1, 1]);
        assert.deepEqual(r.totals, { errors: 4, warnings: 0 });
        assert.deepEqual(r.global.warnings, []);
        assert.deepEqual(r.global.infos.map((i) => i.code), ['ratio', 'ratio', 'ratio'], 'les trois paires mesurables, une ligne de ratio chacune (jamais dans totals)');
        assert.deepEqual([r.instants[0].warnings, r.instants[0].infos], [[], []]);
    });

    test('layout check : sans sourceCompId, seuls les deux codes de texte existent', () => {
        const { src, dst } = pair((comp, st) => { st.logo = comp.addLayer('LOGO', { rect: rectOf(100, 100) }); });
        const { call } = host();
        src.L(src.st.fond).opacity.setValueAtTime(0, 0);
        src.L(src.st.fond).opacity.setValueAtTime(1, 100);
        dst.L(dst.st.logo).position.setValue([500, 1260]);
        dst.st.fond.rect = rectOf(900, 1080);
        dst.L(dst.st.band).position.setValue([50, 116]);
        dst.st.txt.rect = rectOf(200, 19);
        dst.comp.addLayer('NOUVEAU');
        const r = call('check', { compId: DST, times: [1] });
        assert.deepEqual(r.instants[0].errors, []);
        assert.deepEqual(r.global.errors, []);
        assert.deepEqual(r.instants[0].warnings, [], 'pas d\'avertissement de comparaison sans source');
        assert.deepEqual(r.global.infos, [], 'ni d\'information');
        assert.strictEqual(r.source, null);
    });

    test('layout check : sans « times », les instants de repos de scenes ; avec « times », exactement ceux-là', () => {
        pair();
        const { call } = host();
        const rests = call('scenes', { compId: DST }).scenes[0].moments[0].instants.rest;
        assert.deepEqual(call('check', { compId: DST }).instants.map((i) => i.time), rests);
        assert.deepEqual(call('check', { compId: DST, from: 2, to: 4 }).instants.map((i) => i.time), [3]);
        assert.deepEqual(call('check', { compId: DST, times: [7, 1.234, 7] }).instants.map((i) => i.time), [7, 1.234, 7], 'tels quels, dans l\'ordre donné');
    });

    test('layout check : les instants sont jugés chacun à son heure (calque présent seulement de 2 s à 3 s)', () => {
        const { dst } = pair();
        const { call } = host();
        dst.st.txt.inPoint = 2;
        dst.st.txt.outPoint = 3;
        dst.L(dst.st.txt).position.setValue([30, 100]);
        const r = call('check', { compId: DST, times: [1, 2.5, 4] });
        assert.deepEqual(r.instants.map((i) => i.errors.length), [0, 1, 0]);
    });

    test('layout check : même réponse quelle que soit la tête de lecture et la comp active', () => {
        const { src, dst } = pair();
        const { call } = host();
        dst.L(dst.st.txt).position.setValue([30, 100]);
        const first = call('check', CHECK);
        src.comp.time = 3.3;
        dst.comp.time = 6;
        const other = new FakeComp(600, 'Autre');
        app.project.items.push(other);
        app.project.activeItem = other;
        assert.deepEqual(call('check', CHECK), first);
    });

    test('layout check : refus clairs (composition inconnue, times vide ou invalide, trop d\'instants) ; sans compId la comp active', () => {
        pair();
        const { call, sandbox } = host();
        const bad = (args, re) => {
            const env = callHost(sandbox, 'layout', 'check', args);
            assert.strictEqual(env.ok, false);
            assert.ok(re.test(env.error.message), env.error.message);
        };
        bad({ compId: 999, times: [1] }, /Composition introuvable : 999/);
        bad({ compId: DST, sourceCompId: 998, times: [1] }, /Composition introuvable : 998/);
        bad({ compId: DST, times: [] }, /times/);
        bad({ compId: DST, times: [1, 'abc'] }, /times/);
        bad({ compId: DST, times: 3 }, /times/);
        const many = []; for (let k = 0; k < 401; k++) many.push(k * 0.01);
        bad({ compId: DST, times: many }, /times|instants/);
        assert.strictEqual(call('check', { times: [1] }).comp.id, DST, 'la comp active par défaut');
        app.project.activeItem = null;
        bad({ times: [1] }, /Aucune composition active/);
    });

    test('layout check : lecture seule : rien n\'est écrit dans le projet, hors la mémoire de session $.global', () => {
        const { src, dst } = pair();
        const { call, sandbox } = host();
        const snap = () => JSON.stringify([src.comp.layers.map((s) => [s.name, s.inPoint, s.outPoint, s.transform.children.map((c) => [c.value, c.keys.length])]),
            dst.comp.layers.map((s) => [s.name, s.inPoint, s.outPoint, s.transform.children.map((c) => [c.value, c.keys.length])])]);
        const before = snap();
        call('check', CHECK);
        call('check', Object.assign({ resetSource: true }, CHECK));
        assert.strictEqual(snap(), before);
        assert.strictEqual(typeof sandbox.__siminiSourcePrint[SRC], 'string', '$.global est le contexte global');
    });

    // ------------------------------------------------------------------------
    //  check : avertissements (par instant) et informations (globales)
    // ------------------------------------------------------------------------

    const warnCodes = (r, i) => r.instants[i].warnings.map((w) => w.code);
    const infosOf = (r, code) => r.global.infos.filter((w) => w.code === code);
    /** Le contrôle de CHECK en reprenant la source actuelle comme référence (le test retouche la source). */
    const again = (call, extra) => call('check', Object.assign({ resetSource: true }, CHECK, extra));

    test('layout check : text-small : texte à 38 % de la hauteur de son jumeau : avertissement ; à 65 % ou 60 % pile : rien ; textMinRatio règle le seuil', () => {
        const { dst } = pair();
        const { call } = host();
        dst.st.txt.rect = rectOf(200, 19);
        let r = call('check', CHECK);
        assert.deepEqual(warnCodes(r, 0), ['text-small']);
        const w = r.instants[0].warnings[0];
        assert.deepEqual(w.layer, { id: dst.st.txt.id, name: 'TXT' });
        assert.deepEqual(w.px, { source: 50, target: 19 });
        assert.ok(/TXT/.test(w.text) && /38 %/.test(w.text) && /19/.test(w.text) && /50/.test(w.text) && /60 %/.test(w.text), w.text);
        assert.deepEqual(r.totals, { errors: 0, warnings: 1 }, 'un avertissement n\'est pas une erreur');
        dst.st.txt.rect = rectOf(200, 32.5);
        assert.deepEqual(warnCodes(call('check', CHECK), 0), [], '65 % : assez grand');
        dst.st.txt.rect = rectOf(200, 30);
        assert.deepEqual(warnCodes(call('check', CHECK), 0), [], '60 % pile : le seuil n\'est pas dépassé');
        dst.st.txt.rect = rectOf(200, 32.5);
        assert.deepEqual(warnCodes(call('check', Object.assign({ textMinRatio: 0.7 }, CHECK)), 0), ['text-small'], 'seuil relevé à 70 %');
        dst.st.txt.rect = rectOf(200, 19);
        assert.deepEqual(warnCodes(call('check', Object.assign({ textMinRatio: 0.3 }, CHECK)), 0), [], 'seuil baissé à 30 %');
    });

    test('layout check : edge-lost : deux textes alignés à gauche (100) dans Src, à 56 et 97 dans Dst : avertissement ; à 8 px près : rien ; bords droits aussi', () => {
        const extra = (comp, st) => { st.txt2 = comp.addLayer('TXT2', { kind: 'text', text: 'Deux', rect: rectOf(150, 50) }); };
        const { src, dst } = pair(extra);
        const { call } = host();
        const place = (side, x1, x2) => {
            side.L(side.st.txt).position.setValue([x1, 100]);
            side.L(side.st.txt2).position.setValue([x2, 200]);
        };
        place(src, 100, 100);                                  // bords gauches à 100 ; bords droits à 300 et 250 : pas alignés
        place(dst, 56, 97);
        let r = call('check', CHECK);
        assert.deepEqual(warnCodes(r, 0), ['edge-lost']);
        const w = r.instants[0].warnings[0];
        assert.deepEqual(w.layer, { id: dst.st.txt.id, name: 'TXT' }, 'le plus écarté de la moyenne ; à égalité, le plus haut de la pile');
        assert.deepEqual(w.px, { side: 'left', source: 0, target: 41 });
        assert.ok(/TXT/.test(w.text) && /TXT2/.test(w.text) && /gauche/.test(w.text) && /41/.test(w.text), w.text);
        assert.strictEqual(r.totals.errors, 0);
        place(dst, 100, 108);
        assert.deepEqual(warnCodes(again(call), 0), [], 'écart de 8 px : toléré');
        place(dst, 100, 109);
        assert.deepEqual(warnCodes(again(call), 0), ['edge-lost'], 'écart de 9 px');
        place(src, 100, 150);                                  // maintenant les bords DROITS sont alignés (300 et 300)
        place(dst, 100, 110);                                  // droits : 300 et 260
        r = again(call);
        assert.deepEqual(warnCodes(r, 0), ['edge-lost']);
        assert.deepEqual(r.instants[0].warnings[0].px, { side: 'right', source: 0, target: 40 });
        assert.ok(/droite/.test(r.instants[0].warnings[0].text), r.instants[0].warnings[0].text);
        place(src, 100, 200);                                  // plus aucun bord commun dans la source : rien à perdre
        place(dst, 56, 97);
        assert.deepEqual(warnCodes(again(call), 0), [], 'des bords non alignés dans la source ne forment pas un groupe');
    });

    test('layout check : hierarchy-inverted : « 1 000 » plus grand que « 1 » dans Src, plus petit dans Dst : avertissement', () => {
        const extra = (comp, st) => {
            st.mille = comp.addLayer('MILLE', { kind: 'text', text: '1 000', rect: rectOf(200, 100) });
            st.un = comp.addLayer('UN', { kind: 'text', text: '1', rect: rectOf(200, 60) });
        };
        const { src, dst } = pair(extra);
        const { call } = host();
        for (const side of [src, dst]) {
            side.L(side.st.mille).position.setValue([100, 300]);
            side.L(side.st.un).position.setValue([100, 500]);
        }
        dst.st.mille.rect = rectOf(200, 65);
        dst.st.un.rect = rectOf(200, 70);
        let r = call('check', CHECK);
        assert.deepEqual(warnCodes(r, 0), ['hierarchy-inverted']);
        const w = r.instants[0].warnings[0];
        assert.deepEqual(w.layer, { id: dst.st.mille.id, name: 'MILLE' }, 'la ligne nomme le plus grand de la source');
        assert.deepEqual(w.px, { source: 1.67, target: 0.93 });
        assert.ok(/MILLE/.test(w.text) && /UN/.test(w.text) && /100/.test(w.text) && /60/.test(w.text) && /65/.test(w.text) && /70/.test(w.text), w.text);
        assert.strictEqual(r.totals.errors, 0);
        dst.st.mille.rect = rectOf(200, 80);
        assert.deepEqual(warnCodes(call('check', CHECK), 0), [], 'l\'ordre est gardé');
        dst.st.mille.rect = rectOf(200, 70);
        assert.deepEqual(warnCodes(call('check', CHECK), 0), [], 'égaux dans la cible : pas inversés');
        dst.st.mille.rect = rectOf(200, 65);
        src.st.un.rect = rectOf(200, 95);                      // 100 contre 95 : pas plus de 1,1 ×, aucune hiérarchie à garder
        assert.deepEqual(warnCodes(again(call), 0), []);
    });

    test('layout check : text-covered : image au-dessus couvrant 60 % du texte dans Dst, 0 % dans Src : avertissement ; même couverture des deux côtés : rien', () => {
        const extra = (comp, st) => { st.img = comp.addLayer('IMG', { rect: rectOf(120, 50) }); };
        const { src, dst } = pair(extra);
        const { call } = host();
        for (const side of [src, dst]) side.L(side.st.img).moveBefore(side.L(side.st.txt));      // l'image passe au-dessus du texte
        src.L(src.st.img).position.setValue([800, 500]);
        dst.L(dst.st.img).position.setValue([100, 100]);                                        // 120 × 50 sur 200 × 50 : 60 %
        let r = call('check', CHECK);
        assert.deepEqual(warnCodes(r, 0), ['text-covered']);
        const w = r.instants[0].warnings[0];
        assert.deepEqual(w.layer, { id: dst.st.txt.id, name: 'TXT' });
        assert.deepEqual(w.px, { source: 0, target: 60 });
        assert.ok(/TXT/.test(w.text) && /IMG/.test(w.text) && /60 % par/.test(w.text) && /\(0 % dans/.test(w.text), w.text);
        assert.strictEqual(r.totals.errors, 0);
        src.L(src.st.img).position.setValue([100, 100]);
        assert.deepEqual(warnCodes(again(call), 0), [], 'même couverture dans Src : rien de nouveau');
        src.L(src.st.img).position.setValue([800, 500]);
        dst.st.img.rect = rectOf(50, 50);                                                       // 25 % : la hausse n\'est pas plus grande que 25 points
        assert.deepEqual(warnCodes(again(call), 0), []);
        dst.st.img.rect = rectOf(60, 50);                                                       // 30 %
        assert.deepEqual(warnCodes(again(call), 0), ['text-covered']);
        dst.st.img.rect = rectOf(120, 50);
        dst.L(dst.st.img).moveToEnd();                                                          // sous le texte : ne le couvre plus
        assert.deepEqual(warnCodes(again(call), 0), [], 'un calque sous le texte ne le couvre pas');
    });

    test('layout check : element-cut : tablette entière dans Src et coupée à 55 % dans Dst : avertissement ; coupe de 2 % ou moins : rien ; texte et source déjà coupée exclus', () => {
        const extra = (comp, st) => { st.tab = comp.addLayer('TABLETTE', { rect: rectOf(400, 300) }); };
        const { src, dst } = pair(extra);
        const { call } = host();
        src.L(src.st.tab).position.setValue([900, 300]);                                        // [900 ; 1300] dans les 1920 de Src
        dst.L(dst.st.tab).position.setValue([900, 300]);                                        // les 1080 de Dst coupent à 1080 : 220 px sur 400
        let r = call('check', CHECK);
        assert.deepEqual(warnCodes(r, 0), ['element-cut']);
        const w = r.instants[0].warnings[0];
        assert.deepEqual(w.layer, { id: dst.st.tab.id, name: 'TABLETTE' });
        assert.deepEqual(w.px, { left: 0, top: 0, right: 220, bottom: 0 });
        assert.ok(/TABLETTE/.test(w.text) && /55 %/.test(w.text) && /220/.test(w.text) && /droite/.test(w.text), w.text);
        assert.strictEqual(r.totals.errors, 0);
        dst.L(dst.st.tab).position.setValue([686, 300]);                                        // 1086 : 6 px sur 400 = 1,5 %
        assert.deepEqual(warnCodes(call('check', CHECK), 0), [], 'sous 2 % : rien');
        dst.L(dst.st.tab).position.setValue([690, 300]);                                        // 10 px sur 400 = 2,5 %
        assert.deepEqual(warnCodes(call('check', CHECK), 0), ['element-cut']);
        dst.L(dst.st.tab).position.setValue([900, 300]);
        src.L(src.st.tab).position.setValue([1700, 300]);                                       // déjà coupée par le cadre de Src
        assert.deepEqual(warnCodes(again(call), 0), [], 'pas entière dans la source : la déclinaison n\'y est pour rien');
        src.L(src.st.tab).position.setValue([900, 300]);
        dst.L(dst.st.txt).position.setValue([900, 100]);                                        // un texte coupé est une affaire d'erreurs, pas d'element-cut
        assert.deepEqual(warnCodes(again(call), 0), ['element-cut'], 'seule la tablette');
    });

    test('layout check : layer-added : un nul « TEXTE » et un calque ajoutés dans Dst : informations globales ; un calque éteint ou apparié : rien', () => {
        const { dst } = pair();
        const { call } = host();
        assert.deepEqual(infosOf(call('check', CHECK), 'layer-added'), [], 'tous les calques ont leur jumeau');
        const nul = dst.comp.addLayer('TEXTE', { nullLayer: true });
        const neuf = dst.comp.addLayer('NOUVEAU', { rect: rectOf(100, 100) });
        dst.comp.addLayer('ETEINT', { enabled: false });
        const r = call('check', CHECK);
        const added = infosOf(r, 'layer-added');
        assert.deepEqual(added.map((l) => l.layer), [{ id: nul.id, name: 'TEXTE' }, { id: neuf.id, name: 'NOUVEAU' }]);
        assert.ok(/TEXTE/.test(added[0].text) && /nul/.test(added[0].text) && /Src/.test(added[0].text), added[0].text);
        assert.strictEqual(r.totals.errors, 0);
        assert.deepEqual(r.totals, { errors: 0, warnings: 0 }, 'une information ne compte nulle part dans totals');
        assert.deepEqual(r.global.warnings, []);
    });

    test('layout check : timing-moved : outPoint rallongé de 0,4 s : information globale ; sous une demi-image : rien ; une seule ligne par calque', () => {
        const { src, dst } = pair();
        const { call } = host();
        src.st.txt.outPoint = 5;
        dst.st.txt.outPoint = 5.4;
        let r = call('check', CHECK);
        let moved = infosOf(r, 'timing-moved');
        assert.strictEqual(moved.length, 1);
        assert.deepEqual(moved[0].layer, { id: dst.st.txt.id, name: 'TXT' });
        assert.deepEqual(moved[0].px, { inPoint: 0, outPoint: 0.4, keys: 0 });
        assert.ok(/TXT/.test(moved[0].text) && /sortie/.test(moved[0].text) && /0\.4/.test(moved[0].text) && /5 s/.test(moved[0].text), moved[0].text);
        assert.ok(!/entrée/.test(moved[0].text) && !/clé/.test(moved[0].text), moved[0].text);
        assert.strictEqual(r.totals.errors, 0);
        dst.st.txt.outPoint = 5.01;                                                             // une image = 0,04 s : 0,01 s est sous la demi-image
        assert.deepEqual(infosOf(again(call), 'timing-moved'), []);
        dst.st.txt.outPoint = 5.03;
        assert.strictEqual(infosOf(again(call), 'timing-moved').length, 1, '0,03 s : plus d\'une demi-image');
        dst.st.txt.outPoint = 5;
        dst.st.txt.inPoint = 0.03;                                                              // reste jumeau (moins d'une image), mais plus que la demi-image
        moved = infosOf(again(call), 'timing-moved');
        assert.strictEqual(moved.length, 1);
        assert.ok(/entrée/.test(moved[0].text) && !/sortie/.test(moved[0].text), moved[0].text);
        src.L(src.st.txt).scale.setValueAtTime(0, [50, 50]);
        src.L(src.st.txt).scale.setValueAtTime(1, [100, 100]);
        dst.L(dst.st.txt).scale.setValueAtTime(0, [50, 50]);
        dst.L(dst.st.txt).scale.setValueAtTime(1.5, [100, 100]);                                // la deuxième clé arrive 0,5 s plus tard
        dst.st.txt.outPoint = 5.4;
        r = again(call);
        moved = infosOf(r, 'timing-moved');
        assert.strictEqual(moved.length, 1, 'une seule ligne pour le calque, tout y est dit');
        assert.ok(/entrée/.test(moved[0].text) && /sortie/.test(moved[0].text) && /échelle/.test(moved[0].text), moved[0].text);
        assert.strictEqual(moved[0].px.keys, 1);
        assert.deepEqual(r.global.errors, [], 'l\'animation vit toujours : pas de keys-flattened');
    });

    test('layout check : ratio : hauteur cible / hauteur source au premier instant où les deux se voient, arrondi à 0,01', () => {
        const { src, dst } = pair();
        const { call } = host();
        dst.st.txt.rect = rectOf(200, 33);
        let r = call('check', CHECK);
        let ratios = infosOf(r, 'ratio');
        assert.deepEqual(ratios.map((l) => l.layer.name), ['TXT', 'BANDEAU', 'FOND'], 'une ligne par paire mesurable, dans la pile de la cible');
        assert.deepEqual(ratios[0].px, { ratio: 0.66, source: 50, target: 33, time: 1 });
        assert.ok(/TXT/.test(ratios[0].text) && /0\.66/.test(ratios[0].text) && /33/.test(ratios[0].text) && /50/.test(ratios[0].text), ratios[0].text);
        assert.strictEqual(ratios[1].px.ratio, 1);
        // le texte n'arrive qu'à 2 s ; sa taille fond de 100 % à 50 % entre 0 s et 5 s dans Dst : premier instant commun = 3 s (70 %)
        src.st.txt.inPoint = 2;
        dst.st.txt.inPoint = 2;
        dst.st.txt.rect = rectOf(200, 50);
        dst.L(dst.st.txt).scale.setValueAtTime(0, [100, 100]);
        dst.L(dst.st.txt).scale.setValueAtTime(5, [50, 50]);
        r = call('check', { compId: DST, sourceCompId: SRC, times: [4, 3, 1], resetSource: true });
        ratios = infosOf(r, 'ratio').filter((l) => l.layer.name === 'TXT');
        assert.strictEqual(ratios.length, 1, 'une ligne par paire, pas par instant');
        assert.deepEqual(ratios[0].px, { ratio: 0.7, source: 50, target: 35, time: 3 });
        r = call('check', { compId: DST, sourceCompId: SRC, times: [1], resetSource: true });
        assert.deepEqual(infosOf(r, 'ratio').map((l) => l.layer.name), ['BANDEAU', 'FOND'], 'jamais visibles ensemble : pas de ratio');
        assert.strictEqual(r.totals.errors, 0);
    });

    test('layout check : un calque 3D ou une précomposition ne prend part à aucun code de boîte ; timing-moved et layer-added s\'appliquent encore', () => {
        const extra = (comp, st) => { st.t3 = comp.addLayer('T3D', { kind: 'text', text: 'Trois', threeD: true, rect: rectOf(200, 50) }); };
        const { src, dst } = pair(extra);
        const { call } = host();
        dst.st.t3.rect = rectOf(200, 5);                                                        // minuscule : sans boîte mesurée, rien ne le dit
        src.st.t3.outPoint = 5;
        dst.st.t3.outPoint = 5.4;
        const pre = dst.comp.addLayer('PRE', { source: new FakeComp(9, 'Précomp') });
        const r = call('check', CHECK);
        assert.deepEqual(warnCodes(r, 0), []);
        assert.deepEqual(infosOf(r, 'ratio').map((l) => l.layer.name), ['TXT', 'BANDEAU', 'FOND'], 'le 3D n\'a pas de ratio');
        assert.deepEqual(infosOf(r, 'timing-moved').map((l) => l.layer.name), ['T3D']);
        assert.deepEqual(infosOf(r, 'layer-added').map((l) => l.layer), [{ id: pre.id, name: 'PRE' }]);
        assert.deepEqual(r.totals, { errors: 0, warnings: 0 });
    });

    test('layout check : totals.warnings = somme des avertissements de tous les instants ; les infos et les erreurs ne s\'y mêlent pas', () => {
        const { dst } = pair();
        const { call } = host();
        dst.st.txt.rect = rectOf(200, 19);
        dst.L(dst.st.txt).position.setValue([30, 100]);                                         // aussi une erreur par instant
        const r = call('check', { compId: DST, sourceCompId: SRC, times: [1, 2, 3] });
        assert.deepEqual(r.instants.map((i) => [i.errors.length, i.warnings.length, i.infos.length]), [[1, 1, 0], [1, 1, 0], [1, 1, 0]]);
        assert.deepEqual(r.global.warnings, []);
        assert.ok(r.global.infos.length > 0);
        assert.deepEqual(r.totals, { errors: 3, warnings: 3 });
    });

    test('layout check : compId égal à sourceCompId refusé : comparer une comp à elle-même ne dit rien', () => {
        pair();
        const { sandbox } = host();
        const env = callHost(sandbox, 'layout', 'check', { compId: DST, sourceCompId: DST, times: [1] });
        assert.strictEqual(env.ok, false);
        assert.ok(/sourceCompId/.test(env.error.message) && /même/.test(env.error.message) && /Dst/.test(env.error.message), env.error.message);
    });

    test('layout check : background-detached : un fond qui couvre 95 % du cadre de Src n\'est pas pris pour le fond du texte, un bandeau si', () => {
        const { src, dst } = pair();
        const { call } = host();
        for (const side of [src, dst]) side.L(side.st.band).enabled = false;                    // plus de bandeau : il ne reste que FOND
        src.st.fond.rect = rectOf(1824, 1080);                                                  // 95 % de 1920 × 1080 : sous le texte, mais pas un bandeau
        dst.L(dst.st.fond).position.setValue([900, 0]);                                         // et il ne tient plus le texte dans Dst
        assert.deepEqual(codesAt(call('check', CHECK), 0), [], 'un fond de 95 % n\'est pas un bandeau : rien n\'est détaché');
        for (const side of [src, dst]) side.L(side.st.band).enabled = true;
        dst.L(dst.st.band).position.setValue([50, 116]);                                        // le bandeau, lui, décolle
        const r = again(call);
        assert.deepEqual(codesAt(r, 0), ['background-detached']);
        assert.strictEqual(r.instants[0].errors[0].layer.id, dst.st.band.id, 'le bandeau, pas le fond');
    });

    test('layout check : background-detached : avec deux bandeaux qui tiennent le texte, le plus petit est pris', () => {
        const extra = (comp, st) => { st.large = comp.addLayer('GRAND', { rect: rectOf(600, 300) }); };
        const { src, dst } = pair(extra);
        const { call } = host();
        for (const side of [src, dst]) side.L(side.st.large).position.setValue([0, 0]);         // [0 ; 600] × [0 ; 300] : contient le texte aussi
        dst.L(dst.st.large).position.setValue([400, 700]);                                      // le grand bandeau part ailleurs
        assert.deepEqual(codesAt(call('check', CHECK), 0), [], 'le petit bandeau tient toujours le texte : le plus petit est celui qui compte');
        dst.L(dst.st.large).position.setValue([0, 0]);
        dst.L(dst.st.band).position.setValue([50, 116]);                                        // le petit part, le grand reste
        const r = again(call);
        assert.deepEqual(codesAt(r, 0), ['background-detached']);
        assert.strictEqual(r.instants[0].errors[0].layer.id, dst.st.band.id, 'c\'est le petit bandeau, même si le grand tient encore le texte');
    });

    test('mcp layout : relais vers layout.check, même réponse', () => {
        const { dst } = pair();
        const { call, sandbox } = host();
        dst.L(dst.st.txt).position.setValue([30, 100]);
        const viaMcp = callHost(sandbox, 'mcp', 'layout', CHECK);
        assert.strictEqual(viaMcp.ok, true, viaMcp.error && viaMcp.error.message);
        assert.deepEqual(viaMcp.data, call('check', CHECK));
        const bad = callHost(sandbox, 'mcp', 'layout', { compId: 999 });
        assert.strictEqual(bad.ok, false);
        assert.ok(/Composition introuvable/.test(bad.error.message));
    });

    test('mcp scenes : relais vers l\'outil layout, même réponse', () => {
        filmScene();
        const { call, sandbox } = host();
        const viaMcp = callHost(sandbox, 'mcp', 'scenes', { compId: 500 });
        assert.strictEqual(viaMcp.ok, true, viaMcp.error && viaMcp.error.message);
        assert.deepEqual(viaMcp.data, call('scenes', { compId: 500 }));
        const bad = callHost(sandbox, 'mcp', 'scenes', { compId: 999 });
        assert.strictEqual(bad.ok, false);
        assert.ok(/Composition introuvable/.test(bad.error.message));
    });

    // ------------------------------------------------------------------------
    //  Vague de corrections après la relecture d'ensemble
    // ------------------------------------------------------------------------

    /** Paire Src / Dst avec un LOGO (100 × 100 en [500 ; 500]) des deux côtés. */
    function pairWithLogo() {
        const p = pair((comp, st) => { st.logo = comp.addLayer('LOGO', { rect: rectOf(100, 100) }); });
        for (const side of [p.src, p.dst]) side.L(side.st.logo).position.setValue([500, 500]);
        return p;
    }
    const warnsOf = (r, i, code) => r.instants[i].warnings.filter((w) => w.code === code);

    test('layout check : layer-missing (avertissement global) : un calque de Src sans jumeau dans Dst, image ou texte ; un nul aussi ; rien si tout est là', () => {
        const { src, dst } = pairWithLogo();
        const { call } = host();
        assert.deepEqual(call('check', CHECK).global.warnings, [], 'tout est là');
        dst.comp.layers.splice(dst.comp.layers.indexOf(dst.st.logo), 1);
        let r = again(call);
        assert.deepEqual(r.global.warnings.map((w) => [w.code, w.layer.name]), [['layer-missing', 'LOGO']]);
        assert.strictEqual(r.global.warnings[0].layer.id, src.st.logo.id, 'le calque de la source');
        assert.ok(/LOGO/.test(r.global.warnings[0].text) && /Src/.test(r.global.warnings[0].text) && /Dst/.test(r.global.warnings[0].text), r.global.warnings[0].text);
        assert.deepEqual(r.totals, { errors: 0, warnings: 1 }, 'un avertissement, pas une erreur');
        dst.comp.layers.splice(dst.comp.layers.indexOf(dst.st.txt), 1);
        src.comp.addLayer('PILOTE', { nullLayer: true });
        r = again(call);
        assert.deepEqual(r.global.warnings.map((w) => w.layer.name), ['TXT', 'LOGO', 'PILOTE']);
        src.st.logo.enabled = false;
        assert.deepEqual(again(call).global.warnings.map((w) => w.layer.name), ['TXT', 'PILOTE'], 'un calque éteint dans la source ne compte pas');
    });

    test('layout check : layer-hidden (avertissement de l\'instant) : jumeau éteint, à l\'opacité 0, à l\'échelle 0 ou hors de sa durée dans Dst, alors qu\'il se voit dans Src', () => {
        const { src, dst } = pairWithLogo();
        const { call } = host();
        const hidden = () => warnsOf(again(call), 0, 'layer-hidden');
        assert.deepEqual(hidden(), []);
        dst.st.logo.enabled = false;
        let w = hidden();
        assert.deepEqual(w.map((l) => l.layer), [{ id: dst.st.logo.id, name: 'LOGO' }]);
        assert.ok(/LOGO/.test(w[0].text) && /éteint/.test(w[0].text), w[0].text);
        dst.st.logo.enabled = true;
        dst.L(dst.st.logo).opacity.setValue(0);
        assert.ok(/opacité/.test(hidden()[0].text), 'opacité 0');
        dst.L(dst.st.logo).opacity.setValue(100);
        dst.L(dst.st.logo).scale.setValue([0, 0]);
        assert.ok(/échelle/.test(hidden()[0].text), 'échelle 0');
        dst.L(dst.st.logo).scale.setValue([100, 100]);
        dst.st.logo.inPoint = 0.4;   // plus d'une image : jumeau gardé (seconde passe), absent à 0,2 s
        const r = call('check', { compId: DST, sourceCompId: SRC, times: [0.2, 1], resetSource: true });
        assert.deepEqual([warnsOf(r, 0, 'layer-hidden').length, warnsOf(r, 1, 'layer-hidden').length], [1, 0]);
        assert.ok(/durée/.test(warnsOf(r, 0, 'layer-hidden')[0].text));
        dst.st.logo.inPoint = 0;
        src.L(src.st.logo).position.setValue([500, 1500]);   // dans Src il est hors du cadre : rien à perdre
        dst.st.logo.enabled = false;
        assert.deepEqual(hidden(), []);
        dst.comp.layers.splice(dst.comp.layers.indexOf(dst.st.txt), 1);
        assert.deepEqual(warnsOf(again(call), 0, 'layer-hidden'), [], 'sans jumeau : layer-missing, pas layer-hidden');
    });

    test('layout check : jumeau gardé quand l\'entrée bouge de plus d\'une image (seconde passe, ordre de la pile) : keys-flattened vu, timing-moved dit le décalage, pas de layer-added', () => {
        const { src, dst } = pairWithLogo();
        const { call } = host();
        src.L(src.st.logo).scale.setValueAtTime(0, [0, 0]); src.L(src.st.logo).scale.setValueAtTime(1, [100, 100]);
        dst.L(dst.st.logo).scale.setValueAtTime(0, [80, 80]); dst.L(dst.st.logo).scale.setValueAtTime(1, [80, 80]);
        dst.st.logo.inPoint = 0.4;
        const r = call('check', CHECK);
        assert.deepEqual(r.global.errors.map((e) => [e.code, e.layer.name]), [['keys-flattened', 'LOGO']]);
        assert.deepEqual(infosOf(r, 'layer-added'), []);
        const moved = infosOf(r, 'timing-moved');
        assert.deepEqual(moved.map((l) => l.layer.name), ['LOGO']);
        assert.ok(/entrée/.test(moved[0].text) && /0\.4/.test(moved[0].text), moved[0].text);
        assert.deepEqual(r.global.warnings, [], 'pas de layer-missing non plus');
    });

    test('layout check : background-detached : une photo demi-cadre sous le texte (plus de 4 fois sa boîte) n\'est pas un bandeau', () => {
        const extra = (comp, st) => { st.photo = comp.addLayer('PHOTO', { rect: rectOf(900, 600) }); };
        const { src, dst } = pair(extra);
        const { call } = host();
        src.L(src.st.photo).position.setValue([0, 0]); src.L(src.st.txt).position.setValue([300, 500]); src.L(src.st.band).position.setValue([1500, 900]);
        dst.L(dst.st.photo).position.setValue([0, 0]); dst.L(dst.st.txt).position.setValue([300, 800]); dst.L(dst.st.band).position.setValue([700, 900]);
        const r = call('check', CHECK);
        assert.deepEqual(codesAt(r, 0), [], 'texte posé sous la photo : rien de détaché');
    });

    test('layout check : text-out-of-frame avec une source : pas levé si le jumeau sort aussi de son cadre, des mêmes côtés ; levé s\'il sort d\'un autre côté ou pas du tout', () => {
        const { src, dst } = pair();
        const { call } = host();
        src.L(src.st.txt).position.setValue([-400, 100]); dst.L(dst.st.txt).position.setValue([-400, 100]);
        assert.deepEqual(codesAt(call('check', CHECK), 0), [], 'garé à gauche des deux côtés');
        dst.L(dst.st.txt).position.setValue([100, 1060]);                                       // [1060 ; 1110] : coupé en bas, une part se voit
        assert.deepEqual(codesAt(again(call), 0), ['text-out-of-frame'], 'sort en bas ici, à gauche dans la source');
        // Calibrage P3 : les deux assertions suivantes portaient sur un texte entièrement dehors (x = −400), qui n'a plus de ligne
        // de texte ; elles le prennent maintenant coupé à moitié (x = −100). Avant : y = 1100 ci-dessus, x = −400 ci-dessous.
        src.L(src.st.txt).position.setValue([100, 100]);
        dst.L(dst.st.txt).position.setValue([-100, 100]);
        assert.ok(codesAt(again(call), 0).indexOf('text-out-of-frame') === 0, 'dans le cadre de la source : hors cadre ici (et bandeau détaché)');
        assert.deepEqual(codesAt(call('check', { compId: DST, times: [1] }), 0), ['text-out-of-frame'], 'sans source : toujours levé');
    });

    test('layout check : text-out-of-frame avec une source : tue seulement si la part du texte hors cadre ne dépasse pas celle de la source de plus de 0,10, sur chaque côté', () => {
        const { src, dst } = pair();
        const { call } = host();
        const raised = (srcX, dstX) => {
            src.L(src.st.txt).position.setValue([srcX, 100]); dst.L(dst.st.txt).position.setValue([dstX, 100]);
            return codesAt(again(call), 0).indexOf('text-out-of-frame') >= 0;
        };
        // texte de 200 px de large : −3 = 1,5 % dehors, −150 = 75 %
        assert.strictEqual(raised(-3, -150), true, 'source 3 px dehors, cible 150 px sur 200 dehors, du même côté : coupé, à dire');
        assert.strictEqual(raised(-400, -400), false, 'garé entièrement hors cadre des deux côtés : rien');
        assert.strictEqual(raised(-60, -70), false, 'source 30 % dehors, cible 35 % : dans la marge de 0,10');
        assert.strictEqual(raised(-60, -150), true, 'source 30 % dehors, cible 75 % : levé');
        assert.strictEqual(raised(-100, -190), true, 'source 50 %, cible 95 % : levé (45 points de plus)');
        assert.strictEqual(raised(-60, -80), false, 'source 30 %, cible 40 % : pile la marge, rien');
        assert.strictEqual(raised(-60, 1000), true, 'source dehors à gauche, cible dehors à droite : levé (autre côté)');
    });

    test('layout check : un texte visible sans boîte à un instant est listé dans unmeasured (« sans boîte », avec l\'instant), jamais en erreur', () => {
        const { dst } = pair((comp, st) => { st.casse = comp.addLayer('CASSE', { kind: 'text', text: 'Fragile', rectThrows: true }); });
        const { call } = host();
        const r = call('check', { compId: DST, times: [2, 1] });
        assert.deepEqual(r.unmeasured, [{ id: dst.st.casse.id, name: 'CASSE', why: 'sans boîte', time: 2 }], 'une entrée, au premier instant contrôlé où il manque');
        assert.strictEqual(r.totals.errors, 0);
    });

    test('layout check : approximate : calque sous cache par approche, texte animé par une animation de texte ; toujours contrôlés', () => {
        const { dst } = pair((comp, st) => {
            st.photo = comp.addLayer('PHOTO', { rect: rectOf(100, 100), trackMatte: 'ALPHA' });
            st.anim = comp.addLayer('ANIM', { kind: 'text', text: 'Lettres', rect: rectOf(200, 50), animators: 1 });
        });
        const { call } = host();
        dst.L(dst.st.anim).position.setValue([-10, 300]);
        const r = call('check', { compId: DST, times: [1] });
        assert.deepEqual(r.approximate, [
            { id: dst.st.photo.id, name: 'PHOTO', why: 'cache par approche' },
            { id: dst.st.anim.id, name: 'ANIM', why: 'animation de texte : lettres cachées non vues' },
        ]);
        assert.deepEqual(codesAt(r, 0), ['text-out-of-frame'], 'le texte animé reste contrôlé par sa boîte entière');
    });

    test('layout check : réponse : totals, unmeasured, approximate, partial avant global et instants ; infos: false retire les informations ; ratio court', () => {
        const { dst } = pair();
        const { call } = host();
        dst.st.txt.rect = rectOf(200, 33);
        const r = call('check', CHECK);
        const keys = Object.keys(r);
        for (const k of ['totals', 'unmeasured', 'approximate', 'partial']) {
            assert.ok(keys.indexOf(k) >= 0 && keys.indexOf(k) < keys.indexOf('global') && keys.indexOf(k) < keys.indexOf('instants'), k + ' : ' + keys.join(', '));
        }
        assert.strictEqual(r.partial, false);
        const ratio = infosOf(r, 'ratio')[0];
        assert.ok(ratio.text.length <= 60, 'ligne courte : ' + ratio.text);
        const bare = call('check', Object.assign({ infos: false }, CHECK));
        assert.deepEqual(bare.global.infos, []);
        assert.deepEqual(bare.instants.map((i) => i.infos), [[]]);
        assert.deepEqual(bare.totals, r.totals, 'les erreurs et avertissements restent');
    });

    test('layout check : times hors de [0, durée] refusés ; margin au-dessus de 0,5 refusée (c\'est une part)', () => {
        pair();
        const { sandbox } = host();
        const bad = (args, re) => {
            const env = callHost(sandbox, 'layout', 'check', args);
            assert.strictEqual(env.ok, false, JSON.stringify(args));
            assert.ok(re.test(env.error.message), env.error.message);
        };
        bad({ compId: DST, times: [99] }, /times.*99|99.*durée/);
        bad({ compId: DST, times: [1, -5] }, /-5/);
        bad({ compId: DST, times: [1], margin: 54 }, /0\.05 pour 5 %/);
        const ok = callHost(sandbox, 'layout', 'check', { compId: DST, times: [0, 10], margin: 0.5 });
        assert.strictEqual(ok.ok, true, 'les bornes sont permises');
    });

    test('layout scenes : un repos demande deux échantillons égaux et 0,3 s prouvées (0,24 s entre le premier et le dernier égal : pas de repos)', () => {
        const f = filmScene();
        // Calibrage P1 (arbitrage) : entrée seule changée, 100 px/s au lieu de 40 (la marge de 2 px ne peut plus étirer la pause de 0,24 s)
        moveWith(f.L(f.T1), (t) => [t < 1 ? 40 + t * 100 : (t <= 1.3 ? 140 : 140 + (t - 1.3) * 100), 100]);
        const { call } = host();
        const inst = call('scenes', { compId: 500, to: 4 }).scenes[0].moments[0].instants;
        assert.strictEqual(inst.moving, true, 'échantillons égaux de 1,04 à 1,28 s : 0,24 s prouvées');
        assert.strictEqual(inst.unproven, undefined);
    });

    test('layout scenes : un pas au-dessus de 0,15 s ne prouve aucun repos : moving et unproven, le repos tient le milieu', () => {
        const f = filmScene();
        moveWith(f.L(f.T1), (t) => [100 + t * 40, 100]);
        const { call } = host();
        const inst = call('scenes', { compId: 500, step: 0.5 }).scenes[0].moments[0].instants;
        assert.deepEqual([inst.moving, inst.unproven, inst.rest], [true, true, [2]]);
        const still = call('scenes', { compId: 500, step: 0.5 }).scenes[1].moments[0].instants;
        assert.deepEqual([still.moving, still.unproven], [true, true], 'même immobile : rien n\'est prouvé à ce pas');
        const fine = call('scenes', { compId: 500 }).scenes[0].moments[0].instants;
        assert.deepEqual([fine.moving, fine.unproven], [true, undefined], 'pas par défaut : mouvement prouvé, pas « non prouvé »');
    });

    test('layout check : un instant tiré du milieu d\'un moment en mouvement porte moving: true ; capped et partial de scenes relayés', () => {
        const f = filmScene();
        moveWith(f.L(f.T1), (t) => [100 + t * 40, 100]);
        const { call } = host();
        const r = call('check', { compId: 500, to: 4 });
        assert.deepEqual(r.instants.map((i) => [i.time, i.moving]), [[2, true]]);
        assert.strictEqual(r.capped, false);
        assert.strictEqual(r.partial, false);
        const t = call('check', { compId: 500, times: [2] });
        assert.strictEqual(t.instants[0].moving, undefined, 'instant donné : rien à dire');
    });

    test('layout scenes : un calque 3D qui tourne sur Y, ou une caméra qui avance, empêche le repos pendant le mouvement (moment sans texte visible)', () => {
        const f = filmScene();
        // Calibrage P1 (arbitrage) : un moment AVEC texte se repose sur ses textes ; ce test garde la règle de tous les calques sur un moment sans texte visible
        f.L(f.T1).opacity.setValue(0);
        const tel = f.comp.addLayer('TEL', { threeD: true, outPoint: 4 });
        const rotY = f.L(tel).transform.property('ADBE Rotate Y');
        rotY.setValueAtTime(1, 0); rotY.setValueAtTime(2, 90);
        const { call } = host();
        let rest = call('scenes', { compId: 500, to: 4 }).scenes[0].moments[0].instants.rest;
        assert.strictEqual(rest.length, 2, 'avant et après la rotation : ' + rest);
        assert.ok(rest[0] < 1 && rest[1] > 2, String(rest));
        rotY.removeKey(2); rotY.removeKey(1);
        const cam = f.comp.addLayer('CAM', { kind: 'camera', threeD: true });
        const pos = f.L(cam).position;
        pos.setValueAtTime(1, [540, 540, -2000]); pos.setValueAtTime(2, [540, 540, -1500]);
        rest = call('scenes', { compId: 500, to: 4 }).scenes[0].moments[0].instants.rest;
        assert.ok(rest.length === 2 && rest[0] < 1 && rest[1] > 2, 'la caméra bouge avec un calque 3D visible : ' + rest);
        f.comp.layers.splice(f.comp.layers.indexOf(tel), 1);
        rest = call('scenes', { compId: 500, to: 4 }).scenes[0].moments[0].instants.rest;
        assert.strictEqual(rest.length, 1, 'sans calque 3D, la caméra ne change rien à l\'image');
    });

    test('layout scenes : une propriété de transformation illisible ne rend pas le calque figé : les autres restent lues, le repos se coupe au mouvement (moment sans texte visible)', () => {
        const f = filmScene();
        f.L(f.T1).opacity.setValue(0);                               // Calibrage P1 (arbitrage) : moment sans texte visible
        const tel = f.comp.addLayer('TEL', { threeD: true, outPoint: 4 });
        const t = f.L(tel).transform;
        t.property('ADBE Rotate Y')._state.valueThrows = true;       // illisible à tout instant
        const pos = f.L(tel).position;
        pos.setValueAtTime(1, [540, 540, 0]); pos.setValueAtTime(2, [540, 540, 500]);
        const { call } = host();
        const rest = call('scenes', { compId: 500, to: 4 }).scenes[0].moments[0].instants.rest;
        assert.ok(rest.length === 2 && rest[0] < 1 && rest[1] > 2, 'la Position bouge, bien que Rotation Y soit illisible : ' + rest);
    });

    test('layout scenes (P1) : texte immobile, calque 3D qui tourne ou caméra qui avance : un repos pris sur le texte, ambient: [true] ; rien d\'autre ne bouge : ambient: [false]', () => {
        const f = filmScene();
        const tel = f.comp.addLayer('TEL', { threeD: true, outPoint: 4 });
        const rotY = f.L(tel).transform.property('ADBE Rotate Y');
        rotY.setValueAtTime(1, 0); rotY.setValueAtTime(2, 90);
        const { call } = host();
        const at = () => call('scenes', { compId: 500, to: 4 }).scenes[0].moments[0].instants;
        let inst = at();
        assert.deepEqual([inst.rest, inst.ambient, inst.moving], [[2], [true], false], 'le 3D tourne, T1 ne bouge pas');
        rotY.removeKey(2); rotY.removeKey(1);
        const cam = f.comp.addLayer('CAM', { kind: 'camera', threeD: true });
        const pos = f.L(cam).position;
        pos.setValueAtTime(1, [540, 540, -2000]); pos.setValueAtTime(2, [540, 540, -1500]);
        inst = at();
        assert.deepEqual([inst.rest, inst.ambient, inst.moving], [[2], [true], false], 'la caméra avance, T1 ne bouge pas');
        f.comp.layers.splice(f.comp.layers.indexOf(cam), 1);
        inst = at();
        assert.deepEqual([inst.rest, inst.ambient, inst.moving], [[2], [false], false], 'rien d\'autre ne bouge');
    });

    test('layout scenes (P1) : fond à l\'échelle animée en continu, texte fixe : repos trouvé, pas moving, ambient vrai ; check le contrôle comme un repos', () => {
        const f = filmScene();
        const sc = f.L(f.F).scale;
        sc._state.exprFn = (t) => [100 + t * 5, 100 + t * 5];                // zoom continu par expression, sans clé
        sc.expression = 'value';
        const { call } = host();
        const inst = call('scenes', { compId: 500, to: 4 }).scenes[0].moments[0].instants;
        assert.deepEqual([inst.rest, inst.ambient, inst.moving], [[2], [true], false]);
        const r = call('check', { compId: 500, to: 4 });
        assert.deepEqual(r.instants.map((i) => [i.time, i.moving]), [[2, undefined]]);
    });

    test('layout scenes (P1) : texte qui dérive lentement (2 px/s) : repos à 2 px près ; texte qui file à 10 px/s : aucun repos, moving', () => {
        const f = filmScene();
        moveWith(f.L(f.T1), (t) => [100 + t * 2, 100]);                     // 1 px en 0,5 s
        const { call } = host();
        let inst = call('scenes', { compId: 500, to: 4 }).scenes[0].moments[0].instants;
        assert.strictEqual(inst.moving, false);
        assert.ok(inst.rest.length >= 1, String(inst.rest));
        assert.deepEqual(inst.ambient, inst.rest.map(() => false));
        // la comparaison se fait au premier échantillon de la plage : la dérive s'accumule et finit par couper (8 px sur 4 s)
        assert.ok(inst.rest.length >= 2, 'dérive cumulée : ' + inst.rest);
        moveWith(f.L(f.T1), (t) => [100 + t * 10, 100]);
        inst = call('scenes', { compId: 500, to: 4 }).scenes[0].moments[0].instants;
        assert.deepEqual([inst.rest, inst.moving, inst.ambient], [[2], true, undefined]);
    });

    test('layout scenes (P1) : un texte dont l\'opacité bouge de plus de 2 points n\'est pas au repos ; de 2 points ou moins, si', () => {
        const f = filmScene();
        const op = f.L(f.T1).opacity;
        op._state.exprFn = (t) => 100 - t * 1.5;                              // 6 points en 4 s : 0,3 s et plus à 2 points près
        op.expression = 'value';
        const { call } = host();
        let inst = call('scenes', { compId: 500, to: 4 }).scenes[0].moments[0].instants;
        assert.strictEqual(inst.moving, false);
        op._state.exprFn = (t) => 100 - t * 20;                               // 1,6 point par échantillon : jamais 0,3 s à 2 points près
        inst = call('scenes', { compId: 500, to: 4 }).scenes[0].moments[0].instants;
        assert.strictEqual(inst.moving, true);
    });

    /** Horloge injectée : chaque lecture avance d'une seconde. */
    function tickingClock(sandbox) {
        let ms = 0;
        sandbox.SIMINI.getTool('layout')._core.now = () => { ms += 1000; return ms; };
    }

    test('layout scenes : budgetSeconds dépassé (horloge injectée) : arrêt, capped, partial et until ; rien d\'annoncé après until', () => {
        filmScene();
        const { call, sandbox } = host();
        const full = call('scenes', { compId: 500 });
        assert.deepEqual([full.partial, full.until], [false, undefined]);
        tickingClock(sandbox);
        const r = call('scenes', { compId: 500, budgetSeconds: 5 });
        assert.deepEqual([r.capped, r.partial], [true, true]);
        assert.ok(typeof r.until === 'number' && r.until < 10, 'until : ' + r.until);
        for (const s of r.scenes) for (const m of s.moments) assert.ok(m.to <= r.until + 1e-9, m.to + ' > ' + r.until);
    });

    test('layout check : budget dépassé : les instants restants vont dans notChecked, partial ; aucun n\'est rendu propre sans contrôle', () => {
        const { dst } = pair();
        const { call, sandbox } = host();
        dst.L(dst.st.txt).position.setValue([30, 100]);
        tickingClock(sandbox);
        const times = [1, 2, 3, 4, 5, 6, 7, 8, 9];
        const r = call('check', { compId: DST, times, budgetSeconds: 5 });
        assert.strictEqual(r.partial, true);
        assert.ok(r.instants.length >= 1 && r.notChecked.length >= 1, JSON.stringify([r.instants.length, r.notChecked]));
        assert.deepEqual(r.instants.map((i) => i.time).concat(r.notChecked), times, 'contrôlés puis non contrôlés, dans l\'ordre');
        for (const i of r.instants) assert.strictEqual(i.errors.length, 1, 'chaque instant rendu a bien été contrôlé');
        assert.strictEqual(r.totals.errors, r.instants.length);
    });

    test('layout check et scenes : la nature d\'un calque est lue une fois par appel, pas à chaque instant', () => {
        pair();
        const { call, sandbox } = host();
        const labels = sandbox.SIMINI.getTool('labels')._core, orig = labels.layerType;
        let n = 0;
        labels.layerType = function (layer) { n++; return orig.call(this, layer); };
        const times = []; for (let k = 0; k < 40; k++) times.push(k * 0.2);
        call('check', { compId: DST, sourceCompId: SRC, times });
        assert.ok(n <= 6 * 6, 'lectures de nature pour 6 calques et 40 instants : ' + n);
        n = 0;
        call('scenes', { compId: DST });
        assert.ok(n <= 3 * 3, 'scenes : ' + n);
    });

    // ------------------------------------------------------------------------
    //  Calibrage sur la preuve dans After (P2 à P8)
    // ------------------------------------------------------------------------

    test('layout check (P2) : à un instant de repos, un texte coupé est une erreur ; au milieu d\'un moment moving, le même défaut sort en avertissement « (mesuré en mouvement) »', () => {
        const f = filmScene();
        const { call } = host();
        f.L(f.T1).position.setValue([-100, 100]);                                               // coupé de 100 px à gauche, immobile
        let r = call('check', { compId: 500, to: 4 });
        assert.ok(r.instants.length >= 1 && r.instants.every((i) => i.moving !== true), JSON.stringify(r.instants.map((i) => i.moving)));
        assert.deepEqual(codesAt(r, 0), ['text-out-of-frame']);
        assert.deepEqual(warnCodes(r, 0), []);
        moveWith(f.L(f.T1), (t) => [-180 + t * 40, 100]);                                       // passe par −100 à 2 s sans s'arrêter
        r = call('check', { compId: 500, to: 4 });
        assert.deepEqual(r.instants.map((i) => [i.time, i.moving]), [[2, true]]);
        assert.deepEqual(codesAt(r, 0), [], 'plus d\'erreur à un instant moving');
        assert.deepEqual(warnCodes(r, 0), ['text-out-of-frame'], 'même code, en avertissement');
        const w = r.instants[0].warnings[0];
        assert.ok(/sort du cadre/.test(w.text) && / \(mesuré en mouvement\)$/.test(w.text), w.text);
        assert.deepEqual(w.px, { left: 100, top: 0, right: 0, bottom: 0 });
        assert.deepEqual(r.totals, { errors: 0, warnings: 1 }, 'totals compte ce qui est rendu');
    });

    test('layout check (P2) : avec une source, les erreurs d\'un instant moving passent en avertissements ; les erreurs globales restent des erreurs', () => {
        const { src, dst } = pair();
        const { call } = host();
        src.L(src.st.band).opacity.setValueAtTime(0, 0);
        src.L(src.st.band).opacity.setValueAtTime(1, 100);                                     // keys-flattened (global)
        moveWith(dst.L(dst.st.txt), (t) => [-300 + t * 40, 100]);                               // à 5 s : −100, coupé et sorti de son bandeau
        const r = call('check', { compId: DST, sourceCompId: SRC });
        assert.deepEqual(r.instants.map((i) => [i.time, i.moving]), [[5, true]]);
        assert.deepEqual(r.global.errors.map((e) => e.code), ['keys-flattened']);
        assert.deepEqual(codesAt(r, 0), []);
        const demoted = r.instants[0].warnings.filter((w) => / \(mesuré en mouvement\)$/.test(w.text)).map((w) => w.code);
        assert.ok(demoted.indexOf('text-out-of-frame') >= 0 && demoted.indexOf('background-detached') >= 0, demoted.join(', '));
        assert.strictEqual(r.totals.errors, 1, 'seule l\'erreur globale');
        assert.strictEqual(r.totals.warnings, r.instants[0].warnings.length + r.global.warnings.length);
    });

    test('layout check (P3) : un texte entièrement hors du cadre dans la cible et dans la source (quantités et côtés différents) : aucune ligne de texte', () => {
        const { src, dst } = pair();
        const { call } = host();
        for (const side of [src, dst]) side.L(side.st.band).enabled = false;                    // sans bandeau : seules les lignes du texte
        src.L(src.st.txt).position.setValue([-400, 100]);                                       // [−400 ; −200] : dehors à gauche
        dst.L(dst.st.txt).position.setValue([100, 1300]);                                       // dehors en bas, de bien plus
        const r = call('check', CHECK);
        assert.deepEqual(codesAt(r, 0), []);
        assert.deepEqual(warnCodes(r, 0), []);
        assert.deepEqual(codesAt(call('check', { compId: DST, times: [1] }), 0), [], 'sans source non plus : rien ne se voit, rien à dire');
    });

    test('layout check (P3) : entièrement dehors dans la cible, dans le cadre dans la source : layer-lost seul ; à moitié dehors : text-out-of-frame comme avant', () => {
        const { src, dst } = pair();
        const { call } = host();
        for (const side of [src, dst]) side.L(side.st.band).enabled = false;
        src.L(src.st.txt).position.setValue([100, 100]);
        dst.L(dst.st.txt).position.setValue([-900, 100]);                                       // [−900 ; −700] : garé loin à gauche
        let r = call('check', CHECK);
        assert.deepEqual(codesAt(r, 0), ['layer-lost']);
        dst.L(dst.st.txt).position.setValue([-100, 100]);                                       // à moitié dehors
        r = call('check', CHECK);
        assert.deepEqual(codesAt(r, 0), ['text-out-of-frame']);
        assert.deepEqual(r.instants[0].errors[0].px, { left: 100, top: 0, right: 0, bottom: 0 });
        src.L(src.st.txt).position.setValue([-90, 100]);                                        // la source sort aussi, d'autant : sameSidesOut s'applique encore
        assert.deepEqual(codesAt(again(call), 0), []);
    });

    test('layout check (P4) : layer-lost d\'un calque dont le jumeau source a un masque ou un cache par approche : avertissement « à vérifier à l\'image » ; sans masque : erreur ; approximate dit « masque »', () => {
        const square = [{ vertices: [[0, 0], [100, 0], [100, 100], [0, 100]] }];
        const { src, dst } = pairWithLogo();
        const { call } = host();
        dst.L(dst.st.logo).position.setValue([500, 1260]);                                      // entièrement hors du cadre de Dst
        let r = call('check', CHECK);
        assert.deepEqual(codesAt(r, 0), ['layer-lost'], 'jumeau sans masque : erreur comme avant');
        src.st.logo.masks = square;
        r = again(call);
        assert.deepEqual(codesAt(r, 0), []);
        const w = warnsOf(r, 0, 'layer-lost');
        assert.strictEqual(w.length, 1);
        assert.deepEqual(w[0].layer, { id: dst.st.logo.id, name: 'LOGO' });
        assert.ok(/LOGO/.test(w[0].text) && / \(masque ou cache dans la source : à vérifier à l'image\)$/.test(w[0].text), w[0].text);
        delete src.st.logo.masks;
        src.st.logo.trackMatte = 'ALPHA';
        r = again(call);
        assert.deepEqual([codesAt(r, 0), warnsOf(r, 0, 'layer-lost').length], [[], 1], 'cache par approche dans la source : avertissement aussi');
        delete src.st.logo.trackMatte;
        src.st.logo.hasTrackMatte = true;
        r = again(call);
        assert.deepEqual([codesAt(r, 0), warnsOf(r, 0, 'layer-lost').length], [[], 1], 'hasTrackMatte dans la source : avertissement');
        delete src.st.logo.hasTrackMatte;
        src.st.logo.isTrackMatte = true;
        r = again(call);
        assert.deepEqual([codesAt(r, 0), warnsOf(r, 0, 'layer-lost').length], [[], 1], 'la source sert de cache (isTrackMatte) : avertissement');
        delete src.st.logo.isTrackMatte;
        assert.deepEqual(codesAt(again(call), 0), ['layer-lost'], 'plus rien d\'incertain : erreur comme avant');
        dst.st.logo.masks = square;
        r = again(call);
        assert.deepEqual(r.approximate, [{ id: dst.st.logo.id, name: 'LOGO', why: 'masque' }]);
        assert.deepEqual(codesAt(r, 0), ['layer-lost'], 'le masque de la cible ne change rien à la source');
    });

    test('layout check (P5) : le fond source ne couvre plus, mais un autre calque (solide, précomposition) couvre tout le cadre cible : pas de cover-lost', () => {
        const { dst } = pair();
        const { call } = host();
        dst.st.fond.rect = rectOf(900, 1080);
        const blanc = dst.comp.addLayer('BLANC', { rect: rectOf(1920, 1080) });
        dst.comp.layer(dst.comp.layers.indexOf(blanc) + 1).position.setValue([-420, 0]);          // 1920 × 1080 centré dans 1080 × 1080
        let r = call('check', CHECK);
        assert.deepEqual(codesAt(r, 0), [], 'le cadre est couvert par BLANC');
        dst.comp.layers.splice(dst.comp.layers.indexOf(blanc), 1);
        dst.comp.addLayer('PRE', { source: new FakeComp(9, 'Pré', { width: 1080, height: 1080 }) });
        r = call('check', CHECK);
        assert.deepEqual(codesAt(r, 0), [], 'une précomposition couvre par sa boîte de calque');
    });

    test('layout check (P5) : plus rien ne couvre le bord droit : cover-lost, avec la part du cadre non couverte ; un texte ne couvre pas', () => {
        const { dst } = pair();
        const { call } = host();
        dst.st.fond.rect = rectOf(900, 1080);                                                   // colonnes de la grille au-delà de 900 : 3 sur 16
        dst.comp.addLayer('GRAND TEXTE', { kind: 'text', text: 'Grand', rect: rectOf(1080, 1080) });
        const r = call('check', CHECK);
        assert.ok(codesAt(r, 0).indexOf('cover-lost') >= 0, codesAt(r, 0).join(', '));
        const e = r.instants[0].errors.find((x) => x.code === 'cover-lost');
        assert.deepEqual(e.layer, { id: dst.st.fond.id, name: 'FOND' });
        assert.ok(/FOND/.test(e.text) && /83/.test(e.text) && /18\.8 %/.test(e.text), e.text);
    });

    test('layout check (P6) : element-cut ignore un calque qui couvre encore tout le cadre ; coupé d\'un seul côté : avertissement', () => {
        const extra = (comp, st) => { st.blanc = comp.addLayer('BLANC', { rect: rectOf(1920, 1080) }); };
        const { src, dst } = pair(extra);
        const { call } = host();
        src.L(src.st.blanc).position.setValue([0, 0]);                                          // entier dans les 1920 de Src
        dst.L(dst.st.blanc).position.setValue([-420, 0]);                                       // centré dans les 1080 de Dst : 43,8 % dehors, mais couvre tout
        assert.deepEqual(warnsOf(call('check', CHECK), 0, 'element-cut'), []);
        dst.L(dst.st.blanc).position.setValue([300, 0]);                                        // coupé à droite seulement, ne couvre plus la gauche
        const w = warnsOf(call('check', CHECK), 0, 'element-cut');
        assert.deepEqual(w.map((l) => l.layer.name), ['BLANC']);
        assert.ok(/droite/.test(w[0].text) && !/gauche/.test(w[0].text), w[0].text);
    });

    test('layout check (P7) : digest juste après totals : une ligne par (code, calque), erreurs puis avertissements, count / from / to ; global à count 0 ; pas d\'information', () => {
        const { src, dst } = pair();
        const { call } = host();
        src.comp.addLayer('SEUL', { rect: rectOf(100, 100) });                                  // layer-missing (avertissement global)
        dst.st.txt.rect = rectOf(200, 19);                                                       // text-small à chaque instant
        dst.L(dst.st.txt).position.setValue([30, 100]);                                         // text-out-of-margin à chaque instant
        const r = call('check', { compId: DST, sourceCompId: SRC, times: [3, 1, 5, 2, 4] });
        const keys = Object.keys(r);
        assert.strictEqual(keys.indexOf('digest'), keys.indexOf('totals') + 1, keys.join(', '));
        assert.ok(!('digestTruncated' in r));
        assert.deepEqual(r.digest.map((d) => [d.level, d.code, d.layer.name, d.count]), [
            ['error', 'text-out-of-margin', 'TXT', 5],
            ['warning', 'layer-missing', 'SEUL', 0],
            ['warning', 'text-small', 'TXT', 5],
        ]);
        assert.deepEqual([r.digest[0].from, r.digest[0].to], [1, 5]);
        assert.deepEqual(r.digest[0].layer, { id: dst.st.txt.id, name: 'TXT' });
        assert.strictEqual(r.digest[0].text, r.instants[0].errors[0].text, 'la phrase de la première occurrence');
        assert.ok(!('from' in r.digest[1]) && !('to' in r.digest[1]), 'ligne globale : ni from ni to');
        assert.ok(r.digest.every((d) => d.code !== 'ratio'), 'les informations n\'y entrent pas');
        assert.ok(r.global && r.instants.length === 5, 'global et instants gardent leur forme');
    });

    test('layout check (P7) : digest borné à 200 lignes, les erreurs d\'abord ; digestTruncated au-delà', () => {
        const comp = new FakeComp(720, 'Beaucoup', { width: 1080, height: 1080 });
        app.project.items.push(comp);
        for (let k = 0; k < 205; k++) {
            const st = comp.addLayer('T' + k, { kind: 'text', text: 'Mot', rect: rectOf(20, 20) });
            comp.layer(comp.layers.indexOf(st) + 1).position.setValue([10, 100 + k * 4]);       // dans la marge de gauche
        }
        const { call } = host();
        const r = call('check', { compId: 720, times: [1] });
        assert.strictEqual(r.totals.errors, 205);
        assert.strictEqual(r.digest.length, 200);
        assert.strictEqual(r.digestTruncated, true);
        assert.ok(r.digest.every((d) => d.level === 'error' && d.count === 1));
    });

    test('layout check (P8) : keys-flattened : échelle 0 → 100 aplatie = erreur ; 24,1 → 38,7 aplatie à 22 = avertissement « (mouvement lent retiré) »', () => {
        const { src, dst } = pair();
        const { call } = host();
        src.L(src.st.txt).scale.setValueAtTime(0, [0, 0]);
        src.L(src.st.txt).scale.setValueAtTime(1, [100, 100]);
        let r = call('check', CHECK);
        assert.deepEqual(r.global.errors.map((e) => e.code), ['keys-flattened'], 'une entrée depuis 0 : erreur');
        src.L(src.st.fond).scale.setValueAtTime(0, [24.1, 24.1]);
        src.L(src.st.fond).scale.setValueAtTime(5, [38.7, 38.7]);
        dst.L(dst.st.fond).scale.setValue([22, 22]);
        r = again(call);
        assert.deepEqual(r.global.errors.map((e) => e.layer.name), ['TXT']);
        const w = r.global.warnings.filter((l) => l.code === 'keys-flattened');
        assert.deepEqual(w.map((l) => l.layer), [{ id: dst.st.fond.id, name: 'FOND' }]);
        assert.ok(/chelle/.test(w[0].text) && / \(mouvement lent retiré\)$/.test(w[0].text), w[0].text);
        src.L(src.st.band).opacity.setValueAtTime(0, 60);
        src.L(src.st.band).opacity.setValueAtTime(1, 100);                                     // 60 > 50 : lent
        r = again(call);
        assert.deepEqual(r.global.warnings.map((l) => l.layer.name), ['BANDEAU', 'FOND']);
        src.L(src.st.band).opacity.setValueAtKey(1, 50);                                        // 50 n'est pas au-dessus de la moitié de 100
        assert.deepEqual(again(call).global.errors.map((e) => e.layer.name), ['TXT', 'BANDEAU']);
    });

    test('layout check (P8) : keys-flattened : bandeau parenté à son texte dans la cible seulement, sans clés : avertissement « (le parent a changé…) » ; parent de même nom des deux côtés : erreur', () => {
        const { src, dst } = pair();
        const { call } = host();
        src.L(src.st.band).position.setValueAtTime(0, [50, 75]);
        src.L(src.st.band).position.setValueAtTime(1, [50, 300]);
        dst.L(dst.st.band).parent = dst.L(dst.st.txt);                                          // le mot porte l'animation
        let r = call('check', CHECK);
        assert.deepEqual(r.global.errors, []);
        const w = r.global.warnings.filter((l) => l.code === 'keys-flattened');
        assert.deepEqual(w.map((l) => l.layer), [{ id: dst.st.band.id, name: 'BANDEAU' }]);
        assert.ok(/position/.test(w[0].text) && / \(le parent a changé : l'animation peut être portée par lui\)$/.test(w[0].text), w[0].text);
        src.L(src.st.band).parent = src.L(src.st.txt);                                          // même parent dans la source : rien n'excuse
        r = again(call);
        assert.deepEqual(r.global.errors.map((e) => [e.code, e.layer.name]), [['keys-flattened', 'BANDEAU']]);
        assert.deepEqual(r.global.warnings, []);
    });
};
