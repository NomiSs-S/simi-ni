'use strict';
/*
 * Prépare une version de Simi-ni :
 *   node tools/release.js --dry-run   vérifie tools.json et régénère le manifeste
 *   node tools/release.js             signe extension/ en dist/Simi-ni-<version>.zxp
 *                                     et prépare les installeurs dans dist/
 * Variables : ZXPSIGNCMD, SIMINI_CERT_PASSWORD, SIMINI_CERT (défaut ~/.simini/simini-cert.p12, sinon le dossier
 * d'avant le renommage, ~/.siming/siming-cert.p12 ; SIMING_CERT_PASSWORD et SIMING_CERT sont encore lues).
 * Ensuite : créer la Release GitHub v<version> et y joindre les fichiers de dist/.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { readList, validate, writeManifest, ROOT } = require('./manifest');
const { zip } = require('./zip');

const DIST = path.join(ROOT, 'dist');
const INSTALLER_DIR = path.join(__dirname, 'installer');
const TSA = 'http://timestamp.digicert.com';
const WIN_INSTALLER = 'Simi-ni-Installer-Windows.bat';
const MAC_INSTALLER = 'Simi-ni-Installer.command';
const MAC_ZIP = 'Simi-ni-Installer-macOS.zip';

/**
 * Lance ZXPSignCmd. En cas d'échec, l'erreur ne garde que le code de sortie :
 * le message d'origine de execFileSync recopie la ligne de commande, donc le mot de passe.
 */
function runZxpSign(tool, args) {
    try {
        execFileSync(tool, args, { stdio: 'inherit' });
    } catch (e) {
        throw new Error('ZXPSignCmd a échoué (code ' + e.status + ')');
    }
}

function certPath() {
    if (process.env.SIMINI_CERT || process.env.SIMING_CERT) return process.env.SIMINI_CERT || process.env.SIMING_CERT;
    const cert = path.join(os.homedir(), '.simini', 'simini-cert.p12');
    const before = path.join(os.homedir(), '.siming', 'siming-cert.p12');   // avant le renommage (PC de Simon)
    return fs.existsSync(cert) || !fs.existsSync(before) ? cert : before;
}

function checkRepository(list) {
    const repo = String(list.repository || '');
    if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repo) || /^OWNER\//.test(repo)) {
        throw new Error('« repository » de tools.json à renseigner (compte/simi-ni) : ' + repo);
    }
}

/** Installeurs remplis avec le dépôt : .bat en CRLF, .command en LF. */
function installers(list) {
    const fill = (name) => fs.readFileSync(path.join(INSTALLER_DIR, name), 'utf8').replace(/__REPO__/g, list.repository);
    return {
        bat: fill(WIN_INSTALLER).replace(/\r?\n/g, '\r\n'),
        cmd: fill(MAC_INSTALLER).replace(/\r\n/g, '\n'),
    };
}

function writeInstallers(list, dir) {
    const out = dir || DIST;
    const { bat, cmd } = installers(list);
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, WIN_INSTALLER), bat, 'utf8');
    fs.writeFileSync(path.join(out, MAC_ZIP),
        zip([{ name: MAC_INSTALLER, data: Buffer.from(cmd, 'utf8'), mode: 0o755 }]));
}

/**
 * Retire les fichiers « ._ » que macOS écrit à côté de chaque fichier sur un disque non Apple
 * (exFAT, FAT) : ZXPSignCmd les signerait avec le reste et After Effects les prendrait pour
 * du code (._mcp.jsx). Rend leurs chemins relatifs à dir.
 */
function removeAppleDouble(dir) {
    const removed = [];
    (function walk(d) {
        for (const name of fs.readdirSync(d)) {
            const full = path.join(d, name);
            const st = fs.statSync(full);
            if (/^\._/.test(name) && st.isFile()) {
                fs.unlinkSync(full);
                removed.push(path.relative(dir, full));
            } else if (st.isDirectory()) {
                walk(full);
            }
        }
    })(dir);
    return removed;
}

/**
 * Copie de dir dans le dossier temporaire du système, sans les « ._ ». Signer sur place, sur le disque
 * exFAT, en recrée : macOS en écrit un pour le manifeste régénéré, et pour META-INF et mimetype que
 * ZXPSignCmd pose dans le dossier signé ; ils finissaient dans le .zxp. Rend le chemin de la copie.
 */
function stageClean(dir) {
    const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'simini-sign-'));
    const out = path.join(stage, 'extension');
    fs.cpSync(dir, out, { recursive: true, filter: (src) => !/^\._/.test(path.basename(src)) });
    return out;
}

function sign(list) {
    const tool = process.env.ZXPSIGNCMD;
    if (!tool || !fs.existsSync(tool)) throw new Error('ZXPSIGNCMD doit pointer vers ZXPSignCmd');
    const cert = certPath();
    if (!fs.existsSync(cert)) throw new Error('Certificat introuvable : ' + cert + ' (node tools/make-cert.js)');
    const pwd = process.env.SIMINI_CERT_PASSWORD || process.env.SIMING_CERT_PASSWORD;
    if (!pwd) throw new Error('SIMINI_CERT_PASSWORD manquant');
    fs.mkdirSync(DIST, { recursive: true });
    const out = path.join(DIST, 'Simi-ni-' + list.version + '.zxp');
    if (fs.existsSync(out)) fs.unlinkSync(out);
    const src = stageClean(path.join(ROOT, 'extension'));
    try {
        runZxpSign(tool, ['-sign', src, out, cert, pwd, '-tsa', TSA]);
    } finally {
        fs.rmSync(path.dirname(src), { recursive: true, force: true });
    }
    return out;
}

function main(argv) {
    const dry = argv.includes('--dry-run');
    const list = validate(readList());
    const junk = removeAppleDouble(path.join(ROOT, 'extension'));
    if (junk.length) console.log('Fichiers « ._ » de macOS retirés de extension/ : ' + junk.length);
    writeManifest();
    installers(list);   // vérifie que les modèles existent
    if (dry) {
        console.log('Vérification OK : Simi-ni ' + list.version + ', ' + list.tools.length + ' outil(s).');
        return;
    }
    checkRepository(list);
    const zxp = sign(list);
    writeInstallers(list);
    console.log('Prêt dans dist/ : ' + path.basename(zxp) + ', ' + WIN_INSTALLER + ', ' + MAC_ZIP);
    console.log('Crée la Release GitHub v' + list.version + ' et joins ces trois fichiers.');
    console.log('Première ligne des notes : « Ajout : … » ou « Correction : … » (affichée par l\'installeur).');
}

module.exports = { installers, writeInstallers, checkRepository, sign, runZxpSign, removeAppleDouble, stageClean, main, DIST };

if (require.main === module) {
    try {
        main(process.argv.slice(2));
    } catch (e) {
        console.error('Échec : ' + e.message);
        process.exit(1);
    }
}
