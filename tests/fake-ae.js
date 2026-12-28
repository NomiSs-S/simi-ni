'use strict';
/*
 * Faux After Effects et faux système de fichiers pour tester le cœur hôte
 * (extension/host/*.jsx) sous Node, sans After Effects.
 *
 * Comportements imités volontairement :
 *  - comp.layer(i) et layer.parent renvoient un NOUVEL objet à chaque accès :
 *    comparer deux calques avec === est donc faux, comme en ExtendScript.
 *  - Index des calques et des éléments du projet à partir de 1.
 *  - Un calque verrouillé lève une erreur si on modifie parent ou comment.
 *  - Une parenté cyclique lève une erreur.
 *  - app.beginUndoGroup / endUndoGroup sont comptés.
 *  - $.global est le contexte global du bac à sable, comme en ExtendScript.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const P = require('./fake-ae-props');

let nextId = 1000;

/** Classe de base pour que `item instanceof CompItem` fonctionne. */
function CompItem() {}

/** Poignée vers l'état d'un calque : un objet neuf par accès, état partagé. */
function LayerRef(state, comp) {
    Object.defineProperty(this, '_state', { value: state, enumerable: false });
    Object.defineProperty(this, '_comp', { value: comp, enumerable: false });
    const ctx = { comp, layerState: state, layerRef: () => refOf(state, comp) };
    Object.defineProperty(this, '_ctx', { value: ctx, enumerable: false });
    Object.defineProperty(this, 'id', { get: () => state.id, enumerable: true });
    Object.defineProperty(this, 'selected', {
        get: () => comp.selection.indexOf(state) >= 0,
        set: (v) => {
            const i = comp.selection.indexOf(state);
            if (v && i < 0) comp.selection.push(state);
            if (!v && i >= 0) comp.selection.splice(i, 1);
        },
        enumerable: true,
    });
    Object.defineProperty(this, 'threeDLayer', { get: () => state.threeD, set: (v) => setThreeD(state, !!v), enumerable: true });
    // Temps : startTime déplace le calque, ses points d'entrée / sortie et toutes ses keyframes
    const editable = (what) => { if (state.locked) throw new Error('Unable to set ' + what + ': layer is locked'); };
    Object.defineProperty(this, 'inPoint', { get: () => state.inPoint, set: (v) => { editable('inPoint'); state.inPoint = Number(v); }, enumerable: true });
    Object.defineProperty(this, 'outPoint', { get: () => state.outPoint, set: (v) => { editable('outPoint'); state.outPoint = Number(v); }, enumerable: true });
    Object.defineProperty(this, 'startTime', {
        get: () => state.startTime,
        set: (v) => {
            editable('startTime');
            const d = Number(v) - state.startTime;
            state.startTime += d;
            state.inPoint += d;
            state.outPoint += d;
            for (const g of [state.transform, state.effects].concat(state.contents ? [state.contents] : [])) {
                for (const p of P.allProps(g)) p.keys.forEach((k) => { k.time += d; });
            }
        },
        enumerable: true,
    });
    Object.defineProperty(this, 'numProperties', { get: () => 2, enumerable: false });   // Transformation, Effets
    Object.defineProperty(this, 'transform', { get: () => new P.GroupRef(state.transform, ctx), enumerable: false });
    Object.defineProperty(this, 'anchorPoint', { get: () => this.transform.property('ADBE Anchor Point'), enumerable: false });
    Object.defineProperty(this, 'position', { get: () => this.transform.property('ADBE Position'), enumerable: false });
    Object.defineProperty(this, 'scale', { get: () => this.transform.property('ADBE Scale'), enumerable: false });
    Object.defineProperty(this, 'rotation', { get: () => this.transform.property('ADBE Rotate Z'), enumerable: false });
    Object.defineProperty(this, 'index', { get: () => comp.layers.indexOf(state) + 1, enumerable: true });
    Object.defineProperty(this, 'name', { get: () => state.name, set: (v) => { state.name = String(v); }, enumerable: true });
    Object.defineProperty(this, 'comment', {
        get: () => state.comment,
        set: (v) => {
            if (state.locked) throw new Error('Unable to set comment: layer is locked');
            state.comment = String(v);
        },
        enumerable: true,
    });
    Object.defineProperty(this, 'locked', { get: () => state.locked, set: (v) => { state.locked = !!v; }, enumerable: true });
    // Visibilité (l'œil), mode de fusion, opacité (propriété de la transformation)
    Object.defineProperty(this, 'enabled', { get: () => state.enabled !== false, set: (v) => { state.enabled = !!v; }, enumerable: true });
    Object.defineProperty(this, 'blendingMode', { get: () => state.blendingMode, set: (v) => { editable('blendingMode'); state.blendingMode = Number(v); }, enumerable: true });
    Object.defineProperty(this, 'opacity', { get: () => this.transform.property('ADBE Opacity'), enumerable: false });
    // Étiquette de couleur : 0 = aucune, 1 à 16 = couleurs des Préférences › Étiquettes
    Object.defineProperty(this, 'label', { get: () => state.label, set: (v) => { state.label = Number(v); }, enumerable: true });
    // Nature : calque nul / de réglage, source (FootageItem, FakeComp) ou null
    Object.defineProperty(this, 'nullLayer', { get: () => !!state.nullLayer, enumerable: true });
    Object.defineProperty(this, 'adjustmentLayer', { get: () => !!state.adjustmentLayer, enumerable: true });
    // Calque repère (guide) : opts.guideLayer ; calque sans vidéo (son seul) : opts.hasVideo = false
    Object.defineProperty(this, 'guideLayer', { get: () => !!state.guideLayer, enumerable: true });
    Object.defineProperty(this, 'hasVideo', { get: () => state.hasVideo !== false, enumerable: true });
    Object.defineProperty(this, 'source', { get: () => state.source || null, enumerable: false });
    Object.defineProperty(this, 'parent', {
        get: () => (state.parent && comp.layers.indexOf(state.parent) >= 0) ? new LayerRef(state.parent, comp) : null,
        set: (v) => {
            // Espion facultatif d'un test : onSetParent(calque, parent ou null) avant toute vérification ;
            // il peut lire comp.time (AE garde le calque en place à l'image de la tête de lecture) ou lever.
            if (typeof comp.onSetParent === 'function') comp.onSetParent(new LayerRef(state, comp), (v && v._state) ? new LayerRef(v._state, comp) : null);
            if (state.locked) throw new Error('Unable to set parent: layer is locked');
            if (v === null) { state.parent = null; return; }
            const target = v && v._state;
            if (!target) throw new Error('Unable to set parent: not a layer');
            if (target === state) throw new Error('Unable to set parent: a layer cannot be its own parent');
            for (let p = target.parent; p; p = p.parent) {
                if (p === state) throw new Error('Unable to set parent: cycle');
            }
            state.parent = target;
        },
        enumerable: true,
    });
}

/** property('ADBE Transform Group' | 'Transform' | 'ADBE Effect Parade' | 'Effects' | matchName ou nom d'une propriété de transformation). */
LayerRef.prototype.property = function (x) {
    const st = this._state;
    if (x === 'ADBE Mask Parade' || x === 'Masks') return masksOf(st);
    // Marqueurs du calque : comme ceux de la comp, une keyframe par marqueur (temps de la comp)
    if (x === 'ADBE Marker' || x === 'Marker') {
        if (!st._markers) st._markers = Object.assign(P.makePropState({ name: 'Marker', matchName: 'ADBE Marker', value: 0, canSetExpression: false }), { valueType: 'MARKER' });
        return new P.PropertyRef(st._markers, this._ctx);
    }
    if (x === 1 || x === 'ADBE Transform Group' || x === 'Transform') return new P.GroupRef(st.transform, this._ctx);
    if (x === 2 || x === 'ADBE Effect Parade' || x === 'Effects') return new P.GroupRef(st.effects, this._ctx);
    if (x === 'ADBE Layer Styles') {
        if (!st.layerStyles) st.layerStyles = P.makeLayerStyles();
        return new P.GroupRef(st.layerStyles, this._ctx);
    }
    // Caméra : options (zoom), créées à la première lecture ; opts.zoom donne la valeur de départ
    if (x === 'ADBE Camera Options Group' && st.kind === 'camera') {
        if (!st.cameraOptions) {
            st.cameraOptions = P.makeGroupState({ name: 'Camera Options', matchName: 'ADBE Camera Options Group' },
                [P.makePropState({ name: 'Zoom', matchName: 'ADBE Camera Zoom', value: st.zoom || 1000 })]);
        }
        return new P.GroupRef(st.cameraOptions, this._ctx);
    }
    if (x === 'ADBE Time Remapping' && Array.isArray(st.timeRemap)) {
        const keys = st.timeRemap;
        return { numKeys: keys.length, keyTime: (i) => keys[i - 1][0], keyValue: (i) => keys[i - 1][1], name: 'Time Remap' };
    }
    if (typeof x === 'number') return null;
    return this.transform.property(x) || this.property('ADBE Effect Parade').property(x);
};

/** Caches par approche (énumération TrackMatteType d'ExtendScript). opts.trackMatte : 'ALPHA', 'LUMA'… */
const TrackMatteType = { NO_TRACK_MATTE: 5012, ALPHA: 5013, ALPHA_INVERTED: 5014, LUMA: 5015, LUMA_INVERTED: 5016 };
Object.defineProperty(LayerRef.prototype, 'trackMatteType', {
    get() { return TrackMatteType[this._state.trackMatte || 'NO_TRACK_MATTE']; },
});
/** Le calque sert de cache à un autre (opts.isTrackMatte) ; il a un cache (opts.hasTrackMatte, After récent). Faux par défaut. */
Object.defineProperty(LayerRef.prototype, 'isTrackMatte', { get() { return this._state.isTrackMatte === true; } });
Object.defineProperty(LayerRef.prototype, 'hasTrackMatte', { get() { return this._state.hasTrackMatte === true; } });

/** Mélange d'images (énumération FrameBlendingType). opts.frameBlending : 'FRAME_MIX' | 'PIXEL_MOTION'. */
const FrameBlendingType = { NO_FRAME_BLEND: 4012, FRAME_MIX: 4013, PIXEL_MOTION: 4014 };
const RQItemStatus = { WILL_CONTINUE: 3012, NEEDS_OUTPUT: 3013, UNQUEUED: 3014, QUEUED: 3015, RENDERING: 3016, USER_STOPPED: 3017, ERR_STOPPED: 3018, DONE: 3019 };
Object.defineProperty(LayerRef.prototype, 'frameBlendingType', {
    get() { return FrameBlendingType[this._state.frameBlending || 'NO_FRAME_BLEND']; },
});
/** Étirement en % (opts.stretch, 100 par défaut) ; son (opts.hasAudio, opts.audioEnabled vrai par défaut) ;
 *  remappage temporel (opts.timeRemap : [[temps, valeur]…] des clés de « ADBE Time Remapping »). */
Object.defineProperty(LayerRef.prototype, 'stretch', { get() { return this._state.stretch === undefined ? 100 : this._state.stretch; } });
Object.defineProperty(LayerRef.prototype, 'hasAudio', { get() { return this._state.hasAudio === true; } });
Object.defineProperty(LayerRef.prototype, 'audioEnabled', { get() { return this._state.audioEnabled !== false; } });
Object.defineProperty(LayerRef.prototype, 'timeRemapEnabled', { get() { return Array.isArray(this._state.timeRemap); } });

/** Modes de fusion (énumération BlendingMode d'ExtendScript), sous-ensemble utilisé par Simi-ni.
 *  SUBTRACT et DIVIDE manquent exprès : selon la version d'After Effects, l'énumération ne les a pas. */
const BlendingMode = {
    NORMAL: 5212, DISSOLVE: 5213, DANCING_DISSOLVE: 5214, DARKEN: 5215, MULTIPLY: 5216, LINEAR_BURN: 5217,
    COLOR_BURN: 5218, DARKER_COLOR: 5219, LIGHTEN: 5220, SCREEN: 5221, LINEAR_DODGE: 5222, COLOR_DODGE: 5223,
    LIGHTER_COLOR: 5224, OVERLAY: 5225, SOFT_LIGHT: 5226, HARD_LIGHT: 5227, LINEAR_LIGHT: 5228, VIVID_LIGHT: 5229,
    PIN_LIGHT: 5230, HARD_MIX: 5231, DIFFERENCE: 5232, EXCLUSION: 5233, HUE: 5234, SATURATION: 5235,
    COLOR: 5236, LUMINOSITY: 5237,
};

/** Modes de masque (énumération MaskMode d'ExtendScript). */
const MaskMode = { NONE: 6812, ADD: 6813, SUBTRACT: 6814, INTERSECT: 6815, LIGHTEN: 6816, DARKEN: 6817, DIFFERENCE: 6818 };

/** Groupe Masques d'un calque, d'après state.masks : [{ mode: 'ADD' | 'SUBTRACT'…, inverted,
 *  vertices, inTangents?, outTangents?, closed?, expansion? }] (forme en espace du calque). */
function masksOf(state) {
    const list = state.masks || [];
    const zeros = (m) => m.vertices.map(() => [0, 0]);
    return {
        name: 'Masks', matchName: 'ADBE Mask Parade',
        get numProperties() { return list.length; },
        property(i) {
            const m = list[i - 1];
            if (!m) return null;
            return {
                name: m.name || 'Mask ' + i, matchName: 'ADBE Mask Atom',
                get maskMode() { return MaskMode[m.mode || 'ADD']; },
                get inverted() { return !!m.inverted; },
                property(x) {
                    if (x === 'ADBE Mask Shape') {
                        return { valueAtTime: () => ({ vertices: m.vertices, inTangents: m.inTangents || zeros(m), outTangents: m.outTangents || zeros(m), closed: m.closed !== false }) };
                    }
                    if (x === 'ADBE Mask Offset') return { valueAtTime: () => m.expansion || 0 };
                    return null;
                },
            };
        },
    };
}

/** Calque 3D : ancrage, position et échelle gagnent (ou perdent) leur Z. */
function setThreeD(state, on) {
    if (state.threeD === on) return;
    state.threeD = on;
    state.transform.threeD = on;   // orientation, rotations X et Y : visibles sur un calque 3D seulement
    const z = { 'ADBE Anchor Point': 0, 'ADBE Position': 0, 'ADBE Scale': 100 };
    const fix = (v, mn) => (on ? v.slice(0, 2).concat([z[mn]]) : v.slice(0, 2));
    for (const c of state.transform.children) {
        if (!(c.matchName in z) || !Array.isArray(c.value)) continue;
        c.value = fix(c.value, c.matchName);
        c.keys.forEach((k) => { k.value = fix(k.value, c.matchName); });
    }
}

/** Ordre dans la pile : avant un autre calque, ou tout en bas. */
LayerRef.prototype.moveBefore = function (other) {
    const arr = this._comp.layers;
    arr.splice(arr.indexOf(this._state), 1);
    arr.splice(arr.indexOf(other._state), 0, this._state);
};
/** Supprime le calque (refusé s'il est verrouillé). */
LayerRef.prototype.remove = function () {
    if (this._state.locked) throw new Error('Unable to remove: layer is locked');
    this._comp.removeLayer(this._state);
};
LayerRef.prototype.moveToEnd = function () {
    const arr = this._comp.layers;
    arr.splice(arr.indexOf(this._state), 1);
    arr.push(this._state);
};

/** effect(nom | index 1..n) -> poignée de l'effet, ou null. */
LayerRef.prototype.effect = function (x) {
    return this.property('ADBE Effect Parade').property(x);
};

/** Boîte visible du calque dans son propre espace ({ top, left, width, height }). */
LayerRef.prototype.sourceRectAtTime = function () {
    // test : opts.rectThrows, After lève une erreur (texte en cours de chargement, police manquante…)
    if (this._state.rectThrows) throw new Error('Unable to get source rect');
    // calque de précompo : la boîte est la compo entière, comme dans After
    const src = this._state.source;
    if (src instanceof FakeComp) return { top: 0, left: 0, width: src.width, height: src.height };
    return Object.assign({}, this._state.rect);
};

/** Imite AE : le préréglage s'applique aux calques SÉLECTIONNÉS de la comp
 *  (au calque appelé si rien n'est sélectionné). Seul ElasticController.ffx est connu. */
LayerRef.prototype.applyPreset = function (file) {
    if (!file || !file.exists) throw new Error('Unable to apply preset: file not found (' + (file && file.fsName) + ')');
    if (!/ElasticController\.ffx$/i.test(file.name)) throw new Error('Unknown preset in this fake: ' + file.name);
    const comp = this._comp;
    const targets = comp.selection.length ? comp.selection.slice() : [this._state];
    for (const st of targets) {
        if (st.locked) throw new Error('Unable to apply preset: layer is locked');
        const fx = P.makeElasticController();
        fx.parent = st.effects;
        st.effects.children.push(fx);
    }
    app.presetsApplied.push({ file: file.name, layers: targets.map((s) => s.name) });
};

/** Caméras et lumières : pas de boîte visible ni de préréglage. */
function CameraLayerRef(state, comp) { LayerRef.call(this, state, comp); }
CameraLayerRef.prototype = Object.create(LayerRef.prototype);
CameraLayerRef.prototype.constructor = CameraLayerRef;
CameraLayerRef.prototype.sourceRectAtTime = undefined;
function LightLayerRef(state, comp) { LayerRef.call(this, state, comp); }
LightLayerRef.prototype = Object.create(LayerRef.prototype);
LightLayerRef.prototype.constructor = LightLayerRef;
LightLayerRef.prototype.sourceRectAtTime = undefined;

/** Calque texte : texte affiché dans state.text (Source Text). */
function TextLayerRef(state, comp) { LayerRef.call(this, state, comp); }
TextLayerRef.prototype = Object.create(LayerRef.prototype);
TextLayerRef.prototype.constructor = TextLayerRef;
TextLayerRef.prototype.property = function (x) {
    const st = this._state;
    if (x === 'ADBE Text Properties') {
        // police : st.font (celle que demandait le PSD) ou une police installée. Comme After (26.2), un texte tout
        // juste converti annonce sa police « remplacée » même quand elle est installée : il ne la reconnaît qu'une
        // fois le script fini. Seul app.fonts.getFontsByPostScriptName dit vrai pendant le script.
        const font = st.font || 'ArialMT';
        const doc = { text: st.text || '', font, fontObject: { postScriptName: font, isSubstitute: !!st.font } };
        // animations de texte : opts.animators (nombre d'animateurs, 0 par défaut)
        const animators = { name: 'Animators', matchName: 'ADBE Text Animators', numProperties: st.animators || 0 };
        return { property: (y) => (y === 'ADBE Text Document' ? { value: doc, valueAtTime: () => doc } : (y === 'ADBE Text Animators' ? animators : null)) };
    }
    return LayerRef.prototype.property.call(this, x);
};
function ShapeLayerRef(state, comp) { LayerRef.call(this, state, comp); }
ShapeLayerRef.prototype = Object.create(LayerRef.prototype);
ShapeLayerRef.prototype.constructor = ShapeLayerRef;
/** Calque de forme : contenus (« ADBE Root Vectors Group ») en plus de la transformation. */
ShapeLayerRef.prototype.property = function (x) {
    if (x === 'ADBE Root Vectors Group' || x === 'Contents') {
        if (!this._state.contents) this._state.contents = P.makeShapeContents();
        return new P.GroupRef(this._state.contents, this._ctx);
    }
    return LayerRef.prototype.property.call(this, x);
};

/** Poignée de la bonne classe selon le genre du calque. */
function refOf(state, comp) {
    if (state.kind === 'camera') return new CameraLayerRef(state, comp);
    if (state.kind === 'light') return new LightLayerRef(state, comp);
    if (state.kind === 'text') return new TextLayerRef(state, comp);
    if (state.kind === 'shape') return new ShapeLayerRef(state, comp);
    return new LayerRef(state, comp);
}

// ---------------------------------------------------------------------------
//  Éléments du projet : sources des calques et dossiers
// ---------------------------------------------------------------------------

function SolidSource() {}
function PlaceholderSource() {}
/** Source fichier : file (FakeFile), isStill (image fixe). */
function FileSource(file, isStill) { this.file = file; this.isStill = !!isStill; }

/** item.remove() : retire l'élément du projet, et avec lui ce que contient un dossier ; la compo du viewer se ferme. */
function removeItem(item) {
    const items = app.project.items;
    for (const child of items.filter((it) => it.parentFolder === item)) removeItem(child);
    const i = items.indexOf(item);
    if (i < 0) throw new Error('Unable to remove: item is already gone');
    items.splice(i, 1);
    if (app.project.activeItem === item) app.project.activeItem = null;
}

class FolderItem {
    constructor(name, parentFolder) {
        this.id = nextId++;
        this.name = name;
        this.parentFolder = parentFolder || null;
    }
    remove() { removeItem(this); }
}

/** Métrage : mainSource (SolidSource | FileSource | PlaceholderSource), hasVideo, hasAudio, width / height (opts). */
class FootageItem {
    constructor(name, mainSource, opts) {
        const o = opts || {};
        this.id = nextId++;
        this.name = name;
        this.mainSource = mainSource;
        this.hasVideo = o.hasVideo !== undefined ? !!o.hasVideo : true;
        this.hasAudio = !!o.hasAudio;
        if (o.footageMissing) this.footageMissing = true;   // métrage introuvable sur le disque
        this.parentFolder = o.parentFolder || null;
        this.label = 0;
        this.selected = false;   // panneau Projet
        if (o.width !== undefined) this.width = o.width;     // taille en pixels (calque d'un PSD : sa boîte)
        if (o.height !== undefined) this.height = o.height;
    }
    remove() { removeItem(this); }
}

/** En-tête PNG (signature + bloc IHDR) d'une image w × h : ce que lit le cœur hôte. */
function pngHeader(w, h) {
    const b = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]).copy(b, 0);
    b.writeUInt32BE(13, 8);
    b.write('IHDR', 12, 'latin1');
    b.writeUInt32BE(w, 16);
    b.writeUInt32BE(h, 20);
    b[24] = 8; b[25] = 6;
    return b;
}

class FakeComp extends CompItem {
    constructor(id, name, opts) {
        super();
        this.id = id;
        this.name = name;
        this.layers = [];
        this.selection = [];
        this.noIds = !!(opts && opts.noIds);   // imite une version d'AE sans Layer.id
        this.time = 0;
        this._width = (opts && opts.width) || 1920;
        this._height = (opts && opts.height) || 1080;
        this.frameDuration = 1 / 25;
        this.duration = 10;
        this.bgColor = [0, 0, 0];
        this.selected = false;   // panneau Projet
        this.frames = [];        // instants rendus par saveFrameToPng
        this.workAreaStart = 0;
        this.workAreaDuration = 10;
        this.displayStartTime = 0;
        this.parentFolder = (opts && opts.parentFolder) || null;
        const comp = this;
        let nulls = 0, shapes = 0;
        // comp.layers est aussi la LayerCollection d'AE : addNull, addShape (calque ajouté tout en haut)
        Object.defineProperty(this.layers, 'addNull', {
            value(duration) {
                const st = comp._state('Nul ' + (++nulls), { nullLayer: true, source: new FootageItem('Nul ' + nulls, new SolidSource()), outPoint: duration || comp.duration });
                st.transform.children.find((c) => c.matchName === 'ADBE Anchor Point').value = [50, 50];
                st.transform.children.find((c) => c.matchName === 'ADBE Position').value = [comp.width / 2, comp.height / 2];
                comp.layers.unshift(st);
                return refOf(st, comp);
            },
        });
        Object.defineProperty(this.layers, 'addShape', {
            value() {
                const st = comp._state('Calque de forme ' + (++shapes), { kind: 'shape' });
                st.transform.children.find((c) => c.matchName === 'ADBE Position').value = [comp.width / 2, comp.height / 2];
                comp.layers.unshift(st);
                return refOf(st, comp);
            },
        });
    }
    /** Marqueurs de la comp : propriété dont chaque keyframe porte un objet marqueur. */
    get markerProperty() {
        if (!this._markers) this._markers = Object.assign(P.makePropState({ name: 'Marker', matchName: 'ADBE Marker', value: 0, canSetExpression: false }), { valueType: 'MARKER' });
        return new P.PropertyRef(this._markers, { comp: this, layerState: { locked: false }, layerRef: () => null });
    }
    /** Compos du projet qui contiennent celle-ci comme calque (CompItem.usedIn d'After). */
    get usedIn() {
        return app.project.items.filter((it) => it instanceof FakeComp && it !== this && it.layers.some((st) => st.source === this));
    }
    /** Copie de la comp (« <nom> 2 ») : calques recopiés, parentés refaites, sources partagées ;
     *  rangée dans le projet, à côté de l'original. */
    duplicate() {
        const c = new FakeComp(nextId++, this.name + ' 2', { width: this.width, height: this.height, parentFolder: this.parentFolder });
        for (const k of ['frameDuration', 'duration', 'time', 'workAreaStart', 'workAreaDuration', 'displayStartTime']) c[k] = this[k];
        c.bgColor = this.bgColor.slice();
        const map = new Map();
        for (const st of this.layers) {
            const n = Object.assign({}, st, {
                id: this.noIds ? undefined : nextId++, parent: null, rect: Object.assign({}, st.rect),
                transform: P.cloneState(st.transform, null), effects: P.cloneState(st.effects, null),
                contents: st.contents ? P.cloneState(st.contents, null) : null,
                layerStyles: st.layerStyles ? P.cloneState(st.layerStyles, null) : undefined,
                _markers: st._markers ? P.cloneState(st._markers, null) : undefined,
            });
            map.set(st, n);
            c.layers.push(n);
        }
        for (const [o, n] of map) if (o.parent) n.parent = map.get(o.parent) || null;
        app.project.items.push(c);
        return c;
    }
    /** Imite AE : écrit un PNG (en-tête seulement) à la taille de la comp. */
    saveFrameToPng(time, file) {
        this.frames.push(time);
        fs.mkdirSync(path.dirname(file.fsName), { recursive: true });
        fs.writeFileSync(file.fsName, pngHeader(this.width, this.height));
    }
    get numLayers() { return this.layers.length; }
    remove() { removeItem(this); }
    /** Ouvre la comp dans le viewer : elle devient l'élément actif, celui sur lequel agit app.executeCommand. */
    openInViewer() {
        app.project.activeItem = this;
        app.viewerOpens.push(this.id);
        return null;
    }
    layer(i) {
        if (i < 1 || i > this.layers.length) throw new Error('Layer index out of range: ' + i);
        return refOf(this.layers[i - 1], this);
    }
    get selectedLayers() { return this.selection.map((s) => refOf(s, this)); }
    /** Propriétés sélectionnées de tous les calques, dans l'ordre des calques puis de l'arbre. */
    get selectedProperties() {
        const out = [];
        for (const st of this.layers) {
            const ctx = refOf(st, this)._ctx;
            P.selectedStates(st.transform).concat(P.selectedStates(st.effects)).forEach((s) => out.push(P.refFor(s, ctx)));
        }
        return out;
    }
    /** Taille : comme After, changer la taille remet à l'échelle l'ancre (valeur et keyframes) des calques qui
     *  affichent cette compo, dans toutes les compos du projet (500 -> 200 pour 1000 -> 400 de large). */
    get width() { return this._width; }
    set width(w) { this._resize(w / this._width, 1); this._width = w; }
    get height() { return this._height; }
    set height(h) { this._resize(1, h / this._height); this._height = h; }
    _resize(fx, fy) {
        if (fx === 1 && fy === 1) return;
        for (const it of app.project.items) {
            if (!(it instanceof FakeComp)) continue;
            for (const st of it.layers) {
                if (st.source !== this) continue;
                const ap = st.transform.children.find((c) => c.matchName === 'ADBE Anchor Point');
                const scale = (v) => [v[0] * fx, v[1] * fy].concat(v.length > 2 ? [v[2]] : []);
                ap.value = scale(ap.value);
                if (ap.keys) ap.keys.forEach((k) => { k.value = scale(k.value); });
            }
        }
    }
    /** Ajoute un calque et renvoie son ÉTAT interne (pas une poignée).
     *  opts : kind ('av' | 'camera' | 'light'), threeD, rect { top, left, width, height }, locked, label… */
    addLayer(name, opts) {
        const state = this._state(name, opts);
        this.layers.push(state);
        return state;
    }
    /** État neuf d'un calque (non rangé dans la pile). */
    _state(name, opts) {
        const o = opts || {};
        const state = Object.assign(
            {
                id: this.noIds ? undefined : nextId++, name, comment: '', locked: false, parent: null, label: 1,
                kind: o.kind || 'av', threeD: !!o.threeD, enabled: true, blendingMode: BlendingMode.NORMAL,
                transform: P.makeTransform(!!o.threeD), effects: P.makeEffects(),
                contents: o.kind === 'shape' ? P.makeShapeContents() : null,
                rect: { top: 0, left: 0, width: 100, height: 100 },
                startTime: 0, inPoint: 0, outPoint: this.duration,
            },
            o
        );
        // styles : [nom | { style, values }] -> groupe « ADBE Layer Styles » avec ces styles actifs (voir P.makeLayerStyles)
        if (o.styles) { state.layerStyles = P.makeLayerStyles(o.styles); delete state.styles; }
        return state;
    }
    select(...states) { this.selection = states; }
    removeLayer(state) {
        const i = this.layers.indexOf(state);
        if (i >= 0) this.layers.splice(i, 1);
        this.selection = this.selection.filter((s) => s !== state);
    }
}

/** Couleurs d'étiquettes par défaut d'After Effects (ARGB), étiquettes 1 à 16. */
const LABEL_SECTION = 'Label Preference Color Section 5';
const DEFAULT_LABELS = [
    'FFB53838', 'FFE4D84C', 'FFA9CBC7', 'FFE5BCC9', 'FFA9A9CA', 'FFE7C19E', 'FFB3C7B3', 'FF677DE0',
    'FF4AA44C', 'FF8E2C9A', 'FFE8920D', 'FF7F452A', 'FFF46DD6', 'FF3DA2A5', 'FFA89677', 'FF1E401E',
];
/** Noms d'origine des étiquettes, tels que les préférences les gardent (anglais). */
const LABEL_TEXT_SECTION = 'Label Preference Text Section 7';
const DEFAULT_LABEL_NAMES = [
    'Red', 'Yellow', 'Aqua', 'Pink', 'Lavender', 'Peach', 'Sea Foam', 'Blue',
    'Green', 'Purple', 'Orange', 'Brown', 'Fuchsia', 'Cyan', 'Sandstone', 'Dark Green',
];

const SCRIPT_WRITE_KEY = 'Pref_SCRIPTING_FILE_NETWORK_SECURITY';

/** Commandes de menu connues par leur nom (anglais, comme un After Effects en anglais). */
const MENU_COMMANDS = { 'Convert to Editable Text': 3799, 'Reveal Layer Source in Project': 2517 };
/** Identifiants numériques, indépendants de la langue : Édition › Copier et Édition › Coller. */
const COMMAND_COPY = 19, COMMAND_PASTE = 20;

/** Faux app.preferences : getPrefAsString renvoie les 4 octets ARGB sous forme de
 *  caractères, comme After Effects en encodage BINARY. `labels[i]` = étiquette n° i + 1. */
function makePreferences() {
    return {
        labels: DEFAULT_LABELS.slice(),
        names: DEFAULT_LABEL_NAMES.slice(),
        reads: [],
        // « Autoriser les scripts à écrire des fichiers… » : true, false, ou null (préférence absente)
        scriptWrite: null,
        havePref(section, key) {
            if (key === SCRIPT_WRITE_KEY) return section === 'Main Pref Section v2' && this.scriptWrite !== null;
            return this._index(section, key) !== null;
        },
        getPrefAsLong(section, key) {
            if (key === SCRIPT_WRITE_KEY && section === 'Main Pref Section v2' && this.scriptWrite !== null) return this.scriptWrite ? 1 : 0;
            throw new Error('Pref not found: ' + section + ' / ' + key);
        },
        getPrefAsString(section, key) {
            const i = this._index(section, key);
            if (i === null) throw new Error('Pref not found: ' + section + ' / ' + key);
            if (section === LABEL_TEXT_SECTION) return this.names[i];
            this.reads.push(key);
            let s = '';
            for (let b = 0; b < 8; b += 2) s += String.fromCharCode(parseInt(this.labels[i].substr(b, 2), 16));
            return s;
        },
        _index(section, key) {
            let m = null;
            if (section === LABEL_SECTION) m = /^Label Color ID 2 # (\d+)$/.exec(key);
            if (section === LABEL_TEXT_SECTION) m = /^Label Text ID 2 # (\d+)$/.exec(key);
            const n = m ? Number(m[1]) : 0;
            return (n >= 1 && n <= this.labels.length) ? n - 1 : null;
        },
    };
}

/** Liste des éléments du projet : un tableau qui sait aussi `addFolder(nom)` (dossier à la racine). */
function itemList(arr) {
    Object.defineProperty(arr, 'addFolder', {
        value(name) { const f = new FolderItem(String(name), null); this.push(f); return f; },
        enumerable: false, configurable: true,
    });
    return arr;
}

/** Types d'import (ImportAsType) ; valeurs arbitraires, seuls les noms comptent. */
const ImportAsType = { FOOTAGE: 3612, COMP: 3613, COMP_CROPPED_LAYERS: 3614, PROJECT: 3615 };

/** new ImportOptions(file) : importAs choisit la nature de l'import ; un PSD s'importe en métrage ou en compo. */
class ImportOptions {
    constructor(file) {
        this.file = file || null;
        this.importAs = ImportAsType.FOOTAGE;
    }
    canImportAs(type) {
        if (type === ImportAsType.FOOTAGE) return !!this.file;
        if (type === ImportAsType.COMP || type === ImportAsType.COMP_CROPPED_LAYERS) return !!this.file && /\.psd$/i.test(this.file.name);
        return false;
    }
}

/** Taille par défaut d'un métrage de calque de pixels importé : la boîte 861 × 205 de « Rectangle 1 » (planche test). */
const FOOTAGE_SIZE = [861, 205];
/** Boîte [gauche, haut, droite, bas] de « Rectangle 1 » dans la planche test (un calque de forme Photoshop). */
const RECTANGLE_BOX = [759, 272, 1620, 477];

/** Recette d'import d'un PSD, par défaut : compo « <nom> » > précompo « <nom> » > Rectangle 1 (forme), PourQUOI ??? (texte), Calque 0 (pixels). */
function defaultRecipe(base) {
    return { layers: [{ name: base, group: { layers: [{ name: 'Rectangle 1', vector: RECTANGLE_BOX }, { name: 'PourQUOI ???', psdText: 'PourQUOI ???' }, { name: 'Calque 0' }] } }] };
}

/**
 * app.project.importFile(ImportOptions). En compo (COMP, COMP_CROPPED_LAYERS), fabrique d'après la recette
 * `app.importRecipes[chemin]` (défaut : defaultRecipe) : une compo « <nom> », un dossier « <nom> Calques » qui
 * range les métrages (« <calque>/<fichier>.psd », source = le PSD) et les précompos des groupes. Recette :
 *  { throws: 'message' }  -> After lève cette erreur ;
 *  { comp?: nom, layers: [calque] } avec calque = { name, group?: { layers }, psdText?, locked?, from?, size?, vector?, styles? } :
 *  group = précompo des calques donnés ; psdText = calque texte du PSD ; psdFont = police que ce texte demande
 *  (voir executeCommand) ; from = autre fichier pour le métrage ;
 *  size = [largeur, hauteur] du métrage d'un calque de pixels (défaut FOOTAGE_SIZE : la boîte 861 × 205 de « Rectangle 1 » des tests) ;
 *  vector = [gauche, haut, droite, bas] : calque de forme Photoshop, que After (26.2) importe en métrage de la taille du
 *  document (celle de la compo importée), ancre et position au centre, son tracé en masque (ici le rectangle donné) ;
 *  styles = styles de calque actifs que After a importés avec le PSD (['outerGlow', { style: 'dropShadow', values: { blur: 12 } }]).
 * Où After dépose la compo et le dossier « N Calques » : à la racine du Projet, ou dans app.importFolder (le dossier
 * sélectionné du panneau Projet) s'il est donné.
 * Les calques sont donnés du haut vers le bas. Renvoie la compo (ou un métrage en import FOOTAGE).
 */
function importFile(opts) {
    if (!opts || !opts.file) throw new Error('Unable to import: no file');
    const file = opts.file, fileName = file.name, base = fileName.replace(/\.[^.]*$/, '');
    const recipe = app.importRecipes[file.fsName] || defaultRecipe(base);
    if (recipe.throws) throw new Error(recipe.throws);
    if (opts.importAs !== ImportAsType.COMP && opts.importAs !== ImportAsType.COMP_CROPPED_LAYERS) {
        const f = new FootageItem(fileName, new FileSource(file, true));
        app.project.items.push(f);
        return f;
    }
    const calques = new FolderItem(base + ' Calques', app.importFolder);
    app.project.items.push(calques);
    const root = new FakeComp(nextId++, recipe.comp || base, { parentFolder: app.importFolder });
    const fill = (comp, layers) => {
        for (const spec of layers) {
            const extra = {};
            if (spec.psdText !== undefined) extra.psdText = spec.psdText;
            if (spec.psdFont) extra.psdFont = spec.psdFont;
            if (spec.locked) extra.locked = true;
            if (spec.styles) extra.styles = spec.styles;
            if (spec.vector) {
                const [l, t, r, b] = spec.vector;
                extra.masks = [{ mode: 'ADD', vertices: [[l, t], [r, t], [r, b], [l, b]] }];
            }
            if (spec.group) {
                const sub = new FakeComp(nextId++, spec.name, { parentFolder: calques });
                fill(sub, spec.group.layers);
                app.project.items.push(sub);
                comp.addLayer(spec.name, Object.assign({ source: sub }, extra));
            } else {
                const from = spec.from ? new FakeFile(path.join(path.dirname(file.fsName), spec.from)) : file;
                const size = spec.vector ? [root.width, root.height] : (spec.size || FOOTAGE_SIZE);
                const footage = new FootageItem(spec.name + '/' + from.name, new FileSource(from, true), { parentFolder: calques, width: size[0], height: size[1] });
                app.project.items.push(footage);
                const st = comp.addLayer(spec.name, Object.assign({ source: footage }, extra));
                if (spec.vector) {
                    for (const m of ['ADBE Anchor Point', 'ADBE Position']) st.transform.children.find((c) => c.matchName === m).value = [size[0] / 2, size[1] / 2];
                }
            }
        }
    };
    fill(root, recipe.layers);
    app.project.items.push(root);
    return root;
}


// ---------------------------------------------------------------------------
//  File de rendu (app.project.renderQueue)
// ---------------------------------------------------------------------------

/** Module de sortie : modèles connus, fichier ; forceExt imite un modèle qui impose son extension. */
class FakeOutputModule {
    constructor() {
        this.templates = ['High Quality', 'H.264 - Match Render Settings - 15 Mbps', 'Lossless'];
        this.template = 'High Quality';
        this.forceExt = null;
        this._file = null;
    }
    applyTemplate(name) {
        if (this.templates.indexOf(name) < 0) throw new Error('After Effects error: unable to find template ' + name);
        this.template = name;
    }
    get file() { return this._file; }
    set file(f) {
        let p = f.fsName;
        if (this.forceExt) p = p.replace(/\.[^.\\/]+$/, this.forceExt);
        this._file = new FakeFile(p);
    }
}

class FakeRQItem {
    constructor(queue, comp) {
        this.queue = queue;
        this.comp = comp;
        this.status = RQItemStatus.QUEUED;
        this._render = true;
        this.timeSpanStart = 0;
        this.timeSpanDuration = comp.duration;
        this._om = new FakeOutputModule();
        this.settings = { 'Motion Blur': 'On for Checked Layers', Resolution: 'Full' };
        this.accepts = { 'Motion Blur': ['Off for All Layers'], Resolution: ['Half'] };   // le reste lève, comme After
    }
    setSetting(key, value) {
        if ((this.accepts[key] || []).indexOf(value) < 0) throw new Error('valeur refusée : ' + key);
        this.settings[key] = value;
    }
    getSetting(key) { return this.settings[key.replace(/-str$/, '')]; }
    get render() { return this._render; }
    set render(v) {
        this._render = !!v;
        if (this.status === RQItemStatus.QUEUED || this.status === RQItemStatus.UNQUEUED) this.status = v ? RQItemStatus.QUEUED : RQItemStatus.UNQUEUED;
    }
    outputModule() { return this._om; }
    remove() { const i = this.queue.items.indexOf(this); if (i >= 0) this.queue.items.splice(i, 1); }
}

/** render() rend chaque élément QUEUED : écrit `bytes` octets dans son fichier et le passe DONE.
 *  fail = 'error' (lève comme After), 'stopped' (ERR_STOPPED, rien d'écrit) ou 'empty' (DONE, fichier vide). */
function makeRenderQueue() {
    const queue = { rendering: false, renders: [], bytes: 1000, fail: null };
    const items = [];
    Object.defineProperty(items, 'add', { configurable: true, value(comp) { const it = new FakeRQItem(queue, comp); items.push(it); return it; } });
    queue.items = items;
    Object.defineProperty(queue, 'numItems', { get() { return items.length; } });
    queue.item = (i) => items[i - 1];
    queue.render = function () {
        const done = [];
        if (this.fail === 'error') throw new Error('After Effects error: render failed');
        for (const it of items) {
            if (it.status !== RQItemStatus.QUEUED) continue;
            done.push(it._om.file ? it._om.file.fsName : null);
            if (this.fail === 'stopped') { it.status = RQItemStatus.ERR_STOPPED; continue; }
            if (it._om.file) fs.writeFileSync(it._om.file.fsName, Buffer.alloc(this.fail === 'empty' ? 0 : this.bytes));
            it.status = RQItemStatus.DONE;
        }
        this.renders.push(done);
    };
    return queue;
}

const app = {
    // project.item(i) commence à 1, comme dans ExtendScript
    project: {
        activeItem: null,
        _items: itemList([]),
        get items() { return this._items; },
        set items(v) { this._items = itemList(v); },
        importFile,
        get numItems() { return this.items.length; },
        item(i) { return this.items[i - 1]; },
        /** Éléments sélectionnés dans le panneau Projet. */
        get selection() { return this.items.filter((it) => it.selected); },
        file: null,            // FakeFile du projet enregistré (.aep), null s'il ne l'est pas
        rootFolder: new FolderItem('Racine'),
        renderQueue: makeRenderQueue(),
    },
    preferences: makePreferences(),
    presetsApplied: [],
    undoDepth: 0,
    undoGroups: [],
    commands: [],          // identifiants passés à executeCommand
    importRecipes: {},     // chemin du PSD -> recette de importFile (voir importFile)
    importFolder: null,    // dossier du Projet où importFile dépose compo et « N Calques » (null : la racine)
    viewerOpens: [],       // id des comps ouvertes par openInViewer, dans l'ordre
    menuNames: MENU_COMMANDS,
    layerStylesClipboard: null,   // presse-papiers des styles de calque (commandes 19 et 20)
    dialogs: [],           // boîtes modales qu'After aurait ouvertes (elles bloquent tout script tant qu'on ne les valide pas)
    installedFonts: ['ArialMT'],   // noms PostScript des polices de l'ordinateur
    fonts: {
        /** Les polices de ce nom : l'installée (isSubstitute false), sinon celle qu'After met à la place. */
        getFontsByPostScriptName(name) {
            return [{ postScriptName: name, isSubstitute: app.installedFonts.indexOf(name) < 0 }];
        },
    },
    suppressDepth: 0,      // beginSuppressDialogs en cours
    beginSuppressDialogs() { this.suppressDepth++; },
    endSuppressDialogs() { this.suppressDepth--; },
    beginUndoGroup(name) { this.undoDepth++; this.undoGroups.push(name); },
    endUndoGroup() { this.undoDepth--; },
    /** 0 si le nom n'est pas celui d'une commande (autre langue d'AE). */
    findMenuCommandId(name) { return this.menuNames[name] || 0; },
    /** 3799 « Convert to Editable Text » : chaque calque sélectionné marqué psdText devient
     *  un calque texte (sa source disparaît). 19 (Copier) : le groupe « ADBE Layer Styles » sélectionné
     *  d'un calque de la compo active va au presse-papiers (copie de son état) ; 20 (Coller) : il remplace
     *  les styles de chaque calque sélectionné. Les autres commandes sont seulement notées.
     *  Un texte marqué psdFont demande cette police. Absente de l'ordinateur (app.installedFonts) : After (26.2,
     *  constaté le 2026-11-24) ouvre la boîte « Résoudre les polices » pendant la commande, sauf entre
     *  beginSuppressDialogs et endSuppressDialogs, puis remplace la police. */
    executeCommand(id) {
        this.commands.push(id);
        const comp = this.project.activeItem;
        if (id === COMMAND_COPY || id === COMMAND_PASTE) {
            if (!comp || !comp.layers) return;
            if (id === COMMAND_COPY) {
                const from = comp.layers.filter((st) => st.layerStyles && st.layerStyles.selected)[0];
                if (from) this.layerStylesClipboard = P.cloneState(from.layerStyles, null);
            } else if (this.layerStylesClipboard) {
                for (const st of comp.selection) {
                    // à la place, dans le groupe existant : une poignée prise avant le collage reste valable
                    if (!st.layerStyles) st.layerStyles = P.makeLayerStyles();
                    const root = st.layerStyles, clone = P.cloneState(this.layerStylesClipboard, null);
                    root.children = clone.children;
                    root.children.forEach((c) => { c.parent = root; });
                    root.selected = false;
                }
            }
            return;
        }
        if (id !== 3799 || !comp || !comp.selection) return;
        for (const st of comp.selection) {
            // comme After : un calque d'un PSD qui n'est pas un texte fait lever la commande
            if (!st.psdText && st.source && /\.psd$/i.test(String(st.source.name))) {
                throw new Error('After Effects (erreur) : des données de texte non compatibles avec Photoshop ont été trouvées.');
            }
            if (!st.psdText) continue;
            st.kind = 'text';
            st.text = st.psdText;
            st.source = null;
            delete st.psdText;
            if (st.psdFont) {
                if (this.installedFonts.indexOf(st.psdFont) < 0 && this.suppressDepth === 0) this.dialogs.push('Résoudre les polices');
                st.font = st.psdFont;
                delete st.psdFont;
            }
        }
    },
    reset() {
        this.project.activeItem = null;
        this.project.items = [];
        this.project.file = null;
        this.project.renderQueue = makeRenderQueue();
        this.preferences = makePreferences();
        this.presetsApplied = [];
        this.undoDepth = 0;
        this.undoGroups = [];
        this.commands = [];
        this.importRecipes = {};
        this.importFolder = null;
        this.viewerOpens = [];
        this.menuNames = MENU_COMMANDS;
        this.layerStylesClipboard = null;
        this.dialogs = [];
        this.suppressDepth = 0;
        this.installedFonts = ['ArialMT'];
        FakeFolder.selectResult = null;
        FakeFolder.selectCalls = [];
    },
};

// ---------------------------------------------------------------------------
//  Faux système de fichiers (lit le vrai disque)
// ---------------------------------------------------------------------------

function normalize(p) { return path.normalize(String(p)); }

class FakeFile {
    constructor(p) { this.path = normalize(p); }
    get name() { return path.basename(this.path); }
    get displayName() { return decodeURIComponent(this.name); }
    get fsName() { return this.path; }
    get absoluteURI() { return this.path.replace(/\\/g, '/'); }
    get exists() { return fs.existsSync(this.path) && fs.statSync(this.path).isFile(); }
    get parent() { return new FakeFolder(path.dirname(this.path)); }
    get length() { return this.exists ? fs.statSync(this.path).size : 0; }
    /** Lecture seulement ('r') ; read(n) rend n octets, un caractère par octet (BINARY). */
    open(mode) {
        if (mode !== 'r' || !this.exists) return false;
        this._pos = 0;
        return true;
    }
    read(n) {
        const buf = fs.readFileSync(this.path).subarray(this._pos, this._pos + n);
        this._pos += buf.length;
        return buf.toString('latin1');
    }
    close() { return true; }
    remove() {
        try { fs.unlinkSync(this.path); return true; } catch (e) { return false; }
    }
    /** Nouveau nom, dans le même dossier ; refusé si un fichier le porte déjà. */
    rename(name) {
        const to = path.join(path.dirname(this.path), name);
        if (fs.existsSync(to)) return false;
        try { fs.renameSync(this.path, to); this.path = to; return true; } catch (e) { return false; }
    }
    /** Copie vers target (chemin ou File) ; remplace un fichier existant. */
    copy(target) {
        try { fs.copyFileSync(this.path, typeof target === 'string' ? target : target.fsName); return true; } catch (e) { return false; }
    }
    toString() { return this.absoluteURI; }
}

class FakeFolder {
    constructor(p) { this.path = normalize(p); }
    get name() { return path.basename(this.path); }
    get displayName() { return decodeURIComponent(this.name); }   // comme File : name est encodé, displayName lisible
    get fsName() { return this.path; }
    get absoluteURI() { return this.path.replace(/\\/g, '/'); }
    get exists() { return fs.existsSync(this.path) && fs.statSync(this.path).isDirectory(); }
    get parent() { return new FakeFolder(path.dirname(this.path)); }
    /** Dossier temporaire du système (Folder.temp), ici un sous-dossier propre aux tests. */
    static get temp() { return new FakeFolder(path.join(require('os').tmpdir(), 'simini-fake-ae')); }
    /** Folder.selectDialog(prompt) : comme dans ExtendScript, une invite seulement, pas de dossier de
     *  départ (le dialogue s'ouvre au dernier dossier utilisé). Rend selectResult (FakeFolder ou
     *  null = annulé) ; l'appel est noté dans selectCalls ({ prompt, start: null }). */
    static selectDialog(prompt) {
        FakeFolder.selectCalls.push({ prompt, start: null });
        return FakeFolder.selectResult;
    }
    /** folder.selectDlg(prompt) : dialogue ouvert à ce dossier ; noté ({ prompt, start: this }). */
    selectDlg(prompt) {
        FakeFolder.selectCalls.push({ prompt, start: this });
        return FakeFolder.selectResult;
    }
    create() { fs.mkdirSync(this.path, { recursive: true }); return true; }
    getFiles(mask) {
        if (!this.exists) return [];
        const re = mask ? new RegExp('^' + String(mask).replace(/\./g, '\\.').replace(/\*/g, '.*') + '$', 'i') : null;
        return fs.readdirSync(this.path)
            .filter((n) => !re || re.test(n))
            .map((n) => {
                const full = path.join(this.path, n);
                return fs.statSync(full).isDirectory() ? new FakeFolder(full) : new FakeFile(full);
            });
    }
    toString() { return this.absoluteURI; }
}

FakeFolder.selectResult = null;
FakeFolder.selectCalls = [];

// ---------------------------------------------------------------------------
//  Bac à sable
// ---------------------------------------------------------------------------

/** Évalue un fichier .jsx dans le bac à sable, $.fileName pointant dessus. */
function runFile(sandbox, file) {
    const filePath = (file && file.path) ? file.path : normalize(file);
    const src = fs.readFileSync(filePath, 'utf8').replace(/^﻿/, '');
    const prev = sandbox.$.fileName;
    sandbox.$.fileName = filePath;
    try {
        return vm.runInContext(src, sandbox, { filename: filePath });
    } finally {
        sandbox.$.fileName = prev;
    }
}

/** Nouveau bac à sable : app, CompItem, File, Folder, $, alert. $.global = le global. */
function createSandbox() {
    const sandbox = {
        app, CompItem, File: FakeFile, Folder: FakeFolder, alerts: [],
        AVLayer: LayerRef, CameraLayer: CameraLayerRef, LightLayer: LightLayerRef,
        TextLayer: TextLayerRef, ShapeLayer: ShapeLayerRef,
        FootageItem, FolderItem, SolidSource, FileSource, PlaceholderSource, ImportOptions, ImportAsType,
        KeyframeEase: P.KeyframeEase, KeyframeInterpolationType: P.KeyframeInterpolationType,
        PropertyValueType: P.PropertyValueType, PropertyType: P.PropertyType, MaskMode, BlendingMode, TrackMatteType, FrameBlendingType, RQItemStatus,
    };
    // new Shape() : tracé de calque de forme / de masque
    sandbox.Shape = function Shape() { this.vertices = []; this.inTangents = []; this.outTangents = []; this.closed = true; };
    sandbox.alert = (msg) => sandbox.alerts.push(String(msg));
    // system.callSystem : commandes notées, rien n'est lancé
    sandbox.system = { calls: [], callSystem(cmd) { this.calls.push(String(cmd)); return ''; } };
    // $.colorPicker : couleurs de départ notées ; renvoie pickedColor (-1 = annulé)
    sandbox.colorPicks = [];
    sandbox.pickedColor = 0x336699;
    sandbox.$ = {
        global: sandbox, fileName: '', os: 'Windows/64 10.0', evalFile: (file) => runFile(sandbox, file),
        colorPicker: (c) => { sandbox.colorPicks.push(c); return sandbox.pickedColor; },
    };
    vm.createContext(sandbox);
    return sandbox;
}

module.exports = {
    BlendingMode, TrackMatteType, FrameBlendingType, RQItemStatus, CompItem, FakeComp, LayerRef, CameraLayerRef, LightLayerRef, TextLayerRef, ShapeLayerRef, app, FakeFile, FakeFolder, createSandbox, runFile,
    FootageItem, FolderItem, SolidSource, FileSource, PlaceholderSource, ImportOptions, ImportAsType,
    KeyframeEase: P.KeyframeEase, KeyframeInterpolationType: P.KeyframeInterpolationType, PropertyType: P.PropertyType,
};
