'use strict';
/*
 * Génère extension/CSXS/manifest.xml depuis extension/client/tools.json.
 *   node tools/manifest.js
 * Ne jamais modifier le manifeste à la main : il est régénéré par dev-install et release.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TOOLS_JSON = path.join(ROOT, 'extension', 'client', 'tools.json');
const MANIFEST = path.join(ROOT, 'extension', 'CSXS', 'manifest.xml');
const MIN_AE = '24.0';   // After Effects 2024 : à ajuster selon la plus ancienne version de l'équipe
const CSXS = '11.0';

function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function readList() {
    return JSON.parse(fs.readFileSync(TOOLS_JSON, 'utf8'));
}

function validate(list) {
    if (!/^\d+\.\d+\.\d+$/.test(String(list.version))) throw new Error('version invalide dans tools.json : ' + list.version);
    if (!Array.isArray(list.tools)) throw new Error('tools.json : « tools » doit être une liste');
    const seen = new Set();
    for (const t of list.tools) {
        if (!/^[a-z][a-z0-9-]*$/.test(String(t.id))) throw new Error("id d'outil invalide : " + t.id);
        if (seen.has(t.id)) throw new Error('id en double : ' + t.id);
        seen.add(t.id);
        for (const k of ['name', 'icon', 'version', 'script']) {
            if (!t[k]) throw new Error('champ « ' + k + ' » manquant pour ' + t.id);
        }
    }
    return list;
}

/** Ressources communes : page, cœur hôte, Node (contexte séparé : SIMINI.runProgram, service Claude). */
function resources(page) {
    return [
        '        <Resources>',
        '          <MainPath>' + page + '</MainPath>',
        '          <ScriptPath>./host/simini.jsx</ScriptPath>',
        '          <CEFCommandLine>',
        '            <Parameter>--allow-file-access-from-files</Parameter>',
        '            <Parameter>--allow-file-access</Parameter>',
        '            <Parameter>--enable-nodejs</Parameter>',
        '          </CEFCommandLine>',
        '        </Resources>',
    ];
}

/** Service Claude Code : extension invisible (sans menu), lancée avec After Effects, ou par le
 *  hub (requestOpenExtension) si After Effects ne la démarre pas lui-même. */
const SERVICE = { id: 'com.simini.mcp', page: './client/claude.html' };

function service() {
    return [
        '    <Extension Id="' + SERVICE.id + '">',
        '      <DispatchInfo>',
    ].concat(resources(SERVICE.page), [
        '        <Lifecycle>',
        '          <AutoVisible>false</AutoVisible>',
        '          <StartOn>',
        '            <Event>applicationActivate</Event>',
        '            <Event>com.adobe.csxs.events.ApplicationActivate</Event>',
        '            <Event>com.adobe.csxs.events.ApplicationInitialized</Event>',
        '          </StartOn>',
        '        </Lifecycle>',
        '        <UI>',
        '          <Type>Custom</Type>',
        '          <Geometry>',
        '            <Size><Height>100</Height><Width>100</Width></Size>',
        '          </Geometry>',
        '        </UI>',
        '      </DispatchInfo>',
        '    </Extension>',
    ]).join('\n');
}

function panel(x) {
    return [
        '    <Extension Id="' + x.id + '">',
        '      <DispatchInfo>',
    ].concat(resources(x.page), [
        '        <Lifecycle>',
        '          <AutoVisible>true</AutoVisible>',
        '        </Lifecycle>',
        '        <UI>',
        '          <Type>Panel</Type>',
        '          <Menu>' + esc(x.name) + '</Menu>',
        '          <Geometry>',
        '            <Size><Height>' + x.size[1] + '</Height><Width>' + x.size[0] + '</Width></Size>',
        '            <MinSize><Height>300</Height><Width>260</Width></MinSize>',
        '          </Geometry>',
        '        </UI>',
        '      </DispatchInfo>',
        '    </Extension>',
    ]).join('\n');
}

function buildManifest(list) {
    validate(list);
    const v = list.version;
    const panels = [{ id: 'com.simini.hub', name: 'Simi-ni', page: './client/index.html', size: [340, 640] }]
        // Un outil « hubOnly » (onglet Claude) vit dans le hub seulement : pas de panneau isolé.
        .concat(list.tools.filter((t) => !t.hubOnly).map((t) => ({ id: 'com.simini.tool.' + t.id, name: 'Simi-ni – ' + t.name, page: './client/tool.html', size: [320, 560] })));
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<ExtensionManifest Version="' + CSXS + '" ExtensionBundleId="com.simini" ExtensionBundleVersion="' + v + '" ExtensionBundleName="Simi-ni" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
        '  <ExtensionList>',
        panels.concat([SERVICE]).map((x) => '    <Extension Id="' + x.id + '" Version="' + v + '"/>').join('\n'),
        '  </ExtensionList>',
        '  <ExecutionEnvironment>',
        '    <HostList>',
        '      <Host Name="AEFT" Version="[' + MIN_AE + ',99.9]"/>',
        '    </HostList>',
        '    <LocaleList>',
        '      <Locale Code="All"/>',
        '    </LocaleList>',
        '    <RequiredRuntimeList>',
        '      <RequiredRuntime Name="CSXS" Version="' + CSXS + '"/>',
        '    </RequiredRuntimeList>',
        '  </ExecutionEnvironment>',
        '  <DispatchInfoList>',
        panels.map(panel).concat([service()]).join('\n'),
        '  </DispatchInfoList>',
        '</ExtensionManifest>',
        '',
    ].join('\n');
}

function writeManifest() {
    const xml = buildManifest(readList());
    fs.mkdirSync(path.dirname(MANIFEST), { recursive: true });
    fs.writeFileSync(MANIFEST, xml, 'utf8');
    return xml;
}

module.exports = { buildManifest, validate, readList, writeManifest, MANIFEST, TOOLS_JSON, ROOT, MIN_AE, CSXS, SERVICE };

if (require.main === module) {
    try {
        writeManifest();
        console.log('Manifeste écrit : ' + MANIFEST);
    } catch (e) {
        console.error('Échec : ' + e.message);
        process.exit(1);
    }
}
