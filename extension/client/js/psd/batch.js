/*
 * Simi-ni : lecture des PSD avant leur import (Boîte à outils › Importer les PSD, et le geste psdimport / import de
 * Claude Code). Chaque PSD est lu par le Node du panneau pour en tirer ses formes et ses calques texte ; l'hôte
 * (psdimport.importBatch) fait le reste. Un PSD que le panneau ne sait pas lire (ou sans Node) est importé quand même,
 * sans formes : shapesError dit pourquoi, l'hôte le signale dans son compte rendu.
 *
 *   SIMINI.psd.readItems(paths, { dirs?, steps?, fs?, onRead? }) -> Promise([{ path, dir, shapes, texts?, shapesError? }])
 *     dirs    : chemin -> dossier relatif au dossier des PSD ('' à la racine) ; recréé dans le chutier de dépose
 *     steps   : étapes de l'import (SIMINI.psdSettings.read().steps) ; steps.shapes false : rien n'est lu
 *     fs      : module fs de Node ; absent : celui du panneau (SIMINI.nodeRequire), null : pas de Node
 *     onRead(i, n) : appelé (et attendu) avant de lire le i-ième PSD sur n (progression)
 *   SIMINI.psd.NO_NODE : raison donnée quand Node manque
 */
(function (global) {
    'use strict';

    const SIMINI = global.SIMINI = global.SIMINI || {};
    const psd = SIMINI.psd = SIMINI.psd || {};

    psd.NO_NODE = 'Node n\'est pas activé dans ce panneau ; décoche « Recréer les formes » dans Réglages › Import PSD pour ne plus voir ce message';

    /** fs.readFile en promesse (sans bloquer le panneau pendant un gros PSD). */
    const readFile = (fs, p) => new Promise((resolve, reject) => fs.readFile(p, (e, buf) => (e ? reject(e) : resolve(buf))));

    function panelFs() {
        try { const req = SIMINI.nodeRequire(); return req ? req('fs') : null; } catch (e) { return null; }
    }

    psd.readItems = async function (paths, opts) {
        const o = opts || {};
        const dirs = o.dirs || {};
        const shapesOn = !(o.steps && o.steps.shapes === false);
        // les PSD ne se lisent ici que pour recréer leurs formes
        const fs = shapesOn ? (o.fs === undefined ? panelFs() : o.fs) : null;
        const items = [];
        for (let i = 0; i < paths.length; i++) {
            const dir = dirs[paths[i]] || '';
            if (!shapesOn) { items.push({ path: paths[i], dir, shapes: null }); continue; }
            if (!fs) { items.push({ path: paths[i], dir, shapes: null, shapesError: psd.NO_NODE }); continue; }
            if (o.onRead) await o.onRead(i + 1, paths.length);
            try {
                // lecteur cherché à chaque appel : SIMINI.psd.read, shapes, texts (js/psd/reader.js, shapes.js)
                const lib = SIMINI.psd;
                const doc = lib.read(await readFile(fs, paths[i]));
                items.push({ path: paths[i], dir, shapes: lib.shapes(doc), texts: lib.texts(doc) });
            } catch (e) {
                items.push({ path: paths[i], dir, shapes: null, shapesError: e.message });
            }
        }
        return items;
    };
})(typeof window !== 'undefined' ? window : globalThis);
