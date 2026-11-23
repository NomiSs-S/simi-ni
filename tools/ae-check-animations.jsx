// Essai reel de l'outil Animations dans After Effects (projet d'essai cree pour l'occasion, jamais enregistre).
// Lancer :  AfterFX.exe -r <depot>\tools\ae-check-animations.jsx   puis lire  <dossier temporaire>\siming-animations.txt
// La derniere ligne utile est TOTAL ERREURS : 0.
(function () {
    var ici = new File($.fileName).parent;
    var OUT = new File(Folder.temp.fsName + "/siming-animations.txt");
    var lines = [];
    function log(s) { lines.push(String(s)); }
    function flush() { OUT.encoding = "UTF-8"; OUT.open("w"); OUT.write(lines.join("\n")); OUT.close(); }
    function walk(prop, cb) {
        if (prop.propertyType === PropertyType.PROPERTY) { cb(prop); return; }
        for (var i = 1; i <= prop.numProperties; i++) { walk(prop.property(i), cb); }
    }
    function fmt(v) {
        if (v instanceof Array) { var o = []; for (var i = 0; i < v.length; i++) { o.push(Math.round(v[i] * 100) / 100); } return "[" + o.join(",") + "]"; }
        return (typeof v === "number") ? String(Math.round(v * 100) / 100) : String(v);
    }
    // etat d'un calque : animateurs, effets, marqueurs, expressions (avec erreur eventuelle)
    function etat(layer, times) {
        var i, s = [];
        try {
            var an = layer.property("ADBE Text Properties").property("ADBE Text Animators");
            for (i = 1; i <= an.numProperties; i++) { s.push("animateur[" + an.property(i).name + "]"); }
        } catch (e) {}
        var fx = layer.property("ADBE Effect Parade");
        for (i = 1; i <= fx.numProperties; i++) { s.push("effet[" + fx.property(i).name + " = " + fx.property(i).property(1).value + (fx.property(i).numProperties > 2 ? "," + fx.property(i).property(2).value : "") + "]"); }
        var mk = layer.property("ADBE Marker");
        for (i = 1; i <= mk.numKeys; i++) {
            var prm = mk.keyValue(i).getParameters();
            s.push("marqueur[" + mk.keyValue(i).comment + " t=" + fmt(mk.keyTime(i)) + " " + prm.simingAnim + "/" + prm.simingRecipe + "]");
        }
        log("    " + (s.length ? s.join(" ") : "(rien)"));
        var nExpr = 0, nErr = 0;
        walk(layer, function (p) {
            if (!p.canSetExpression || p.expression === "") { return; }
            nExpr++;
            var vals = [];
            for (var q = 0; q < times.length; q++) { try { vals.push(fmt(p.valueAtTime(times[q], false))); } catch (e2) { vals.push("?"); } }
            var err = p.expressionError;
            if (err !== "") { nErr++; }
            log("    expr " + p.matchName + " : " + vals.join(" | ") + (err !== "" ? "  ERREUR : " + err.substring(0, 160) : ""));
        });
        return { expr: nExpr, err: nErr };
    }
    function boites(layer, times) {
        var o = [];
        for (var q = 0; q < times.length; q++) { var r = layer.sourceRectAtTime(times[q], false); o.push(Math.round(r.width) + "x" + Math.round(r.height)); }
        return o.join(" | ");
    }
    var totalErr = 0;
    try {
        app.beginSuppressDialogs();
        $.evalFile(new File(ici.parent.fsName + "/extension/host/siming.jsx"));
        var S = $.global.SIMING;
        var tool = S.getTool("animations");
        if (!tool) { log("ECHEC : outil animations non charge"); flush(); return; }
        var core = tool._core;
        log("outil charge ; prereglages dans " + core.presetDir());

        app.newProject();
        var comp = app.project.items.addComp("essai animations", 1920, 1080, 1, 10, 25);
        comp.openInViewer();
        var texte = comp.layers.addText("Bonjour Simon");
        texte.inPoint = 1; texte.outPoint = 6;
        var solide = comp.layers.addSolid([1, 0.5, 0], "pastille", 300, 300, 1);
        solide.inPoint = 1; solide.outPoint = 6;
        function seul(layer) { for (var s = 1; s <= comp.numLayers; s++) { comp.layer(s).selected = false; } layer.selected = true; }

        // 1. chaque recette de texte, en entree puis en sortie
        var ids = core.RECIPE_IDS, r, id, st, res;
        for (r = 0; r < ids.length; r++) {
            id = ids[r];
            var cible = (core.RECIPES[id].engine === "pop") ? solide : texte;
            var d = core.RECIPES[id].frames / 25;
            var tin = [1, 1 + d * 0.25, 1 + d * 0.5, 1 + d, 3], tout = [3, 6 - d, 6 - d * 0.5, 6 - d * 0.25, 6];
            seul(cible);
            st = tool.apply({ recipe: id, direction: "in" });
            log("== " + id + " IN : " + st.status.text + (st.report && st.report.skipped.length ? "  IGNORES : " + st.report.skipped.join(" ; ") : ""));
            res = etat(cible, tin); totalErr += res.err;
            if (cible === texte) { log("    boites du texte : " + boites(texte, tin)); }
            seul(cible);
            st = tool.apply({ recipe: id, direction: "out" });
            log("== " + id + " OUT : " + st.status.text + (st.report && st.report.skipped.length ? "  IGNORES : " + st.report.skipped.join(" ; ") : ""));
            res = etat(cible, tout); totalErr += res.err;
            if (cible === texte) { log("    boites du texte : " + boites(texte, tout)); }
            seul(cible);
            st = tool.remove({});
            log("-- retire : " + st.status.text);
            res = etat(cible, [1, 3, 6]);
            if (res.expr !== 0) { log("    RESTE " + res.expr + " expression(s) apres retrait"); totalErr++; }
        }

        // 2. reposer une animation garde le marqueur a sa place
        seul(texte);
        tool.apply({ recipe: "fade", direction: "in" });
        var mk = texte.property("ADBE Marker"), mv = mk.keyValue(1);
        mk.removeKey(1); mk.setValueAtTime(2.5, mv);
        seul(texte);
        tool.apply({ recipe: "bounceUp", direction: "in" });
        log("== marqueur garde : attendu 2.5, obtenu " + fmt(texte.property("ADBE Marker").keyTime(1)) + " ; " + texte.property("ADBE Marker").numKeys + " marqueur(s)");
        etat(texte, [1, 1.75, 2.5]);

        // 3. effet retire a la main, puis marqueur supprime : pas d'erreur d'expression
        texte.property("ADBE Effect Parade").property(1).remove();
        res = etat(texte, [1, 1.75, 2.5]); totalErr += res.err;
        log("== effet retire a la main : " + res.err + " erreur(s)");
        texte.property("ADBE Marker").removeKey(1);
        res = etat(texte, [1, 1.75, 2.5]); totalErr += res.err;
        log("== marqueur supprime : " + res.err + " erreur(s)");
        seul(texte); tool.remove({});

        // 4. Pop : echelle avec keyframes de l'utilisateur, entree elastique + sortie douce, calque 3D
        var sc = solide.property("ADBE Transform Group").property("ADBE Scale");
        sc.setValueAtTime(1, [50, 50]); sc.setValueAtTime(6, [100, 100]);
        seul(solide); tool.apply({ recipe: "popElastic", direction: "in", frames: 25 });
        seul(solide); tool.apply({ recipe: "popSoft", direction: "out" });
        log("== pop sur une echelle animee (50 -> 100), entree de 25 images + sortie");
        res = etat(solide, [1, 1.2, 1.5, 2, 3.5, 5.28, 5.6, 6]); totalErr += res.err;
        log("    cles d'echelle de l'utilisateur toujours la : " + sc.numKeys);
        solide.threeDLayer = true;
        res = etat(solide, [1, 1.5, 2]); totalErr += res.err;
        seul(solide); st = tool.remove({});
        log("-- retire : " + st.status.text + " ; expression d'echelle [" + solide.property("ADBE Transform Group").property("ADBE Scale").expression + "] ; cles " + solide.property("ADBE Transform Group").property("ADBE Scale").numKeys);

        // 5. refus
        seul(solide); st = tool.apply({ recipe: "fade", direction: "in" });
        log("== texte sur un solide : " + st.status.text + " / " + (st.report ? st.report.skipped.join(" ; ") : ""));

        log("TOTAL ERREURS : " + totalErr);
        app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES);
        log("projet ferme sans enregistrer");
    } catch (err) {
        log("ERREUR DU SCRIPT : " + err.toString() + " (ligne " + err.line + ")");
        try { app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); } catch (e9) {}
    }
    try { app.endSuppressDialogs(false); } catch (e8) {}
    flush();
})();
