'use strict';
/*
 * Fabrique les pseudo-effets de l'outil Animations, en préréglages .ffx :
 *     node tools/make-ffx.js
 *
 * After Effects ne sait pas créer par script un effet à plusieurs curseurs, mais il
 * sait appliquer un .ffx qui en contient la définition. Ce script n'invente pas le
 * format : il relit ElasticController.ffx (un pseudo-effet à trois curseurs), en garde
 * la structure, et y écrit d'autres noms, d'autres curseurs, d'autres valeurs.
 *
 * Un .ffx est un fichier RIFX : des blocs « étiquette (4 octets), taille (4 octets, gros-
 * boutiste), données », complétés à une longueur paire ; un bloc LIST contient d'autres blocs.
 * Seuls les curseurs sont connus (pas les cases à cocher). Noms en ASCII.
 */
const fs = require('fs');
const path = require('path');

const PRESETS = path.join(__dirname, '..', 'extension', 'host', 'presets');
const TEMPLATE = path.join(PRESETS, 'ElasticController.ffx');

const FILES = { reveal: 'SiminiReveal.ffx', bounce: 'SiminiBounce.ffx', pop: 'SiminiPop.ffx' };

/** Les curseurs de chaque moteur, dans l'ordre : les expressions les lisent par leur rang. */
const DEFS = {
    reveal: { matchName: 'Pseudo/SIMINI Reveal', name: 'Simi-ni Reveal', params: [
        { name: 'Ordre inverse', value: 0, sliderMax: 1, validMax: 1 },
    ] },
    bounce: { matchName: 'Pseudo/SIMINI Bounce', name: 'Simi-ni Bounce', params: [
        { name: 'Delai', value: 50, sliderMax: 100, validMax: 100 },
        { name: 'Ordre inverse', value: 0, sliderMax: 1, validMax: 1 },
    ] },
    pop: { matchName: 'Pseudo/SIMINI Pop', name: 'Simi-ni Pop', params: [
        { name: 'Echelle de depart', value: 0, sliderMax: 100, validMax: 10000 },
        { name: 'Rebonds', value: 2, sliderMax: 4, validMax: 10 },
    ] },
};

// --- Lecture et écriture de l'arbre RIFX ---------------------------------------------

function parse(buf, start, end) {
    const nodes = [];
    let off = start;
    while (off + 8 <= end) {
        const tag = buf.toString('latin1', off, off + 4);
        const size = buf.readUInt32BE(off + 4);
        const body = buf.slice(off + 8, off + 8 + size);
        if (tag === 'RIFX' || tag === 'LIST') {
            nodes.push({ tag, type: body.toString('latin1', 0, 4), children: parse(body, 4, body.length) });
        } else {
            nodes.push({ tag, data: Buffer.from(body) });
        }
        off += 8 + size + (size & 1);
    }
    return nodes;
}

function serialize(node) {
    const body = node.children
        ? Buffer.concat([Buffer.from(node.type, 'latin1')].concat(node.children.map(serialize)))
        : node.data;
    const head = Buffer.alloc(8);
    head.write(node.tag, 0, 'latin1');
    head.writeUInt32BE(body.length, 4);
    return Buffer.concat(body.length & 1 ? [head, body, Buffer.alloc(1)] : [head, body]);
}

const clone = (node) => (node.children
    ? { tag: node.tag, type: node.type, children: node.children.map(clone) }
    : { tag: node.tag, data: Buffer.from(node.data) });

const list = (nodes, type) => {
    const found = nodes.find((n) => n.children && n.type === type);
    if (!found) throw new Error('bloc LIST « ' + type + ' » introuvable dans le modèle');
    return found;
};
const chunk = (nodes, tag) => {
    const found = nodes.find((n) => n.tag === tag);
    if (!found) throw new Error('bloc « ' + tag + ' » introuvable dans le modèle');
    return found;
};

/** Texte ASCII dans un champ de taille fixe, complété par des zéros. */
function fixed(text, size) {
    if (!/^[\x20-\x7e]*$/.test(text)) throw new Error('nom non ASCII : ' + text);
    if (text.length >= size) throw new Error('nom trop long (' + size + ' octets au plus, zéro final compris) : ' + text);
    const b = Buffer.alloc(size);
    b.write(text, 0, 'latin1');
    return b;
}
const zeroEnded = (text) => fixed(text, text.length + 1);
const matchChunk = (text) => ({ tag: 'tdmn', data: fixed(text, 40) });
const indexed = (matchName, i) => matchName + '-' + ('000' + i).slice(-4);

// --- Fabrication -------------------------------------------------------------------------

/**
 * Rend un .ffx contenant le pseudo-effet décrit par `def`, d'après la structure du modèle.
 * def : { matchName, name, params: [{ name, value, sliderMax, validMax }] } ; bornes basses à 0.
 */
function buildFfx(template, def) {
    const root = parse(template, 0, template.readUInt32BE(4) + 8)[0];
    if (!root || root.tag !== 'RIFX') throw new Error('le modèle n\'est pas un fichier RIFX');
    const besc = list(root.children, 'besc');

    // Nom interne et nom affiché de l'effet
    const path0 = besc.children.find((n) => n.children && n.type === 'tdsp');
    path0.children.filter((n) => n.children && n.type === 'tdsi')[1].children[1] = matchChunk(def.matchName);
    chunk(besc.children, 'tdsn').data = zeroEnded(def.name);

    const sspc = list(besc.children, 'sspc');
    const parT = list(sspc.children, 'parT');
    const tdgp = list(sspc.children, 'tdgp');

    // Modèles : le bloc du calque (rang 0) et un curseur (rang 1), côté définition et côté valeurs
    const layerPard = parT.children[2];
    const sliderPard = parT.children[4];
    const floats = sliderPard.data.indexOf(Buffer.from('461c4000', 'hex'));   // borne haute de validité du modèle (10000)
    if (floats < 0) throw new Error('bornes du curseur introuvables dans le modèle');
    const groups = tdgp.children.filter((n) => n.children && n.type === 'tdbs');
    const layerGroup = groups[0];
    const sliderGroup = groups[1];

    const count = Buffer.alloc(4);
    count.writeUInt32BE(def.params.length + 1, 0);
    parT.children = [{ tag: 'parn', data: count }, matchChunk(indexed(def.matchName, 0)), clone(layerPard)];
    tdgp.children = [clone(chunk(tdgp.children, 'tdsb')), { tag: 'tdsn', data: zeroEnded(def.name) },
        matchChunk(indexed(def.matchName, 0)), clone(layerGroup)];

    def.params.forEach((p, i) => {
        const pard = clone(sliderPard);
        fixed(p.name, 32).copy(pard.data, 16);
        pard.data.writeFloatBE(p.validMax, floats);
        pard.data.writeFloatBE(p.sliderMax, floats + 8);
        pard.data.writeFloatBE(p.value, floats + 12);
        parT.children.push(matchChunk(indexed(def.matchName, i + 1)), pard);

        const group = clone(sliderGroup);
        chunk(group.children, 'tdsn').data = zeroEnded(p.name);
        chunk(group.children, 'cdat').data.writeDoubleBE(p.value, 0);
        chunk(group.children, 'tduM').data.writeDoubleBE(p.sliderMax, 0);
        tdgp.children.push(matchChunk(indexed(def.matchName, i + 1)), group);
    });
    tdgp.children.push(matchChunk('ADBE Group End'));

    return serialize(root);
}

function writeAll() {
    const template = fs.readFileSync(TEMPLATE);
    return Object.keys(FILES).map((key) => {
        const file = path.join(PRESETS, FILES[key]);
        fs.writeFileSync(file, buildFfx(template, DEFS[key]));
        return file;
    });
}

module.exports = { buildFfx, writeAll, DEFS, FILES };

if (require.main === module) {
    for (const file of writeAll()) console.log('écrit : ' + path.relative(path.join(__dirname, '..'), file));
}
