// ===== ONGLET AIDE : le mode d'emploi du site =====
// Rangé comme le site : une rubrique par grand onglet, une section par écran ou par
// notion, puis des pas-à-pas, les questions fréquentes et un glossaire. Chaque
// section dit à quoi sert l'écran, comment s'en servir et ce qu'il faut savoir.
// Les accès (qui voit, qui modifie) ne sont pas recopiés ici : ils sont lus au
// serveur (/api/aide/acces), réglages du superadmin compris, et restent donc justes.
// Le bouton « ? » en bas à droite de chaque écran ouvre la section qui le décrit.
//
// L'aide ne montre QUE ce que la session ouvre : une section dont l'écran est fermé
// à la session n'apparaît ni dans les rubriques, ni dans la recherche, ni par un
// renvoi. C'est la connexion en cours qui compte : un enseignant entré sans son mot
// de passe n'a l'aide que de ce qu'ouvre cette connexion-là.
//
// Ce fichier est chargé après le script principal de index.html, dont il utilise
// l'état (state, tabHidden, canEditTab…) et les fonctions de navigation. Le contenu
// n'est construit qu'au premier affichage : tout ce qu'il emprunte existe alors.

// ---- Briques de rédaction ----
function _aUi(t) { return `<span class="aide-ui">${t}</span>`; }          // bouton, case, liste
function _aOng(t) { return `<span class="aide-ong">${t}</span>`; }        // onglet › sous-onglet
function _aLien(id, t) {           // renvoi vers une autre section (texte simple si elle est fermée)
    return `<a href="#" class="aide-lien" data-aide-lien="${id}" onclick="aideAller('${id}');return false">${t}</a>`;
}
function _aEx(titre, html) {
    return `<div class="aide-ex"><div class="aide-ex-t">Exemple — ${titre}</div>${html}</div>`;
}
function _aTip(html) { return `<div class="aide-tip"><b>Astuce.</b> ${html}</div>`; }
function _aWarn(html) { return `<div class="aide-warn"><b>Attention.</b> ${html}</div>`; }
// Étapes numérotées ; une étape vide (écran fermé à la session, cf. _aSi) est sautée
function _aSteps(items) { return `<ol class="aide-steps">${items.filter(Boolean).map(i => `<li>${i}</li>`).join('')}</ol>`; }
// Pastille colorée, aux couleurs qu'elle a dans le site (décisions de jury, statuts…)
function _aCode(txt, style, titre) {
    return `<span class="aide-code" style="${style || 'background:#f3f4f6;color:#374151'}"${
        titre ? ` title="${esc(titre)}"` : ''}>${txt}</span>`;
}
function _aDec(code) {          // décision d'année (grille Jury)
    return _aCode(code, (typeof _JURY_DEC_STYLE !== 'undefined' && _JURY_DEC_STYLE[code]) || '');
}
function _aUe(code) {           // code d'UE (grille Jury)
    return _aCode(code, (typeof _JURY_CODE_STYLE !== 'undefined' && _JURY_CODE_STYLE[code]) || '');
}
function _aStatut(st) {         // statut d'un étudiant dans sa cohorte
    return _aCode(st, 'background:' + (typeof _statutColor === 'function' ? _statutColor(st) : '#f3f4f6')
        + ';color:#374151');
}
// Passage écrit seulement pour les sessions qui ouvrent l'écran `cle` (une clé ou une
// liste : il suffit d'une), ou qui peuvent y enregistrer (_aSiModif). À employer dans
// des sections dont le texte est une fonction : il se calcule alors à l'affichage.
function _aSi(cle, html) { return [].concat(cle).some(_aideOngletOuvert) ? html : ''; }
function _aSiModif(cle, html) {
    return [].concat(cle).some(k => _aideOngletOuvert(k) && canEditTab(k)) ? html : '';
}
// Passage réservé au compte Admin (superadmin)
function _aSuper(html) { return state.superadmin ? html : ''; }
// Lignes d'un tableau d'onglets : [clé(s), cellule, cellule…], celles des écrans ouverts seulement
function _aLignes(rows) {
    return rows.map(([cle, ...cells]) => _aSi(cle, `<tr>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`)).join('');
}

// ---- État de l'onglet ----
const _aide = {
    rub: 'demarrer',    // rubrique affichée
    q: '',              // recherche en cours
    acces: null,        // réponse de /api/aide/acces (null tant qu'elle n'est pas lue)
    aller: null,        // section à montrer au prochain rendu (bouton « ? », renvoi)
    marquer: null,      // mots à surligner dans la section ouverte depuis la recherche
    sections: null,     // contenu, construit au premier affichage
    texte: null,        // texte brut de chaque section, pour la recherche
};

const AIDE_RUBRIQUES = [
    { id: 'demarrer', titre: 'Prise en main',
      intro: "Ce qu'il faut savoir avant tout : se connecter, les profils et leurs droits, les années universitaires, et la façon dont le site enregistre." },
    { id: 'service', titre: 'Service & EDT',
      intro: "L'onglet Service : le bilan des services, la répartition des heures semaine par semaine, les matières, les contraintes et la comparaison avec Hyperplanning." },
    { id: 'promotions', titre: 'Promotions',
      intro: "Une promotion est une cohorte de trois ans. On y gère son effectif, ses groupes, son calendrier, ses notes, ses jurys et le devenir de chaque étudiant." },
    { id: 'etudiants', titre: 'Étudiants',
      intro: "Le registre des étudiants, la fiche de chacun et les photos (trombinoscope)." },
    { id: 'suivi', titre: 'Stages & alternance',
      intro: "Les fiches de suivi des stagiaires et des alternants : entreprise, tuteurs, mission, et leurs statistiques." },
    { id: 'programme', titre: 'Programme',
      intro: "Le programme national : matières, compétences (UE), coefficients, volumes horaires et contenus." },
    { id: 'stats', titre: 'Statistiques',
      intro: "Le tableau de bord du département : étudiants, recrutement, parcours, résultats et enseignement." },
    { id: 'salons', titre: 'Salons étudiants',
      intro: "Les salons, forums et portes ouvertes de l'année : le calendrier, l'inscription des enseignants, les étudiants présents, les comptes rendus et leur bilan." },
    { id: 'admin', titre: 'Administration',
      intro: "Les enseignants et leurs accès, les salles, les paramètres du site, les sauvegardes et le journal, et l'onglet Mon Compte." },
    { id: 'exemples', titre: 'Pas à pas',
      intro: "Les grandes tâches de l'année, du début à la fin, dans l'ordre où on les fait." },
    { id: 'faq', titre: 'Questions fréquentes',
      intro: "Les situations qui reviennent le plus souvent, et ce qu'il faut faire." },
    { id: 'glossaire', titre: 'Glossaire',
      intro: "Les sigles et les mots du site, du BUT et de la scolarité." },
];

// ---- Accès : ce que la session ouvre ----
// Groupe parent d'une clé d'onglet : un sous-onglet n'est ouvert que si son onglet l'est
function _aideParent(key) {
    const g = key.split(':')[0];
    return { promo: 'nav:promotions', prog: 'nav:programme', st: 'nav:statistiques',
             svc: 'nav:service', rep: 'svc:repartition' }[g] || null;
}
// L'onglet `key` est-il ouvert à la session ? Mêmes règles que la barre d'onglets :
// accès calculés par le serveur, puis boutons masqués selon le rôle.
function _aideOngletOuvert(key) {
    if (!key) return true;
    if (tabHidden(key)) return false;
    const parent = _aideParent(key);
    if (parent && !_aideOngletOuvert(parent)) return false;
    if (key.startsWith('promo:')) {
        // Hors de l'onglet Saisie Notes : c'est la page Promotions qui compte ici
        const garde = _promoSaisieOnly;
        _promoSaisieOnly = false;
        try { return _promoTabAllowed(key.slice(6)); } finally { _promoSaisieOnly = garde; }
    }
    const el = _tvEl(key);
    return !el || getComputedStyle(el).display !== 'none';
}
// Clés d'accès d'une section : une seule le plus souvent, plusieurs quand le même
// écran s'atteint par deux onglets selon le profil (Saisie Notes)
function _aideCles(s) { return !s.onglet ? [] : [].concat(s.onglet); }
// Section utile à la session : un de ses écrans est ouvert ; pour une section qui
// décrit une tâche (pour: 'modifier'), la session peut y enregistrer ; pour une tâche
// d'administration de l'écran (pour: 'gerer' — au-delà de ce qu'un enseignant y fait
// pour lui-même), elle y agit en administrateur ; pour une tâche du compte Admin
// (pour: 'superadmin'), c'est lui qui est connecté.
function _aideOuvert(s) {
    if (s.pour === 'superadmin' && !state.superadmin) return false;
    const ks = _aideCles(s);
    return !ks.length || ks.some(k => _aideOngletOuvert(k) && (s.pour !== 'modifier' || canEditTab(k))
                                      && (s.pour !== 'gerer' || adminPower(k)));
}
// Écran à ouvrir : `cible` suit l'ordre de `onglet` — le premier ouvert à la session
function _aideCible(s) {
    if (!s.cible) return null;
    const ks = _aideCles(s), cs = [].concat(s.cible);
    for (let i = 0; i < cs.length; i++) {
        const k = ks[Math.min(i, ks.length - 1)];
        if (!k || _aideOngletOuvert(k)) return cs[i];
    }
    return null;
}
// Section `id` affichable à la session (existe, et son écran lui est ouvert)
function _aideVisible(id) {
    const s = (_aide.sections || []).find(x => x.id === id);
    return !!s && _aideOuvert(s);
}
// Rubrique qui a au moins une section affichable à la session
function _aideRubriqueVisible(id) { return (_aide.sections || []).some(s => s.rub === id && _aideOuvert(s)); }
// Titre et présentation d'une rubrique : l'Administration réduite au seul Mon Compte
// (session d'enseignant) prend le nom de ce qu'elle contient
function _aideRubAdminSeule(r) {
    if (r.id !== 'admin') return false;
    const ids = (_aide.sections || []).filter(s => s.rub === 'admin' && _aideOuvert(s)).map(s => s.id);
    return ids.length === 1 && ids[0] === 'mon-compte';
}
function _aideRubTitre(r) { return _aideRubAdminSeule(r) ? 'Mon Compte' : r.titre; }
function _aideRubIntro(r) { return _aideRubAdminSeule(r) ? 'Vos coordonnées et vos heures hors GIM.' : r.intro; }
// Renvois d'une zone affichée : un lien vers une section fermée à la session redevient
// du texte, une carte vers une rubrique vide disparaît
function _aideNettoyerLiens(el) {
    el.querySelectorAll('a[data-aide-lien]').forEach(a => {
        if (_aideVisible(a.dataset.aideLien)) return;
        a.replaceWith(...a.childNodes);
    });
    el.querySelectorAll('[data-aide-carte]').forEach(c => {
        const cible = c.dataset.aideCarte;
        const ok = cible.startsWith('rub:') ? _aideRubriqueVisible(cible.slice(4)) : _aideVisible(cible);
        if (!ok) c.remove();
    });
}
// Profils d'onglets de la session (pour les repérer dans les pastilles d'accès)
function _aideMesProfils() {
    if (state.superadmin) return [];
    if (state.role === 'admin')
        return state.resp.length ? state.resp.map(r => 'resp_' + r).concat('teacher_pwd') : ['admin'];
    return ['teacher_pwd'];
}
function _aideNoeud(key) {
    const find = nodes => {
        for (const n of nodes || []) {
            if (n.key === key) return n;
            const r = find(n.children);
            if (r) return r;
        }
        return null;
    };
    return _aide.acces ? find(_aide.acces.tree) : null;
}
// Pastilles « Modifier : … · Consulter : … » d'une section, d'après les accès réels ;
// une ligne par onglet ouvert à la session quand elle en a plusieurs, chacune nommée
function _aideAccesSection(s) {
    const ks = _aideCles(s).filter(_aideOngletOuvert);
    if (ks.length < 2) return _aideAccesHtml(ks[0]);
    // Nom complet (« Promotions › Saisie Notes ») : deux onglets peuvent porter le même libellé
    const nom = k => [_aideParent(k), k].filter(Boolean).map(x => (_aideNoeud(x) || {}).label).filter(Boolean).join(' › ');
    return ks.map(k => _aideAccesHtml(k, nom(k))).join('');
}
function _aideAccesHtml(key, nom) {
    const a = _aide.acces && key && _aide.acces.acces[key];
    if (!a) return '';
    const moi = new Set(_aideMesProfils());
    const chip = (p, modif) => `<span class="aide-prof${modif ? ' modif' : ''}${moi.has(p) ? ' moi' : ''}"${
        moi.has(p) ? ' title="Votre session"' : ''}>${esc(TAB_PROFILE_LABELS[p] || p)}</span>`;
    const modif = a.modifier;
    const voir = a.voir.filter(p => !modif.includes(p));
    const noeud = _aideNoeud(key);
    let html = nom ? `<span class="aide-acces-l" style="color:#374151">${esc(nom)} —</span>` : '';
    if (modif.length) html += `<span class="aide-acces-l">Modifier :</span>${modif.map(p => chip(p, true)).join('')}`;
    if (voir.length) html += `<span class="aide-acces-l">${noeud && noeud.consultation ? 'Ouvert à' : 'Consulter'} :</span>${
        voir.map(p => chip(p)).join('')}`;
    html += modif.length || voir.length
        ? '<span class="aide-acces-l" title="Le compte Admin a tous les droits, partout">· superadmin : tout</span>'
        : '<span class="aide-acces-l">Réservé au superadmin</span>';
    return `<div class="aide-acces">${html}</div>`;
}

// ---- Rendu ----
async function aideCharger() {
    if (!_aide.sections) _aide.sections = _aideConstruire();
    if (!_aide.acces) {
        try { _aide.acces = await api('/aide/acces'); } catch (e) { _aide.acces = null; }
        _aide.texte = null;     // des sections se calculent d'après les accès
    }
    const q = document.getElementById('aide-q');
    _aide.q = q ? q.value.trim() : '';
    aideRender();
}

function aideRubrique(id) {
    _aide.rub = id;
    _aide.q = '';
    const q = document.getElementById('aide-q');
    if (q) q.value = '';
    aideRender();
    window.scrollTo(0, 0);
}

function aideRechercher(v) {
    _aide.q = (v || '').trim();
    aideRender();
}

// Montre une section : depuis un renvoi, un résultat de recherche ou le bouton « ? ».
// Une section fermée à la session ne s'ouvre pas : on reste sur l'accueil de l'aide.
function aideAller(id, mots) {
    if (!_aide.sections) _aide.sections = _aideConstruire();
    if (!_aideVisible(id)) { id = 'bienvenue'; mots = null; }
    _aide.aller = id;
    _aide.marquer = mots || null;
    _aide.q = '';
    const q = document.getElementById('aide-q');
    if (q) q.value = '';
    if (!document.getElementById('page-aide').classList.contains('active')) { showPage('aide'); return; }
    aideRender();
}

function aideRender() {
    const secs = _aide.sections;
    if (!secs) return;
    // Seules existent à l'écran les sections que la session ouvre (_aideOuvert)
    const cible = _aide.aller && secs.find(s => s.id === _aide.aller && _aideOuvert(s));
    if (cible) _aide.rub = cible.rub;
    const rubs = AIDE_RUBRIQUES.filter(r => _aideRubriqueVisible(r.id));
    if (!rubs.some(r => r.id === _aide.rub)) _aide.rub = (rubs[0] || AIDE_RUBRIQUES[0]).id;
    document.getElementById('aide-rubriques').innerHTML = rubs.map(r =>
        `<button type="button" class="subtab${!_aide.q && r.id === _aide.rub ? ' active' : ''}"
            onclick="aideRubrique('${r.id}')">${esc(_aideRubTitre(r))}</button>`).join('');
    const el = document.getElementById('aide-content');
    if (_aide.q) {
        el.innerHTML = _aideRenduRecherche();
        _aideNettoyerLiens(el);
        return;
    }
    const rub = AIDE_RUBRIQUES.find(r => r.id === _aide.rub);
    const liste = secs.filter(s => s.rub === _aide.rub && _aideOuvert(s));
    el.innerHTML = `<div class="aide-layout">
        <aside class="aide-toc"><div class="aide-toc-t">${esc(_aideRubTitre(rub))}</div>${liste.map(s =>
            `<a href="#" data-aide="${s.id}" onclick="aideAller('${s.id}');return false">${s.titre}</a>`).join('')}</aside>
        <div>
            <p class="aide-intro">${_aideRubIntro(rub)}</p>
            ${liste.map(_aideSection).join('')}
        </div></div>`;
    _aideNettoyerLiens(el);
    if (cible) {
        const sec = document.getElementById('aide-s-' + cible.id);
        if (sec) {
            if (_aide.marquer) _aideSurlignerDans(sec, _aide.marquer);
            sec.scrollIntoView({ block: 'start' });
            sec.classList.add('aide-flash');
            setTimeout(() => sec.classList.remove('aide-flash'), 1900);
        }
        _aide.aller = null;
        _aide.marquer = null;
    }
    _aideSuivreSommaire();
}

// Une section (toujours ouverte à la session : aideRender ne rend que celles-là)
function _aideSection(s) {
    const html = typeof s.html === 'function' ? s.html() : s.html;
    const cible = _aideCible(s);
    return `<section class="aide-sec" id="aide-s-${s.id}">
        <h2>${s.titre}</h2>
        ${s.chemin ? `<div class="aide-chemin">${s.chemin}</div>` : ''}
        ${_aideAccesSection(s)}
        ${html}
        ${cible ? `<div class="aide-ouvrir"><button type="button" class="btn btn-secondary btn-sm"
            onclick="aideOuvrir('${cible}')">Ouvrir cet écran →</button></div>` : ''}
    </section>`;
}

// Sommaire : la section en cours de lecture y est mise en avant
function _aideSuivreSommaire() {
    const page = document.getElementById('page-aide');
    if (!page || !page.classList.contains('active')) return;
    const liens = [...document.querySelectorAll('.aide-toc a[data-aide]')];
    if (!liens.length) return;
    let cur = liens[0].dataset.aide;
    for (const a of liens) {
        const sec = document.getElementById('aide-s-' + a.dataset.aide);
        if (sec && sec.getBoundingClientRect().top < 140) cur = a.dataset.aide;
    }
    liens.forEach(a => a.classList.toggle('active', a.dataset.aide === cur));
}
let _aideScrollPrevu = false;
window.addEventListener('scroll', () => {
    if (_aideScrollPrevu) return;
    _aideScrollPrevu = true;
    requestAnimationFrame(() => { _aideScrollPrevu = false; _aideSuivreSommaire(); });
}, { passive: true });

// ---- Recherche ----
function _aideTexte(s) {
    if (!_aide.texte) _aide.texte = {};
    if (!_aide.texte[s.id]) {
        const div = document.createElement('div');
        div.innerHTML = typeof s.html === 'function' ? s.html() : s.html;
        const corps = div.textContent.replace(/\s+/g, ' ').trim();
        const titre = s.titre.replace(/<[^>]+>/g, '');
        _aide.texte[s.id] = { titre, corps, cle: _sansAccent(titre + ' ' + (s.chemin || '') + ' '
                                                            + corps + ' ' + (s.mots || '')) };
    }
    return _aide.texte[s.id];
}
function _aideMots(q) { return _sansAccent(q).split(/\s+/).filter(m => m.length > 1 || /\d/.test(m)); }

// Texte échappé, mots surlignés (sans tenir compte des accents ni de la casse)
function _aideSurligner(txt, mots) {
    const cle = _sansAccent(txt);
    const zones = [];
    mots.forEach(m => {
        for (let i = cle.indexOf(m); i >= 0 && zones.length < 60; i = cle.indexOf(m, i + m.length))
            zones.push([i, i + m.length]);
    });
    zones.sort((a, b) => a[0] - b[0]);
    let out = '', pos = 0;
    zones.forEach(([a, b]) => {
        if (a < pos) return;
        out += esc(txt.slice(pos, a)) + '<mark>' + esc(txt.slice(a, b)) + '</mark>';
        pos = b;
    });
    return out + esc(txt.slice(pos));
}
// Surligne les mots cherchés dans une section affichée (nœuds de texte seulement)
function _aideSurlignerDans(el, mots) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const noeuds = [];
    while (walker.nextNode()) noeuds.push(walker.currentNode);
    noeuds.forEach(n => {
        if (!n.nodeValue.trim() || n.parentNode.closest('button, .aide-acces')) return;
        const cle = _sansAccent(n.nodeValue);
        if (!mots.some(m => cle.includes(m))) return;
        const span = document.createElement('span');
        span.innerHTML = _aideSurligner(n.nodeValue, mots);
        n.parentNode.replaceChild(span, n);
    });
}
// Extrait du texte autour de la première occurrence trouvée
function _aideExtrait(corps, mots) {
    const cle = _sansAccent(corps);
    let i = -1;
    for (const m of mots) { const j = cle.indexOf(m); if (j >= 0 && (i < 0 || j < i)) i = j; }
    if (i < 0) return _aideSurligner(corps.slice(0, 200), mots) + (corps.length > 200 ? '…' : '');
    const a = Math.max(0, i - 90), b = Math.min(corps.length, i + 190);
    return (a ? '…' : '') + _aideSurligner(corps.slice(a, b), mots) + (b < corps.length ? '…' : '');
}
// Résultats : parmi les seules sections ouvertes à la session — le reste n'est ni
// cherché, ni compté
function _aideRenduRecherche() {
    const mots = _aideMots(_aide.q);
    if (!mots.length) return '<div class="empty">Tapez au moins deux lettres.</div>';
    const trouve = _aide.sections.filter(s => _aideOuvert(s) && mots.every(m => _aideTexte(s).cle.includes(m)));
    // Pertinence : les mots dans le titre d'abord, puis le nombre d'occurrences
    const score = s => {
        const t = _aideTexte(s), titre = _sansAccent(t.titre);
        return mots.reduce((n, m) => n + (titre.includes(m) ? 50 : 0) + t.cle.split(m).length - 1, 0);
    };
    const scores = new Map(trouve.map(s => [s, score(s)]));
    trouve.sort((a, b) => scores.get(b) - scores.get(a));
    const rubTitre = id => { const r = AIDE_RUBRIQUES.find(x => x.id === id); return r ? _aideRubTitre(r) : ''; };
    // Attribut entre guillemets doubles : le JSON échappé y redevient du JS valide,
    // apostrophes des mots comprises
    const motsJs = esc(JSON.stringify(mots));
    return `<p class="aide-intro"><strong>${trouve.length}</strong> résultat${trouve.length > 1 ? 's' : ''} pour
            « ${esc(_aide.q)} »${trouve.length ? ' — cliquez pour ouvrir la section' : ''}.</p>
        ${trouve.map(s => `<div class="aide-res" onclick="aideAller('${s.id}', ${motsJs})">
            <b>${_aideSurligner(_aideTexte(s).titre, mots)}</b>
            <div class="aide-chemin">${esc(rubTitre(s.rub))}${s.chemin ? ' · ' + s.chemin : ''}</div>
            <p>${_aideExtrait(_aideTexte(s).corps, mots)}</p></div>`).join('')}
        ${!trouve.length ? `<div class="empty">Rien ne correspond. Essayez un autre mot, ou parcourez les rubriques
            (le <a href="#" class="aide-lien" onclick="aideRubrique('glossaire');return false">glossaire</a> explique les sigles).</div>` : ''}`;
}

// ---- Aller sur un écran du site depuis l'aide ----
// `cible` : « page » ou « page/sous-onglet » (promotions/jury, repartition/jour,
// statistiques/recrutement, stages/stats, etudiants/trombi, programme/contenu…)
function aideOuvrir(cible) {
    const [page, sous] = cible.split('/');
    if (page === 'promotions' && sous) {
        _promoSaisieOnly = false;
        if (_promoTabAllowed(sous)) { _promoTab = sous; _syncPromoSubtabs(); }
    } else if (page === 'programme' && sous) {
        if (sous === 'contenu-edit') { _progTab = 'contenu'; _contTab = 'edit'; }
        else _progTab = sous;
    } else if (page === 'statistiques' && sous) {
        _statsTab = sous;
    } else if ((page === 'stages' || page === 'alternance') && sous) {
        _suiviState(page).tab = sous;
    } else if (page === 'salons' && sous) {
        _salons.tab = sous;
    } else if (page === 'etudiants') {
        _etuSelected = null;
        _studentCard = null;
        if (['trombi', 'liste', 'convoquer', 'signalements'].includes(sous)) {
            _etuVue = sous;
            try { localStorage.setItem('etuVue', sous); } catch (e) { /* sans mémoire */ }
        }
    }
    showPage(page);
    if (page === 'repartition' && sous) showRepTab(sous);
    else if (page === 'programme' && sous) setTimeout(() => {
        // Le sous-onglet s'affiche une fois le programme relu (loadPage le rouvre aussi)
        const b = document.getElementById('prog-subtab-' + _progTab);
        if (b && !b.classList.contains('active')) b.click();
    }, 0);
    window.scrollTo(0, 0);
}

// ---- Bouton « ? » : l'aide de l'écran affiché ----
const _AIDE_CONTEXTE = {
    'svc:repartition-enseignant': 'bilan', 'rep:annuelle': 'rep-annuelle', 'rep:jour': 'rep-jour',
    'svc:matieres': 'matieres', 'svc:contraintes': 'contraintes',
    'svc:contraintes-matiere': 'contraintes-matiere', 'svc:comparaison': 'comparaison',
    'promo:effectif': 'promo-effectifs', 'promo:groupes': 'promo-groupes',
    'promo:calendrier': 'promo-calendrier', 'promo:saisie': 'promo-saisie', 'nav:saisie': 'promo-saisie',
    'promo:notes': 'promo-bulletins', 'promo:jury': 'promo-jury', 'promo:devenir': 'promo-devenir',
    'promo:actions': 'promo-actions',
    'prog:coeff': 'prog-coeff', 'prog:matieres': 'prog-matieres', 'prog:contenu': 'prog-contenu',
    'prog:actions': 'prog-actions',
    'nav:enseignants': 'enseignants', 'nav:salles': 'salles', 'nav:journal': 'journal',
    'nav:parametres': 'parametres', 'nav:mon-compte': 'mon-compte',
};
function aideContexte() {
    const key = _currentTabKey() || '';
    let id = _AIDE_CONTEXTE[key];
    if (key.startsWith('etu:')) id = _etuSelected ? (_etuFicheTab === 'suivi' ? 'etu-suivi' : 'etu-fiche')
        : _etuVue === 'trombi' ? 'etu-photos' : _etuVue === 'convoquer' ? 'etu-convoquer'
        : _etuVue === 'signalements' ? 'etu-signalements' : 'etu-liste';
    else if (key === 'nav:statistiques') id = 'stats-' + _statsTab;
    else if (key === 'nav:stages' || key === 'nav:alternance')
        id = { stats: 'suivi-stats', documents: 'alt-documents', depots: 'alt-depots', visites: 'alt-visites' }[
            _suiviState(key.slice(4)).tab] || 'suivi-fiches';
    else if (key === 'nav:salons') id = _salons.tab === 'bilan' ? 'salons-bilan' : 'salons-vue';
    if (!_aide.sections) _aide.sections = _aideConstruire();
    if (!id || !_aide.sections.some(s => s.id === id)) id = 'bienvenue';
    aideAller(id);
}

// ---- Contenu ----
// Une section : { id, rub, titre, chemin, onglet (clé d'accès, cf. _TAB_TREE),
// pour ('modifier' : tâche réservée à qui peut y enregistrer ; 'gerer' : à qui y agit
// en administrateur), cible (écran à ouvrir), mots (synonymes pour la recherche),
// html (texte, ou fonction quand il dépend de la session) }.
function _aideConstruire() {
    return [].concat(_aideDemarrer(), _aideService(), _aidePromotions(), _aideEtudiants(), _aideSuivi(),
                     _aideProgramme(), _aideStats(), _aideSalons(), _aideAdmin(), _aideExemples(), _aideFaq(),
                     _aideGlossaire());
}

// Les onglets que la session voit dans la barre, avec leur libellé
function _aideMesOnglets() {
    return [...document.querySelectorAll('nav > button[id^="nav-"], nav > button[id^="grp-"]')]
        .filter(b => getComputedStyle(b).display !== 'none' && b.id !== 'nav-aide')
        .map(b => _aUi(esc(b.textContent.trim()))).join(' ');
}
function _aideQuiSuisJe() {
    if (state.superadmin) return 'avec le compte <b>Admin</b> : superadmin, vous avez tous les droits.';
    if (state.role === 'admin' && state.resp.length)
        return `en <b>session normale</b>, avec vos responsabilités (<b>${esc(respLabel(state.resp))}</b>) :
            vous avez les droits de ces domaines, en plus de ce que fait tout enseignant.`;
    if (state.role === 'admin')
        return 'en <b>session admin</b> (enseignant administrateur) : vous avez les droits d\'administration, sauf ceux réservés au superadmin.';
    return 'comme <b>enseignant</b> : vous consultez les promotions et saisissez vos notes.';
}
// Tableau des accès : les onglets que la session voit (tous pour le superadmin), avec,
// pour chacun, ce que chaque profil peut y faire
function _aideTableAcces() {
    const d = _aide.acces;
    if (!d) return '<p class="aide-masques">Le tableau des accès n\'a pas pu être chargé.</p>';
    const moi = new Set(_aideMesProfils());
    const rows = [];
    const walk = (nodes, depth) => nodes.forEach(n => {
        if (!state.superadmin && !_aideOngletOuvert(n.key)) return;   // ni lui, ni ses sous-onglets
        const a = d.acces[n.key] || { voir: [], modifier: [] };
        rows.push(`<tr><td style="padding-left:${8 + depth * 16}px;white-space:nowrap${depth ? '' : ';font-weight:700'}">${
            esc(n.label)}${n.place ? `<span class="tv-place">${esc(n.place)}</span>` : ''}</td>${d.profiles.map(p => {
                const m = a.modifier.includes(p), v = a.voir.includes(p);
                return `<td style="text-align:center${moi.has(p) ? ';background:#eef2ff' : ''}" title="${
                    m ? 'Voir et modifier' : v ? 'Voir (consultation)' : 'Fermé'}">${
                    m ? '✎' : v ? '👁' : '<span style="color:#d1d5db">—</span>'}</td>`;
            }).join('')}</tr>`);
        walk(n.children, depth + 1);
    });
    walk(d.tree, 0);
    return `<div style="overflow-x:auto"><table><thead><tr><th>Onglet</th>${d.profiles.map(p =>
        `<th style="text-align:center${moi.has(p) ? ';background:#e0e7ff' : ''}">${esc(TAB_PROFILE_LABELS[p] || p)}</th>`).join('')}</tr></thead>
        <tbody>${rows.join('')}</tbody></table></div>
        <p style="font-size:.8rem;color:#6b7280">👁 voir · ✎ voir et modifier · — fermé.
        ${moi.size ? 'Colonne surlignée : votre session.' : ''} Le superadmin a tous les droits, partout.</p>`;
}

function _aideDemarrer() {
    const R = 'demarrer';
    return [
    { id: 'bienvenue', rub: R, titre: 'Bienvenue', mots: 'accueil sommaire présentation à quoi sert',
      html: () => `
        <p>Ce site est l'outil de gestion du département <b>GIM</b> (Génie Industriel et Maintenance) de l'IUT
        de Toulon. Il réunit en un seul endroit ce qui servait autrefois de tableurs séparés${(() => {
            // Ce qu'il réunit, dit d'après les onglets ouverts à la session
            const dom = [
                _aSi('nav:service', 'les services des enseignants et l\'emploi du temps'),
                _aSi('nav:promotions', 'les promotions et la scolarité'),
                _aSi('nav:etudiants', 'le registre des étudiants'),
                _aSi(['nav:stages', 'nav:alternance'], 'le suivi des stages et de l\'alternance'),
                _aSi('nav:programme', 'le programme national'),
                _aSi('nav:statistiques', 'les statistiques du département'),
                _aSi('nav:salons', 'les salons étudiants'),
            ].filter(Boolean);
            return dom.length ? ` ; pour vous : ${dom.slice(0, -1).join(', ')}${dom.length > 1 ? ' et ' : ''}${dom[dom.length - 1]}` : '';
        })()}.</p>
        <div class="aide-tip"><b>Votre session.</b> Vous êtes connecté ${_aideQuiSuisJe()}
            ${_aideMesOnglets() ? `<br>Onglets ouverts : ${_aideMesOnglets()}.` : ''}</div>
        <h3>Par où commencer ?</h3>
        <div class="aide-cartes">
            <div class="aide-carte" data-aide-carte="connexion" onclick="aideAller('connexion')"><b>Se connecter</b><span>Identifiant, mot de passe, première connexion.</span></div>
            <div class="aide-carte" data-aide-carte="sessions" onclick="aideAller('sessions')"><b>Profils et droits</b><span>Qui voit quoi, qui modifie quoi.</span></div>
            <div class="aide-carte" data-aide-carte="annees" onclick="aideAller('annees')"><b>Les années</b><span>Quelle année universitaire est affichée.</span></div>
            <div class="aide-carte" data-aide-carte="enregistrer" onclick="aideAller('enregistrer')"><b>Enregistrer</b><span>Ce qui s'enregistre tout seul, et ce qui attend un clic.</span></div>
            <div class="aide-carte" data-aide-carte="rub:exemples" onclick="aideRubrique('exemples')"><b>Pas à pas</b><span>Les grandes tâches, dans l'ordre où on les fait.</span></div>
            <div class="aide-carte" data-aide-carte="rub:faq" onclick="aideRubrique('faq')"><b>Questions fréquentes</b><span>Les situations qui reviennent le plus souvent.</span></div>
        </div>
        <h3>Vos onglets</h3>
        <table><thead><tr><th>Onglet</th><th>À quoi il sert</th></tr></thead><tbody>${_aLignes([
            [['nav:saisie', 'promo:saisie'], _aUi('Saisie Notes'), `Saisir les notes des sous-matières. ${_aLien('promo-saisie', 'En savoir plus')}`],
            ['nav:service', _aUi('Service'), `Les heures d'enseignement : bilan des services, répartition semaine par semaine, contraintes d'emploi du temps. ${_aLien('service-vue', 'En savoir plus')}`],
            [['nav:enseignants', 'nav:salles'], `${_aOng('Service')} › ` + [_aSi('nav:enseignants', _aUi('Enseignants')), _aSi('nav:salles', _aUi('Salles'))].filter(Boolean).join(' '),
             `Les listes de référence de l'année active. ${_aLien('enseignants', 'En savoir plus')}`],
            ['nav:promotions', _aUi('Promotions'), `Les cohortes : effectifs, groupes, bulletins, jury… ${_aLien('promo-vue', 'En savoir plus')}`],
            ['nav:etudiants', _aUi('Étudiants'), `${_aUi('Liste et fiches')} : le registre des étudiants, leur fiche, leurs photos et le trombinoscope, leur suivi. ${_aLien('etu-liste', 'En savoir plus')}`],
            [['nav:stages', 'nav:alternance'], `${_aOng('Étudiants')} › ` + [_aSi('nav:stages', _aUi('Stages')), _aSi('nav:alternance', _aUi('Alternance'))].filter(Boolean).join(' '),
             `Les fiches de suivi : entreprise, tuteurs, mission. ${_aLien('suivi-fiches', 'En savoir plus')}`],
            ['nav:programme', _aUi('Programme'), `Le programme national : coefficients, matières, volumes, contenus. ${_aLien('prog-vue', 'En savoir plus')}`],
            ['nav:statistiques', _aUi('Statistiques'), `Le tableau de bord du département. ${_aLien('stats-apercu', 'En savoir plus')}`],
            ['nav:salons', _aUi('Salons'), `Les salons étudiants, forums et portes ouvertes de l'année : qui tient le stand, le compte rendu, le bilan. ${_aLien('salons-vue', 'En savoir plus')}`],
            ['nav:notifications', _aUi('🔔'), `Notifications : ce que le site vous signale (signalements, commentaires, saisies de notes, rappels). ${_aLien('notifications', 'En savoir plus')}`],
            ['nav:mon-compte', _aUi('👤'), `Mon Compte : vos coordonnées et vos heures hors GIM. ${_aLien('mon-compte', 'En savoir plus')}`],
            [['nav:journal', 'nav:parametres'], _aUi('⚙'), `${[_aSi('nav:parametres', 'Paramètres'), _aSi('nav:journal', 'Journal')].filter(Boolean).join(' et ')} : sauvegardes et réglages du site. ${_aLien('parametres', 'En savoir plus')}`],
            ['nav:aide', _aUi('?'), `Aide : ce mode d'emploi.`],
        ])}</tbody></table>
        <p>Les icônes sont à droite de la barre, à côté de ${_aUi('Déconnexion')}. ${_aOng('Service')} et ${_aOng('Étudiants')}
        ouvrent une barre grise de sous-onglets, juste sous la barre principale.</p>
        ${_aTip(`le bouton rond ${_aUi('?')} en bas à droite de chaque écran ouvre directement l'aide de cet écran.
            L'aide ne décrit que les écrans que votre session ouvre.`)}` },

    { id: 'connexion', rub: R, titre: 'Se connecter', mots: 'login identifiant mot de passe oublié première connexion initialiser déconnexion',
      html: () => `
        <p>L'écran de connexion demande un <b>identifiant</b> et un <b>mot de passe</b>.</p>
        <ul>
            <li><b>Enseignant</b> : l'identifiant est votre <b>nom de famille</b>, tel qu'il figure dans la liste des enseignants (majuscules ou minuscules indifférentes).</li>
            <li><b>Administration</b> : l'identifiant <b>Admin</b>, avec son mot de passe.</li>
        </ul>
        <p>Le mot de passe est <b>obligatoire pour tout le monde</b> : sans lui, rien du site ne s'ouvre. Chaque enseignant crée le sien.</p>
        <h3>Première connexion : créer son mot de passe</h3>
        ${_aSteps([
            `L'administration autorise la création de votre mot de passe (fiche enseignant, ${_aUi('Autoriser la création du mot de passe')}).`,
            `Sur l'écran de connexion, tapez votre nom : le bouton ${_aUi('Initialiser mon mot de passe')} apparaît. S'il n'apparaît pas, demandez l'accès à l'administration.`,
            `Choisissez votre mot de passe, deux fois : <b>au moins 8 caractères, dont une majuscule et un caractère spécial</b>.`,
            `${_aUi('Enregistrer et se connecter')} : vous êtes connecté aussitôt.`])}
        ${_aEx('un mot de passe valide', `<code>Maintenance!2026</code> convient (majuscule, caractère spécial, 16 caractères) ;
            <code>maintenance2026</code> est refusé (ni majuscule ni caractère spécial).`)}
        <h3>Mot de passe oublié</h3>
        <p>Il n'y a pas de récupération par e-mail : demandez à l'administration de <b>réinitialiser</b> votre mot de passe.
        Le bouton ${_aUi('Initialiser mon mot de passe')} réapparaît alors sur l'écran de connexion.</p>
        ${_aWarn(`après plusieurs échecs, le bouton de connexion se bloque quelques secondes (compte à rebours affiché) :
            c'est une protection contre les essais au hasard. Patientez, puis réessayez.`)}
        <h3>Se déconnecter</h3>
        <p>Bouton ${_aUi('Déconnexion')}, en haut à droite. Si une grille contient des modifications non enregistrées, le site vous le demande d'abord.</p>` },

    { id: 'sessions', rub: R, titre: 'Profils, sessions et droits', mots: 'rôle superadmin admin responsable resp ftp alt stages enseignant accès droits session normale changer de session',
      html: () => `
        <p>Chaque connexion ouvre une <b>session</b> d'un certain profil. Le badge en haut à droite rappelle la vôtre.</p>
        ${state.role === 'admin' ? `<dl>
            <dt>Superadmin</dt><dd>Le compte <b>Admin</b>. Tous les droits, y compris ceux qui touchent au site entier : droits des enseignants, mots de passe, restauration, journal, années, coefficients HETD, suppression de promotions et de programmes, réglage des accès.</dd>
            <dt>Admin</dt><dd>Un enseignant à qui le superadmin a donné les <b>droits d'administration</b>. Il fait tout le travail courant, sauf ce qui est réservé au superadmin.</dd>
            <dt>Responsables</dt><dd>Un enseignant chargé d'un domaine : <b>Resp. FTP</b> (emploi du temps, matières, services, groupes, effectifs, jury et devenir), <b>Resp. ALT</b> (tuteurs des alternants, jury et devenir), <b>Resp. stages</b> (tuteurs des stages FTP), <b>Resp. salons</b> (calendrier des salons étudiants, présents et comptes rendus). Ces droits s'ajoutent à ceux de l'enseignant, dans sa session normale ; ils se cumulent.</dd>
            <dt>Enseignant</dt><dd>Voit son service et ses contraintes, consulte les promotions, saisit ses notes, suit ses stagiaires et alternants, s'inscrit aux salons.</dd>
        </dl>` : `<dl>
            <dt>Enseignant</dt><dd>C'est votre session.</dd>
            <dt>Administration, responsables</dt><dd>Des enseignants reçoivent aussi des droits d'administration ou des responsabilités ; ils les retrouvent en se connectant.</dd>
        </dl>`}
        <h3>Choisir et changer de session</h3>
        <p>Un enseignant qui a des droits d'administration et/ou des responsabilités choisit sa session à la connexion :
        <b>session admin</b> ou <b>session normale</b> (enseignant, avec ses responsabilités). Il en change à tout moment
        avec le bouton ${_aUi('Passer en session admin')} / ${_aUi('Passer en session normale')} de la barre (ou la liste,
        s'il a trois sessions possibles). La page se recharge sur la nouvelle session.</p>
        ${_aTip(`la session normale montre le site tel que le voit un enseignant (votre bilan, vos notes à saisir…) ;
            la session admin, la vue de tous les enseignants. Une modification de vos droits prend effet au prochain changement de session ou à la prochaine connexion.`)}
        <h3>Qui voit et modifie quoi, aujourd'hui</h3>
        <p>Le tableau ci-dessous est lu en direct : il tient compte des réglages du superadmin
        (${_aOng('⚙ Paramètres › Accès aux onglets')}). Dans chaque section de l'aide, les mêmes informations sont
        rappelées par des pastilles : <span class="aide-prof modif">vert</span> = peut modifier,
        <span class="aide-prof">gris</span> = consulte ; la pastille entourée est la vôtre.</p>
        ${_aideTableAcces()}
        ${_aWarn(`« modifier » ne veut pas toujours dire « tout modifier » : un enseignant ne modifie que le contenu, les
            contraintes et les notes de <b>ses</b> matières, et les fiches de suivi des étudiants <b>dont il est tuteur</b>.
            Le serveur vérifie ces règles à chaque enregistrement.`)}` },

    { id: 'annees', rub: R, titre: 'Les années universitaires', mots: 'année active année du service année de la cohorte 2026-2027 changer d\'année',
      html: () => `
        <p>Le site garde une base par année universitaire (2025-2026, 2026-2027…). Ces réglages disent laquelle vous regardez :</p>
        <table><thead><tr><th>Réglage</th><th>Où</th><th>Ce qu'il change</th></tr></thead><tbody>
            <tr><td><b>Année active</b></td><td>Réglée par le superadmin${_aSi('nav:parametres', ` (${_aOng('⚙ Paramètres')})`)}</td><td>L'année de travail du site, l'année « en cours » : c'est elle qu'ouvrent les onglets qui n'ont pas leur propre sélecteur.</td></tr>
            ${_aSi('nav:service', `<tr><td><b>Année du Service</b></td><td>Liste ${_aUi('Année')} à droite de la barre du ${_aOng('Service')}</td><td>Seulement les vues du Service. Elle permet de consulter ou de préparer une autre année <b>sans rien changer pour les autres</b>. Elle part de l'année active.</td></tr>`)}
            ${_aSi('nav:promotions', `<tr><td><b>Année de la cohorte</b></td><td>${_aOng('Promotions')}</td><td>Une promotion vit trois ans : on choisit son année d'étude (1, 2 ou 3), affichée avec l'année universitaire correspondante.
                Au choix d'une promotion, c'est son année en cours qui s'ouvre ; pour une promotion terminée, sa dernière année (3) ; dans les Bulletins, le semestre en cours.</td></tr>`)}
            ${_aSi(['nav:stages', 'nav:alternance'], `<tr><td><b>Année universitaire</b></td><td>${_aSi('nav:stages', _aOng('Stages'))} ${_aSi('nav:alternance', _aOng('Alternance'))}</td><td>Les fiches de suivi d'une année.</td></tr>`)}
            ${_aSi('nav:salons', `<tr><td><b>Année universitaire</b></td><td>${_aOng('Salons')}</td><td>Les salons d'une année, et leur bilan : on y prépare l'année suivante ou on relit une année passée.</td></tr>`)}
        </tbody></table>
        ${_aSi(['nav:service', 'nav:promotions'], _aEx('en 2026-2027', `
            ${_aSi('nav:promotions', `<p>La promotion <b>26-29</b> est en 1<sup>re</sup> année (BUT1), <b>25-28</b> en BUT2, <b>24-27</b> en BUT3.
                Dans le sélecteur des promotions, « 25-28 · BUT2 (26/30) » se lit : cohorte 25-28, en 2<sup>e</sup> année cette année,
                26 étudiants actifs sur 30 fiches.</p>`)}
            ${_aSi('nav:service', `<p>Pour consulter ou préparer 2027-2028 sans gêner personne : ${_aOng('Service')}, liste ${_aUi('Année')} → 2027-2028.</p>`)}`))}
        ${_aSi('promo:calendrier', _aTip(`le calendrier d'une cohorte s'écrit dans la base de <b>son</b> année (un bandeau le signale quand elle diffère de l'année active).`))}` },

    { id: 'enregistrer', rub: R, titre: 'Enregistrer ses modifications', mots: 'sauvegarder enregistrer perdu modifications non enregistrées quitter brouillon',
      html: () => {
        // Les grilles à bouton « Enregistrer » où la session peut écrire
        const grilles = [
            [['nav:saisie', 'promo:saisie'], _aOng('Saisie Notes')], ['promo:notes', _aOng('Bulletins')], ['promo:jury', _aOng('Jury')],
            ['promo:groupes', 'le nombre de groupes'], ['promo:calendrier', `le ${_aOng('Calendrier')}`],
            [['prog:coeff', 'prog:matieres'], `le ${_aOng('Programme')}`],
            ['rep:annuelle', `la ${_aOng('Répartition annuelle')} (qui travaille sur un brouillon, avec retour arrière)`],
        ].map(([k, t]) => _aSiModif(k, t)).filter(Boolean);
        const imports = ['promo:effectif', 'promo:notes', 'promo:groupes', 'etu:liste', 'rep:annuelle', 'nav:saisie', 'promo:saisie'];
        return `
        <p>Le site enregistre de deux façons.</p>
        <h3>Enregistrement immédiat</h3>
        <p>La plupart des champs s'enregistrent <b>dès qu'on les quitte</b>, ou avec le bouton ${_aUi('Enregistrer')} placé juste à côté.
        Un message vert confirme (« Enregistré »), un message rouge dit pourquoi c'est refusé.</p>
        ${grilles.length ? `<h3>Grilles avec bouton « Enregistrer »</h3>
        <p>Les grandes grilles se remplissent d'abord, puis s'enregistrent d'un bloc : ${grilles.join(', ')}.</p>
        <p>Si vous quittez une de ces grilles sans enregistrer (autre onglet, autre page, déconnexion), le site demande quoi faire :</p>
        <ul>
            <li>${_aUi('Rester ici')} — on revient à la grille, rien n'est perdu ;</li>
            <li>${_aUi('Quitter sans enregistrer')} — les saisies sont abandonnées ;</li>
            <li>${_aUi('Enregistrer et quitter')} — on enregistre, puis on part (une valeur invalide annule le départ).</li>
        </ul>
        ${_aWarn(`fermer l'onglet du navigateur ou recharger la page avec des modifications en attente déclenche l'alerte du navigateur :
            il ne peut proposer que « rester » ou « quitter ». Enregistrez avant.`)}` : ''}
        ${_aSiModif(imports, `<h3>Imports : toujours un aperçu d'abord</h3>
        <p>Les imports de fichiers commencent par une <b>analyse</b> qui dit ce qui changerait. Rien n'est écrit avant votre confirmation.</p>`)}`;
      } },

    { id: 'interface', rub: R, titre: "Repères d'interface", mots: 'tri colonne infobulle filtre export import couleur pastille raccourci clavier',
      html: () => `
        <ul>
            <li><b>Onglets et sous-onglets</b> : la barre du haut, puis une ligne de sous-onglets propre à chaque page.${_aSi('nav:service', ` Le ${_aOng('Service')} a sa propre barre grise.`)}</li>
            <li><b>Infobulles</b> : survolez un en-tête de colonne, une pastille ou un bouton — presque tout est expliqué au survol.</li>
            <li><b>Tri</b> : un clic sur un en-tête de colonne trie le tableau (▲/▼), un second clic inverse l'ordre.</li>
            <li><b>Filtres</b> : ils ne changent que l'affichage, jamais les données. Un bouton ${_aUi('Réinitialiser')} les efface.</li>
            <li><b>Recherche</b> : sans tenir compte des accents ni des majuscules ; plusieurs mots se cherchent ensemble (« dup lea » trouve DUPONT Léa).</li>
            <li><b>Exports</b> ${_aUi('⤓')} : ce qui est affiché (filtres compris) part en Excel, CSV ou PDF. <b>Imports</b> ${_aUi('⤒')} : toujours avec aperçu.</li>
            <li><b>Cases grisées</b> : consultation seule — votre session voit l'écran sans pouvoir y modifier.</li>
            <li><b>Couleurs</b> : vert = acquis / validé / enregistré, orange = à vérifier / provisoire, rouge = problème / non acquis.</li>
        </ul>
        <h3>Raccourcis clavier</h3>
        <table><tbody>
            ${_aSiModif('rep:annuelle', `<tr><td><kbd>Ctrl</kbd> + <kbd>S</kbd></td><td>Enregistrer la répartition annuelle</td></tr>
            <tr><td><kbd>Ctrl</kbd> + <kbd>Z</kbd></td><td>Retour arrière dans la répartition annuelle</td></tr>
            <tr><td><kbd>Ctrl</kbd> + <kbd>Y</kbd> (ou <kbd>Ctrl</kbd> + <kbd>Maj</kbd> + <kbd>Z</kbd>)</td><td>Rétablir</td></tr>`)}
            <tr><td><kbd>Entrée</kbd></td><td>Valider la connexion${_aSiModif('promo:notes', ", l'éditeur de pénalité")}…</td></tr>
        </tbody></table>` },
    ];
}

function _aideService() {
    const R = 'service';
    return [
    { id: 'service-vue', rub: R, titre: "L'onglet Service", chemin: 'Service', onglet: 'nav:service',
      mots: 'service enseignant edt emploi du temps sous-onglets année',
      html: () => `
        <p>Le ${_aOng('Service')} regroupe tout ce qui touche aux heures d'enseignement et à l'emploi du temps. Il a sa propre
        barre grise de sous-onglets :</p>
        <table><tbody>${_aLignes([
            ['svc:repartition-enseignant', _aUi('Bilan Global'), `Le service de chaque enseignant, en heures et en HETD. ${_aLien('bilan', 'Voir')}`],
            ['svc:repartition', _aUi('Répartition Calendaire'), `Les heures de chaque matière placées semaine par semaine${
                _aSi('rep:jour', ", et ce qu'il reste à poser semaine après semaine (vue journalière)")}. ${_aLien('rep-annuelle', 'Voir')}`],
            ['svc:planning', _aUi('Planning'), `L'emploi du temps de l'appli, semaine par semaine et promotion par promotion ; l'import de celui d'Hyperplanning. ${_aLien('planning', 'Voir')}`],
            ['svc:matieres', _aUi('Matières'), `Les matières de l'année : volumes, durées de séance, salles, enseignants, référents. ${_aLien('matieres', 'Voir')}`],
            ['svc:contraintes', _aUi('Contraintes › Enseignants, Promotions'), `Les indisponibilités et préférences de chacun ; les horaires, la pause repas et les créneaux préférés de chaque promotion. ${_aLien('contraintes', 'Voir')}`],
            ['svc:contraintes-matiere', _aUi('Contraintes › Matière'), `Les contraintes propres à une matière (salle, ordre, période) et la répartition souhaitée des séances semaine après semaine. ${_aLien('contraintes-matiere', 'Voir')}`],
            ['svc:comparaison', _aUi('Comparaison'), `Les écarts entre la Répartition Calendaire et le Planning, semaine par semaine ou dans le tableau de la répartition ; un export Hyperplanning confronté aux heures saisies ici. ${_aLien('comparaison', 'Voir')}`],
            ['nav:enseignants', _aUi('Enseignants'), `La liste des enseignants de l'année active : coordonnées, statut, accès. ${_aLien('enseignants', 'Voir')}`],
            ['nav:salles', _aUi('Salles'), `La liste des salles de l'année active. ${_aLien('salles', 'Voir')}`],
        ])}</tbody></table>
        <p>À droite de la barre, la liste ${_aUi('Année')} choisit l'année universitaire <b>affichée dans le Service seulement</b> :
        on peut consulter l'année passée ou préparer la suivante sans rien changer aux autres onglets
        (${_aLien('annees', 'les années')}).${(() => {
            const l = [_aSi('nav:enseignants', _aUi('Enseignants')), _aSi('nav:salles', _aUi('Salles'))].filter(Boolean);
            return l.length ? ` ${l.join(' et ')}, au bout de la barre, n'en ${l.length > 1 ? 'dépendent' : 'dépend'} pas :
                toujours l'${_aUi('Année active')}.` : '';
        })()}</p>
        ${_aTip(`un enseignant arrive sur son ${_aUi('Bilan Global')}, l'administration sur la ${_aUi('Répartition Calendaire')}.`)}` },

    { id: 'bilan', rub: R, titre: 'Bilan Global (service des enseignants)', chemin: 'Service › Bilan Global',
      onglet: 'svc:repartition-enseignant', cible: 'repartition-enseignant',
      mots: 'service hetd heures complémentaires sous-service heures brutes pondérées qr code appel corps mcf prag prce plp vacataire titulaire',
      html: () => `
        <p>Le service de chaque enseignant, matière par matière : pour chaque CM, TD, TP ou PT qu'il assure, les heures,
        le nombre de groupes et la conversion en <b>HETD</b> (heures équivalent TD).</p>
        <h3>Lire une ligne</h3>
        <table><thead><tr><th>Colonne</th><th>Signification</th></tr></thead><tbody>
            <tr><td>H. brutes</td><td>Le volume de la séance pour <b>un</b> groupe (ex. 30 h de TD).</td></tr>
            <tr><td>× groupes</td><td>Le nombre de groupes que l'enseignant assure (${_aSi('promo:groupes', `réglé dans ${_aOng('Promotions › Groupes')}`)
                || 'réglé par l\'administration pour chaque semestre'} ; un CM compte 1). Un point violet signale une matière partagée : chaque enseignant n'est compté que pour <b>ses</b> groupes.</td></tr>
            <tr><td>H. pondérées</td><td>H. brutes × groupes : les heures réellement faites.</td></tr>
            <tr><td>Coef.</td><td>Le coefficient HETD du type, réglé par le superadmin : par défaut CM 1,5 · TD 1 · TP 0,667 · PT 1.</td></tr>
            <tr><td>HETD</td><td>H. pondérées × coefficient.</td></tr>
        </tbody></table>
        ${_aEx('le calcul', `<div class="aide-maquette"><table><thead><tr><th>Séance</th><th>H. brutes</th><th>Groupes</th><th>H. pondérées</th><th>Coef.</th><th>HETD</th></tr></thead><tbody>
            <tr><td><span class="badge badge-cm">CM</span> R1.04</td><td>15 h</td><td>× 1</td><td>15 h</td><td>1,50</td><td><b>22,50</b></td></tr>
            <tr><td><span class="badge badge-td">TD</span> R1.04</td><td>20 h</td><td>× 3</td><td>60 h</td><td>1,00</td><td><b>60,00</b></td></tr>
            <tr><td><span class="badge badge-tp">TP12</span> R1.04</td><td>12 h</td><td>× 4</td><td>48 h</td><td>0,67</td><td><b>32,02</b></td></tr>
            </tbody></table></div><p>Soit 114,52 HETD pour cette matière.</p>`)}
        <h3>Heures complémentaires</h3>
        <p>Pour un titulaire dont le corps est renseigné, le bilan compare le total d'HETD au service statutaire :
        <b>192 HETD</b> pour un MCF, <b>384 HETD</b> pour un PRAG, PRCE ou PLP. Au-delà : heures complémentaires ;
        en dessous : sous-service. Les heures déclarées <b>hors GIM</b> (${_aLien('mon-compte', 'Mon Compte')}) s'y ajoutent.</p>
        <h3>Filtres</h3>
        <p>${_aUi('Enseignant')}, ${_aUi('Année')} (1A, 2A, 3A), ${_aUi('Formation')} (FTP, ALT, MUT = mutualisé) et une recherche par matière.
        Un enseignant connecté trouve son nom présélectionné ; pour un vacataire, la liste reste sur son nom.</p>
        <h3>Appel par QR code</h3>
        <p>La colonne ${_aUi('Appel QR')} : chaque enseignant coche, sur la ligne de bilan d'une sous-matière, s'il y fait l'appel
        par QR code — un seul choix pour tous ses CM, TD, TP et PT de cette sous-matière. L'administration voit ces choix
        sans pouvoir les modifier.</p>
        ${_aWarn(`qui voit quoi : un enseignant voit ses heures complémentaires et toutes ses heures hors GIM ; l'administration voit
            les heures complémentaires de chacun et seulement les heures hors GIM déclarées <b>publiques</b>.`)}` },

    { id: 'rep-annuelle', rub: R, titre: 'Répartition annuelle (heures par semaine)', chemin: 'Service › Répartition Calendaire › Répartition annuelle',
      onglet: 'rep:annuelle', cible: 'repartition/annuelle',
      mots: 'répartition calendaire planning semaine placer heures reste h module brouillon retour arrière taux horaire vacances orange jours fériés ponts ds devoir surveillé aide à la réussite aar ligne clic droit',
      html: () => `
        <p>Le tableau de bord de l'emploi du temps : pour chaque matière, chaque type d'enseignement et chaque groupe, les heures
        placées sur chacune des semaines de l'année. ${_aUi('Optimiser la répartition…')} y propose la répartition des heures semaine
        par semaine ; les jours et heures des cours se calculent ensuite dans ${_aOng('Service › Planning')}.</p>
        ${_aTip(`l'<b>aide à la réussite</b> (AaR 1 … AaR 6) n'y figure pas : c'est un <b>total</b> d'heures du semestre, que les
            lignes <span class="badge badge-ds">DS</span> et <span class="badge badge-aar">AaR</span> des matières se partagent
            (voir ci-dessous). La matière reste dans ${_aOng('Matières')}.`)}
        <h3>Afficher</h3>
        <p>Rien ne s'affiche tant qu'aucun semestre n'est choisi : cliquez sur ${_aUi('S1')} … ${_aUi('S6')} (plusieurs à la fois si besoin).
        Puis affinez avec ${_aUi('Type')} (CM, TD, TP, PT), ${_aUi('Salle')}, les cases ${_aUi('Impair')} / ${_aUi('Pair')} (semaines du
        semestre impair ou pair) et trois <b>listes à cocher</b> :</p>
        <ul>
            <li>${_aUi('FTP + ALT')} : les formations affichées (les lignes MUT restent tant qu'une formation est cochée) ;</li>
            <li>${_aUi('Enseignants')} : ceux des semestres choisis, plus « (sans enseignant) » pour les lignes à pourvoir ;</li>
            <li>${_aUi('Matières')} : celles des semestres choisis et des enseignants cochés, rangées par semestre, avec une recherche
            par code ou nom.</li>
        </ul>
        <p>Chaque liste a ${_aUi('Tout cocher')} et ${_aUi('Tout décocher')} (sur les seules valeurs trouvées quand une recherche est
        tapée), et « tout » / « aucun » par semestre pour les matières. Le bouton est surligné tant qu'une valeur est décochée.
        Après ${_aUi('Tout décocher')}, seules les valeurs cochées ensuite s'affichent (une matière qui apparaît en changeant de
        semestre arrive décochée) ; sinon, seules les valeurs décochées sont masquées (elle arrive cochée). L'export Excel reprend
        les formations, enseignants et matières cochés.</p>
        <h3>Lire le tableau</h3>
        <ul>
            <li>Une ligne bleue par <b>matière</b>, puis une ligne par formation (MUT, FTP, ALT) et par type. Les <b>TD</b> et les <b>TP</b> partagés en groupes ont <b>une ligne par groupe</b>, avec son numéro (gr.1, gr.2… ; ALT pour les groupes d'apprentis d'un TP mutualisé) et son enseignant : chaque groupe se place à part, deux groupes de TD peuvent donc avoir la même séance des semaines différentes.</li>
            <li>${_aUi('H. module')} : le volume à placer ; ${_aUi('Reste')} : ce qu'il reste à placer, <b>en rouge tant qu'il n'est pas à zéro</b>. Le reste compte toutes les semaines, même celles qu'un filtre masque.</li>
            <li>Semaines particulières, d'après le ${_aLien('promo-calendrier', 'calendrier')} de la promotion (légende en haut à gauche du tableau) :
                <span class="sem-leg w-vacation"></span><b>vacances</b>, hachurées, où aucun cours ne peut être placé ;
                <span class="sem-leg w-stage"></span><b>stage</b> des FTP ; <span class="sem-leg w-company"></span><b>entreprise</b> des ALT.</li>
            <li>En haut, les <b>taux horaires</b> (FTP1, ALT1… FTP3, ALT3) donnent les heures de cours d'un étudiant de chaque promo, semaine par semaine : celles du <b>groupe le plus chargé</b> de la semaine, TD et TP compris (un étudiant ne suit qu'un groupe de TD et un de TP ; le survol d'une case dit lequel). Quand toutes les lignes du semestre ont leur liste d'étudiants dans ${_aOng('Promotions › Groupes')}, les groupes sont les <b>vrais</b> : un TD mutualisé sans alternant (le TD_1 de 1re année, par exemple) ne compte pas dans l'horaire des ALT ; sinon, les groupes sont supposés emboîtés (un TD mutualisé compte pour les deux faces). Ce sont les mêmes heures que la charge des promotions du ${_aUi('Contrôle')} et de ${_aUi('Optimiser la répartition…')}. Filtré sur un enseignant ou une salle, le tableau ajoute sa charge hebdomadaire.</li>
            <li>La ligne des <b>commentaires</b> de semaine (écrits dans le calendrier) s'affiche au-dessus des semaines.</li>
            <li>Une semaine qui a un <b>jour férié</b> ou un <b>pont</b> porte un repère à côté de son numéro : <span class="jf-rep">F</span>
                pour un jour férié, <span class="jf-rep pont">P</span> pour un pont ; le survol donne les dates, et leur nom s'ajoute à la
                ligne des commentaires. Ils se définissent dans le ${_aLien('promo-calendrier', 'calendrier')}.</li>
        </ul>
        ${_aSiModif('rep:annuelle', `<h3>Placer des heures</h3>
        ${_aSteps([
            `Un <b>clic</b> sur la case d'une semaine ajoute une séance (la durée de séance de la matière, ex. 1,5 h) ;
             un <b>clic droit</b> (ou <kbd>Maj</kbd> + clic) en retire une. Une semaine de vacances refuse tout ajout.`,
            `Le ${_aUi('Reste')}, les taux horaires et les totaux suivent aussitôt ; la case modifiée est encadrée en orange.`,
            `Quand tout est bon : ${_aUi('Enregistrer')} (ou <kbd>Ctrl</kbd>+<kbd>S</kbd>).`])}
        <div class="aide-maquette"><table><thead><tr><th>Matière</th><th>Type</th><th>S37</th><th>S38</th><th>S39</th><th>S40</th><th>H. module</th><th>Reste</th></tr></thead><tbody>
            <tr><td><b>R1.04</b> FTP</td><td><span class="badge badge-td">TD</span></td><td style="text-align:center">1,5</td><td style="text-align:center;box-shadow:inset 0 0 0 2px #b45309;font-weight:700">3</td><td style="text-align:center">1,5</td><td class="cell-empty w-vacation"></td><td style="text-align:center">21</td><td style="text-align:center;color:#dc2626;font-weight:700">15</td></tr>
        </tbody></table>
        <p style="font-size:.8rem;color:#6b7280;margin:6px 0 0">S38 vient de passer à 3 h (deux séances), case encadrée = pas encore enregistrée ; S40 est une semaine de vacances ; il reste 15 h à placer.</p></div>
        <h3>Vider une ligne ou une matière</h3>
        <p>Un <b>clic droit sur un libellé</b> ouvre un petit menu qui vide d'un coup, sur toutes les semaines :</p>
        <ul>
            <li>sur le type, l'enseignant, la salle ou le reste d'une ligne : ${_aUi('Vider cette ligne')}, et pour un TD ou un TP en groupes
                ${_aUi('Vider la séance, tous les groupes')} ;</li>
            <li>sur la colonne ${_aUi('Form.')} (MUT, FTP, ALT) : vider cette formation de la matière, ou toute la matière ;</li>
            <li>sur la ligne bleue d'une matière : ${_aUi('Vider la matière')}, ou seulement sa partie MUT, FTP ou ALT.</li>
        </ul>
        <p>Le menu indique le nombre de cases et d'heures concernées. Seules les <b>lignes affichées</b> sont vidées : avec un filtre
        (type, formation, enseignant, salle), les lignes masquées restent intactes. Le vidage compte pour <b>un seul pas</b> :
        <kbd>Ctrl</kbd>+<kbd>Z</kbd> remet tout, et rien n'est enregistré avant ${_aUi('Enregistrer')}.</p>
        <h3>Lignes DS et AaR d'une matière</h3>
        <p>Le même clic droit (ligne bleue, colonne ${_aUi('Form.')} ou libellé d'une ligne) propose
        ${_aUi('Ajouter une ligne DS')} et ${_aUi('Ajouter une ligne AaR')} : les <b>devoirs surveillés</b> et l'<b>aide à la
        réussite</b> propres à la matière, pour la promotion entière. La face suit l'aide à la réussite du semestre (une ligne MUT
        si elle est commune, sinon FTP et ALT). Ces lignes se remplissent comme les autres, clic par clic ; leur
        ${_aUi('H. module')} est ce qui est posé, et leur ${_aUi('Reste')} donne ce qui <b>reste d'aide à la réussite</b> au semestre
        (en rouge s'il est dépassé ; le survol détaille par face — une ligne MUT compte pour les deux).</p>
        <ul>
            <li>un DS se fait de deux façons : avec des <b>heures en plus</b>, prises sur la réserve d'aide à la réussite, ou
            <b>sur les heures du module</b> (CM ou TD) — et une même matière peut faire l'un et l'autre.
            ${_aUi('Enseignant, durée, heures prises sur…')}, au clic droit sur la ligne DS, règle l'origine <b>par défaut</b> de
            ses DS, puis celle de <b>chaque DS posé</b>, semaine par semaine (« comme la ligne », réserve, CM ou TD). Un DS pris sur
            le module porte un petit repère CM / TD dans sa case (AaR pour un DS pris sur la réserve quand la ligne est par défaut sur
            le module) ; la ligne CM ou TD de la matière (chaque groupe pour un TD) déduit ses heures de son propre reste,
            ${_aUi('Optimiser la répartition…')} lui fait placer autant de séances en moins, et elles ne touchent ni l'aide à la
            réussite ni le service (déjà dans le volume du module). Le ${_aUi('Reste')} de la ligne DS donne ce qui reste d'aide à la
            réussite (« sur CM » si tous ses DS sont pris sur le module) ; le survol détaille ses DS par origine ;</li>
            <li>les heures prises sur l'aide à la réussite comptent comme du <b>TD</b> dans le service de l'enseignant de la ligne
            (${_aOng('Bilan Global')}) : par défaut celui de la matière, que le clic droit sur la ligne change ;</li>
            <li>${_aUi('Optimiser l\'EDT')} ne les place pas : les DS se posent dans Hyperplanning, et l'import de son EDT les
            reprend (${_aLien('planning', 'détail')}) ; ${_aUi('Optimiser la répartition…')} place les DS selon la répartition
            souhaitée de l'enseignant ;</li>
            <li>${_aUi('Retirer la ligne')} n'est possible que vide (heures retirées et enregistrées) et sans cours dans l'EDT.</li>
        </ul>
        <h3>Le brouillon : rien n'est enregistré sans vous</h3>
        <p>Les clics modifient une <b>copie de travail</b> : la barre au-dessus du tableau compte les modifications en attente.
        ${_aUi('↶ Retour arrière')} (<kbd>Ctrl</kbd>+<kbd>Z</kbd>) et ${_aUi('↷ Rétablir')} (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) défont et refont clic par clic ;
        ${_aUi('Abandonner')} revient à la version enregistrée. Le brouillon survit au changement de semestres affichés ; quitter l'onglet
        ou l'année demande quoi en faire.</p>`)}
        <h3>Ordre entre matières</h3>
        <p>Une matière concernée par une contrainte d'ordre (« le CM de R1.03b terminé avant le TD de R1.03a », posée dans
        ${_aOng('Contraintes › Matière')}, volet ${_aUi('Matières à placer avant')}) porte un repère sur sa ligne bleue, mis à jour à chaque clic :</p>
        <ul>
            <li><span class="ord-badge ord-ok">🔗2 ✓</span> les contraintes sont respectées (ou pas encore placées) ;</li>
            <li><span class="ord-badge ord-bad">🔗2 ✗1</span> une contrainte n'est pas respectée : les cases en cause portent un
                <b>petit triangle rouge</b> dans leur coin (séances d'après placées trop tôt, ou d'avant placées trop tard) ;</li>
            <li><span class="ord-badge ord-unknown">🔗1 ?</span> l'autre matière est dans un semestre non affiché : cochez-le pour vérifier.</li>
        </ul>
        <p>Le survol du repère détaille chaque contrainte (« le CM de R1.03b finit S45, le TD de R1.03a commence S40 »). Le côté FTP et le côté ALT
        sont vérifiés séparément, le mutualisé comptant pour les deux ; un TD ou un TP en groupes ne commence qu'une fois
        <b>tous</b> les groupes d'avant terminés. ${_aUi('Contrôle')} les liste aussi : un clic sur une ligne amène à la matière.${
        _aSi('svc:contraintes-matiere', ` Un clic sur le repère 🔗 (ou sur le repère vœu) ouvre la matière dans ${_aOng('Contraintes › Matière')},
        seul endroit où ces contraintes se posent, se modifient et se retirent ; un brouillon en cours demande d'abord quoi en faire.`)}</p>
        <h3>Répartition souhaitée par l'enseignant</h3>
        <p>Quand un enseignant a donné l'enchaînement voulu de ses séances (${_aOng('Contraintes › Matière')}), la ligne bleue de la matière
        porte <span class="wish-badge ord-ok">vœu ✓</span> ; le survol rappelle cet enchaînement (« CM → TD → CM + TD → TP… »).
        Le vœu se lit de deux façons :</p>
        <ul>
            <li>l'<b>ordre</b> : une séance placée alors qu'une séance que le vœu met avant elle ne l'est pas encore (au plus tard la
            même semaine) prend un <b>cadre rouge pointillé</b>, avec le rappel au survol, et le repère passe à
            <span class="wish-badge ord-bad">vœu ✗1</span>. Exemple : vœu « CM → TD → CM », deux CM placés d'affilée : le second est
            encadré tant qu'aucun TD (dans chaque groupe) n'est placé avant lui ou la même semaine ;</li>
            <li>la <b>grille</b>, semaine par semaine : une colonne du vœu est une semaine disponible de la face (sans vacances ni stage
            pour les FTP, sans entreprise pour les ALT, les deux pour le mutualisé). Dans une matière à séances mutualisées, une
            colonne est <b>la même semaine pour toutes ses lignes</b> : les lignes FTP et ALT suivent les semaines communes, prolongées
            par leurs semaines propres avant et après — des TP que la grille met après les derniers TD tombent après eux. La
            <b>1re colonne</b> est la semaine de la <b>1re séance posée</b> de la matière (ou celle choisie dans le panneau de la
            grille : une séance posée avant est en écart) ; la 6e colonne est la 6e semaine disponible à partir d'elle. Un groupe qui
            commence après les autres groupes du même type (rotation des TP) suit le même rythme, décalé d'autant : il n'est pas en
            écart. Une séance posée
            pendant des vacances, un stage ou l'entreprise compte avec la semaine disponible suivante : ces trous ne sont pas des
            écarts. Chaque séance décalée d'une semaine compte 1 : le repère passe à
            <span class="wish-badge ord-warn">vœu ~3</span> et les semaines où la grille veut un autre nombre de séances prennent un
            <b>cadre orange</b> (« 1 CM voulu cette semaine, 0 placé »). Le survol du repère donne la semaine de début retenue.</li>
        </ul>
        <p>${_aUi('Contrôle')} liste les matières en écart, à l'ordre (en rouge) ou à la grille (en orange).</p>
        <p>Quand le vœu met <b>plus d'une séance de TP dans une semaine</b> — ou de TD, si la face n'a qu'<b>un seul groupe de TD</b> —, les
        semaines qui se suivent forment une <b>période libre</b> : ses séances peuvent se placer n'importe où dans la période. Elles
        n'attendent que ce que le vœu met avant la période ; ce qui est placé pendant la période n'attend aucune d'elles ; ce qui la suit
        les attend toutes ; la grille n'en fixe que le total. Le survol l'indique d'un bloc (« 5 TP sur 4 sem. »).
        ${_aUi('Optimiser la répartition…')} applique les mêmes règles.</p>
        <h3>Outils de la barre</h3>
        <ul>
            ${_aSiModif('rep:annuelle', `<li>${_aUi('Contrôle')} : un panneau à droite liste la <b>charge des enseignants par semaine</b> (orange au-delà de 20 h, rouge au-delà de 30 h) , les <b>conflits de salle</b> (plus de 2 matières la même semaine) et les <b>contraintes d'ordre non respectées</b>. Le brouillon est compris dans le contrôle.</li>
            <li>${_aUi('Optimiser la répartition…')} : propose un placement des semestres affichés (voir ci-dessous).</li>
            <li>${_aUi('Reprendre l\'EDT…')} : remplace les heures de matières choisies par celles de l'emploi du temps importé
            d'Hyperplanning (voir ci-dessous).</li>`)}
            <li>${_aUi('Export Excel')} : exactement ce qui est affiché (semestres, formation, enseignant)${_aSiModif('rep:annuelle', ', brouillon compris')}.</li>
            ${_aSiModif('rep:annuelle', `<li>${_aUi('Import Excel')} : recharge des heures depuis un fichier au format de l'export — elles <b>remplacent</b> les heures existantes, après confirmation.</li>`)}
            <li>${_aUi('Taux horaires')} : la case masque les lignes de taux pour gagner de la place.</li>
        </ul>
        ${_aTip(`les vacataires ne voient ni les taux horaires ni l'export.`)}` },

    { id: 'rep-optimiser', rub: R, titre: 'Optimiser la répartition annuelle', chemin: 'Service › Répartition Calendaire › Répartition annuelle › Optimiser la répartition…',
      onglet: 'rep:annuelle', cible: 'repartition/annuelle', pour: 'modifier',
      mots: 'optimiser optimisation optimiseur ordonnancement répartition souhaitée vœu grille automatique placer calculer brouillon interruption surcharge charge poids',
      html: `
        <p>${_aUi('Optimiser la répartition…')} propose un placement des séances, semaine par semaine, pour les <b>semestres affichés</b> (et le
        filtre ${_aUi('Formation')} : les lignes MUT en font toujours partie). Les autres semestres ne bougent pas, mais leurs heures
        comptent dans les charges et dans les ordonnancements.</p>
        <h3>Ce qu'il respecte</h3>
        <ul>
            <li><b>toujours</b> : le calendrier de chaque face — aucune séance FTP en vacances ou en stage, aucune séance ALT en entreprise,
            les deux pour le mutualisé — et le nombre de séances par semaine de chaque séance (fiche Matières) ;</li>
            <li>les semaines de la matière (son semestre) : une séance n'en sort pas — en mode ${_aUi('Bouger le moins possible')}, celle
            que vous y avez déjà mise dehors reste où elle est ;</li>
            <li>puis, du plus important au moins important : placer toutes les séances ; les <b>ordonnancements</b> (« A terminé avant B »,
            écart compris) ; la <b>répartition souhaitée</b> par les enseignants — un groupe ne commence pas avant la fin de ce que le vœu
            met tout entier avant lui (pas de TP avant la fin des CM, par exemple), puis la <b>grille</b> du vœu semaine par semaine, à
            partir de la semaine de début la plus favorable (FTP et ALT chacun la leur) ; la charge des promotions (au-delà de 30 h par
            semaine en FTP, de 40 h en ALT, groupe par groupe) et des enseignants (au-delà de 20 h) ; des matières sans interruption —
            sauf celles qui suivent un vœu, dont la grille fixe le rythme.</li>
        </ul>
        <h3>Poids du calcul</h3>
        <p>${_aUi('Poids du calcul')}, dans la fenêtre, affiche et règle l'importance de chacune de ces préférences : séance non placée
        (100 par séance), ordonnancement (100 par semaine de retard), ordre de la répartition souhaitée (30 par semaine d'avance),
        grille du vœu (5 par séance et par semaine de décalage), séance hors des semaines de la matière (30), surcharge d'une
        promotion (3 par heure) ou d'un enseignant (1 par heure), interruption (3), séance déplacée (2, mode
        ${_aUi('Bouger le moins possible')}), semaine la plus chargée (0,2 par heure). Plus un poids est fort, plus le calcul évite ce
        qu'il pénalise ; 0 l'ignore. Les valeurs affichées servent au prochain calcul ; ${_aUi('Enregistrer ces poids')} les garde pour
        tous les calculs, de toutes les années, et ${_aUi('Valeurs par défaut')} y revient.</p>
        <h3>Deux modes</h3>
        <ul>
            <li>${_aUi('Bouger le moins possible')} : part de la répartition actuelle (brouillon compris) et ne déplace une séance que si
            cela règle une contrainte ou une vraie surcharge. Le total placé de chaque ligne ne change pas ; une séance que vous avez
            mise hors de la plage de sa matière y reste. ${_aUi('Placer aussi les lignes encore vides')} les remplit d'après la fiche
            Matières.</li>
            <li>${_aUi('Repartir de zéro')} : recalcule tout le périmètre d'après la fiche Matières, sans tenir compte de l'actuel.</li>
        </ul>
        <p>Le calcul dure le temps choisi (60 s pour un semestre, 90 s pour une année ; 30 s pour un essai rapide, moins abouti). Il affiche ensuite un bilan <b>avant / après</b>.
        ${_aUi('Poser dans le brouillon')} remplace les cases du périmètre par la proposition, en un seul pas : les repères se mettent à
        jour, ${_aUi('Contrôle')} la vérifie, <kbd>Ctrl</kbd>+<kbd>Z</kbd> l'annule. Rien n'est enregistré avant ${_aUi('Enregistrer')}.</p>
        ${_aEx('régler un ordonnancement', `Une matière de S1 doit être terminée avant une matière de S2 qui commence trop tôt : on coche
            S1 et S2, ${_aUi('Optimiser la répartition…')}, ${_aUi('Bouger le moins possible')}, ${_aUi('Lancer')}. Le bilan indique « Ordonnancements non
            respectés : 1 → 0 » et le nombre de séances déplacées ; ${_aUi('Poser dans le brouillon')}, un coup d'œil aux repères, puis
            ${_aUi('Enregistrer')}.`)}
        ${_aEx('suivre les vœux', `Les matières de S2 portent <span class="wish-badge ord-warn">vœu ~12</span> : leurs séances ne suivent
            pas la grille des enseignants. ${_aUi('Optimiser la répartition…')} sur S2 : le bilan donne « décalages à la grille » avant / après et liste
            les matières encore décalées, avec leur semaine de début. Pour que la grille l'emporte sur la charge des promotions,
            augmenter son poids dans ${_aUi('Poids du calcul')} avant de relancer.`)}` },

    { id: 'rep-edt', rub: R, titre: 'Reprendre l\'EDT dans la répartition', chemin: 'Service › Répartition Calendaire › Répartition annuelle › Reprendre l\'EDT…',
      onglet: 'rep:annuelle', cible: 'repartition/annuelle', pour: 'modifier',
      mots: 'reprendre edt emploi du temps hyperplanning planning ical remplacer répartition matière heures posées cours brouillon',
      html: `
        <p>${_aUi('Reprendre l\'EDT…')} (barre d'outils, ou clic droit sur la ligne bleue d'une matière, sa colonne Form. ou une de ses
        lignes) remplace les heures de la répartition par celles des <b>cours posés dans l'EDT</b> — l'emploi du temps d'Hyperplanning
        importé dans ${_aLien('planning', 'Service › Planning')} —, semaine par semaine et groupe par groupe, pour les matières que
        vous cochez. Seules les <b>lignes affichées</b> sont touchées (semestres cochés, filtres).</p>
        <ul>
            <li>${_aUi('Cours de l\'EDT')} : ceux <b>repris d'Hyperplanning</b> (par défaut), ou <b>tous</b>, y compris ceux placés par
            ${_aUi('Optimiser l\'EDT…')}.</li>
            <li>${_aUi('Semaines remplacées')} : par défaut, seulement celles où l'EDT a des cours de la promotion (indiquées dans la
            fenêtre, par face) — les semaines qu'Hyperplanning n'a pas encore gardent la répartition ; ou <b>toutes</b> : une semaine
            sans cours posé est alors vidée.</li>
            <li>La liste donne, matière par matière, les heures de la répartition, celles de l'EDT (en orange si elles diffèrent) et
            le nombre de cases qui changeraient ; ${_aUi('Cocher celles qui diffèrent')} les prend toutes.</li>
            <li>Une ligne qui vaut pour plusieurs groupes (PT) prend, chaque semaine, le groupe le plus fourni ; un cours posé hors des
            lignes (séance retirée, groupe que le semestre ne déclare plus) n'est pas repris. La fenêtre les signale.</li>
        </ul>
        <p>${_aUi('Poser dans le brouillon')} fait le remplacement en <b>un seul pas</b> : <kbd>Ctrl</kbd>+<kbd>Z</kbd> l'annule, les
        repères et ${_aUi('Contrôle')} le vérifient, rien n'est enregistré avant ${_aUi('Enregistrer')}. La colonne ${_aUi('Reste')}
        montre ensuite l'écart entre ce que prévoit la fiche Matières et ce qu'a posé Hyperplanning.</p>
        ${_aTip(`pour faire de ce placement la répartition souhaitée des matières, voir ${_aUi('Reprendre la répartition')} dans
            ${_aLien('contraintes-matiere', 'Contraintes › Matière')}.`)}` },

    { id: 'rep-jour', rub: R, titre: 'Répartition journalière (semaine par semaine)', chemin: 'Service › Répartition Calendaire › Répartition journalière',
      onglet: 'rep:jour', cible: 'repartition/jour',
      mots: 'journalière semaine posée optimisée hyperplanning avancement cohorte mut reste à poser',
      html: `
        <p>La vue de travail pour construire l'emploi du temps <b>semaine après semaine</b> : pour une année d'étude, une cohorte et une
        semaine, tous les cours à placer, et le suivi de ce qui a déjà été fait.</p>
        <h3>Choisir</h3>
        <ul>
            <li>${_aUi('Année')} : 1<sup>re</sup> (S1/S2), 2<sup>e</sup> (S3/S4) ou 3<sup>e</sup> (S5/S6) année ;</li>
            <li>${_aUi('Cohorte')} : FTP, ALT, ou <b>MUT</b> (FTP + ALT ensemble — proposé d'office quand tous les cours de la semaine sont mutualisés) ;</li>
            <li>${_aUi('Semaine')} : la liste ne propose que les semaines où la cohorte a cours (ni vacances, ni stage, ni entreprise). La semaine en cours est présélectionnée.</li>
        </ul>
        <h3>Le tableau</h3>
        <p>Les cours sont rangés par matière, puis sous-matière (R1.03a, R1.03b…), type d'enseignement et, pour les TP et les TD à plusieurs groupes, groupe par groupe
        (TP12_1, TP12_2, TP12_ALT, TD_1, TD_2…). Chaque niveau se replie ; ${_aUi('Tout replier')} / ${_aUi('Tout déplier')} agissent sur l'ensemble. Un clic sur
        un en-tête trie ; les listes ${_aUi('Enseignant')} et ${_aUi('Salle')} filtrent.</p>
        <h3>Suivre l'avancement</h3>
        <p>Deux cases, pour la semaine et la cohorte affichées :</p>
        <ul>
            <li>${_aUi('Posée à l\'EDT')} : les cours de la semaine sont déposés dans l'emploi du temps, sans être encore organisés ;</li>
            <li>${_aUi('Optimisée')} : le placement est fait, contraintes respectées. Une semaine optimisée est forcément posée.</li>
        </ul>
        <p>La liste des semaines porte ✓ (posée) et ✓✓ (optimisée), et un bandeau compte les semaines faites, avec les semaines
        <b>restant à poser</b> ou <b>à optimiser</b> en pastilles cliquables. Cocher FTP ne coche ni ALT ni MUT : chaque cohorte a son suivi.</p>
        ${_aEx('construire le S1', `Année 1, cohorte FTP, semaine 37 : on dépose les cours dans Hyperplanning, on coche ${_aUi('Posée à l\'EDT')} ;
            une fois les placements arrangés, ${_aUi('Optimisée')}. Le bandeau indique alors « reste à poser : S38, S39… » — un clic sur S38 y mène.`)}
        <p>L'emploi du temps lui-même (jours, heures et salles) se calcule dans ${_aOng('Service › Planning')}, avec
        ${_aUi('Optimiser l\'EDT')} (${_aLien('planning', 'détail')}).</p>
        ${_aWarn(`la vue journalière lit la répartition <b>enregistrée</b> : un brouillon en cours dans la vue annuelle est à enregistrer ou abandonner avant.`)}` },

    { id: 'planning', rub: R, titre: 'Planning (EDT par promotion, import d\'Hyperplanning)', chemin: 'Service › Planning',
      onglet: 'svc:planning', cible: 'planning',
      mots: 'planning emploi du temps edt grille semaine promotion imprimer pdf généré enregistré couleur matière hyperplanning ical ics import figé libre bloqué optimiser générer automatique solveur aperçu poids jours fériés ponts réinitialiser vider effacer incertain à définir clic droit autre hors programme conférence forum matière à préciser définition à positionner non placés placer poser déplacer glisser retirer supprimer conflit superposition étudiants listes groupes places libres',
      html: () => `
        <p>L'emploi du temps <b>enregistré</b> de l'appli, présenté comme dans un logiciel d'emploi du temps : les jours en colonnes, les
        heures de 8 h à 20 h en lignes, sur toute la largeur de l'écran, un rectangle par cours (matière, groupe, enseignant, salle),
        une couleur par matière ; les groupes en parallèle se partagent la largeur du jour. Le groupe est nommé comme dans
        Hyperplanning : CM, TD_1, TP12_3, TP8_2, PT_1, et TP12_ALT pour les apprentis. Le détail d'un cours s'affiche au survol. Il vient de
        ${_aUi('Optimiser l\'EDT…')} (« Aperçu seulement » décoché) ou de l'import de l'emploi du temps
        d'Hyperplanning : 📌 marque un cours figé, <span class="pl-hp-libre">HP</span> un cours repris d'Hyperplanning et laissé libre.</p>
        <ul>
            <li>La barre des semaines suit l'année : en couleur, les semaines qui ont un EDT enregistré ; soulignées en orange, celles
            d'un jour férié ou d'un pont ; les flèches vont à la semaine précédente ou suivante qui a un EDT ;</li>
            <li>${_aUi('Promotions')} : 1A FTP, 1A ALT, 2A FTP… à afficher ou masquer (choix gardé par le navigateur). Une promotion voit
            ses cours et les cours mutualisés ; un TP mutualisé partagé en groupes n'apparaît que chez les étudiants de ses groupes.
            Quand tous les cours de la semaine d'une année sont d'un <b>semestre mutualisé</b>, une seule grille « FTP + ALT » la
            montre, les groupes propres à chaque face côte à côte ; une promotion sans cours n'a pas de grille ;</li>
            <li>le filtre ${_aUi('Type')} (CM, TD, TP, PT) et les <b>listes à cocher</b> ${_aUi('Groupes')}, ${_aUi('Enseignants')},
            ${_aUi('Salles')} et ${_aUi('Matières')} n'affichent que ce qu'ils retiennent : chaque liste a ${_aUi('Tout cocher')},
            ${_aUi('Tout décocher')} et, si elle est longue, une recherche ; les matières y sont regroupées avec leurs sous-matières
            (« tout » / « aucun » par matière). Un groupe coché garde aussi les cours de toute la promotion (CM…). Décocher quelques
            enseignants ou salles les retire des grilles des promotions ; ${_aUi('Tout décocher')} puis en cocher un ou quelques-uns
            réunit tous leurs cours de la semaine dans <b>une seule grille</b>, la promotion écrite dans chaque cours (ce choix reste
            d'une semaine à l'autre, « (aucun cours) » quand ils n'en ont pas). Chaque liste ne propose que ce qui reste avec les
            promotions affichées et les autres filtres : les matières des groupes ou des enseignants cochés, les enseignants des
            matières cochées… ${_aUi('Tout afficher')} les retire ;</li>
            <li>les jours fériés, les ponts et les semaines de vacances sont grisés ; le jeudi après-midi des FTP est hachuré quand il doit rester libre ;</li>
            <li>le <b>quadrillage</b> est celui d'Hyperplanning : un trait plein à chaque heure, un trait centré plus long à la
            demi-heure et de petits traits centrés toutes les 5 minutes ;</li>
            <li>${_aUi('Imprimer')} ouvre la semaine prête à imprimer ou à enregistrer en PDF, une promotion par page ;</li>
            <li>un cours en <b>conflit</b> est encadré de rouge, avec ⚠ : son enseignant a un autre cours au même moment (dans l'appli ou
            dans Hyperplanning), sa salle est prise, ou des étudiants ont déjà cours. Encadré d'orange, un simple avertissement :
            enseignant indisponible, jeudi après-midi des FTP. Le détail s'affiche au survol.</li>
        </ul>
        ${_aSiModif('svc:planning', `<h3>Cours à positionner, déplacer, retirer</h3>
        <p>Comme dans Hyperplanning, la bande bleue <b>À positionner</b>, au-dessus de la grille de chaque promotion, liste les séances
        que la Répartition Calendaire prévoit cette semaine et qu'aucun cours de l'EDT ne fait encore, d'où qu'il vienne : calcul,
        import de l'EDT d'Hyperplanning (un cours importé fait disparaître de la bande la séance qu'il reprend), placement à la main.</p>
        <ul>
            <li><b>Clic</b> sur un cours à positionner : ses <b>places</b> s'affichent dans la grille — en vert, les heures de début sans
            conflit ; en orange, un avertissement ; hachurées de rouge, un conflit (détail au survol), toutes les 5 minutes. Un clic
            dans la grille le pose à l'heure visée, <b>à 5 minutes près</b> ; Échap abandonne. On peut aussi le <b>glisser</b> dans la
            grille ;</li>
            <li><b>Glisser</b> un cours de la grille le déplace dans la semaine, à 5 minutes près : pendant le geste, son rectangle montre
            la place visée (jour et heures), en vert ou en rouge, avec les conflits ;</li>
            <li>une place en conflit n'est prise qu'après confirmation (${_aUi('Placer quand même')}) : le cours reste alors marqué ⚠ ;</li>
            <li><b>Clic droit</b> sur un cours : ${_aUi('Retirer du planning')} (sa séance redevient à positionner ; un cours repris
            d'Hyperplanning revient au prochain import), le figer ou le libérer, redéfinir un cours repris d'Hyperplanning.</li>
        </ul>
        <p>Un cours posé ou déplacé à la main est <b>figé</b> 📌 : ${_aUi('Optimiser l\'EDT…')} le garde à sa place. Il y reste à la minute près, même hors
        de la demi-heure (13 h 05, par exemple) : le calcul, qui travaille à la demi-heure, tient pour prises les demi-heures qu'il
        touche, mais compte sa vraie durée dans les heures de la journée de l'enseignant. Un nouvel import de
        l'EDT d'Hyperplanning fait foi : il remplace un cours posé à la main pour la même séance, et remet à leur place
        Hyperplanning les cours repris qu'on avait déplacés.</p>
        <p><b>Étudiants</b> : deux cours se gênent s'ils ont un étudiant en commun. L'appli le vérifie d'après les listes de
        ${_aOng('Promotions › Groupes')} du semestre (TD, TP12, TP8, PT, groupes de SAÉ) : un TP12_3 et un TD_1 peuvent avoir lieu en même
        temps s'ils n'ont aucun étudiant en commun. Sans liste complète (moins de 90 % des étudiants répartis), elle suppose les
        groupes emboîtés : les TP d'un TD en font partie.</p>
        ${_aEx('changer la matière d\'un cours d\'Hyperplanning', `Clic droit sur le cours, ${_aUi('Redéfinir ce cours d\'Hyperplanning…')}
            : cocher une autre séance <b>remplace</b> la précédente. Pour un cours commun à plusieurs groupes, cocher d'abord
            ${_aUi('Ce cours fait plusieurs séances')}.`)}
        <h3>Optimiser l'EDT</h3>
        <p>${_aUi('Optimiser l\'EDT…')} place les cours de la répartition enregistrée à des horaires précis, jour par jour, avec leur salle : du lundi au vendredi
        de 8 h à 20 h, le samedi de 8 h à 12 h 30. Il respecte toujours ces règles : jamais deux cours en même temps pour un enseignant, un groupe
        ou une salle ; les dispos saisies des enseignants ; 6 h de CM/TD par jour au plus ; le <b>jeudi après-midi libre pour les FTP</b>
        (dès 12 h 30), sauf la semaine d'un jour férié ou d'un pont, où il sert à rattraper ; aucun cours un <b>jour férié</b> ni un
        <b>pont</b>. Il cherche ensuite le meilleur emploi du temps : une même matière <b>espacée</b> pour un groupe (jamais deux fois le
        même jour si on peut l'éviter, idéalement 2 ou 3 jours d'écart), le moins de demi-journées de présence, une pause déjeuner, les CM
        avant les TD et les TD avant les TP d'une même matière, les <b>CM et TD le matin ou en début d'après-midi</b> (jusqu'à 15 h),
        les <b>TP après les CM et TD</b> de la journée d'un même groupe, la salle info fixe plutôt que la mobile, et les soirées
        (18 h → 20 h, possibles mais à éviter) et le samedi seulement quand il le faut.</p>
        <p><b>Groupes d'étudiants</b> : quand toutes les séances d'une année d'étude ont, cette semaine-là, leur liste d'étudiants
        dans ${_aOng('Promotions › Groupes')} (TD, TP12, TP8, PT, groupes de SAÉ répartis pour au moins 90 % des étudiants), le
        calcul ne pose en même temps que des cours <b>sans étudiant commun</b> : un TD_1 et un TP12_ALT peuvent avoir lieu ensemble
        si aucun apprenti n'est dans le TD_1. Sinon, il suppose les groupes emboîtés (un TP fait partie de son TD). La ligne
        👥 du bilan dit quels semestres ont été calculés avec les listes.</p>
        <p>${_aUi('Poids du calcul')}, dans la fenêtre, règle l'importance de chacune de ces préférences : plus un poids est fort, plus
        le calcul évite ce qu'il pénalise ; 0 l'ignore. Placer toutes les séances passe toujours avant. Les valeurs affichées servent au
        calcul suivant, même sans les enregistrer : on peut essayer en aperçu. ${_aUi('Enregistrer ces poids')} les garde pour tous les
        calculs ; ${_aUi('Valeurs par défaut')} revient au réglage d'origine. Après le calcul, ${_aUi('Espacement des matières')} liste
        les cas restants. L'espacement compte CM, TD et TP ensemble, matière par matière : R1.01a et R1.01b sont deux matières.</p>
        ${_aEx('une matière trop resserrée', `L'aperçu montre encore beaucoup de matières vues deux jours de suite : on monte
            ${_aUi('Même matière deux jours de suite')} de 3 à 6, on relance l'aperçu, on compare le bilan
            ${_aUi('Espacement des matières')} et le reste de la semaine, puis on enregistre si c'est mieux.`)}
        <p>Les <b>jours fériés et ponts</b> de l'année se définissent dans ${_aOng('Promotions › Calendrier')} : le haut de la fenêtre
        en rappelle le nombre, avec un lien vers cet écran. Tant que la liste n'est pas enregistrée, le calcul prend les jours fériés
        légaux, sans pont. Dans la grille du résultat, ces jours apparaissent grisés.</p>
        <ul>
            <li>${_aUi('Semaines')} : la semaine affichée dans le Planning, ou ${_aUi('Celles que je coche')} dans la liste des semaines
            qui la suivent jusqu'à la fin de l'année (la semaine affichée cochée au départ ; ${_aUi('Tout cocher')},
            ${_aUi('Semaines avec cours prévus')}, ${_aUi('Tout décocher')} ; grisées : aucun cours prévu, encadrées de bleu : EDT déjà
            enregistré). Environ 20 s par semaine, avec l'avancement à l'écran et un bouton pour arrêter ;</li>
            <li>${_aUi('Années d\'étude')} : toutes (conseillé, car enseignants et salles sont partagés entre les années), ou
            ${_aUi('Celles que je coche')} (1ère, 2ème, 3ème ; cocher une année choisit cette option) — les autres gardent alors leur EDT,
            et leurs créneaux sont tenus pour occupés ;</li>
            <li>${_aUi('Aperçu seulement')} (coché d'office) : on voit le résultat sans rien enregistrer. Décoché, l'EDT des semaines
            calculées est remplacé, sauf les cours figés.</li>
        </ul>
        <p>Le bilan donne le nombre de séances placées, les <b>séances non placées</b> (à poser à la main) et des alertes : enseignant qui a plus
        d'heures que de créneaux, semaine ALT au-delà de 40 h ou FTP hors 25–30 h. Dessous, l'emploi du temps de la semaine en grille
        horaire (un rectangle par cours, une couleur par matière) ; ${_aUi('Promotion')} et les flèches de ${_aUi('Semaine')}, juste
        au-dessus, passent d'une promotion ou d'une semaine à l'autre sans perdre l'aperçu. Une fois enregistré, l'EDT s'affiche
        dans le Planning. Les cours <b>figés</b> (📌) gardent leur place ; les autres, repris d'Hyperplanning et laissés <b>libres</b>
        compris, sont replacés.</p>
        ${_aTip(`une semaine très chargée qui garde des séances non placées peut se relancer seule avec ${_aUi('60 s')} par semaine.`)}
        ${_aWarn(`sans dispos saisies, un enseignant est supposé libre toute la semaine. L'EDT calculé n'est pas envoyé à Hyperplanning :
            il sert de base pour y reporter les cours.`)}
        <h3>Réinitialiser l'EDT</h3>
        <p>${_aUi('Réinitialiser l\'EDT…')} retire les cours placés (générés ou repris d'Hyperplanning) de <b>toute l'année</b>
        ou des <b>semaines choisies</b> (${_aUi('Semaine affichée')}, ${_aUi('Toutes celles qui ont un EDT')}, ou un clic sur chaque
        semaine) ; ${_aUi('Garder les cours figés 📌')} les laisse en place. Le nombre de créneaux retirés s'affiche avant de
        confirmer. La répartition des heures et les indisponibilités des enseignants (créneaux bloqués par l'import
        d'Hyperplanning compris) ne bougent pas : ${_aUi('Optimiser l\'EDT…')} replace ensuite les cours.</p>
        <h3>Figer ou libérer un cours d'un clic</h3>
        <p>Un <b>clic</b> sur un cours de la grille le <b>fige</b> (📌, cadre renforcé) : ${_aUi('Optimiser l\'EDT')} le gardera à
        cette place et dans sa salle. Un nouveau clic le <b>libère</b> : le calcul pourra le déplacer. C'est enregistré aussitôt,
        pour un cours généré comme pour un cours repris d'Hyperplanning ; un cours mutualisé, affiché dans plusieurs promotions,
        change partout.</p>
        <h3>Importer l'emploi du temps d'Hyperplanning</h3>
        <p>${_aUi('Importer l\'EDT d\'Hyperplanning…')} reprend les cours déjà posés dans Hyperplanning, depuis son export
        <b>iCal</b> (.ics) : l'emploi du temps « Professeur » de tous les enseignants, en un seul fichier pour l'année. Un tableau
        rapproche chaque nom du fichier (« M. RICHIER ») d'un enseignant de l'année ; un nom non reconnu se rattache à la main ou
        s'ignore, et de deux homonymes (« M. » et « Mme ») est retenu celui dont l'emploi du temps est exporté, sinon celui qui a des
        cours GIM. <b>Rien n'est écrit avant</b> ${_aUi('Importer')}.</p>
        <ul>
            <li>chaque <b>cours GIM</b> est rapproché de la séance de l'appli qu'il représente (enseignant, année, formation, groupe,
            type, numéro de semestre, nom de la matière — sigles compris : « Génie électrique 3 » pour GE 3 —, puis semestre de la
            saison et durée ; « ? » signale un choix incertain) et repris dans l'emploi du temps de l'appli, à sa place Hyperplanning,
            à la place de la même séance placée par l'appli cette semaine-là ;</li>
            <li>quand l'export donne le <b>code de la matière</b> (« T3IR105:RES - Techno Méca Fluid 1 »), le cours ne va qu'à
            une séance de cette matière (T3IR105 → R1.05, T3IS302 → SAE3.2), quel que soit son nom. Si la matière a des
            <b>sous-matières</b> (R1.05a, R1.05b…) et que l'enseignant en a plusieurs, c'est le <b>mémo</b> du cours qui dit
            laquelle : sa lettre après un point (« <b>TMF.a</b> : CAO », « R1.05b ») ou un mot de son nom (« Usinage »,
            « Matériaux »). Sans mémo qui la désigne, l'appli ne choisit pas : le cours reste <b>à définir</b> dans le Planning
            (« R1.05a ou R1.05b ? »), et vous choisissez d'un clic droit ;</li>
            <li>la <b>Répartition Calendaire n'entre pas en compte</b> : un cours qu'Hyperplanning pose une autre semaine que la
            répartition est repris quand même, là où il est. ${_aOng('Service › Comparaison')} montre ensuite ces écarts (séances
            « à placer » ou « en trop ») ; ${_aUi('Optimiser l\'EDT')} garde ces cours figés à leur place ;</li>
            <li>un groupe nommé <b>ALT</b> au lieu de son numéro (TP12_ALT, TP8_ALT : le groupe des apprentis) va à la séance ALT de
            la matière, ou au dernier groupe d'une séance MUT à TP communs — comme les groupes déclarés dans
            ${_aOng('Promotions › Groupes')} (par exemple 4 groupes FTP et 1 ALT) ;</li>
            <li>il est repris <b>figé</b> (📌 : ${_aUi('Optimiser l\'EDT')} ne le bouge plus) ou <b>libre</b> (posé là, mais le calcul
            peut le déplacer) : pour tout le fichier (${_aUi('Tous figés')} / ${_aUi('Tous libres')}), par enseignant, ou cours par
            cours dans le détail ;</li>
            <li>les <b>autres cours</b> — d'autres départements, ou GIM sans séance correspondante dans l'appli (aide à la réussite,
            réunion, séminaire, réservation de salle, type ou groupe que la matière n'a pas…) — rendent le créneau
            <b>indisponible</b> pour leurs enseignants : le calcul de
            l'emploi du temps ne place rien d'autre pour eux à ce moment.</li>
        </ul>
        <h3>Cours d'Hyperplanning à définir (clic droit)</h3>
        <p>Les cours GIM qu'aucune séance de l'appli ne reprend restent <b>visibles dans le Planning</b>, à leur place, dans la grille
        de leur promotion : en orange pointillé avec <span class="pl-q">?</span> ceux qui sont <b>à définir</b> (« Matière à préciser »,
        nom que la maquette ne connaît pas…), hachurés en gris les cours <b>hors programme</b> (aide à la réussite, réunion,
        réservation de salle, conférence, forum, rentrée : d'office). Une pastille orange marque dans la barre les semaines qui en
        ont ; ${_aUi('Voir ▶')}, dans le bandeau, va à la suivante. Dans le filtre ${_aUi('Type')}, ${_aUi('? À définir')} n'affiche
        <b>que</b> les cours à définir (un second clic réaffiche tout) ; ${_aUi('Hors programme')} montre ou masque les autres.</p>
        <p>Un <b>clic droit</b> (ou un clic) sur l'un d'eux ouvre ${_aUi('Définir ce cours d\'Hyperplanning')} :</p>
        <ul>
            <li>${_aUi('Une matière de la maquette')} : cochez la séance qu'il fait (plusieurs pour un cours qui réunit des groupes) ;
            la liste propose d'abord les séances de ses enseignants, celles de sa promotion (FTP / ALT) et de son type en tête, et se
            filtre par code, nom, groupe ou enseignant. Quand l'export donne le <b>code de la matière</b>, elle ne propose que les
            séances <b>correspondantes</b> : cette matière (ses sous-matières comprises), puis son type, son groupe (TD_2, TP12_3)
            et sa promotion, chaque fois qu'une séance les a ; ${_aUi('voir toutes les séances')} élargit la liste. Le cours entre
            dans l'EDT à sa place Hyperplanning, figé 📌 ou libre ;</li>
            <li>${_aUi('Hors programme')} : pas un cours de la maquette (une conférence ponctuelle, un forum, une réunion…) ; il
            <b>n'est plus à définir</b>, reste affiché (grisé) et bloque ses enseignants. Ce choix vaut d'office pour
            <b>ce cours seulement</b> : les cours semblables (même matière, type, groupes) restent à définir ;</li>
            <li>${_aUi('À définir')} (quand une définition existe) : la retire ;</li>
            <li>pour <b>ce cours seulement</b>, ou pour <b>tous les cours semblables</b> de l'année (même matière, type, groupes et
            enseignants dans Hyperplanning) — d'office ce cours seulement pour une « Matière à préciser » ou une sous-matière à
            choisir (les cours semblables peuvent être de l'une ou de l'autre).</li>
            <li>pour une <b>sous-matière à choisir</b>, la fenêtre nomme les sous-matières possibles (marquées
            <span class="pl-q">?</span>) et les met en tête de liste, celles du groupe du cours d'abord.</li>
        </ul>
        <p>Le <b>mémo</b> d'un cours dans Hyperplanning (« DS MECA 3 », « Oral info 3 ») est repris : il s'affiche (📝, en
        italique) dans le cours, au survol et en tête de la fenêtre du clic droit. Un cours <b>« Aide à la réussite »</b> dont le mémo commence par <b>DS</b> est le DS de la
        matière qu'il nomme (code « R1.05 », « SAé 1-02 », ou nom et numéro de semestre : « MECA 3 », « TMF3 », « Autom 3 ») :
        il va à la <b>ligne DS</b> de cette matière dans la ${_aLien('rep-annuelle', 'Répartition Calendaire')}, créée à l'import si
        elle manque (sans heures : la Comparaison montre l'écart). Un mémo que l'appli ne relie à aucune matière (« DS », « DS MM5 »)
        laisse le cours « hors programme » : un clic droit le définit. Un Contrôle ou un Examen va de préférence à la ligne DS de sa matière.
        Un cours de la matière elle-même au mémo « DS » avec <b>plusieurs enseignants</b> (ceux qui surveillent) va aussi à sa ligne
        DS, compté pour un seul : l'enseignant de la ligne s'il en est, sinon le référent de la matière. Chaque DS repris garde la
        façon dont il est posé : un DS posé en « Aide à la réussite » est pris sur la réserve d'aide à la réussite, un DS posé dans
        le créneau de la matière sur ses heures de CM (sinon de TD). Une ligne DS créée par l'import prend cette origine par défaut ;
        sur une ligne existante, l'import la note pour la semaine du DS quand elle diffère, sans toucher un choix fait à la main —
        tout se modifie d'un clic droit dans la Répartition Calendaire.</p>
        <p>La définition est <b>retenue</b> : les imports suivants l'appliquent avant tout rapprochement. Le clic droit sur un cours
        repris d'Hyperplanning (📌 ou <span class="pl-hp-libre">HP</span>) ouvre la même fenêtre, pour corriger la séance choisie à
        l'import. Un cours défini comme la séance d'un autre enseignant reste à celui qui le fait dans Hyperplanning.</p>
        <p>Pour chaque enseignant du fichier, un nouvel import remplace les semaines qu'il couvre (cours repris et créneaux bloqués) ;
        un cours d'abord laissé libre le reste d'emblée. Le bandeau au-dessus des semaines résume ce qui est repris ;
        ${_aUi('Retirer l\'import')} efface tout, et les séances qu'il remplaçait sont alors à replacer avec ${_aUi('Optimiser l\'EDT')}.</p>
        <p>Prenez l'export <b>« Emploi du temps Professeur »</b>, pas « Emploi du temps Classe » : ce dernier ne dit pas le
        <b>type</b> des cours (CM, TD, TP…) et ne contient pas les cours des enseignants dans les autres départements, qui ne
        bloqueraient donc pas leurs créneaux. Importé quand même, son type se déduit du nom du groupe (TP12_1 : un TP ; TD_1 : un TD
        ou un PT) et un cours de toute la promotion ne va qu'à une séance d'un seul groupe ; le rapport le signale.</p>
        ${_aTip(`les indisponibilités (zones hachurées d'Hyperplanning) ne sont pas dans l'export iCal : elles s'importent depuis le
            PDF imprimé, dans ${_aOng('Contraintes › Enseignants')}.`)}`)}` },

    { id: 'matieres', rub: R, titre: 'Matières (volumes, séances, enseignants)', chemin: 'Service › Matières',
      onglet: 'svc:matieres', cible: 'matieres',
      mots: 'matière sous-matière cours volume horaire durée séance salle enseignant référent mutualisé tp12 tp8 groupe hetd pn semaine début fin',
      html: `
        <p>La liste des matières de l'année affichée, semestre par semestre, rangées sous leur matière du programme national.
        C'est ici qu'on dit <b>combien d'heures</b>, <b>par séances de combien</b>, <b>dans quelle salle</b> et <b>avec qui</b>.</p>
        <h3>Le tableau</h3>
        <ul>
            <li>À gauche, la <b>matière générale</b> (celle du programme), puis ses <b>sous-matières</b> (R1.03 → R1.03a, R1.03b…), chacune avec ses lignes CM, TD, TP, PT.</li>
            <li>Les heures se lisent en colonnes : <b>PN</b> (volume du programme), <b>FTP</b>, <b>ALT</b> — un cours <b>mutualisé</b> (CM/TD communs) n'a qu'une case FTP+ALT. Une colonne récapitule total et HETD.</li>
            <li>${_aUi('Référent')} : un par face (FTP / ALT) et par matière. Il est présélectionné quand un seul titulaire intervient ; sinon la case est vide (bordure rouge). La liste propose d'abord les intervenants de la face (vacataires compris), puis tous les autres titulaires : un titulaire peut être référent sans intervenir dans la matière — la case ${_aUi('saisit les notes')} lui confie alors la saisie des notes de toutes ses sous-matières (les intervenants gardent la leur). Le référent fixe les pondérations des sous-matières dans la ${_aLien('promo-saisie', 'saisie des notes')}.</li>
            <li>Filtres : semestres, formation, enseignant, salle, recherche.</li>
        </ul>
        <h3>Créer ou modifier une sous-matière</h3>
        <p>${_aUi('+ sous-matière')} sur une matière du programme crée R1.03a, R1.03b… ; ${_aUi('✎')} ouvre la fiche d'une sous-matière,
        ${_aUi('🗑')} la supprime. La fiche :</p>
        <ul>
            <li><b>Code</b>, <b>intitulé</b>, <b>type</b> (Ressource ou SAÉ), <b>type de TP</b> (TP12 = groupes de 12, TP8 = groupes de 8 : il fixe le nombre de groupes de TP) ;</li>
            <li><b>Semestre</b>, semaines de <b>début</b> et de <b>fin</b> — ou la case « dates par défaut du semestre », qui suit le calendrier ;</li>
            <li><b>Mutualisé</b> : CM communs à FTP et ALT, TD et TP communs ou distincts selon les cases du semestre (${_aOng('Promotions › Groupes')}) ; les PT restent propres à chaque face ;</li>
            <li>Dans un <b>semestre mutualisé</b> (${_aOng('Promotions › Groupes')}), une matière est d'office commune à la promo :
                « Mutualisé » est coché et les onglets FTP / ALT laissent place à un onglet unique <b>MUT</b>. CM y sont communs,
                TD et TP aussi sauf s'ils sont distincts ; les TD ou TP distincts et les PT sont enregistrés à l'identique pour FTP et
                ALT, chaque face gardant ses groupes (${_aUi('👥')} les présente tous). À l'ouverture, un bandeau signale ce que
                l'enregistrement va aligner (heures FTP et ALT différentes, heures encore saisies par face). Exception : une SAÉ
                réalisée en entreprise par les alternants reste FTP seule ;</li>
            <li><b>Démutualiser</b> une matière d'un semestre mutualisé : <b>décochez « Mutualisé »</b>. Les onglets FTP / ALT reviennent,
                la saisie commune est recopiée sur les deux faces (à ajuster), et à l'enregistrement la matière a ses séances FTP et ALT
                séparées — chacune avec les groupes de <b>sa face</b>, à régler dans ${_aOng('Promotions › Groupes')} (colonnes FTP / ALT
                du semestre). La liste des matières la marque <span class="badge" style="font-size:.6rem;background:#f3e8ff;color:#6b21a8">FTP / ALT</span>.
                Pour une matière à sous-matières, la case « Démutualiser aussi … » fait de même pour les autres ; recocher
                « Mutualisé » la remutualise. Le passage du semestre en mutualisé ou en TP communs ne touche pas une matière
                démutualisée ;</li>
            <li>Pour une SAÉ, ${_aUi('🏭 ALT : SAÉ réalisée en entreprise')} : les alternants la font dans leur entreprise. Aucune heure côté ALT
                (la face ALT est vidée et la mutualisation retirée) ; leurs notes sont saisies par le responsable ALT (ou l'administration),
                dans la ${_aLien('promo-saisie', 'Saisie Notes')} ou directement dans les ${_aLien('promo-bulletins', 'Bulletins')}.
                Le choix vaut pour la matière entière (toutes ses sous-matières),
                et la colonne Référent affiche « 🏭 en entreprise » côté ALT ;</li>
            <li>Par type et par face : <b>total d'heures</b>, <b>durée de séance</b>, <b>séances par semaine</b>, <b>salle</b>, <b>enseignant</b>. Le bouton ${_aUi('👥')} confie chaque groupe à un enseignant différent (groupe vide = l'enseignant de la ligne) ;</li>
            <li>${_aUi('Copier FTP → ALT')} / ${_aUi('Copier ALT → FTP')} recopient les volumes d'une face sur l'autre.</li>
        </ul>
        <p>Le bouton ${_aUi('📅')} d'une matière ouvre sa <b>répartition hebdomadaire</b>, semaine par semaine, FTP et ALT.</p>
        ${_aEx('une ressource partagée', `R1.04 « Mécanique » : CM 15 h (séances de 1,5 h) mutualisé, TD 20 h en 3 groupes dont le groupe 3 confié à
            un autre enseignant (${_aUi('👥')}), TP12 12 h. Le ${_aLien('bilan', 'Bilan Global')} compte alors 2 groupes de TD au premier enseignant et 1 au second.`)}
        ${_aTip(`le nombre de groupes ne se règle pas ici mais dans ${_aOng('Promotions › Groupes')} ; une matière n'apparaît pas dans le Service
            tant qu'elle n'est pas créée pour l'année affichée.`)}` },

    { id: 'contraintes', rub: R, titre: "Contraintes des enseignants et des promotions", chemin: 'Service › Contraintes › Enseignants, Promotions',
      onglet: 'svc:contraintes', cible: 'contraintes',
      mots: 'contraintes timing indisponibilité préférence fichier joint disponibilité dispos grille semaine type semaines particulières barre des semaines paires impaires hyperplanning pinceau priorité import pdf hachures hachuré emploi du temps imprimé validée saisies date férié pont promotion horaires début fin pause repas déjeuner cm td tp pt',
      html: `
        <p>L'onglet ${_aOng('Contraintes')} du Service a trois sous-onglets : ${_aUi('Enseignants')} (les dispos et contraintes de
        chacun), ${_aUi('Matière')} (${_aLien('contraintes-matiere', 'fiche à part')}) et ${_aUi('Promotions')} (horaires, pause repas et
        créneaux préférés de chaque promotion, voir plus bas) ; le bouton ${_aUi('Contraintes')} rouvre le dernier visité. Dans toutes les grilles, les <b>jours fériés et ponts</b> du
        Calendrier des semaines choisies sont marqués en ambre (« Férié », « Pont » au-dessus du jour) : pas de cours ces jours-là.
        Un jour férié ou un pont de toutes les semaines choisies, comme une semaine de vacances, ne montre aucune couleur dans la
        grille : seules les hachures ambre du férié.</p>
        <p>Chaque enseignant y indique ses <b>indisponibilités et préférences</b> pour l'année affichée dans le Service :</p>
        <ul>
            <li>la <b>grille de ses disponibilités</b>, pour toutes les semaines ou semaine par semaine (voir plus bas) : c'est elle que
            lit le calcul automatique de l'emploi du temps ;</li>
            <li>un <b>texte libre</b> (${_aUi('Enregistrer le texte')}), pour ce que la grille ne dit pas ;</li>
            <li>et/ou un <b>fichier joint</b> : PDF, Word, Excel, image… (10 Mo au plus), remplaçable et supprimable.</li>
        </ul>
        <h3>La grille des disponibilités</h3>
        <p>Une case par heure, de 8 h à 20 h du lundi au vendredi et de 8 h à 12 h 30 le samedi (les heures où des cours sont
        possibles ; le samedi après-midi est grisé). Le quadrillage est celui d'Hyperplanning : un trait centré plus long à la
        demi-heure, de petits traits toutes les 5 minutes pour se repérer ; chaque <b>demi-heure</b> garde son niveau (on peint à
        la demi-heure : le calcul de l'emploi du temps travaille à la demi-heure). Choisissez un pinceau — ${_aCode('Préféré', 'background:#86efac;color:#14532d')}
        ${_aCode('Possible', 'background:#d9f99d;color:#365314')} ${_aCode('Si besoin', 'background:#fde68a;color:#78350f')}
        ${_aCode('Dernier recours', 'background:#fdba74;color:#7c2d12')} ${_aCode('Indisponible', 'background:#fca5a5;color:#7f1d1d')} — puis cliquez
        ou glissez sur les cases ; un clic sur un jour ou sur une heure peint toute la colonne ou toute la ligne. ${_aUi('Tout « préféré »')} et
        ${_aUi('Tout « indisponible »')} repartent d'une grille unie, puis ${_aUi('Enregistrer')}.</p>
        <h3>Semaine par semaine, comme dans Hyperplanning</h3>
        <p>Au-dessus de la grille, la <b>barre des semaines</b> de l'année choisit les semaines que l'on peint :</p>
        <ul>
            <li>un <b>clic</b> : cette semaine seule (ses dates s'affichent alors au-dessus des jours, et un jour férié ou un pont y est signalé) ;</li>
            <li><b>Ctrl+clic</b> : ajouter ou retirer une semaine ; <b>Maj+clic</b> ou <b>glisser</b> : toute une plage ;</li>
            <li>${_aUi('Toutes')}, ${_aUi('Paires')}, ${_aUi('Impaires')} : en un clic.</li>
        </ul>
        <p>Toutes les semaines choisies, c'est la <b>semaine type</b> : ce qu'on y peint vaut pour toute l'année. Une semaine peinte à part
        garde sa propre grille (point rouge dans la barre) ; ce qu'on peint ensuite sur toutes les semaines s'y applique aussi, sans effacer
        le reste de ses différences. Une case <b>hachurée</b> n'a pas le même niveau dans toutes les semaines choisies : la peindre la rend
        uniforme. ${_aUi('Revenir à la semaine type')} efface la grille propre des semaines choisies. Dans la barre, les semaines où vous avez
        des cours prévus sont en gras, et celles d'un jour férié ou d'un pont soulignées.</p>
        <p>Le calcul de l'emploi du temps ne place <b>jamais</b> un cours sur une case indisponible de la semaine concernée ; il évite
        ensuite, dans l'ordre, les cases « dernier recours », « si besoin » puis « possible ». Sans grille enregistrée, l'enseignant est
        supposé disponible toutes les semaines.</p>
        ${_aEx('un vacataire', `${_aUi('Toutes')}, ${_aUi('Tout « indisponible »')}, puis le pinceau ${_aUi('Préféré')} sur le mardi matin et
            ${_aUi('Possible')} sur le vendredi après-midi : c'est sa semaine type. Absent les semaines 50 et 51 : clic sur 50, Maj+clic
            sur 51, ${_aUi('Tout « indisponible »')}. Et ${_aUi('Enregistrer')}.`)}
        ${_aEx('une semaine sur deux', `Le mercredi matin pris les semaines paires : ${_aUi('Paires')}, pinceau
            ${_aUi('Indisponible')}, glisser sur le mercredi de 8 h à 12 h, puis ${_aUi('Enregistrer')}.`)}
        <h3>Dates de dernière modification</h3>
        <ul>
            <li>${_aUi('Mes indisponibilités sont saisies dans Hyperplanning, dernière modification')} : l'enseignant y indique la date de
            sa <b>dernière modification dans Hyperplanning</b> (aujourd'hui par défaut, jamais dans le futur). Elle est comparée au
            <b>dernier import</b> de ses indisponibilités d'Hyperplanning : postérieure (ou du même jour, par prudence), il faut les
            réimporter ; c'est signalé ⚠ des deux côtés et l'administration reçoit une <b>notification</b> « Hyperplanning à réimporter »
            (son état passe à « Réimporté le … » après l'import).</li>
            <li>${_aUi('Ma grille ci-dessous (site), dernière modification')} : la date de la dernière modification de la grille sur le
            site, notée <b>automatiquement</b> à chaque enregistrement (par l'enseignant ou par l'administration) : rien à saisir.</li>
            <li>${_aUi('Ma grille de disponibilités ci-dessous est validée')}, avec sa date : une grille modifiée depuis est signalée ⚠
            « modifiée depuis », à revalider.</li>
        </ul>
        <p>Décocher une case retire sa date. Une modification dans le site qui s'écarte d'Hyperplanning est signalée à part
        (« Dispos ≠ Hyperplanning », ci-dessous).</p>
        <p><b>EDT calculé avant la modification</b> : quand ${_aUi('Optimiser l\'EDT…')} écrit l'emploi du temps d'une semaine, la grille de
        chaque enseignant à ce moment-là est gardée. Si, pour une semaine à venir, la grille change ensuite (enseignant, administration,
        import d'Hyperplanning), ou si l'enseignant indique une modification dans Hyperplanning postérieure au calcul et pas encore
        importée, l'EDT de cette semaine est <b>à revoir</b> : l'administration reçoit une notification « EDT à revoir » (une par
        enseignant, mise à jour), l'enseignant le voit dans son cadre, et l'onglet le montre (alerte bleue au-dessus de la grille,
        « ⟳ EDT à revoir n sem. » dans la liste des enseignants, <b>carré bleu</b> sur la semaine dans la barre, bouton
        ${_aUi('⟳ EDT à revoir (n)')} qui choisit ces semaines). Recalculer la semaine, ou remettre la grille comme elle était, règle la
        question ; les semaines passées ne comptent plus. Un EDT vidé (${_aUi('Réinitialiser l\'EDT…')}) n'a plus rien à revoir.</p>
        <p>L'administration et le responsable FTP voient les contraintes de <b>tous</b> les enseignants, avec leurs fichiers, la date
        de mise à jour et l'état des deux cases ; un responsable voit d'abord les siennes, puis celles des autres. L'administration
        peut <b>modifier le texte</b> des contraintes d'un enseignant (${_aUi('✏')} dans le tableau ou à côté de sa grille). Le bloc
        ${_aUi('Disponibilités (grille)')} permet de choisir un enseignant (✓ = grille enregistrée, « n sem. » = semaines avec leur
        propre grille) et de saisir sa grille à sa place, semaine par semaine si besoin, ses contraintes écrites affichées à côté.</p>
        <h3>Importer les indisponibilités d'Hyperplanning</h3>
        <p>Les indisponibilités déjà déclarées dans Hyperplanning s'importent depuis l'emploi du temps des enseignants <b>imprimé en
        PDF</b> : ${_aUi('Importer les indisponibilités d\'Hyperplanning…')} dans le bloc ${_aUi('Disponibilités (grille)')}
        (administration). Dans Hyperplanning, imprimez l'emploi du temps avec la <b>journée complète</b> (8h00 → 21h00), au choix
        avec les <b>jours datés</b> (« lundi 4 janvier 2027 »), une semaine par page ou plusieurs semaines côte à côte, une
        semaine par page avec les jours en colonnes à <b>date courte</b> (« lundi 01/02 », l'année vient du titre de la page), ou avec les
        <b>semaines en colonnes</b> (« 24 août - 29 août », jours en rangées, dix semaines par page), pour un enseignant ou pour
        tous, sur toute l'année si besoin. Les zones <b>hachurées</b> sont lues comme des indisponibilités, à la demi-heure près.
        Des horaires compactés (heures sans cours réduites), eux, ne conviennent pas : les hachures y sont coupées, et ces pages
        sont refusées. L'impression des <b>Occupations</b> (une semaine par page, une case pleine par tranche de 5 minutes) se lit
        aussi : chaque tranche occupée est une indisponibilité (une demi-heure touchée est fermée).</p>
        <p>Le fichier est lu par tranches (une barre montre l'avancement : quelques secondes par dizaine de pages), puis un tableau
        rapproche chaque nom du fichier d'un enseignant de l'année ; un nom non reconnu, ou deux noms pour un même enseignant (« M. »
        et « Mme » du même nom), se rattachent à la main, ou s'ignorent. <b>Rien n'est écrit avant</b> ${_aUi('Importer')}.</p>
        <p>L'import <b>peint en rouge</b> (${_aCode('Indisponible', 'background:#fca5a5;color:#7f1d1d')}) les indisponibilités
        d'Hyperplanning dans la grille de chaque semaine qu'il couvre, quelle que soit la couleur d'avant : sous les hachures, rien
        d'autre que du rouge. Sur ces semaines, une case <b>libre</b> dans Hyperplanning qui était rouge passe en
        ${_aCode('vert', 'background:#86efac;color:#14532d')} (« préféré ») ; d'une autre couleur, elle la garde. Elles sont
        aussi <b>hachurées en violet</b> par-dessus (et dans la barre des semaines), pour l'enseignant comme pour l'administration ;
        la case ${_aUi('Hachures Hyperplanning')} les montre ou les masque (les cases restent rouges). Quand plusieurs semaines sont choisies (toutes, pour
        la semaine type), une case indisponible dans Hyperplanning pour au moins l'une d'elles s'affiche aussi <b>en rouge</b> :
        hachures pleines si c'est le cas de toutes, fines sinon, et l'infobulle donne le niveau des autres semaines. Ces zones
        rouges <b>se repeignent</b> comme les autres, par l'enseignant comme par l'administration, pour une semaine ou pour toutes
        (semaine type) : la grille s'écarte alors d'Hyperplanning (voir ci-dessous), et c'est <b>elle</b> que suit le calcul de
        l'emploi du temps. ${_aUi('Revenir à la semaine type')} et ${_aUi('Supprimer toutes les grilles')} remettent la grille de l'import.
        Une semaine que l'import seul a peinte ne compte pas comme grille saisie (ni point rouge, ni ✓, et l'enseignant reçoit
        toujours les rappels de contraintes). Un nouvel import remplace les semaines que le fichier couvre et laisse les autres (même
        règle : rouge là où Hyperplanning est indisponible, rouge devenu libre passé en vert) ; ${_aUi('Retirer l\'import Hyperplanning')} les efface pour
        l'enseignant affiché, et leur rouge avec. Dans la liste des enseignants, « HP n sem. » compte les semaines qui en ont.</p>
        <p><b>Écarts avec Hyperplanning</b> : si l'enseignant ou l'administration repeint ensuite la grille, une case peut être rouge
        d'un côté et pas de l'autre (indisponibilité levée sur le site, ou ajoutée sans être saisie dans Hyperplanning). Ces semaines
        sont marquées d'un <b>trait orange sous leur numéro</b> dans la barre (dans la grille, les hachures montrent Hyperplanning et la
        couleur dessous la grille ; l'infobulle d'une case dit si elle diffère) ; ${_aUi('Semaines avec différence (n)')} choisit ces
        semaines d'un clic, et la liste des enseignants indique « ≠ HP n sem. ». À chaque enregistrement qui change ces semaines,
        l'administration reçoit une <b>notification</b> « Dispos ≠ Hyperplanning » (même quand c'est elle qui a modifié la grille) ;
        l'ouvrir affiche la grille de l'enseignant, ses semaines en écart choisies. Quand tout concorde de nouveau, la notification
        le dit.</p>
        <p>Seules les <b>hachures</b> sont importées ici. Les cours déjà posés dans Hyperplanning (cours GIM à reprendre figés ou
        libres, cours d'autres départements qui occupent l'enseignant) s'importent depuis l'export iCal d'Hyperplanning, dans
        ${_aOng('Service › Planning')} (${_aLien('planning', 'détail')}).</p>
        ${_aTip(`les jours hors de l'année affichée dans le Service sont ignorés : importez le fichier de l'année que vous préparez.`)}
        ${_aTip(`pour donner ses contraintes de l'an prochain, choisissez d'abord l'année suivante dans la liste ${_aUi('Année')} du Service.`)}
        <h3>Sous-onglet Promotions</h3>
        <p>Pour chaque promotion (BUT1 à BUT3, FTP et ALT) de l'année affichée :</p>
        <ul>
            <li>les <b>horaires de cours</b> : premier début et dernière fin (vide = 8 h – 20 h). ${_aUi('Optimiser l\'EDT')} ne place
            rien en dehors ; dans la grille, ces cases sont hachurées en gris ;</li>
            <li>la <b>pause repas</b> des étudiants : la fenêtre (12 h – 14 h par défaut) et les minutes à y garder libres chaque jour
            (60 par défaut, 0 = pas de pause imposée) ; cadre bleu dans la grille. Celle des enseignants reste le réglage du calcul ;</li>
            <li>une <b>grille de préférences</b> par type de séance, ${_aUi('CM')}, ${_aUi('TD')}, ${_aUi('TP')} et ${_aUi('PT')} (✓ =
            enregistrée) : mêmes pinceaux et même barre des semaines que les dispos des enseignants. « Indisponible » est
            <b>interdit</b> pour ce type ; « possible », « si besoin » et « dernier recours » coûtent de plus en plus cher au calcul
            (poids ${_aUi('Créneau non préféré d\'une promotion')} dans ses réglages). Sans grille : tout est « préféré ».</li>
        </ul>
        <p>${_aUi('Enregistrer les horaires')} et le ${_aUi('Enregistrer')} de la grille sont séparés ; changer de type, de promotion ou
        d'onglet avec des modifications en cours demande quoi en faire. ${_aUi('Copier vers d\'autres promotions…')} recopie les
        horaires et toutes les grilles enregistrés de la promotion affichée. Une séance qui touche plusieurs promotions (CM
        mutualisé) suit les règles de chacune. Les cours figés (repris d'Hyperplanning, posés à la main) ne bougent pas ; le
        ${_aOng('Planning')} signale un cours posé hors des horaires ou sur un créneau interdit. Lecture seule hors administration.</p>` },

    { id: 'contraintes-matiere', rub: R, titre: 'Contraintes par matière', chemin: 'Service › Contraintes › Matière',
      onglet: 'svc:contraintes-matiere', cible: 'contraintes-matiere',
      mots: 'contrainte matière salle imposée ordre des séances période répartition souhaitée vœux séances par semaine rythme enchaînement avant prérequis ordonnancement',
      html: `
        <p>Un texte par matière pour ce qui ne tient pas dans les volumes : <b>salle spécifique</b>, <b>ordre des séances</b>,
        <b>période imposée</b>… (« TP en salle B12 uniquement ; CM avant les TP ; à placer avant la semaine 45 »).</p>
        <p>Les matières d'<b>aide à la réussite</b> (AaR 1 à AaR 6) n'y figurent pas : ce sont des réserves d'heures que se
        partagent les autres matières (lignes DS / AaR de la Répartition Calendaire), sans contraintes propres.</p>
        <p>Sous le texte, le volet ${_aUi('Répartition souhaitée des séances')} donne l'<b>enchaînement voulu</b> : combien de séances de CM,
        TD, TP, PT semaine après semaine, dans l'ordre. C'est la grille de la répartition calendaire, mais les colonnes ne portent
        <b>aucun numéro de semaine</b> : leur place dans le calendrier est décidée par l'administration ou le responsable FTP.</p>
        ${_aSteps([
            `Cliquez une case pour ajouter une séance, clic droit (ou ${_aUi('Maj')} + clic) pour en retirer une.`,
            `La colonne ${_aUi('Reste')} indique les séances qu'il reste à répartir (en rouge tant qu'elle n'est pas à zéro) ; les lignes
             ${_aUi('Heures / semaine')} donnent la charge d'un étudiant, côté FTP et côté ALT.`,
            `${_aUi('+ 1 semaine')} / ${_aUi('− 1 semaine')} règlent le nombre de colonnes. ${_aUi('Copier FTP → ALT')} reprend pour les
             alternants le rythme des séances FTP.`,
        ])}
        <p>Le nombre de semaines est limité à celles <b>disponibles dans le semestre</b>, qui ne sont pas les mêmes pour chaque face :
        les semaines du semestre moins les vacances et le stage pour les FTP, moins l'entreprise pour les ALT ; le mutualisé n'a que les
        semaines communes aux deux (Calendrier de la promotion). Le décompte s'affiche sous la grille (« Semaines disponibles en S1 :
        FTP 16 · ALT 11 »). Au-delà, les cases d'une face sont <b>hachurées</b> et ne prennent pas de séance. Une séance qui s'y trouve
        déjà (calendrier modifié depuis, ou ${_aUi('Copier FTP → ALT')} d'un rythme trop long) apparaît en <b>rouge</b>, compte encore dans
        ${_aUi('Reste')}, et un clic la retire : l'enregistrement est refusé tant qu'il en reste.</p>
        <p>Plus d'une séance de TP dans une semaine (souvent pour tenir dans les semaines des ALT), ou de TD quand la face n'a
        qu'<b>un seul groupe de TD</b> : les semaines qui se suivent forment une <b>période libre</b>, signalée sous la grille — ses
        séances peuvent se placer n'importe où dans la période, seul compte ce qui vient avant et après.</p>
        <p>La ligne <span class="badge badge-ds">DS</span> place vos <b>devoirs surveillés</b> dans l'enchaînement (« le DS après
        le 3e TD ») : une par face, ou une seule pour le mutualisé. Leur nombre est libre ; leurs heures se prennent sur l'aide à la
        réussite du semestre et se posent dans la Répartition Calendaire (ligne DS de la matière), que
        ${_aUi('Optimiser la répartition…')} place alors selon votre enchaînement.</p>
        <p>Un TD ou un TP à plusieurs groupes suit le même rythme pour chaque groupe. Le titre du volet indique si la répartition est
        renseignée, par qui et quand. C'est un <b>vœu</b> : rien n'est placé tout seul dans la répartition calendaire, mais
        l'administration y voit l'enchaînement voulu, les séances placées dans un autre ordre (cadre rouge) et les semaines qui
        s'écartent de la grille (cadre orange) — une colonne est une semaine disponible de la face, la semaine de début restant
        son choix —, et ${_aUi('Optimiser la répartition…')} la suit.</p>
        ${typeof adminPower === 'function' && adminPower('svc:contraintes-matiere') ? `<p>${_aUi('Reprendre la répartition')}, sous
        la grille d'une matière, la remplit d'après son <b>placement enregistré</b> dans la Répartition Calendaire : par face et par
        type, les séances semaine après semaine, à partir de la première semaine où elle a cours (une pour les FTP et le mutualisé,
        une pour les ALT — la même quand la matière a des séances mutualisées, dont toutes les lignes suivent alors les mêmes
        semaines) ; un TD ou un TP à plusieurs groupes prend le rythme
        du groupe le plus avancé. Une séance posée sur une semaine indisponible pour sa face (vacances, stage, entreprise, hors du
        semestre) compte avec la semaine disponible suivante, comme dans la Répartition : c'est signalé sous la grille, avec les
        groupes au placement différent (le seul écart qui reste, une grille n'ayant qu'un rythme par type). ${_aUi('Reprendre la répartition…')}, dans la barre, fait de même pour toutes les matières
        affichées — seulement celles sans répartition souhaitée, ou toutes. Rien n'est enregistré : vérifiez, puis
        ${_aUi('Enregistrer')} ou ${_aUi('Enregistrer tout')}.</p>` : ''}
        <p>Le volet ${_aUi('Matières à placer avant')} liste les matières qui doivent être <b>terminées avant le début</b> de celle-ci.
        ${_aUi('+ Ajouter une matière à placer avant')} propose toutes les matières de l'année (celles du même semestre d'abord) ;
        on peut viser une partie de chaque côté : « le CM de R1.01 terminé avant le TD de cette matière », et demander un
        ${_aUi('écart ≥')} en semaines entre la fin de l'une et le début de l'autre (0 : la semaine suivante suffit). Chaque contrainte est
        <b>enregistrée dès l'ajout</b> et ${_aUi('✕')} la retire. Une contrainte qui ferait une boucle (A avant B, B avant A) est refusée.
        Sous la liste, « Cette matière doit elle-même être terminée avant… » rappelle les contraintes posées sur d'autres matières :
        un clic sur un code y amène, c'est là qu'elles se modifient.</p>
        <p>C'est le <b>seul endroit</b> où se posent ces ordonnancements : la répartition annuelle les vérifie (repère 🔗 sur la ligne bleue,
        qui ramène ici d'un clic, et ${_aUi('Contrôle')}) et ${_aUi('Optimiser la répartition…')} les respecte.</p>
        <p>Chaque matière a son bouton ${_aUi('Enregistrer')} (texte et répartition ensemble) ; quitter l'onglet avec des modifications non
        enregistrées demande quoi en faire. Un enseignant ne voit et ne modifie que les matières <b>où il intervient</b> ;
        l'administration et le responsable FTP les renseignent toutes. Filtres : semestres, ${_aUi('Enseignant')} (les matières où il
        intervient, groupes compris), ${_aUi('Matière')} (une matière et ses sous-matières), ${_aUi('Recherche libre…')} (code et nom de
        la matière, mais aussi ses enseignants et ce qu'ils ont écrit ; plusieurs mots : tous doivent y être),
        ${_aUi('Verrouillées')}, ${_aUi('Avec répartition souhaitée')} et ${_aUi('Avec ordonnancement')} (les matières qui ont une
        matière à placer avant elles, ou qui doivent passer avant une autre).</p>
        <h3>Verrouiller une matière</h3>
        <p>Une fois ses contraintes arrêtées, un intervenant coche ${_aUi('🔒 Verrouiller')} en bas de la matière (son nom et la date
        s'affichent). L'administration et le responsable FTP la voient alors en <b>lecture seule</b> — texte, répartition souhaitée,
        matières à placer avant — et doivent <b>décocher</b> la case pour la modifier. Les intervenants de la matière, eux, peuvent
        toujours la modifier. ${_aUi('Reprendre la répartition…')} saute les matières verrouillées.</p>` },

    { id: 'comparaison', rub: R, titre: 'Comparaison : Répartition ↔ Planning, tableau Répartition / EDT, export Hyperplanning', chemin: 'Service › Comparaison',
      onglet: 'svc:comparaison', cible: 'comparaison',
      mots: 'hyperplanning état récapitulatif export écart comparer maquette dispensées répartition planning à placer en trop semaine tableau ligne edt constaté',
      html: `
        <p>Trois sous-onglets ; <b>rien n'est enregistré</b> : l'écran ne fait que montrer les écarts.</p>
        <h3>Répartition ↔ Planning</h3>
        <p>Pour chaque semaine, les heures que la ${_aOng('Répartition Calendaire')} prévoit, séance par séance et groupe par groupe
        (mêmes règles de groupes que ${_aUi('Optimiser l\'EDT…')}), confrontées aux cours posés dans le ${_aOng('Planning')}, générés
        ou repris d'Hyperplanning. Une ligne par semaine : heures prévues, heures posées, écart, séances conformes, <b>à placer</b>
        (le Planning en a moins que prévu) et <b>en trop</b> (il en a plus : répartition modifiée depuis le calcul, cours
        d'Hyperplanning plus longs ou en plus…). Un clic sur la semaine en donne le détail (promotion, matière, type et groupe,
        enseignant) ; ${_aUi('Planning →')} l'ouvre dans le Planning. Les filtres ${_aUi('Année d\'étude')}, ${_aUi('Formation')} et la
        recherche (matière, enseignant) restreignent la liste ; ${_aUi('Semaines sans écart aussi')} montre toute l'année.
        Les groupes sont nommés comme dans Hyperplanning (TD_1, TP12_3, TP12_ALT…). Un cours posé sur un groupe que le
        semestre ne déclare plus (${_aOng('Promotions › Groupes')}) est marqué « groupe non déclaré » : la Répartition ne
        l'affiche pas et ${_aUi('Optimiser l\'EDT…')} ne le place plus, il est à retirer.</p>
        ${_aEx('après un import d\'Hyperplanning', `S38 affiche « 6 à placer » : un TD de R1.08 prévu par la répartition n'a pas
            de cours dans Hyperplanning cette semaine-là. ${_aUi('Optimiser l\'EDT…')} sur S38 le place, les cours figés restant où ils sont.`)}
        <h3>Tableau Répartition / EDT</h3>
        <p>Le tableau de la ${_aOng('Répartition Calendaire')} d'un ${_aUi('Semestre')}, avec les mêmes lignes (une par séance, une par
        groupe pour les TD et les TP) et les mêmes couleurs de semaines (vacances, stage, entreprise). Sous chaque ligne <b>Rép.</b>, la
        ligne <b>EDT</b> donne les heures posées dans le ${_aOng('Planning')} la même semaine : en vert autant que prévu, en jaune
        moins (à placer), en bleu plus (en trop) ; le survol d'une case dit les heures et les cours figés. Un PT à plusieurs groupes
        n'a qu'une ligne : la case montre les heures de chaque groupe (« 3/0 ») quand elles diffèrent. En tête, les sommes par
        semaine des lignes affichées, en heures dispensées (un PT à 2 groupes compte double). ${_aUi('Formation')}, la recherche
        (matière, enseignant) et ${_aUi('Seulement les lignes avec un écart')} restreignent le tableau ; un clic sur un numéro de
        semaine l'ouvre dans le Planning. Les cours posés hors des lignes (séance retirée de la répartition, groupe non déclaré)
        sont listés sous le tableau.</p>
        <h3>Export Hyperplanning</h3>
        <p>Pour vérifier que l'emploi du temps réel correspond à ce qui est prévu ici : on dépose l'<b>état récapitulatif</b> exporté
        d'Hyperplanning, et le site confronte ses heures à celles saisies, matière par matière et enseignant par enseignant.</p>
        ${_aSteps([
            `Dans Hyperplanning : <code>Imports/Exports › TXT/CSV/XML/SQL › Exporter un fichier texte</code>, colonnes d'origine conservées (TXT, CSV ou Excel acceptés).`,
            `Choisissez le ${_aUi('Fichier')}, l'${_aUi('Année comparée')}, la ${_aUi('Face')} (FTP / ALT — déduite du nom du fichier par défaut) et, si besoin, les ${_aUi('Semestres')}.`,
            `${_aUi('Heures comparées')} : <b>Maquette</b> (une fois, comme l'état récapitulatif) ou <b>Dispensées</b> (multipliées par le nombre de groupes).`,
            `${_aUi('Comparer')} : chaque matière montre trois lignes empilées — Hyperplanning, planifié ici, écart.`])}
        ${_aTip(`ce que le fichier contient sans que la maquette le connaisse est listé à part : souvent une matière mal codée d'un côté ou de l'autre.`)}` },
    ];
}

function _aidePromotions() {
    const R = 'promotions';
    return [
    { id: 'promo-vue', rub: R, titre: 'Promotions : principes', chemin: 'Promotions', onglet: 'nav:promotions',
      mots: 'promotion cohorte sous-cohorte ftp alt année de la cohorte sélecteur programme affecté',
      html: () => `
        <p>Une <b>promotion</b> est une <b>cohorte</b> d'étudiants entrés la même année, suivie sur ses trois années de BUT.
        Elle porte le nom de ses années : <b>26-29</b> pour la cohorte entrée en septembre 2026. Elle contient deux
        <b>sous-cohortes</b> : <b>FTP</b> (formation à temps plein) et <b>ALT</b> (alternance).</p>
        <h3>Le sélecteur de promotion</h3>
        <p>En haut à droite : « <b>26-29 · BUT1 (52/57)</b> » se lit : la cohorte 26-29, en 1<sup>re</sup> année cette année
        universitaire, 52 étudiants actifs sur 57 fiches (toutes années et tous statuts). Une cohorte terminée est marquée OLD, une cohorte
        pas encore commencée À VENIR.</p>
        <h3>Les sous-onglets</h3>
        <table><tbody>${_aLignes([
            ['promo:effectif', _aUi('Effectifs'), `Les étudiants de chaque année d'étude, leur statut, leur profil. ${_aLien('promo-effectifs', 'Voir')}`],
            ['promo:groupes', _aUi('Groupes'), `Le nombre de groupes par semestre et la répartition des étudiants. ${_aLien('promo-groupes', 'Voir')}`],
            ['promo:calendrier', _aUi('Calendrier'), `Dates des semestres, vacances, stages, semaines en entreprise. ${_aLien('promo-calendrier', 'Voir')}`],
            [['promo:saisie', 'nav:saisie'], _aUi('Saisie Notes'), `Les notes par sous-matière, saisies par les enseignants${
                _aSi('nav:saisie', ` — pour vous, dans l'onglet ${_aOng('Saisie Notes')} de la barre principale`)}. ${_aLien('promo-saisie', 'Voir')}`],
            ['promo:notes', _aUi('Bulletins'), `Les notes des matières et les moyennes d'UE, semestre par semestre. ${_aLien('promo-bulletins', 'Voir')}`],
            ['promo:jury', _aUi('Jury'), `Les codes d'UE et la décision d'année. ${_aLien('promo-jury', 'Voir')}`],
            ['promo:devenir', _aUi('Devenir'), `Ce que devient chaque étudiant après le jury. ${_aLien('promo-devenir', 'Voir')}`],
            ['promo:actions', _aUi('Actions'), `Créer ou supprimer une promotion. ${_aLien('promo-actions', 'Voir')}`],
        ])}</tbody></table>
        <p>Plusieurs sous-onglets ont une liste ${_aUi('Année de la cohorte')} : année 1, 2 ou 3, chacune affichée avec son année universitaire
        (année 2 de 26-29 = 2027-2028). À l'ouverture, c'est l'année que la cohorte suit en ce moment.</p>
        ${_aSi('promo:effectif', `<p>En tête des Effectifs, la liste ${_aUi('Programme')} rattache la promotion à un ${_aLien('prog-vue', 'programme national')} : c'est lui qui
        fixe ses matières, ses UE et ses coefficients.</p>`)}` },

    { id: 'promo-effectifs', rub: R, titre: 'Effectifs', chemin: 'Promotions › Effectifs',
      onglet: 'promo:effectif', cible: 'promotions/effectif',
      mots: 'effectif étudiants liste statut actif abandon semaine abandon retirer supprimer fiche réintégrer bascule ftp alt mobilité internationale mi profil sexe recrutement scolarité antérieure autres fiches report jury groupes td tp12 tp8',
      html: () => `
        <p>L'effectif d'une promotion <b>pour une année d'étude</b>, en deux sections : <b>FTP — formation initiale</b> et
        <b>ALT — alternance</b>. Chaque section affiche ses compteurs par statut (${_aStatut('Actif')} ${_aStatut('RED')}
        ${_aStatut('Césure')} ${_aStatut('Abandon')}) et son total.</p>
        <h3>Un effectif qui se compose tout seul</h3>
        <p>L'année 1 contient les étudiants inscrits à l'entrée. Les années suivantes se déduisent du jury : un étudiant passe en
        année 2 s'il n'est ni ajourné (${_aDec('AJ')}), ni redoublant (${_aDec('RED')}), ni parti.${_aSiModif('promo:effectif', ` On ajuste ensuite à la main
        (${_aUi('+ Étudiant')}, import, retrait). ${_aUi('↺ Reporter depuis le jury')} efface ces ajustements de l'année affichée et
        recalcule l'effectif à partir du jury.`)}</p>
        <h3>Les colonnes</h3>
        <ul>
            <li><b>Nom, prénom</b> : un clic ouvre la ${_aLien('etu-fiche', 'fiche de l\'étudiant')} ; <b>Apogée</b>, <b>naissance</b>.</li>
            <li><b>Sexe</b>, <b>Recrut.</b> (PS ParcourSup, EC eCandidat, ADIUT candidats étrangers, HP hors procédure) et la <b>scolarité antérieure</b>
                (pays, série de bac, années depuis le bac, études antérieures) : ce sont des données de <b>l'étudiant</b>, pas de l'année —
                elles valent pour toutes les cohortes où il est inscrit. Les colonnes grisées viennent de ParcourSup ;
                survolez une abréviation pour lire l'intitulé complet.</li>
            <li><b>Groupes</b> : les groupes de <b>TD</b>, <b>TP12</b> et <b>TP8</b> de l'étudiant au semestre en cours (par exemple « TD_2, TP12_5, TP8_7 »),
                tels que répartis dans le sous-onglet ${_aLien('promo-groupes', 'Groupes')} ; l'en-tête indique le semestre. Une famille qui n'a qu'un groupe
                (dans la promotion si le semestre est mutualisé, sinon dans la sous-cohorte) n'est pas reprise, puisqu'elle ne distingue personne :
                en BUT2 avec un seul TD, la colonne donne seulement « TP12_1, TP8_2 ».</li>
            <li><b>MI</b> : <b>mobilité internationale</b> — le semestre passé dans un établissement partenaire${_aSiModif('promo:effectif',
                ' (choisissez le semestre, puis le nom de l\'établissement)')}. Les UE de ce semestre sont validées par équivalence, sans note.</li>
            ${_aSiModif('promo:effectif', `<li><b>Statut</b> : ${_aStatut('Actif')} ou ${_aStatut('Abandon')} (avec la <b>semaine</b> d'abandon). ${_aStatut('RED')} et ${_aStatut('Césure')}
                ne se choisissent pas ici : ils découlent du jury et du ${_aLien('promo-devenir', 'Devenir')}. Repasser en Actif quelqu'un que son devenir
                avait fait sortir annule ce devenir.</li>
            <li><b>Cohorte</b> : ${_aUi('⇄ ALT')} / ${_aUi('⇄ FTP')} bascule l'étudiant dans l'autre sous-cohorte <b>à partir de l'année affichée</b>
                (les années précédentes gardent la leur).</li>`) || `<li><b>Statut</b> : ${_aStatut('Actif')}, ${_aStatut('Abandon')} (avec la semaine d'abandon),
                ${_aStatut('RED')} ou ${_aStatut('Césure')}.</li>`}
        </ul>
        ${_aSiModif('promo:effectif', `<h3>Retirer ou supprimer : deux gestes différents</h3>
        <table><tbody>
            <tr><td>${_aUi('⊘')}</td><td><b>Retirer</b> de l'année affichée et des suivantes — celui qui ne poursuit pas. Ses années précédentes et leurs
                notes restent intactes, et il se <b>réintègre</b> (${_aUi('↩')}) depuis « Autres fiches de la cohorte ».</td></tr>
            <tr><td>${_aUi('🗑')}</td><td><b>Supprimer la fiche</b> de la cohorte : les trois années et toutes les notes, <b>sans retour</b>.</td></tr>
        </tbody></table>`)}
        <h3>Les pastilles à côté du nom</h3>
        <p>${_aCode('redoublant', 'background:#ddd6fe')} ou ${_aCode('reprise césure', 'background:#ddd6fe')} (venu d'une autre cohorte),
        ${_aCode('entrant', 'background:#ddd6fe')} (entré directement en année 2 ou 3), ${_aCode('ajouté', 'background:#dbeafe')} (ajout manuel),
        ${_aCode('MI S3', 'background:#cffafe')} (mobilité), ${_aCode('à compléter', 'background:#fef3c7')} (pas de dossier de candidature importé),
        et le devenir décidé : ${_aCode('→ année 2 FTP', 'background:#dcfce7')}, ${_aCode('RED · à décider', 'background:#fef3c7')}…</p>
        <h3>Sous les deux listes</h3>
        <ul>
            <li><b>Autres fiches de la cohorte</b> : celles qui ne sont pas dans l'effectif de l'année (entrants d'une année ultérieure, abandons, césures,
                retraits), avec la raison — pour qu'aucune fiche ne soit hors de portée. Les ajournés et redoublants n'y figurent pas : ils restent visibles
                sur l'année qu'ils ont faite.</li>
            ${_aSi('promo:devenir', `<li>Un rappel du nombre d'étudiants jugés et des devenirs à renseigner, avec ${_aUi('Onglet Devenir →')}.</li>`)}
        </ul>
        <h3>Les boutons du haut</h3>
        <p>${_aSiModif('promo:effectif', `${_aUi('⤒ Importer ParcourSup')} (${_aLien('promo-import', 'voir')}), `)}${_aUi('⤓ Exporter en Excel')} (un onglet par
        sous-cohorte, mêmes colonnes${_aSiModif('promo:effectif', ', réimportable')}), ${_aUi('⤓ Trombi (PDF)')} (${_aLien('etu-photos', 'trombinoscope de l\'année')})${
        _aSiModif('promo:effectif', ` et ${_aUi('↺ Reporter depuis le jury')}`)}.</p>
        ${_aTip(`le bandeau de couverture ParcourSup (« 7 sans dossier importé — afficher ») filtre les deux listes sur les étudiants dont le dossier reste à compléter.`)}` },

    { id: 'promo-import', rub: R, titre: "Importer un effectif ou ParcourSup", chemin: 'Promotions › Effectifs',
      onglet: 'promo:effectif', pour: 'modifier', cible: 'promotions/effectif',
      mots: 'import effectif pv de jury apogée tableur excel parcoursup classement dossier candidature csv sti2d xlsx xlsm',
      html: `
        <h3>Importer un effectif</h3>
        <p>Bouton ${_aUi('Importer un effectif')} en tête de la section FTP ou ALT : les étudiants du fichier arrivent dans <b>cette</b>
        sous-cohorte, pour l'année affichée. Fichiers acceptés (<code>.xlsx</code> / <code>.xlsm</code>) :</p>
        <ul>
            <li>un <b>PV de jury</b> (seules les feuilles « PV… », « Jury… » et « Temp » sont lues) ;</li>
            <li>un export <b>Apogée</b> ;</li>
            <li>tout tableur avec des en-têtes <i>Nom, Prénom, Numéro, Naissance</i> (et <i>Sexe</i> si vous l'avez), cherchés dans les premières lignes — l'export Excel de l'effectif, complété, se réimporte tel quel.</li>
        </ul>
        <p>Un étudiant déjà présent (même n° Apogée, ou mêmes nom, prénom et naissance) n'est <b>pas dupliqué</b> : son sexe est mis à jour si le fichier
        le donne, et une colonne vide n'efface jamais une saisie. Un étudiant rangé dans l'autre sous-cohorte est <b>recalé</b> du côté du fichier,
        pour l'année importée seulement ; les fiches déplacées sont listées à la fin.</p>
        ${_aEx('la rentrée', `Le PV de rentrée des BUT1 FTP (.xlsm) → ${_aOng('Effectifs')}, année 1, section FTP, ${_aUi('Importer un effectif')}.
            Les 48 étudiants sont créés en année 1 ; les années 2 et 3 se rempliront d'elles-mêmes au fil des jurys.`)}
        <h3>Importer ParcourSup</h3>
        <p>${_aUi('⤒ Importer ParcourSup')} complète les fiches <b>déjà dans l'effectif</b> avec leur dossier de candidature — il <b>ne crée aucune fiche</b>
        (le classement compte des centaines de candidats pour quelques dizaines d'inscrits) et rapproche par <b>nom et prénom</b>, le classement ne portant
        pas de n° Apogée.</p>
        <ul>
            <li>Le <b>classement</b> (<code>.xlsx</code>, export « dossier_AD_… ») : rang, n° ParcourSup, profil, scolarité, série, spécialités, spécialité abandonnée,
                spécialité Bac Pro, note globale.</li>
            <li>L'<b>export CSV complet</b> (« …_CLA_….csv ») ajoute le <b>dossier de candidature</b> détaillé : pays, ville du lycée, bac et mention, années post-bac,
                bulletins (notes et appréciations), bourse, sportif de haut niveau, artiste.</li>
        </ul>
        ${_aSteps([
            'Importez le classement <b>STI2D</b> ;',
            'lisez le compte rendu : il liste les inscrits restés sans dossier ;',
            'importez le classement <b>hors STI2D</b> : le compte rendu se réduit à ceux qui ne sont pas passés par ParcourSup (eCandidat, ADIUT…), à compléter à la main sur leur fiche.'])}
        ${_aTip(`la série de bac et le dossier ne s'importent plus avec l'effectif : uniquement par ParcourSup. Une note globale de 0 signale un dossier écarté par la commission, pas une note obtenue.`)}` },

    { id: 'promo-groupes', rub: R, titre: 'Groupes', chemin: 'Promotions › Groupes',
      onglet: 'promo:groupes', cible: 'promotions/groupes',
      mots: 'groupes td tp12 tp8 pt nombre de groupes mutualisé tp distincts apprentis répartition automatique vérifier règles covoiturage filles binôme télécharger importer reprendre semestre',
      html: () => `
        <h3>1. Le nombre de groupes</h3>
        <p>Pour l'année de la cohorte choisie, semestre par semestre : le nombre de groupes de <b>TD</b>, <b>TP12</b>, <b>TP8</b> et <b>PT</b>, pour FTP et pour ALT
        (le CM compte toujours 1). Ce réglage alimente le ${_aLien('bilan', 'Bilan Global')} (heures × groupes) et la répartition.${
        _aSiModif('promo:groupes', ` ${_aUi('Enregistrer')} après modification.`)}</p>
        <ul>
            <li><b>Mutualisé</b> : FTP et ALT suivent le semestre ensemble ; toutes ses matières passent en MUT et les groupes se définissent pour la promotion entière.
                Une matière <b>démutualisée</b> dans sa fiche (${_aOng('Service › Matières')}) garde ses séances FTP et ALT : le semestre
                affiche alors aussi des colonnes FTP / ALT pour TD et PT, les groupes de ces matières.</li>
            <li><b>TD FTP / ALT distincts</b> et <b>TP FTP / ALT distincts</b> : coché, les TD (ou TP) ont des lignes FTP et ALT séparées, avec leurs groupes ;
                décoché, une seule ligne commune à la promo. Vaut pour tout un semestre mutualisé, ou pour les seules matières mutualisées d'un
                semestre qui ne l'est pas (leur liste est rappelée ; leurs séances communes suivent la colonne <b>Promo</b>). Un groupe commun sans
                alternant, d'après la répartition des étudiants, n'est que FTP dans le Planning.</li>
            <li><b>Apprentis</b> : dans des TP communs, le nombre de groupes d'alternants — ils occupent toujours les <b>derniers</b> groupes.</li>
        </ul>
        <h3>2. La répartition des étudiants</h3>
        <p>Pour un semestre : le groupe de chaque étudiant dans chaque <b>famille</b> (TD, TP12, TP8 ; TD SAÉ et TP12 SAÉ au S1 ; toute famille ajoutée, comme
        « Covoiturage » ou une langue). Un semestre mutualisé a un tableau pour la promo ; sinon FTP et ALT ont chacun le leur.</p>
        <p>Une famille qui n'a qu'<b>un seul groupe</b> dans le tableau (TD, TP ou PT) l'affiche sans numéro : « TD » plutôt que « TD_1 », aussi dans
        l'aperçu de la répartition automatique et le classeur téléchargé (la colonne Groupes des ${_aLien('promo-effectifs', 'Effectifs')}, elle,
        ne la mentionne pas).
        Le groupe garde son nom TD_1 en coulisse, et un fichier importé peut indiquer l'un ou l'autre.</p>
        <ul>
            <li>Vue ${_aUi('Tableau')} (un étudiant par ligne, tri et filtres par colonne comme dans Excel) ou ${_aUi('Par groupe')} (la liste de chaque groupe, avec son effectif et son nombre de filles — une fille seule est signalée).</li>
            <li>${_aUi('⤓ Télécharger')} : un classeur Excel avec la liste complète et une feuille par famille de groupes.</li>
            ${_aSiModif('promo:groupes', `<li>On corrige une case directement : l'enregistrement est immédiat. Le projet tutoré suit le groupe de TD : son numéro se reprend tout seul.</li>
            <li>${_aUi('⚙ Répartition automatique')} : propose une répartition selon les règles du département —
                <b>emboîtement</b> (un TD de 24 étudiants contient 2 TP12 et 3 TP8 ; au-delà, il prend sur le TP suivant),
                <b>effectifs pairs</b> pour le travail en binôme (26 en 3 groupes : 10, 8, 8 plutôt que 9, 9, 8), <b>alternants</b> dans les derniers groupes
                (mélangés aux FTP ou dans des groupes dédiés), <b>filles</b> au moins par deux, membres d'un même <b>covoiturage</b> dans le même TP8
                (donc le même TP12 et le même TD). ${_aUi('Calculer l\'aperçu')}, vérifier, puis ${_aUi('Appliquer')} ; toute modification d'un réglage
                demande un nouvel aperçu.</li>
            <li>${_aUi('✓ Vérifier les règles')} : contrôle la répartition affichée (complétude, capacités des TP, chaque TP contenu dans un TD, alternants, SAÉ,
                filles, covoiturages, effectifs pairs, accord avec le nombre de groupes du service).</li>
            <li>${_aUi('⧉ Reprendre le S1')} (au semestre pair) : recopie la répartition du semestre impair, sans les groupes de SAÉ.</li>
            <li>${_aUi('⤒ Importer')} : un <code>.xlsx</code> avec <i>Nom</i>, <i>Prénom</i> et une colonne par famille (valeurs <code>TD_1</code>, <code>TP12_3</code>…,
                ou le nom de la famille seul, <code>TD</code>, pour son groupe unique — le classeur téléchargé se réimporte tel quel) ;
                rapprochement par nom et prénom, aperçu avant écriture, une case vide retire de la famille.</li>`)}
        </ul>
        ${_aSiModif('promo:groupes', _aEx('le S1 d\'une promotion de 48 étudiants FTP', `Nombre de groupes : 2 TD, 4 TP12, 6 TP8. ${_aUi('⚙ Répartition automatique')} → aperçu :
            TD1 et TD2 de 24 ; TD1 = TP12_1 + TP12_2 (12 chacun) = TP8_1 + TP8_2 + TP8_3 (8 chacun), et de même pour TD2.
            ${_aUi('Appliquer')}, puis ${_aUi('✓ Vérifier les règles')}, et ${_aUi('⤓ Télécharger')} pour l'envoyer aux enseignants.`))}` },

    { id: 'promo-calendrier', rub: R, titre: 'Calendrier', chemin: 'Promotions › Calendrier',
      onglet: 'promo:calendrier', cible: 'promotions/calendrier',
      mots: 'calendrier vacances stages entreprise semaines dates semestres plage commentaires 52 53 semaines jours fériés ponts pont férié',
      html: () => `
        <p>Le calendrier d'une année de la cohorte, pour FTP ou pour ALT (liste ${_aUi('Cohorte')}).</p>
        <ul>
            <li><b>Dates des semestres</b> : début et fin des semestres impairs (S1/S3/S5) et pairs (S2/S4/S6) ; la fin de l'impair et le début du pair se suivent.</li>
            <li><b>Plage de l'année</b> : première et dernière semaine de cours, et le nombre de semaines de l'année civile (52 ou 53).</li>
            <li><b>Semaines spéciales</b> : ${_aSiModif('promo:calendrier', 'cliquez sur les semaines pour les ranger dans une catégorie — ')}<b>vacances</b>
                et <b>stages</b> pour FTP, <b>entreprise</b> pour ALT. Aucun cours ne se place une semaine de vacances ; quand aucune promotion
                n'a cours (vacances, stage ou entreprise), elle vaut pour tous, alternants et enseignants compris. Chaque catégorie a un <b>code</b> court, repris en tête de la répartition.</li>
            <li><b>Commentaires</b> : une note libre par semaine (« semaine de soutenances »…), pour les formations et les années cochées.</li>
            <li><b>Jours fériés / ponts</b> : une ligne de la grille marque les semaines qui en ont un, <span class="jf-rep">F</span> pour un
                jour férié, <span class="jf-rep pont">P</span> pour un pont (les dates au survol).</li>
        </ul>
        <h3>Jours fériés et ponts</h3>
        <p>Le bloc sous la grille est le <b>seul endroit</b> où se fixe la liste des jours sans aucun cours de l'année universitaire
        affichée, <b>pour toutes les promotions</b> (pas seulement la cohorte choisie). Tant qu'elle n'a jamais été enregistrée, elle
        propose les jours fériés légaux de l'année (fêtes fixes, lundi de Pâques, Ascension, lundi de Pentecôte)${_aSiModif('promo:calendrier', ` :
        on retire ceux où l'on travaille, on ajoute les ponts (${_aUi('+ Ajouter un jour')}, type « Pont »), et
        ${_aUi('Ajouter les jours fériés légaux manquants')} complète la liste. Ils s'enregistrent avec le reste du calendrier`)}.
        Tant que la liste n'est pas enregistrée, « Optimiser l'EDT » prend les jours fériés légaux, sans pont. Une semaine qui a un jour
        fermé du lundi au vendredi rouvre le jeudi après-midi aux FTP, pour rattraper.</p>
        ${_aSiModif('promo:calendrier', `<p>${_aUi('Relever dans l\'iCal Hyperplanning…')} reprend les jours fermés de l'établissement
        (« Férié », « Vacances ») dans l'<b>export iCal</b> (.ics) de l'emploi du temps d'Hyperplanning : celui de Service › Planning
        ou celui d'un seul enseignant, sur toute l'année. Le fichier est lu dans la page, sans être envoyé. Les jours qui manquent à la liste sont proposés :
        les fériés légaux et les <b>ponts</b> (un jour fermé accolé à un férié, comme le vendredi après l'Ascension) cochés, les jours
        d'une longue fermeture (Noël) décochés, puisque ces semaines sont d'ordinaire déjà en vacances au calendrier. Un jour de la
        liste qu'Hyperplanning ne marque pas est signalé « à vérifier ». Les jours cochés s'ajoutent à la liste, à enregistrer ensuite
        avec le calendrier.</p>`)}
        <p>Ces jours sont signalés partout où l'on répartit les matières : repère F / P sur la semaine dans la
        ${_aLien('rep-annuelle', 'répartition annuelle')} (et leur nom dans la ligne « Commentaires »)${_aSi('rep:jour', `, « férié » ou « pont »
        dans la liste des semaines de la ${_aLien('rep-jour', 'répartition journalière')}, avec un bandeau rappelant les jours sans cours`)},
        dans la répartition hebdomadaire d'une matière, et grisés dans la grille de l'EDT et dans les disponibilités des enseignants.</p>
        ${_aSiModif('promo:calendrier', _aEx('le pont de l\'Ascension', `Ascension le jeudi 6 mai : on ajoute le vendredi 7 mai, type « Pont »,
            libellé « pont de l'Ascension », puis ${_aUi('Enregistrer')}. Cette semaine-là, ni le jeudi ni le vendredi n'ont cours, et la
            semaine porte le repère <span class="jf-rep">FP</span> dans la répartition.`))}
        <p>${_aSiModif('promo:calendrier', `${_aUi('Enregistrer')} enregistre le tout. `)}Ces semaines apparaissent en <b style="color:#c2410c">orange</b> dans la
        ${_aLien('rep-annuelle', 'répartition annuelle')}${_aSi('rep:jour', ` et disparaissent de la liste des semaines de la ${_aLien('rep-jour', 'répartition journalière')}`)}.</p>
        ${_aSiModif('promo:calendrier', _aWarn(`le calendrier s'écrit dans la base de l'année universitaire <b>de la cohorte</b>, qui peut différer de l'année active : un bandeau jaune le signale.`))}` },

    { id: 'promo-saisie', rub: R, titre: 'Saisie des notes (enseignants)', chemin: 'Saisie Notes — ou Promotions › Saisie Notes',
      onglet: ['nav:saisie', 'promo:saisie'], cible: ['saisie', 'promotions/saisie'],
      mots: 'saisie notes sous-matière pondération référent provisoire définitif abi modèle vide importer moyenne pondérée note matière',
      html: () => `
        <p>Chaque enseignant saisit les notes des <b>sous-matières</b> qu'il assure. La <b>note de la matière</b> (celle des
        ${_aLien('promo-bulletins', 'Bulletins')}) est la <b>moyenne pondérée</b> de ses sous-notes.</p>
        <h3>Où saisir</h3>
        <ul>
            ${_aSi('nav:saisie', `<li>Onglet ${_aOng('Saisie Notes')} de la barre principale : <b>toutes</b> vos grilles de l'année à la suite (cohorte × semestre × sous-cohorte),
                repliables, filtrables par matière, semestre et sous-cohorte, avec un compteur de ce qui reste à saisir (« ✓ tout est saisi »).</li>`)}
            ${_aSi('promo:saisie', `<li>${_aOng('Promotions › Saisie Notes')} : une grille à la fois (promotion, semestre, sous-cohorte) ;
                <b>FTP+ALT</b> réunit les deux sous-cohortes par ordre alphabétique, avec une colonne FTP / ALT
                (modèle vide et import restent par sous-cohorte).</li>`)}
        </ul>
        <h3>La grille</h3>
        <ul>
            <li>Les étudiants en lignes ; en colonnes, les sous-matières regroupées par matière, puis <b>Moy.</b> (la moyenne pondérée).</li>
            <li>Vos colonnes sont modifiables ; celles des collègues se lisent sans pouvoir être changées.</li>
            <li>Une note de <b>0 à 20</b>, ou <b>ABI</b> (absence injustifiée, comptée 0). Une valeur invalide est signalée à l'enregistrement.</li>
            <li>Ligne des <b>pondérations</b> : fixée par le <b>référent</b> de la matière (${_aLien('matieres', 'Matières')}) ; 0 exclut une sous-matière de la moyenne.
                Elle est <b>commune à FTP et ALT</b> : la changer dans une grille la change dans l'autre.</li>
            <li>Case <b>définitif</b> en tête de colonne : décochée = notes ⏳ provisoires, cochée = ✓ définitives — propre à chaque sous-cohorte
                (une case par sous-cohorte dans la grille FTP+ALT).</li>
        </ul>
        ${_aEx('une moyenne pondérée', `<div class="aide-maquette"><table><thead><tr><th>Étudiant</th><th>R1.01a · DS<br><small>pondération 2</small></th><th>R1.01b · TP<br><small>pondération 1</small></th><th>Moy. R1.01</th></tr></thead><tbody>
            <tr><td>DUPONT Léa</td><td style="text-align:center">12</td><td style="text-align:center">15</td><td style="text-align:center"><b>13,00</b></td></tr>
            <tr><td>MARTIN Hugo</td><td style="text-align:center">ABI</td><td style="text-align:center">14</td><td style="text-align:center"><b>4,67</b></td></tr>
            </tbody></table></div>(2 × 12 + 1 × 15) / 3 = 13 ; avec ABI, le DS compte 0 : (2 × 0 + 14) / 3 = 4,67.`)}
        <h3>Travailler sous Excel</h3>
        ${_aSteps([
            `${_aUi('⤓ Modèle vide')} : un fichier avec les étudiants en lignes et vos sous-matières en colonnes.`,
            'Remplissez-le sous Excel.',
            `${_aUi('⤒ Importer')} : la grille se remplit (vert = ajoutée, ambre = remplace une note différente) — <b>rien n'est enregistré</b> à ce stade.`,
            `Vérifiez, puis ${_aUi('💾 Enregistrer')}.`])}
        <h3>Quand la moyenne n'arrive pas dans les Bulletins</h3>
        <p>La moyenne n'est reportée que si la matière est en mode <b>🧮 calculée</b>. Si l'administration a importé ou saisi la note de la matière
        (mode <b>📥 importée</b>), votre moyenne s'affiche mais <b>n'est pas reportée</b> tant qu'elle ne rebascule pas la matière — l'infobulle de la colonne Moy. le dit.</p>
        ${_aWarn(`n'oubliez pas ${_aUi('💾 Enregistrer')} : changer de grille ou d'onglet avec des notes en attente déclenche la demande « Modifications non enregistrées ».`)}` },

    { id: 'promo-bulletins', rub: R, titre: 'Bulletins (notes et moyennes)', chemin: 'Promotions › Bulletins',
      onglet: 'promo:notes', cible: 'promotions/notes',
      mots: 'bulletins statistiques stats taux réussite admis ajournés nombre notes moyennes ue semestre acquise compensée bonus pénalité assiduité absences abi neutralisée n vaq validation acquis mobilité import apogée pv export fichier officiel liste comparaison comparer inscrits scolarité supprimer origine calculée importée écart incomplète redoublant sae entreprise alternants responsable alt',
      html: () => `
        <p>Pour une sous-cohorte et un semestre : les notes de chaque matière, les moyennes d'UE du semestre et le bilan de l'année.
        C'est la grille de référence avant le jury. <b>FTP+ALT</b> affiche les deux sous-cohortes ensemble, par ordre alphabétique,
        avec une colonne FTP / ALT (cliquez son en-tête pour regrouper par sous-cohorte) ; l'origine des notes (🧮 / 📥) reste
        réglée par sous-cohorte — repères préfixés F / A quand elles diffèrent.</p>
        <p>À chaque changement de promotion, le <b>semestre en cours</b> s'affiche de lui-même (d'après l'année universitaire active
        et les dates des semestres du Calendrier) ; pour une promotion terminée, son dernier semestre (${_aUi('S6')}).
        Un autre semestre choisi à la main reste affiché tant que l'on garde la même promotion.</p>
        <h3>Les colonnes</h3>
        <p>Cases ${_aUi('Colonnes')} pour afficher ou masquer chaque groupe : <b>Rappel années précédentes</b>, <b>Statut & bilan année</b>,
        <b>Semestre précédent</b>, <b>UE du semestre</b>, <b>Notes (matières)</b>. Un clic sur un en-tête trie (meilleure moyenne d'abord).</p>
        <p>Une UE se colore selon le règlement : ${_aCode('≥ 10 acquise', _UE_STYLE.ok)} · ${_aCode('compensée', _UE_STYLE.comp)}
        (moyenne annuelle de la compétence ≥ 10) · ${_aCode('non acquise', _UE_STYLE.ko)}. L'année est validée quand au moins 3 compétences le sont
        (${_aCode('OK', 'background:#16a34a;color:#fff')} ${_aCode('INC', 'background:#f59e0b;color:#fff')} incomplète ${_aCode('NOK', 'background:#dc2626;color:#fff')}).</p>
        <h3>D'où vient la note d'une matière ?</h3>
        <ul>
            <li><b>🧮 calculée</b> : moyenne pondérée de la ${_aLien('promo-saisie', 'saisie des enseignants')}, refaite à chaque enregistrement — la case n'est pas modifiable ici ;</li>
            <li><b>📥 importée</b> : note importée (Apogée, PV) ou saisie à la main ici ; le recalcul n'y touche jamais ;</li>
            <li><b>⚠</b> : écart entre la note affichée et la moyenne de la saisie ;</li>
            <li><b>🏭 en entreprise</b> (sous-cohorte ALT) : SAÉ que les alternants réalisent en entreprise (réglage de la matière dans
                ${_aOng('Service › Matières')}). Aucun enseignant côté ALT : l'administration ou le <b>responsable ALT</b> saisit ces notes
                dans la ${_aLien('promo-saisie', 'Saisie Notes')} (la note devient 🧮 calculée) ou ici — le responsable ALT n'y modifie que
                ces colonnes, puis ${_aUi('💾 Enregistrer les notes')}.</li>
        </ul>
        <p>Le bandeau du haut liste les matières où une saisie enseignante existe, avec leur origine et leurs écarts${_aSiModif('promo:notes',
        " ; un clic y bascule une matière d'un mode à l'autre")}.</p>
        <h3>${_aSiModif('promo:notes', 'Saisir ici') || 'Ce que portent les cases'}</h3>
        <ul>
            <li>Une note de 0 à 20 ; <b>ABI</b> (absence injustifiée, comptée 0) ; <b>N</b> (matière neutralisée, faute d'enseignant : elle sort de la moyenne, comme une case vide mais pour une raison affichée).</li>
            <li><b>Abandon</b> : les ressources et SAÉ sans note de l'étudiant sont mises <b>ABI</b> automatiquement, pour les deux semestres de l'année
                d'abandon (ici, au jury et dans les exports). Une note saisie la remplace ; si l'étudiant repasse « Actif », elles disparaissent.
                Un départ décidé après le jury (Devenir) n'est pas concerné.</li>
            <li><b>Pénalité d'assiduité</b>${_aSiModif('promo:notes', ` : un clic ouvre un éditeur qui accepte les <b>heures d'absence injustifiée</b> ou le <b>malus</b> voulu,
                et convertit l'un en l'autre`)}. Barème : rien jusqu'à 8 h, puis −0,05 point par heure de la 9<sup>e</sup> à la 18<sup>e</sup>, puis −0,1 point par heure.
                Le malus se retranche de <b>chaque UE du semestre</b>.</li>
            <li><b>Bonus</b> (sport, art…) : 0,05 point par point au-dessus de 10, plafonné à 0,5 ; il s'ajoute à la <b>moyenne annuelle</b> de chaque UE.</li>
            <li><b>VAQ</b> (validation par acquis) : l'UE sort du calcul de l'année pour ce semestre${_aSiModif('promo:notes',
                ` — un clic sur la cellule de moyenne de l'UE, avec confirmation ; enregistré aussitôt`)}.</li>
            <li>Un semestre en <b>mobilité internationale</b> (MI) n'a pas de notes : ses UE sont validées par équivalence.</li>
        </ul>
        ${_aEx('une pénalité', `20 h d'absence injustifiée → (18 − 8) × 0,05 + (20 − 18) × 0,1 = <b>0,7 point</b> retiré de chaque UE du semestre.
            Un bonus noté 16/20 → (16 − 10) × 0,05 = <b>0,3 point</b> ajouté à chaque moyenne annuelle d'UE.`)}
        ${_aSiModif('promo:notes', `<p>Ces recalculs s'affichent tout de suite ; ${_aUi('💾 Enregistrer les notes')} les enregistre, et le serveur refait le calcul qui fait foi.</p>`)}
        <h3>Statistiques</h3>
        <p>Le bloc ${_aUi('📊 Statistiques')}, au-dessus de la grille (un clic sur son titre le replie ; le choix est retenu), donne :</p>
        <ul>
            <li>le nombre d'étudiants par <b>statut de l'année</b> — ADM, ADMJ, AJAC, AJ, RED, avec leur pourcentage — et la <b>moyenne générale</b>
                (moyenne, minimum, maximum, nombre d'étudiants à 10 ou plus) ; en <b>FTP+ALT</b>, une ligne par sous-cohorte et une pour l'ensemble ;</li>
            <li>pour chaque <b>UE du semestre</b> et chaque <b>UE de l'année</b> : moyenne, minimum – maximum, nombre d'UE acquises, compensées
                (semestre seulement), non acquises, validées par acquis ou en mobilité (VAQ / MI).</li>
        </ul>
        <p>Les <b>abandons</b> survenus avant ou pendant l'année sont comptés à part et sortent des pourcentages. Les statuts viennent des notes
        <b>enregistrées</b> ; moyennes et UE suivent la saisie en cours. Tant que l'un des deux semestres de l'année n'a aucune note,
        un avertissement rappelle que les statuts sont <b>provisoires</b>.</p>
        <h3>Avant de tenir un jury</h3>
        <p>Le bandeau <b>moyennes incomplètes</b> signale les moyennes d'UE calculées alors qu'il manque des notes : elles sont <b>provisoires</b>, et
        les matières le plus souvent manquantes sont citées en premier. Un redoublant garde, UE par UE, la meilleure des deux moyennes (repère ↺) —
        voir ${_aLien('promo-devenir', 'Devenir')}.</p>
        ${_aSiModif('promo:notes', `<h3>Les boutons</h3>
        <ul>
            <li>${_aUi('Importer les notes')} : fichier <b>Apogée</b> ou <b>PV de jury</b> (détecté), feuille à choisir si le classeur en a plusieurs ; rapprochement par
                n° Apogée ; bonus et pénalité convertis depuis les points du PV. Trois modes : <b>tout écraser</b> (les matières passent en 📥), <b>préserver</b> les matières
                dont la saisie enseignante est définitive, ou ne remplir que les <b>cases vides</b>. ${_aUi('🔎 Analyser le fichier')} d'abord, puis ${_aUi('Importer')}.</li>
            <li>${_aUi('⬇ Exporter (.xlsx)')} : les notes de la sous-cohorte affichée (en FTP+ALT : de toute la promotion), disposées comme dans Apogée, sans les macros.</li>
            <li>${_aUi('🎓 Fichiers officiels Apogée')} : déposez les classeurs exportés d'Apogée (un par semestre et par formation, plusieurs à la fois).
                La fenêtre compare leur liste d'étudiants à celle du site — absents d'un côté ou de l'autre, nom, prénom, n° étudiant, naissance,
                sous-cohorte ou statut différents — et ${_aUi('⬇ Fichier rempli')} rend le même classeur, macros comprises, avec les notes enregistrées.
                Une matière neutralisée (N) y reste vide ; rien ne change sur le site.</li>
            <li>${_aUi('🗑 Supprimer les notes')} : toutes celles du semestre pour la sous-cohorte (en FTP+ALT : pour toute la promotion) ; le 🗑 d'une ligne ne vide que celles d'un étudiant.</li>
        </ul>`)}` },

    { id: 'promo-jury', rub: R, titre: 'Jury', chemin: 'Promotions › Jury',
      onglet: 'promo:jury', cible: 'promotions/jury',
      mots: 'jury statistiques stats taux réussite admis ajournés nombre décision adm admj ajac aj red cmp ue validée compensée passage redoublant ajourné ue terminale gim moyenne générale',
      html: () => `
        <p>Pour une sous-cohorte (ou <b>FTP+ALT</b> : les deux, par ordre alphabétique, avec une colonne FTP / ALT) et une année :
        chaque UE avec ses deux moyennes de semestre, sa <b>moyenne annuelle</b> et son <b>code</b>,
        la moyenne générale de l'année (GIM1, GIM2, GIM3) et la <b>décision</b>.</p>
        <h3>Codes d'UE (sur la moyenne annuelle de l'UE)</h3>
        <table><tbody>
            <tr><td>${_aUe('ADM')}</td><td>Admis : moyenne annuelle ≥ 10.</td></tr>
            <tr><td>${_aUe('AJ')}</td><td>Ajourné : moyenne annuelle &lt; 10.</td></tr>
            <tr><td>${_aUe('ADMJ')}</td><td>Admis par décision du jury${_aSiModif('promo:jury', ' : un clic fait passer une UE de AJ à ADMJ (et inversement)')}.</td></tr>
            <tr><td>${_aUe('CMP')}</td><td>Validée parce que la même compétence est validée à un niveau supérieur.</td></tr>
        </tbody></table>
        <h3>Décision d'année</h3>
        <table><tbody>
            <tr><td>${_aDec('ADM')}</td><td>Toutes les UE validées sur les moyennes.</td></tr>
            <tr><td>${_aDec('ADMJ')}</td><td>Toutes les UE validées, grâce à au moins un ADMJ posé par le jury.</td></tr>
            <tr><td>${_aDec('AJAC')}</td><td>Ajourné mais autorisé à continuer (années 1 et 2) : au moins 3 UE validées, dont toutes les UE <b>terminales</b>
                (marquées *, sans niveau supérieur pour se rattraper).</td></tr>
            <tr><td>${_aDec('AJ')}</td><td>Ajourné.</td></tr>
            <tr><td>${_aDec('RED')}</td><td>Redoublant : posé par le jury sur un candidat ajourné.</td></tr>
        </tbody></table>
        <p>Les décisions se calculent seules à partir des notes ; le jury intervient avec les ADMJ et les RED${
            _aSiModif('promo:jury', `, puis ${_aUi('💾 Enregistrer les décisions')}`)}.</p>
        ${_aEx('en 2e année, avec une UE terminale (UE5 *)', `<ul style="margin:4px 0 0 18px">
            <li>UE1, UE2, UE4 et UE5 validées, UE3 à 8,7 : 4 UE validées, la terminale comprise → ${_aDec('AJAC')}.</li>
            <li>UE1 à UE4 validées, UE5 à 9,2 : 4 UE validées mais la terminale ne l'est pas → ${_aDec('AJ')}.
                Si le jury pose ${_aUe('ADMJ')} sur UE5, toutes les UE sont validées → ${_aDec('ADMJ')}.</li></ul>`)}
        <h3>Statistiques</h3>
        <p>Le bloc ${_aUi('📊 Statistiques')}, au-dessus de la grille, reprend celui des ${_aLien('promo-bulletins', 'Bulletins')} pour l'année entière :
        nombre et pourcentage de chaque décision (une ligne par sous-cohorte en FTP+ALT), moyenne générale, et pour chaque UE
        les résultats des deux semestres (acquises, compensées, non acquises, VAQ / MI) puis les <b>codes d'UE</b> de l'année
        (ADM, ADMJ, CMP, AJ). Les abandons sont comptés à part. Un ADMJ ou un RED choisi dans la grille s'y reflète aussitôt ;
        la décision d'année qu'un ADMJ peut changer se recalcule à l'enregistrement.</p>
        <h3>Ce que la décision entraîne</h3>
        <p>Un ${_aDec('AJ')} ou un ${_aDec('RED')} ne passe pas dans l'année suivante de la cohorte (l'${_aLien('promo-effectifs', 'effectif')} se recalcule).
        Pour un redoublant, la suite se décide dans le ${_aLien('promo-devenir', 'Devenir')} : réinscription dans la promotion suivante, ou départ.</p>
        ${_aSiModif('promo:jury', _aTip(`vérifiez d'abord le bandeau « moyennes incomplètes » des ${_aLien('promo-bulletins', 'Bulletins')} : une décision prise sur une moyenne provisoire serait à refaire.`))}` },

    { id: 'promo-devenir', rub: R, titre: 'Devenir (suite du jury)', chemin: 'Promotions › Devenir',
      onglet: 'promo:devenir', cible: 'promotions/devenir',
      mots: 'devenir poursuite redoublement réinscription césure reprise autre formation école d\'ingénieur master licence pro bts école de commerce insertion professionnelle départ arbitrage ue redoublant',
      html: () => `
        <p>Ce que devient chaque étudiant <b>après le jury</b> de l'année choisie (${_aUi('Année jugée')}) : le devenir porte sur l'année suivante.
        Tout le circuit d'une cohorte à l'autre se règle ici.</p>
        <h3>A. Suite du jury : un étudiant par ligne</h3>
        <table><thead><tr><th>Décision de jury</th><th>Devenirs possibles</th></tr></thead><tbody>
            <tr><td>${_aDec('ADM')} ${_aDec('ADMJ')} ${_aDec('AJAC')} (années 1-2)</td><td>Poursuite en année suivante en <b>FTP</b> ou en <b>ALT</b> (rien de choisi = il poursuit dans sa sous-cohorte),
                <b>césure</b>, <b>autre formation</b>, <b>insertion professionnelle</b>, <b>départ</b> (raison inconnue).</td></tr>
            <tr><td>Année 3 (diplômés)</td><td><b>Autre formation</b> (poursuite d'études), <b>insertion professionnelle</b> ou <b>départ</b> — le statut n'est pas touché : partir après le BUT3 n'est pas un abandon.</td></tr>
            <tr><td>${_aDec('RED')}</td><td><b>Réinscrit en FTP</b> ou <b>en ALT</b> dans la promotion suivante, à l'année redoublée (créée automatiquement si elle n'existe pas encore), <b>abandon</b>, ou <b>autre formation</b>.</td></tr>
            <tr><td>${_aDec('AJ')}</td><td>Non listé : l'ajourné quitte la formation du fait même de la décision. S'il redouble, le jury le passe en RED.</td></tr>
        </tbody></table>
        ${_aSiModif('promo:devenir', `<p>Pour une <b>autre formation</b>, choisissez le type (école d'ingénieur, master, école de commerce, licence pro, BTS, autre) et écrivez où ; pour une
        <b>insertion</b>, l'employeur ou le poste. Chaque choix s'enregistre aussitôt et se répercute dans les ${_aLien('promo-effectifs', 'effectifs')} (pastilles, statuts).</p>`)
        || `<p>Une autre formation est précisée par son type (école d'ingénieur, master, école de commerce, licence pro, BTS, autre) et son nom ; une insertion, par l'employeur ou le poste.</p>`}
        ${_aEx('un redoublant de BUT2', `Un étudiant de 25-28 est ${_aDec('RED')} en année 2. Devenir : « RED → FTP ». Il est réinscrit en <b>26-29, année 2, FTP</b>
            (même fiche au registre, son dossier le suit) ; dans 25-28, il garde son année 2 et quitte l'année 3.`)}
        <h3>B. Les césures</h3>
        <p>Pour chaque césure posée : la sous-cohorte (FTP ou ALT) dans laquelle l'étudiant reprendra, dans la cohorte suivante.</p>
        <h3>C. Les redoublants accueillis dans cette promotion</h3>
        <p>Pour un redoublant venu d'une autre cohorte, le règlement retient, UE par UE et semestre par semestre, la <b>meilleure des deux moyennes</b>
        (passage précédent ou année refaite). Le jury peut imposer l'une ou l'autre : <b>auto</b> (la meilleure), <b>précédent</b> ou <b>refaite</b> — le choix vaut
        aussitôt pour les bulletins, les moyennes et le jury (repères ↺ et ⚖ dans les grilles).</p>
        ${_aSiModif('promo:devenir', _aTip(`depuis les Effectifs, une pastille ${_aCode('RED · à décider', 'background:#fef3c7')} et le rappel « N sans devenir renseigné » montrent ce qui reste à trancher.`))}` },

    { id: 'promo-actions', rub: R, titre: 'Créer ou supprimer une promotion', chemin: 'Promotions › Actions',
      onglet: 'promo:actions', cible: 'promotions/actions',
      mots: 'nouvelle promotion créer cohorte année de rentrée supprimer promotion',
      html: `
        <ul>
            <li>${_aUi('+ Nouvelle promotion')} : saisissez l'<b>année de rentrée</b> (ex. 2027) ; le nom (27-30) est généré, la cohorte dure trois ans et contient
                les sous-cohortes FTP et ALT. Rattachez-la ensuite à son programme (liste ${_aUi('Programme')} des Effectifs) et importez son effectif.</li>
            <li>${_aUi('🗑 Supprimer la promotion sélectionnée')} (superadmin) : supprime la cohorte et ses notes ; les étudiants inscrits ailleurs restent au registre,
                avec leur dossier. Les années universitaires ne sont pas supprimées.</li>
        </ul>
        ${_aTip(`la promotion d'accueil d'un redoublant de BUT1 est créée automatiquement par le ${_aLien('promo-devenir', 'Devenir')} si elle n'existe pas encore.`)}` },
    ];
}

function _aideEtudiants() {
    const R = 'etudiants';
    return [
    { id: 'etu-liste', rub: R, titre: 'Le registre des étudiants', chemin: 'Étudiants › Liste et fiches', onglet: 'etu:liste', cible: 'etudiants/liste',
      mots: 'registre liste recherche filtre cohorte année statut sexe recrutement jury export csv apogée',
      html: () => `
        <p>Tous les étudiants qu'au moins une cohorte a connus, <b>une ligne par personne</b> — même s'il a redoublé, changé de cohorte
        ou repris après une césure. On y cherche quelqu'un sans savoir dans quelle promotion il est.</p>
        <h3>Chercher et filtrer</h3>
        <ul>
            <li>La recherche porte sur le nom, le prénom et le n° Apogée, sans accents ni majuscules : « dup lea » trouve DUPONT Léa, « 2260 » les numéros qui contiennent 2260.</li>
            <li>Les filtres ${_aUi('Cohorte')}, ${_aUi('FTP + ALT')}, ${_aUi('Année')}, ${_aUi('Statut')}, ${_aUi('Sexe')}, ${_aUi('Recrutement')}${
                _aSi('etu:suivi', `, ${_aUi('Jury')}, ${_aUi('Commentaires')} (${_aUi('💬 Avec commentaire')} : ceux dont le suivi en contient au moins un)
                et ${_aUi('Signalements')} (avec signalement, ou seulement ceux qui en ont un ${_aUi('⚠ Non traité')})`)
                || ` et ${_aUi('Jury')}`} se combinent ; ${_aUi('Réinitialiser')} les efface.</li>
            <li>Avec une cohorte choisie, les filtres lisent le <b>parcours</b> : « 26-29, année 1 » rend l'effectif de cette année-là, comme l'onglet Effectifs.
                Sans cohorte, ils portent sur la situation <b>actuelle</b> de l'étudiant : ${_aUi('Année 2')} seule donne les étudiants en 2e année cette année, toutes cohortes confondues.</li>
        </ul>
        <h3>Les colonnes</h3>
        <p>Nom (avec ${_aCode('2 cohortes', 'background:#ddd6fe')} quand il en a connu plusieurs), prénom, Apogée, sexe, bac, recrutement, rang ParcourSup,
        dernière cohorte, FTP/ALT, <b>année</b> (un point gris devant : sa cohorte est sortie ou il l'a quittée — c'est sa dernière année suivie), statut,
        dernière décision de jury, dernière moyenne annuelle, nombre de notes${_aSi('etu:suivi', `, et ${_aUi('Comm.')} : le nombre de <b>commentaires</b> écrits dans son ${_aLien('etu-suivi', 'suivi')}
        (la date du dernier au survol). Un clic sur cet en-tête met les plus commentés en tête ; ceux qui n'en ont aucun restent toujours en bas.
        ${_aUi('Sign.')} donne de même le nombre de <b>signalements</b> : pastille <b style="color:#b91c1c">rouge</b> s'il en reste un
        <b>non traité</b>, grise s'ils sont tous traités (le détail au survol) ; son tri met d'abord les étudiants
        qui en ont de non traités, puis les plus signalés`)}. Un clic sur un en-tête trie ; un clic sur une ligne ouvre la ${_aLien('etu-fiche', 'fiche')}.</p>
        <p>${_aUi('Exporter (CSV)')} télécharge exactement ce qui est affiché (filtres et tri compris), lisible par Excel.</p>
        <p>Les boutons ${_aUi('Liste')} / ${_aUi('Trombinoscope')} changent de vue : voir ${_aLien('etu-photos', 'photos et trombinoscope')}.${
            _aSi('etu:convoquer', ` ${_aUi('À convoquer')} dresse la liste des étudiants à recevoir : voir ${_aLien('etu-convoquer', 'les étudiants à convoquer')}.`)}${
            _aSi('etu:suivi', ` ${_aUi('Signalements')} réunit ceux de toute l'équipe : voir ${_aLien('etu-signalements', 'la liste des signalements')}.`)}</p>` },

    { id: 'etu-fiche', rub: R, titre: "La fiche d'un étudiant", chemin: 'Étudiants › Liste et fiches › fiche',
      onglet: 'etu:liste', cible: 'etudiants/liste',
      mots: 'fiche étudiant dossier parcours cohortes résultats relevé bulletin état civil photo parcoursup candidature',
      html: () => `
        <p>Un étudiant n'a qu'une fiche, quel que soit le nombre de cohortes qu'il a traversées${_aSiModif('etu:liste',
        ' : ce qui y est saisi décrit <b>la personne</b> et vaut pour toutes ses inscriptions')}.</p>
        <h3>Sous-onglet « Informations »</h3>
        <ul>
            <li><b>Photo</b> et état civil (nom, prénom, n° Apogée, naissance, âge calculé) ;</li>
            <li><b>profil</b> : sexe, recrutement, pays, série de bac, années depuis le bac, études antérieures (grisées quand le bac date de l'année d'entrée) ;</li>
            <li><b>parcours</b> : chaque cohorte traversée, l'année d'entrée, la sous-cohorte, le statut, l'origine (redoublant, reprise après césure), puis année
                par année la décision de jury, la moyenne générale, la mobilité — et l'abandon, la césure ou le devenir s'il y en a ;</li>
            <li><b>dossier ParcourSup</b> (rang, note, spécialités…), repris de l'import${_aSiModif('etu:liste',' mais modifiable pour qui n\'y figure pas')} ;</li>
            <li>le <b>dossier de candidature</b> détaillé, quand l'export CSV complet a été importé (lecture seule).</li>
        </ul>
        <h3>Sous-onglet « Notes et résultats »</h3>
        <p>Le relevé de toute la scolarité, semestre par semestre : pour chaque UE, les matières qui y pèsent avec leur coefficient et leur note, puis la
        moyenne obtenue. Les années faites dans une autre cohorte y figurent aussi.</p>
        <p>Quand l'étudiant a une <b>pénalité d'assiduité</b>, chaque UE du semestre détaille le calcul : moyenne des notes, pénalité retranchée
        (avec le nombre d'heures), puis moyenne de l'UE. Le tableau de l'année reprend, sous les UE, la pénalité de chaque semestre et la
        <b>bonification sport/art</b> ajoutée aux moyennes annuelles. Une moyenne d'UE nettement sous les notes s'explique souvent ainsi.</p>
        ${_aSiModif('etu:suivi', `<h3>Sous-onglet « Signalement »</h3>
        <p>Écrire un commentaire ou signaler un problème, et reprendre ce que vous avez écrit : voir ${_aLien('etu-suivi', "le suivi d'un étudiant")}.</p>`)}
        ${_aSi('etu:suivi', `<h3>Sous-onglet « Suivi »</h3>
        <p>Ses motifs de convocation, le journal de suivi (commentaires, signalements${_aSi('etu:convoquer', ', entretiens')}) et l'évolution de
        ses moyennes face à sa promotion : voir ${_aLien('etu-suivi', "le suivi d'un étudiant")}.</p>`)}
        ${_aSi('promo:effectif', _aTip(`depuis les Effectifs, un clic sur un nom ouvre la fiche dans une fenêtre ; ${_aUi('Fiche complète et résultats →')} la rouvre dans l'onglet Étudiants, avec les notes.`))}` },

    { id: 'etu-suivi', rub: R, titre: "Le suivi d'un étudiant", chemin: 'Étudiants › Liste et fiches › fiche › Signalement, Suivi',
      onglet: 'etu:suivi', cible: 'etudiants/liste',
      mots: 'suivi évolution moyenne promotion classe écart-type courbe commentaire signalement signaler problème entretien journal baisse',
      html: () => `
        <p>Le sous-onglet ${_aUi('Suivi')} de la fiche réunit ce qu'il faut pour parler avec l'étudiant de son parcours : ses motifs de
        convocation, le journal de suivi, puis l'évolution de ses moyennes.${_aSiModif('etu:suivi', ` Commentaires et signalements
        s'écrivent dans le sous-onglet voisin, ${_aUi('Signalement')} ; ${_aUi('Suivi')} ne fait que les afficher.`)}</p>
        <h3>Évolution</h3>
        <ul>
            <li>Un <b>graphique en étoile</b> : un axe par UE — ou, avec ${_aUi('Domaines')}, par domaine d'ingénierie des ressources —,
                de 0 au centre à 20 au bord ; l'anneau plus marqué est la moyenne de 10 ;</li>
            <li>le <b>semestre choisi</b> (boutons S1, S2…) en bleu, points pleins ; le <b>semestre précédent</b> en bleu clair, points creux ;
                une <b>flèche</b> sur chaque branche va de l'un à l'autre — verte vers l'extérieur en hausse, rouge vers le centre en baisse,
                à partir d'un point d'écart ; la <b>promotion</b> en gris : sa moyenne en trait et, en aplat, <b>± un écart-type</b>. On voit d'un
                coup ses points forts et faibles, ce qui a bougé, et s'il s'écarte de sa promotion ou si le semestre a été dur pour tous.
                Le survol d'une branche donne le détail ;</li>
            <li>le tableau donne tous les semestres : chaque valeur sur le fond des notes, l'écart au semestre précédent (▲ ▼) et la promotion
                (moyenne ± écart-type) ; au survol, l'écart à la promotion en nombre d'écarts-types. Un clic sur un semestre l'affiche dans
                l'étoile. Suivent les heures d'absence, les ABI et les décisions de jury ;</li>
            <li><b>Par matière</b> : une étoile par semestre, une branche par matière notée — sa note face à la moyenne de la promotion
                ± un écart-type dans cette matière (une ABI compte 0). Le cadre du semestre choisi est marqué.</li>
        </ul>
        <p>Les notes ne sont pas datées : l'évolution se lit d'un semestre à l'autre. La moyenne de la promotion écarte ceux qui ont abandonné.</p>
        <h3>Journal de suivi</h3>
        <p>Dans ${_aUi('Suivi')}, du plus récent au plus ancien, avec en tête le compte des commentaires, des signalements (et de ceux non traités)${
            _aSi('etu:convoquer', ' et des entretiens')}. Commentaires et signalements y sont en <b>lecture seule</b>.</p>
        ${_aSiModif('etu:suivi', `<h3>Écrire : le sous-onglet « Signalement »</h3>
        <ul>
            <li>en tête, choisir ${_aUi('Ajouter un commentaire')} — une observation, rattachée si besoin à une matière — ou
                ${_aUi('Signaler un problème')} — la date des faits, un motif (absences, retards, travail non rendu, comportement, fraude,
                difficultés…), la description. Passer de l'un à l'autre garde ce qui est déjà tapé, comme changer de sous-onglet ;</li>
            <li>chaque enregistrement prévient par une ${_aLien('notifications', 'notification')} : un commentaire, l'administrateur et le
                responsable FTP ou de l'alternance selon la sous-cohorte actuelle de l'étudiant ; un signalement, la direction ;</li>
            <li>un signalement reste <b>non traité</b> tant que son auteur ou la direction ne l'a pas marqué traité ; un signalement de
                <b>comportement</b> ou de <b>fraude</b> non traité met l'étudiant dans la liste à convoquer ;</li>
            <li>dessous, la liste de ce que vous pouvez reprendre${_aSi('etu:convoquer', ' (les vôtres ; tous pour la direction)')} :
                ${_aUi('✎')} le recharge dans le formulaire, ${_aUi('Marquer traité')} / ${_aUi('Rouvrir')} pour un signalement, ${_aUi('🗑')} le supprime.</li>
        </ul>`)}
        ${_aSi('etu:convoquer', `<p>${_aSiModif('etu:convoquer', `${_aUi('+ Entretien')}, dans le cadre des motifs de convocation de ${_aUi('Suivi')} :
            date, participants, compte rendu, décisions, prochain point ; l'étudiant passe alors <b>reçu</b>. `)}Les entretiens ne sont lus
            que par qui voit la liste ${_aLien('etu-convoquer', 'À convoquer')}.</p>`)}
        <p>Commentaires et signalements sont lus par toute l'équipe ; chacun modifie ou supprime les siens${_aSi('etu:convoquer', ', la direction tous')}.
        Tous les signalements se retrouvent dans ${_aLien('etu-signalements', 'la liste des signalements')}.</p>
        ${_aTip("l'étudiant peut demander à lire ce journal : écrivez des faits observables, sans jugement sur la personne, et rien sur sa santé ou sa vie privée.")}` },

    { id: 'etu-signalements', rub: R, titre: 'La liste des signalements', chemin: 'Étudiants › Liste et fiches › Signalements',
      onglet: 'etu:suivi', cible: 'etudiants/signalements',
      mots: 'signalement signalements liste traité non traité clore rouvrir absences retards comportement fraude auteur export',
      html: () => `
        <p>La vue ${_aUi('Signalements')} de l'onglet Étudiants réunit les signalements de toute l'équipe, du plus récent au plus ancien, sans
        passer par chaque fiche. Le bouton affiche le nombre de signalements <b>non traités</b>, et la vue s'ouvre sur eux.</p>
        <ul>
            <li>Filtres : recherche (nom, n° Apogée, matière, texte), état, motif, dernière cohorte, FTP/ALT, auteur.</li>
            <li>Un clic sur un nom ouvre son ${_aLien('etu-suivi', 'suivi')} ; ${_aUi('← Signalements')} y ramène.</li>
            <li>${_aUi('Exporter (CSV)')} télécharge ce qui est affiché.</li>
        </ul>
        <p>${_aUi('Marquer traité')} / ${_aUi('Rouvrir')}, ${_aUi('✎')} (reprendre dans la fiche) et ${_aUi('🗑')} sont proposés à son auteur${
            _aSi('etu:convoquer', ' et à la direction')}. Un signalement de <b>comportement</b> ou de <b>fraude</b> non traité met l'étudiant dans la liste à convoquer :
        le marquer traité retire ce motif.</p>
        <p>Les commentaires et les entretiens restent dans le journal de chaque fiche.</p>` },

    { id: 'etu-convoquer', rub: R, titre: 'Les étudiants à convoquer', chemin: 'Étudiants › Liste et fiches › À convoquer',
      onglet: 'etu:convoquer', cible: 'etudiants/convoquer',
      mots: 'convoquer convocation entretien alerte notes faibles ue moyenne matières chute baisse comportement fraude signalement critères seuils',
      html: () => `
        <p>La vue ${_aUi('À convoquer')} de l'onglet Étudiants liste les étudiants de l'<b>année active</b> que des critères désignent. Elle est
        recalculée à chaque affichage ; ${_aUi('Critères…')} montre les seuils${_aSiModif('etu:convoquer', ' et permet de les régler (case vide = critère désactivé)')}.</p>
        <h3>Les critères</h3>
        <p>Sur les <b>notes</b> seulement — celles de son dernier semestre noté : celui de l'année en cours, ou, tant que rien n'y est
        noté (la rentrée), le dernier de l'an dernier, marqué de son année (« S2 (25-26) ») —, et sur le comportement signalé :</p>
        <ul>
            <li><b>UE sous la moyenne</b> : une UE du semestre sous 10 ;</li>
            <li><b>Matières faibles</b> : au moins 2 matières sous 8 (une ABI compte 0, comme dans les moyennes) ;</li>
            <li><b>Chute</b> : sa moyenne des UE ou une UE baisse d'au moins 2 points depuis le semestre précédent, sur ses propres notes —
                dans l'année (S1 → S2) comme d'une année à l'autre (S2 → S3, S4 → S5) ;</li>
            <li><b>Comportement</b> ou <b>fraude</b> : un signalement de ce motif non traité. Les autres signalements (absences, retards,
                travail non rendu…) restent au journal sans faire convoquer.</li>
        </ul>
        <p>Un <b>redoublant</b> n'est pas convoqué pour ses notes pendant l'année qu'il refait — celles de l'année ratée sont la raison
        même de son redoublement — ; seul un signalement de comportement ou de fraude le fait convoquer. L'assiduité, le parcours (AJAC)
        et la décision de jury ne font pas convoquer : ils restent lisibles dans la fiche.</p>
        ${_aSiModif('etu:convoquer', `<h3>Convoquer, recevoir, écarter</h3>
        <ul>
            <li>${_aUi('Convoquer')} note la convocation du jour : l'étudiant reste dans la liste jusqu'à son entretien ;</li>
            <li>${_aUi('Entretien…')} ouvre son suivi sur un compte rendu ; enregistré, il le note <b>reçu</b> et l'étudiant sort de la liste ;</li>
            <li>${_aUi('Écarter')} : pas besoin de le recevoir pour ces motifs ; ${_aUi('↺ Effacer')} efface l'état.</li>
        </ul>`)}
        <p>Reçu ou écarté, un étudiant ne revient qu'avec un <b>nouveau motif</b>, signalé comme tel. ${_aUi('Afficher aussi les reçus et écartés')} les montre ;
        ${_aUi('Exporter (CSV)')} télécharge la liste affichée. La colonne Évolution trace sa moyenne des UE semestre après semestre, et en pointillé gris
        celle de sa promotion.</p>` },

    { id: 'etu-photos', rub: R, titre: 'Photos et trombinoscope', chemin: 'Étudiants › Liste et fiches › Trombinoscope',
      onglet: 'etu:liste', cible: 'etudiants/trombi',
      mots: 'photo trombinoscope trombi pdf grille télécharger imprimer portrait',
      html: () => `
        <h3>La vue Trombinoscope</h3>
        <p>Le bouton ${_aUi('Trombinoscope')} remplace la liste par une grille de photos, <b>avec les mêmes filtres</b>, par ordre alphabétique,
        en deux sections : <b>Temps plein</b> puis <b>Alternance</b>. Sans photo, la vignette porte les initiales ; un statut autre que « Actif »
        (Abandon…) est signalé. Un clic sur une photo ouvre la fiche. La vue choisie est gardée d'une visite à l'autre.</p>
        <h3>Télécharger un trombinoscope (PDF)</h3>
        <ul>
            <li>Depuis la vue Trombinoscope : ${_aUi('Télécharger le trombi (PDF)')} met en page <b>ce qui est affiché</b>, filtres compris.</li>
            ${_aSi('promo:effectif', `<li>Depuis ${_aOng('Promotions › Effectifs')} : ${_aUi('⤓ Trombi (PDF)')} donne le trombinoscope de l'année affichée — les étudiants qui la suivent,
                <b>sans les césures ni les abandons</b>, temps plein puis alternance.</li>`)}
        </ul>
        <p>Le PDF est en A4 paysage, 18 photos par page : titre (« BUT 1 Génie Industriel et Maintenance — Temps plein »), promotion, année universitaire et
        effectif, puis nom, prénom et n° Apogée sous chaque photo.</p>
        ${_aEx('le trombi des BUT1 FTP', `${_aOng('Étudiants')} → ${_aUi('Trombinoscope')} → filtres <b>26-29</b>, <b>Année 1</b>, <b>FTP</b>, statut <b>Actif</b>
            → ${_aUi('Télécharger le trombi (PDF)')} : le fichier <code>Trombi_26-29_BUT1_FTP.pdf</code> est prêt à imprimer.`)}
        ${_aSiModif('etu:liste',`<h3>La photo d'une fiche</h3>
        <p>Sur la fiche : ${_aUi('Ajouter')} ou ${_aUi('Changer')} (n'importe quelle image — elle est convertie en JPEG et réduite automatiquement), ${_aUi('✕')} pour la retirer.</p>`)}` },

    { id: 'etu-trombi-import', rub: R, titre: 'Importer un trombinoscope (photos)', chemin: 'Étudiants › Liste et fiches › Importer un trombi (PDF)',
      onglet: 'etu:liste', pour: 'modifier', cible: 'etudiants/liste',
      mots: 'importer trombi pdf photos scolarité rapprochement apogée nom approché inversé',
      html: `
        <p>Les trombinoscopes PDF de la scolarité (une photo, le nom, le prénom et le n° Apogée de chaque étudiant) donnent d'un coup une photo à chaque fiche.</p>
        ${_aSteps([
            `${_aUi('Importer un trombi (PDF)')}, en haut de la liste des étudiants.`,
            `Choisissez un ou plusieurs PDF (les six trombis de l'année en une fois, par exemple), puis ${_aUi('Analyser')}.`,
            `Vérifiez : chaque photo est proposée pour une fiche, reconnue par son <b>n° Apogée</b>, sinon par le <b>nom</b> (y compris nom et prénom inversés, ou un nom
             approché : faute de frappe, nom composé abrégé). Les cas douteux sont en tête, sur fond jaune ; une liste permet de corriger, une case d'écarter une photo.`,
            `${_aUi('Associer N photos')} : les photos sont enregistrées (une photo déjà présente est remplacée).`])}
        <ul>
            <li>Une fiche ne reçoit qu'une photo : la proposer pour une deuxième vignette est refusé.</li>
            <li>La case <b>Compléter le n° Apogée</b> (cochée par défaut) reporte le numéro lu sur le PDF dans les fiches qui n'en ont pas — un numéro déjà saisi n'est jamais remplacé.</li>
            <li>Le titre des pages (« BUT 2 … - ALT ») sert à chercher d'abord parmi les étudiants de cette année et de cette sous-cohorte.</li>
        </ul>
        ${_aEx('les cas à vérifier', `« MARTINES Paul » sur le PDF, « MARTINEZ Paul » sur la fiche : <b>nom approché</b>. « JEAN PIERRE Durand » sur le PDF,
            « DURAND Jean Pierre » sur la fiche : <b>nom inversé</b>. La proposition est juste dans les deux cas : on laisse cochée.`)}` },
    ];
}

function _aideSuivi() {
    const R = 'suivi';
    return [
    { id: 'suivi-fiches', rub: R, titre: 'Fiches de suivi (tuteurs)', chemin: 'Étudiants › Stages / Alternance › Tuteurs',
      onglet: ['nav:stages', 'nav:alternance'], cible: ['stages/fiches', 'alternance/fiches'],
      mots: 'stage stagiaire alternance alternant tuteur universitaire tuteur entreprise entreprise mission sujet fiche suivi ville département fiche de poste offre descriptif',
      html: `
        <p>Deux onglets jumeaux, pour une ${_aUi('Année universitaire')} :</p>
        <ul>
            <li>${_aOng('Stages')} : les <b>stagiaires FTP de 2<sup>e</sup> et 3<sup>e</sup> année</b> ;</li>
            <li>${_aOng('Alternance')} : les <b>alternants des trois années</b>.</li>
        </ul>
        <p>Les étudiants sont listés par cohorte. Chaque fiche dit l'entreprise (ville, département), le tuteur entreprise, la mission
        (sujet du stage, ou poste et missions de l'alternant) et le <b>tuteur universitaire</b>.</p>
        <h3>Remplir une fiche</h3>
        <p>Un clic sur un étudiant ouvre sa fiche :</p>
        <ul>
            <li><b>Contrat</b> (alternance seulement) : contrat d'apprentissage ou de professionnalisation, coché sur le PV de visite ;
                tant qu'il n'est pas choisi, l'alternant est signalé <b>contrat à renseigner</b> ;</li>
            <li><b>Entreprise / organisme</b> : la liste propose les entreprises déjà connues (toutes années) — en choisir une reprend son lieu et son adresse ;</li>
            <li><b>Adresse</b> (n°, rue, code postal), reprise sur le PV de visite de l'alternance ;</li>
            <li><b>Ville</b>, <b>Département</b> (numéro « 83 » ou nom « Var ») ;</li>
            <li><b>Tuteur entreprise</b> (Prénom Nom), sa <b>fonction</b>, son <b>e-mail</b> et son <b>téléphone</b> — un tuteur déjà connu dans cette entreprise reprend ses coordonnées ;</li>
            <li><b>Mission</b> ;</li>
            <li><b>Fiche de poste</b> (stages seulement) : le descriptif du poste proposé au stagiaire (offre de l'entreprise…), en PDF, Word, Excel
                ou OpenDocument, 15 Mo au plus. Elle se dépose, se remplace ou se retire aussitôt, sans passer par ${_aUi('Enregistrer')} ;</li>
            <li><b>Tuteur universitaire</b> : un enseignant de l'année affichée (les vacataires sont signalés « (vac.) »).</li>
        </ul>
        <p>Pour un <b>alternant</b>, la fiche saisie une année reste valable les années suivantes tant qu'elle n'est pas remplacée (« fiche reprise de
        2025-2026 ») ; pour un <b>stagiaire</b>, elle ne vaut que pour l'année du stage.</p>
        <h3>Filtres</h3>
        <p>La recherche (étudiant, entreprise, tuteur), ${_aUi('À compléter seulement')} (fiches sans entreprise, sans tuteur entreprise ou sans tuteur
        universitaire) et ${_aUi('Mes suivis')} (les étudiants dont vous êtes le tuteur universitaire). En tête, un résumé : nombre d'étudiants, combien ont une
        entreprise, combien sont encore sans tuteur universitaire.</p>
        <h3>Qui fait quoi</h3>
        <ul>
            <li>L'administration et le <b>responsable</b> du domaine (stages pour les stagiaires FTP, ALT pour les alternants) remplissent toutes les fiches et
                <b>attribuent les tuteurs universitaires</b>. La <b>fiche de poste</b> d'un stagiaire est déposée par l'administration et le responsable des stages ;
                elle est téléchargeable par tous ceux qui voient l'onglet ${_aOng('Stages')} (lien ${_aUi('📎 Fiche de poste')} sous le sujet du stage).</li>
            <li>Un enseignant connecté avec son mot de passe consulte toutes les fiches et complète celles des étudiants <b>qu'il suit</b>.</li>
        </ul>
        ${_aTip(`un stagiaire en mobilité internationale au semestre du stage n'a pas de stage à suivre : il est simplement signalé sous sa cohorte.`)}` },

    { id: 'suivi-stats', rub: R, titre: 'Statistiques des stages et de l\'alternance', chemin: 'Étudiants › Stages / Alternance › Statistiques',
      onglet: ['nav:stages', 'nav:alternance'], cible: ['stages/stats', 'alternance/stats'],
      mots: 'statistiques entreprises tuteurs départements couverture suivis par enseignant',
      html: `
        <p>Le sous-onglet ${_aUi('Statistiques')} résume l'année affichée :</p>
        <ul>
            <li>la <b>couverture</b> des fiches : combien ont une entreprise, un tuteur entreprise, un tuteur universitaire (et combien restent sans) ;</li>
            <li>les <b>suivis par enseignant</b> : le nombre d'étudiants de chaque tuteur universitaire ;</li>
            <li>les <b>lieux par département</b> ;</li>
            <li>les <b>entreprises</b> et leurs tuteurs, pour l'année ou toutes années confondues.</li>
        </ul>` },
    { id: 'alt-documents', rub: R, titre: 'Documents de l\'alternance', chemin: 'Étudiants › Alternance › Documents',
      onglet: 'nav:alternance', cible: 'alternance/documents',
      mots: 'documents livret alternance feuille de visite fiche navette évaluation saé modèle télécharger déposer remplacer émargement emargement feuille d\'appel présence apprentis',
      html: `
        <p>Le sous-onglet ${_aUi('Documents')} réunit ce qu'il faut pour suivre un alternant :</p>
        <ul>
            <li>le <b>livret d'alternance</b> de chaque promotion présente l'année affichée ;</li>
            <li>la <b>feuille d'émargement</b> de chaque promotion (Word), faite au moment du téléchargement avec les apprentis
                de l'année affichée : un apprenti ajouté à l'effectif, parti ou en césure y est pris en compte sans rien déposer.
                Si les apprentis se partagent entre plusieurs groupes de TP, une colonne donne le groupe de chacun
                (celui du semestre en cours) ;</li>
            <li>les modèles communs : <b>feuille de visite</b>, <b>fiche navette</b> et <b>fiche d'évaluation SAÉ</b>.</li>
        </ul>
        <p>Les <b>enseignants titulaires</b> connectés avec leur mot de passe les téléchargent ; les vacataires ne voient pas ce sous-onglet.</p>
        <p>Le <b>responsable de l'alternance</b> et l'<b>administrateur</b> les déposent, les remplacent et les suppriment
            (PDF, Word, Excel ou OpenDocument, 15 Mo au plus). Un nouveau dépôt remplace le fichier précédent, qui n'est pas conservé.</p>` },

    { id: 'alt-visites', rub: R, titre: 'Visites en entreprise', chemin: 'Étudiants › Alternance › Visites',
      onglet: 'nav:alternance', cible: 'alternance/visites',
      mots: "visites visite entreprise pv procès-verbal proces verbal feuille de visite prérempli prerempli tuteur universitaire semestre date limite échéance",
      html: `
        <p>Chaque alternant reçoit <b>deux visites par an</b> de son tuteur universitaire, <b>une par semestre</b> de son année, avant la date limite
        du semestre. Le sous-onglet ${_aUi('Visites')} donne ces dates et le <b>procès-verbal de visite prérempli</b> de chaque alternant.
        Le PV rempli et signé se dépose sur le <b>site dédié de l'université</b>, pas ici.</p>
        <h3>Les dates limites</h3>
        <p>Une pour les <b>semestres impairs</b> (S1, S3, S5) et une pour les <b>semestres pairs</b> (S2, S4, S6), avec le nombre de jours restants.
        Le <b>responsable de l'alternance</b> et l'<b>administrateur</b> les fixent pour l'année (${_aUi('Enregistrer les dates')}) ; elles sont
        distinctes de celles des fiches d'évaluation.</p>
        <h3>Le PV de visite prérempli</h3>
        <p>${_aUi('⤓ PV (PDF)')} et ${_aUi('⤓ Excel')} téléchargent le PV, rempli d'après la fiche de l'alternant (sous-onglet Tuteurs) : année
        universitaire, formation et année d'étude, parcours, tuteur universitaire, site de formation (Campus de la Garde, coché), nom et prénom
        de l'alternant, son contrat (case cochée d'après la fiche), entreprise et son adresse, nom et prénom du tuteur entreprise.
        Ce qui est prérempli est écrit en bleu. Le PDF s'imprime
        tel quel ; l'Excel (la trame d'origine) se complète aussi à l'ordinateur.</p>
        <p>L'<b>adresse</b> n'est écrite que si la fiche en a une (n°, rue, code postal) : la ville seule ne suffit pas, la ligne reste alors vide
        et l'alternant est signalé <b>adresse à renseigner</b> ; de même, sans contrat choisi, aucune case n'est cochée (<b>contrat à renseigner</b>).
        Restent à écrire le compte rendu, la date et les signatures.</p>
        <p>Le tuteur universitaire voit ses alternants ; l'administrateur et les responsables de l'alternance et FTP les voient tous
        (recherche, ${_aUi('Mes alternants')}).</p>` },

    { id: 'alt-depots', rub: R, titre: "Évaluation entreprise : dépôt des fiches", chemin: 'Étudiants › Alternance › Évaluation entreprise',
      onglet: 'nav:alternance', cible: 'alternance/depots',
      mots: "évaluation entreprise dépôts depots fiche d'évaluation evaluation tuteur universitaire semestre date limite échéance retard manquantes récapitulatif",
      html: `
        <p>Le sous-onglet ${_aUi('Évaluation entreprise')} recueille la <b>fiche d'évaluation de chaque alternant, pour chaque semestre</b> de son année
        (S1 et S2 en 1<sup>re</sup> année, S3 et S4, S5 et S6), pour l'année universitaire affichée.</p>
        <h3>La date limite</h3>
        <p>Rappelée en tête, une pour les <b>semestres impairs</b> (S1, S3, S5) et une pour les <b>semestres pairs</b> (S2, S4, S6), avec le nombre
        de jours restants. Le <b>responsable de l'alternance</b> et l'<b>administrateur</b> la fixent pour l'année (${_aUi('Enregistrer les dates')}).
        Un dépôt après la date reste possible ; il est marqué <b>en retard</b>.</p>
        <h3>Déposer (tuteur universitaire)</h3>
        <p>${_aUi('Mes alternants')} liste les alternants dont vous êtes le tuteur universitaire (fiche de suivi de l'année, sous-onglet Tuteurs).
        Pour chaque semestre : ${_aUi('Déposer')}, puis ${_aUi('Télécharger')}, ${_aUi('Remplacer')} ou ${_aUi('🗑')}
        (PDF, Word, Excel ou OpenDocument, 15 Mo au plus). Le modèle de fiche est dans ${_aOng('Alternance › Documents')}.
        L'administrateur et le responsable de l'alternance peuvent aussi déposer pour un alternant.</p>
        <h3>Récapitulatif</h3>
        <p>Pour l'administrateur, le responsable de l'alternance et le responsable FTP : par semestre, les fiches déposées, celles qui manquent
        et celles en retard ; les fiches manquantes <b>par tuteur</b> (et les alternants sans tuteur universitaire) ; puis tous les alternants,
        filtrables (${_aUi('Manquantes seulement')}, semestre, recherche), avec le téléchargement de chaque fiche.</p>
        <p>${_aUi('Télécharger les fiches déposées')} : une archive ZIP de <b>toutes</b> les fiches de l'année (rangées par promotion puis par
        alternant) ou d'<b>une promotion</b> ; ${_aUi('⤓ ses fiches')}, sous le nom d'un alternant, donne les siennes. Le semestre choisi dans le
        filtre s'applique (les deux, impair ou pair).</p>
        <p>Chaque dépôt prévient l'administrateur, le responsable de l'alternance et le responsable FTP dans l'onglet ${_aOng('🔔 Notifications')}.
        ${_aUi('🔔 Rappeler les tuteurs…')} (administrateur, responsable de l'alternance) envoie à chaque tuteur dont des fiches manquent une
        notification avec la date limite et ses alternants concernés.</p>` },
    ];
}

function _aideProgramme() {
    const R = 'programme';
    return [
    { id: 'prog-vue', rub: R, titre: 'Le programme national', chemin: 'Programme', onglet: 'nav:programme',
      mots: 'programme national pn maquette compétences ue coefficients ressources saé référentiel',
      html: () => `
        <p>Un <b>programme</b> décrit la maquette du BUT : pour chaque semestre, ses <b>matières</b> (ressources et SAÉ), les <b>compétences</b>
        (UE) dans lesquelles elles comptent, leurs <b>coefficients</b> et leurs <b>volumes horaires</b>. Il est réutilisable : plusieurs promotions
        peuvent suivre le même (ex. PN_2026).</p>
        <ul>
            <li>La liste ${_aUi('Programme')} choisit le programme affiché ; les boutons ${_aUi('Année 1')} ${_aUi('Année 2')} ${_aUi('Année 3')} montrent les semestres
                correspondants (S1 + S2, S3 + S4, S5 + S6), côte à côte.</li>
            ${_aSiModif(['prog:coeff', 'prog:matieres'], `<li>${_aUi('💾 Enregistrer')} enregistre les grilles Coefficients et Matières ; quitter avec des modifications en attente le demande.</li>`)}
            <li>Ce sont les coefficients du programme d'une promotion qui font les moyennes de ses bulletins et de son jury${_aSiModif('promo:effectif',
                ` ; elle y est rattachée dans ${_aOng('Promotions › Effectifs')} (liste ${_aUi('Programme')})`)}.</li>
        </ul>
        ${_aSiModif('prog:coeff', _aWarn(`modifier les coefficients d'un programme change aussitôt les moyennes de <b>toutes</b> les promotions qui le suivent.${
            _aSi('prog:actions', ` Pour une nouvelle maquette, ${_aUi('Dupliquer')} le programme (sous-onglet Actions) et rattacher la nouvelle promotion à la copie.`)}`))}` },

    { id: 'prog-coeff', rub: R, titre: 'Coefficients', chemin: 'Programme › Coefficients',
      onglet: 'prog:coeff', cible: 'programme/coeff',
      mots: 'coefficients ue compétence poids matière bonus pénalité aide à la réussite ordre',
      html: () => `
        <p>Pour chaque semestre, un tableau : les matières en lignes, les <b>compétences (UE)</b> en colonnes, et dans chaque case le
        <b>coefficient</b> de la matière dans l'UE. Une même matière compte souvent dans plusieurs UE, avec des poids différents : c'est le modèle du BUT.</p>
        <ul>
            <li>Les types de matière se distinguent par leur couleur : SAÉ, ressource, portfolio, stage… Les matières <b>sans coefficient</b> (bonus, pénalité,
                aide à la réussite) sont calculées à part et grisées.</li>
            ${_aSiModif('prog:coeff', `<li>${_aUi('▲')} ${_aUi('▼')} changent l'ordre d'affichage, ${_aUi('🗑')} supprime une matière du semestre.</li>`)}
        </ul>
        ${_aEx('la moyenne d\'une UE (coefficients fictifs)', `Une UE où comptent une SAÉ (coefficient 30) et deux ressources (12 et 8). Un étudiant
            qui a 14, 10 et 9 : (30 × 14 + 12 × 10 + 8 × 9) / 50 = <b>12,24</b>. Les pénalités et bonus s'appliquent ensuite
            (${_aLien('promo-bulletins', 'Bulletins')}).`)}` },

    { id: 'prog-matieres', rub: R, titre: 'Matières et volumes', chemin: 'Programme › Matières',
      onglet: 'prog:matieres', cible: 'programme/matieres',
      mots: 'matière code apogée libellé court type volumes cm td tp pt heures hetd total semestre préconisation nationale référentiel préco coût prévisionnel mutualisé groupes budget',
      html: () => `
        <p>La définition de chaque matière du programme : <b>type</b>, <b>code</b> (R1.01, SAE1.02…), <b>libellé court</b> et <b>libellé</b>, <b>code Apogée</b>
        (sert aux imports de notes), et ses <b>volumes</b> : CM, TD et TP pour une ressource ; TD, TP et PT (projet tutoré) pour une SAÉ.
        Les colonnes Total h et HETD totalisent chaque matière et chaque semestre.</p>
        <p>Les colonnes <b>Préco CM/TD</b> et <b>Préco TP</b> rappellent la <b>préconisation nationale</b> du référentiel : heures de CM et TD,
        heures de TP. Elles se lisent seulement ; l'info-bulle d'une cellule donne le volume national total, TP compris. Les SAÉ n'en ont pas toujours.</p>
        <p>La partie <b>Alternants (ALT)</b> du tableau est leur maquette : CM, TD, TP et PT de chaque matière. Une case vide reprend
        l'heure de la formation initiale (affichée en gris) ; on ne saisit donc que ce qui change. ${_aUi('Fait')} décoché retire une SAÉ ou une PAÉ
        que les alternants ne réalisent pas. En bas de chaque semestre, la <b>diminution des alternants</b> (leurs heures face à celles de la
        formation initiale, avec le chiffre hors projet tutoré) ; le bilan de chaque année et celui des 3 années, sous les tableaux, donnent aussi
        le volume qui ferait −20 %.</p>
        <p>Au-dessus de chaque semestre, le <b>coût prévisionnel</b>. Cochez ${_aUi('Mutualisé FTP + ALT')} si les deux publics suivent les cours
        ensemble : un CM et les <b>groupes de la promotion</b> (TD, TP, PT), sur la plus grande des deux maquettes. Sinon, indiquez les
        <b>groupes FTP</b> et les <b>groupes ALT</b> : chaque formation compte avec ses propres heures et son CM. Le coût, en HETD, multiplie les
        heures par les groupes ; il est donné par formation (FTP, ALT, ou commun si mutualisé) et au total, pour chaque semestre, chaque année et
        les 3 années (même celles que le filtre masque). C'est une estimation propre au programme, enregistrée avec lui : elle ne lit ni ne
        modifie les groupes définis dans Promotions.</p>
        ${_aEx('un coût prévisionnel (chiffres fictifs)', `Des ressources avec 100 h de CM, 150 h de TD et 120 h de TP, et une SAÉ de 30 h de PT, avec les
            coefficients HETD par défaut (CM 1,5 ; TD 1 ; TP 2/3 ; PT 1). Mutualisé, avec 2 groupes de TD, 4 de TP et 4 de PT :
            100 × 1,5 + 150 × 2 + 120 × 4 × 2/3 + 30 × 4 = <b>890 HETD</b> (commun). Non mutualisé, avec ces groupes pour les FTP (890 HETD) et,
            pour les alternants, une maquette à 80 h de CM, 120 h de TD et 96 h de TP, sans la SAÉ, en 1 groupe de TD et 2 de TP :
            80 × 1,5 + 120 × 1 + 96 × 2 × 2/3 = 368 HETD — soit FTP 890 · ALT 368 · total <b>1 258 HETD</b>, et des alternants à −26 %
            (296 h au lieu de 400 h).`)}
        <p>La colonne <b>Domaine</b> (grand domaine d'ingénierie) classe les <b>ressources</b> pour
        ${_aLien('stats-categories', 'Statistiques › Domaines')} et pour l'évolution du suivi d'un étudiant ; elle ne change aucune moyenne.
        ${_aSiModif('prog:matieres', `La liste des domaines, commune à tous les programmes, se modifie avec ${_aUi('Gérer les domaines…')} : renommer un domaine le renomme dans toutes les matières.`)}</p>
        <p>Ces volumes sont ceux du <b>programme</b>${_aSi('svc:matieres', ` : ils servent de référence (colonne PN) dans ${_aLien('matieres', 'Service › Matières')}, où l'on répartit
        les heures réellement données entre FTP, ALT et sous-matières`)}.</p>
        ${_aSi('prog:actions', _aTip(`une nouvelle matière se crée depuis le sous-onglet ${_aUi('Actions')} (${_aUi('+ Créer matière')}) ; elle apparaît ensuite ici et dans les Coefficients.`))}` },

    { id: 'prog-contenu', rub: R, titre: 'Contenu des matières', chemin: 'Programme › Contenu',
      onglet: 'prog:contenu', cible: 'programme/contenu',
      mots: 'contenu description matière programme national pn pdf mes matières enseignant',
      html: `
        <p>Le contenu pédagogique de chaque matière de l'année active, semestre par semestre.</p>
        <ul>
            <li>${_aUi('Consultation')} : pour chaque sous-matière, la description écrite par ses enseignants et, à côté, le contenu du <b>programme national</b> (PN), commun à la matière.</li>
            <li>${_aUi('Mes matières')} : les matières où vous intervenez, pour écrire ou mettre à jour leur description (bouton ${_aUi('Enregistrer')} par matière).
                L'administration y renseigne aussi le contenu PN (${_aUi('Enregistrer le PN')}), appliqué à toutes les sous-matières de la matière.</li>
            <li>${_aUi('📄 Télécharger le PDF du PN')}, quand le document est disponible sur le serveur.</li>
        </ul>` },

    { id: 'prog-actions', rub: R, titre: 'Gérer les programmes', chemin: 'Programme › Actions',
      onglet: 'prog:actions', cible: 'programme/actions',
      mots: 'nouveau programme renommer dupliquer supprimer créer matière réinitialiser exporter importer json transfert',
      html: `
        <p>Les actions s'appliquent au programme choisi dans la barre du haut :</p>
        <ul>
            <li>${_aUi('+ Nouveau programme')}, ${_aUi('Renommer')}, ${_aUi('Dupliquer')} ; ${_aUi('🗑 Supprimer')} est réservé au superadmin ;</li>
            <li>${_aUi('+ Créer matière')} : semestre, type (SAÉ, ressource, pénalité, bonus), code, libellés, volumes et code Apogée — pensez à ${_aUi('Enregistrer')} ensuite ;</li>
            <li>${_aUi('↺ Réinitialiser (fichier d\'origine)')} : revient au programme tel qu'il a été chargé au départ ;</li>
            <li>${_aUi('⤓ Exporter (JSON)')} / ${_aUi('⤒ Importer')} : transférer les programmes d'une installation à l'autre (du poste local au serveur, par exemple).</li>
        </ul>` },
    ];
}

function _aideStats() {
    const R = 'stats';
    const sec = (cle, titre, mots, html) => ({ id: 'stats-' + cle, rub: R, titre, chemin: 'Statistiques › ' + titre,
                                               onglet: 'st:' + cle, cible: 'statistiques/' + cle, mots, html });
    return [
    sec('apercu', "Vue d'ensemble", 'tableau de bord indicateurs chiffres clés',
        `<p>Le tableau de bord du département, calculé sur les promotions, l'année active et les années archivées :</p>
        <ul>
            <li>les <b>chiffres clés</b> : étudiants, moyenne générale, notes saisies, enseignants, heures de maquette, matières, années gérées, âge moyen à l'entrée, boursiers ;</li>
            <li>la <b>répartition des étudiants</b> (par promotion, par sous-cohorte) ;</li>
            <li>les <b>résultats</b> : répartition des notes de matières, décisions de jury de l'année ;</li>
            <li>la <b>charge d'enseignement</b> : heures par type et par semaine.</li>
        </ul>
        <p>Tout est <b>agrégé</b> : aucun étudiant n'est nommé. ${_aUi('↻ Actualiser')} recalcule après des modifications ; les graphiques se lisent au survol.</p>`),
    sec('etudiants', 'Étudiants', 'profil effectifs femmes âge origine boursiers entrants complétude des fiches',
        `<ul>
            <li><b>Effectifs</b> par promotion et par sous-cohorte, part de femmes par promotion ;</li>
            <li><b>Profil d'entrée</b> : recrutement, série de bac, années depuis le bac, études antérieures ;</li>
            <li><b>Âge, origine et situation des entrants</b> : âge à l'entrée, départements et communes de résidence, bourse et échelons, sportifs et artistes —
                chaque personne comptée une fois, dans la cohorte qui l'a recrutée ;</li>
            <li>ce que le <b>dossier de candidature</b> annonce de la réussite (mention au bac, maths de terminale, avis du chef d'établissement…) ;</li>
            <li>les <b>échecs de 1<sup>re</sup> année</b>, toutes cohortes ;</li>
            <li>la <b>complétude des fiches</b> : quels champs restent à renseigner.</li>
        </ul>`),
    sec('recrutement', 'Recrutement', 'parcoursup classement note rang spécialités série profil réussite corrélation',
        `<p>Le dossier ParcourSup, et ce qu'il annonce des résultats en BUT :</p>
        <ul>
            <li><b>Niveau du recrutement</b> : note ParcourSup moyenne et rang médian, par promotion et sous-cohorte ;</li>
            <li><b>Profil des candidats recrutés</b> : série de bac, combinaisons de spécialités, spécialité abandonnée, scolarité, profil à la candidature ;</li>
            <li><b>Recrutement × réussite</b> : moyenne de BUT et UE validées par tranche de classement, par note ParcourSup, par spécialités…</li>
        </ul>
        ${_aTip(`le croisement demande des étudiants qui aient à la fois un classement importé et des notes de BUT : quand il est vide, l'écran dit pourquoi
            (promotion pas encore notée, classement pas importé). Une corrélation faible est un résultat en soi.`)}`),
    sec('parcours', 'Parcours & jury', 'parcours jury validation ue redoublements sorties transferts devenir mobilité tuteurs entreprises',
        `<ul>
            <li><b>Jury</b> : taux de validation des UE (ADM, ADMJ ou compensée), moyennes annuelles et de semestre par compétence ;</li>
            <li><b>Cohortes</b> : redoublements traités, sorties de formation, transferts de cohorte, et où partent ceux qui quittent la formation (onglet ${_aLien('promo-devenir', 'Devenir')}) ;</li>
            <li><b>Mouvements et encadrement</b> : mobilité internationale, tuteurs universitaires, entreprises d'accueil.</li>
        </ul>`),
    sec('resultats', 'Résultats', 'notes distribution moyennes quartiles matières sous la moyenne comparaisons série recrutement',
        `<ul>
            <li><b>Distribution</b> des notes de matières et des moyennes générales, avec médiane et quartiles ;</li>
            <li><b>Matières</b> : moyennes les plus hautes et les plus basses, part sous la moyenne ;</li>
            <li><b>Comparaisons</b> par semestre, par promotion, par sous-cohorte ;</li>
            <li><b>Croisements profil × résultats</b> : par série de bac, par voie de recrutement.</li>
        </ul>`),
    sec('categories', 'Domaines', 'domaine mécanique électronique maintenance mécatronique ingénierie ressources classement compétences',
        `<p>Les résultats des <b>ressources</b> regroupées selon leur <b>domaine d'ingénierie</b> (mécanique, électronique…), choisi dans
        Programme › Matières. Les SAÉ n'y entrent pas.</p>
        <ul>
            <li>La moyenne d'un étudiant dans un domaine pondère ses notes par le <b>poids</b> de chaque ressource (somme de ses coefficients dans les UE) ;
                un groupe est résumé par la moyenne de ses étudiants, affichée à partir de 5 étudiants ;</li>
            <li><b>Par domaine</b>, toutes années puis année par année ;</li>
            <li><b>Par promotion</b>, par sous-cohorte FTP / ALT, et selon le <b>profil d'entrée</b> (bac, sexe, recrutement, études antérieures) ;</li>
            <li><b>Réussite en 1re année</b> : les moyennes de 1re année selon l'issue (validée, AJAC, échec, abandon) ;</li>
            <li>la liste des ressources notées <b>sans domaine</b>, à classer.</li>
        </ul>
        ${_aEx('lire une case', `« Mécanique : 8,40 n=42 » sur la ligne Échec : les 42 étudiants en échec en 1re année y avaient en moyenne 8,40 dans les ressources de mécanique.`)}`),
    sec('enseignement', 'Enseignement', 'heures maquette enseignants hetd médiane charge par semaine corps statut sessions salles',
        `<ul>
            <li><b>Volume horaire</b> : heures de maquette par type et par semestre, charge par semaine, part mutualisée ;</li>
            <li><b>Enseignants</b> : effectif en service, HETD médiane, répartition par corps et par statut, distribution des services (moyenne, médiane, quartiles) ;</li>
            <li><b>Matières et sessions</b> par semestre, sessions par face et salles.</li>
        </ul>`),
    sec('annees', 'Années', 'comparaison années universitaires archivées évolution',
        `<p>La comparaison des années universitaires gérées par le site — enseignants, matières, sessions, heures de maquette — pour suivre leur évolution.
        Sans année archivée, l'écran le signale.</p>`),
    ];
}

function _aideSalons() {
    const R = 'salons';
    return [
    { id: 'salons-vue', rub: R, titre: 'Le calendrier des salons', chemin: 'Salons › Calendrier',
      onglet: 'nav:salons', cible: 'salons/calendrier',
      mots: 'salon salons étudiants forum lycée portes ouvertes jpo calendrier inscription inscrire désinscrire créneau matin après-midi journée titulaire stand date à préciser',
      html: () => `
        <p>L'onglet ${_aOng('Salons')} réunit les <b>salons étudiants</b>, les <b>forums</b> des lycées et les <b>portes ouvertes</b> d'une
        ${_aUi('Année universitaire')} — chaque année a les siens. Ils sont rangés par date, mois par mois ; ceux dont la date n'est pas encore
        connue viennent à la fin (« Date à préciser »), avec leur précision (« fin janvier »).</p>
        <p>Chaque ligne donne la date, les horaires et la durée (journée, matin ou après-midi), le <b>nom</b> du salon et son type, le <b>lieu</b>
        et les infos pratiques, les <b>enseignants</b> qui tiennent le stand, les <b>étudiants</b> présents et le <b>compte rendu</b>. Votre nom est
        surligné. Quand un nombre d'enseignants souhaités est fixé, une mention dit, créneau par créneau, s'il en manque (⚠) ou si le stand
        est complet (✓) ; une présence à la journée compte le matin et l'après-midi.</p>
        <h3>S'inscrire</h3>
        <p>Chaque <b>enseignant titulaire</b> s'inscrit lui-même${_aSiModif('nav:salons', ` : ${_aUi('M\'inscrire')} sur la ligne du salon, puis, pour
        un salon d'une journée, le créneau — ${_aUi('Journée')}, ${_aUi('Matin')} ou ${_aUi('Après-midi')}. Inscrit, le bouton ${_aUi('✓ Inscrit')}
        change le créneau ou vous désinscrit`)}. Plusieurs enseignants s'inscrivent sur un même salon. Les salons sont tenus par les
        <b>titulaires</b> seulement : un vacataire les consulte. Inscrit, on rédige le ${_aLien('salons-cr', 'compte rendu')} du salon.</p>
        <h3>Filtres</h3>
        <p>La recherche (salon, lieu, type, enseignant — sans tenir compte des accents), ${_aUi('À venir')} (masque les salons passés) et
        ${_aUi('Mes salons')} (ceux où vous êtes inscrit). En tête : le nombre de salons, ceux à venir et à dater, et les comptes rendus à rédiger.</p>
        ${_aEx('une ligne du calendrier', `« sam. 14 nov. — Salon des études supérieures (Salon) — ⚠ enseignants matin 2/2 · après-midi 1/2 » :
            le stand est tenu toute la journée, avec deux enseignants souhaités par créneau ; le matin est couvert, il en manque un l'après-midi.
            DUPONT, inscrit l'après-midi seulement, apparaît « DUPONT <i>après-midi</i> ».`)}
        ${_aTip(`l'année affichée se change dans la liste en haut de l'écran : on y prépare les salons de l'année suivante, ou on relit ceux d'une année passée.`)}` },

    { id: 'salons-gerer', rub: R, titre: 'Organiser les salons', chemin: 'Salons › + Ajouter un salon / Modifier',
      onglet: 'nav:salons', pour: 'gerer', cible: 'salons/calendrier',
      mots: 'ajouter salon modifier supprimer date lieu nom type durée horaires enseignants souhaités infos pratiques présents étudiants inscrire responsable vacataire',
      html: `
        <p>Le <b>responsable des salons</b> (responsabilité « Salons » de sa fiche enseignant) et l'administration tiennent le calendrier.</p>
        <h3>Ajouter un salon</h3>
        ${_aSteps([
            `${_aUi('+ Ajouter un salon')} : le <b>nom</b>, le <b>type</b> (salon, forum / lycée, portes ouvertes, autre) et le <b>lieu</b> ;`,
            `la <b>date</b> — ou, quand elle n'est pas encore connue, une <b>précision</b> (« fin janvier », « à confirmer ») : le salon se range alors en fin de calendrier ;`,
            `la <b>durée</b> (journée, matin ou après-midi), les <b>horaires</b>, le nombre d'<b>enseignants souhaités</b> par créneau, les <b>infos pratiques</b> (stand, contact de l'organisateur, matériel) ;`,
            `${_aUi('Enregistrer')} : la fiche reste ouverte pour inscrire les présents.`])}
        <h3>Les présents</h3>
        <ul>
            <li><b>Enseignants</b> : la liste ${_aUi('— ajouter un enseignant —')} propose les enseignants <b>titulaires</b> de l'année, avec leur créneau.</li>
            <li><b>Étudiants</b> : la recherche ne propose que les <b>inscrits de l'année</b> — l'effectif de l'année que suit chaque cohorte (BUT1, BUT2, BUT3), césures exclues.
                Tapez un nom, un prénom ou « BUT2 », puis cliquez sur l'étudiant ; la recherche reste en place pour en ajouter d'autres.</li>
            <li>Chaque ajout, retrait ou changement de créneau s'enregistre <b>aussitôt</b>.</li>
        </ul>
        ${_aWarn(`passer un salon d'une journée à une demi-journée donne ce créneau à tous ses présents. ${_aUi('Supprimer le salon')} efface aussi ses présents,
            son compte rendu et ses pièces jointes, sans retour.`)}
        ${_aTip(`une date hors de l'année universitaire affichée est signalée avant l'enregistrement : c'est souvent une faute de frappe (2026 au lieu de 2027).`)}` },

    { id: 'salons-cr', rub: R, titre: "Le compte rendu d'un salon", chemin: 'Salons › Compte rendu',
      onglet: 'nav:salons', cible: 'salons/calendrier',
      mots: 'compte rendu visiteurs public rencontré formation en cours collège lycée général technologique professionnel seconde première terminale études supérieures parents bilan pièce jointe fichier photo',
      html: `
        <p>Une fois le salon tenu, son compte rendu dit qui est venu. Il s'ouvre par la colonne ${_aUi('Compte rendu')} : ${_aUi('Rédiger')}, ou le nombre
        de visiteurs quand il existe (« 👥 45 visiteurs »).</p>
        <ul>
            <li><b>Nombre de visiteurs</b> : toutes les personnes venues au stand. Laissé vide, c'est la somme du public détaillé qui compte.</li>
            <li><b>Public rencontré</b> : une ligne par groupe de visiteurs — leur <b>formation en cours</b> (collège, lycée général et techno,
                lycée professionnel, études supérieures, autre public), leur <b>classe</b> (3e, 2nde, 1re techno, Tle pro, Bac+1, parent…),
                une <b>précision</b> libre (spécialité, filière, établissement) et leur <b>nombre</b>. L'écart avec le nombre de visiteurs est affiché.</li>
            <li><b>Bilan</b> : texte libre — fréquentation, questions posées, contacts, salon à refaire ou non l'an prochain.</li>
            <li><b>Pièces jointes</b> : compte rendu rédigé, photos, liste d'émargement… (5 Mo au plus par fichier, 10 par salon), enregistrées aussitôt.</li>
        </ul>
        <p>Le rédigent le responsable des salons, l'administration et <b>les enseignants inscrits au salon</b> ; les autres le lisent.</p>
        ${_aEx('un compte rendu (chiffres fictifs)', `45 visiteurs, dont : lycée général et techno, Tle techno, « STI2D » : 18 ;
            lycée professionnel, Tle pro, « bac pro MSPC » : 9 ; lycée général et techno, Tle générale : 8 ; autre public, parent / famille : 10.
            Le bilan compte alors 35 visiteurs en Terminale, toutes voies confondues.`)}` },

    { id: 'salons-bilan', rub: R, titre: 'Le bilan des salons', chemin: 'Salons › Bilan',
      onglet: 'nav:salons', cible: 'salons/bilan',
      mots: 'bilan statistiques visiteurs public demi-journées mobilisation enseignants étudiants comparaison années évolution rendement',
      html: () => `
        <p>Le sous-onglet ${_aUi('Bilan')} fait les comptes de l'année affichée :</p>
        <ul>
            <li>les <b>chiffres clés</b> : salons (tenus, à venir, à dater), visiteurs et visiteurs par salon, enseignants mobilisés et
                <b>demi-journées</b> de stand (une journée en compte deux), étudiants mobilisés, comptes rendus — et ceux qui restent à rédiger ;</li>
            <li>le <b>public rencontré</b> : par formation en cours, par année de formation (les terminales des trois voies ensemble), par spécialité, et le détail par classe ;</li>
            <li>les <b>salons un par un</b> : visiteurs, enseignants, demi-journées, étudiants, et les <b>visiteurs par demi-journée</b> d'enseignant, pour comparer ce que rapporte chaque salon ;</li>
            <li>la <b>mobilisation</b> : salons et demi-journées de chaque enseignant, étudiants par année, et les étudiants présents nommément ;</li>
            <li><b>d'une année sur l'autre</b>, dès deux années de salons : visiteurs, présents et public de chaque année, et les salons tenus plusieurs années (même nom).</li>
        </ul>
        ${_aTip(`les chiffres ne valent que ce que valent les comptes rendus : un salon tenu sans compte rendu compte dans les présents, pas dans les visiteurs.`)}` },
    ];
}

function _aideAdmin() {
    const R = 'admin';
    return [
    { id: 'enseignants', rub: R, titre: 'Les enseignants', chemin: 'Service › Enseignants', onglet: 'nav:enseignants', cible: 'enseignants',
      mots: 'enseignant liste ajouter modifier supprimer corps statut titulaire vacataire mcf prag prce plp service statutaire contact filtre filtrer rechercher sans e-mail',
      html: () => `
        <p>La liste des enseignants de l'<b>année active</b> : coordonnées, contact préféré (déclaré par chacun dans son onglet Mon Compte),
        structure, corps et statut.${_aSiModif('nav:enseignants', ` ${_aUi('+ Ajouter')}, ${_aUi('Éditer')} et ${_aUi('Supprimer')} sur chaque ligne.`)}</p>
        <ul>
            <li>Le <b>nom</b> sert d'identifiant de connexion : il doit être unique et correspondre au nom de famille de l'enseignant.</li>
            <li>Le <b>corps</b> fixe le service statutaire utilisé par le ${_aLien('bilan', 'Bilan Global')} : MCF 192 HETD, PRAG / PRCE / PLP 384 HETD.</li>
            <li>Le <b>statut</b> : titulaire ou vacataire (un vacataire voit moins d'informations dans la répartition, et n'a pas d'heures complémentaires calculées).</li>
        </ul>
        <p><b>Filtrer</b> : la recherche (nom, e-mail, téléphone, structure), les pastilles ${_aUi('Titulaires')} ${_aUi('Vacataires')}${
            _aSuper(` et ${_aUi('Accès ouvert')} ${_aUi('Mot de passe à créer')} ${_aUi('Sans accès')}`)}, puis les listes${_aSuper(' des droits,')} des corps et des
        coordonnées manquantes. Aucune pastille cochée : tous ; plusieurs d'un même groupe : l'une ou l'autre. Les nombres tiennent compte des autres filtres.</p>
        ${_aTip(`la liste est propre à chaque année universitaire : un enseignant arrivé en cours de route s'ajoute dans l'année concernée.`)}` },

    { id: 'enseignants-acces', rub: R, titre: "Donner un accès à un enseignant", chemin: 'Service › Enseignants › Éditer › Accès au site',
      onglet: 'nav:enseignants', pour: 'superadmin', cible: 'enseignants',
      mots: 'mot de passe autoriser réinitialiser révoquer droits d\'administration admin responsabilités resp ftp alt stages accès au site sans accès',
      html: `
        <p>Dans la fiche d'un enseignant (${_aUi('Éditer')}), le bloc <b>Accès au site</b> — réservé au superadmin :</p>
        <table><tbody>
            <tr><td>${_aUi('Autoriser la création du mot de passe')}</td><td>L'enseignant pourra créer son mot de passe sur l'écran de connexion (${_aLien('connexion', 'voir')}). État affiché : « autorisé, en attente de création ».</td></tr>
            <tr><td>${_aUi('Réinitialiser le mot de passe')}</td><td>Supprime le mot de passe actuel : le bouton « Initialiser mon mot de passe » réapparaît (mot de passe oublié).</td></tr>
            <tr><td>${_aUi('Révoquer l\'accès')}</td><td>Supprime le mot de passe et interdit d'en recréer un : l'enseignant ne peut plus se connecter (une session déjà ouverte le reste jusqu'à sa fin).</td></tr>
            <tr><td><b>Droits d'administration</b></td><td>Fait de l'enseignant un <b>admin</b> : tout le travail courant, sauf les droits réservés au superadmin (droits, mots de passe, restauration, journal, années, HETD, suppression de promotions et de programmes).</td></tr>
            <tr><td><b>Responsabilités</b></td><td><b>Formation FTP</b>, <b>Formation ALT</b>, <b>Stages</b>, <b>Salons</b> : ajoutent à sa session normale les droits de ces domaines (${_aLien('sessions', 'détail')}). Cumulables.</td></tr>
        </tbody></table>
        ${_aWarn(`droits d'administration et responsabilités ne s'appliquent qu'aux connexions faites <b>avec le mot de passe</b> que l'enseignant a lui-même défini :
            ils peuvent être accordés avant, mais restent « inactifs » (étiquette en pointillé dans la liste). Réinitialiser ou révoquer le mot de passe les suspend sans les retirer.`)}
        <p>Dans la liste, le superadmin voit les étiquettes ${_aCode('admin', 'background:#dcfce7;color:#166534')} et ${_aCode('resp. FTP', 'background:#ede9fe;color:#5b21b6')} à côté des noms,
        et qui ne peut pas encore se connecter : ${_aCode('sans accès', 'background:#fee2e2;color:#991b1b')} (création du mot de passe à autoriser) ou
        ${_aCode('mot de passe à créer', 'background:#fef3c7;color:#92400e')} (autorisé, l'enseignant doit le créer).</p>` },

    { id: 'salles', rub: R, titre: 'Les salles', chemin: 'Service › Salles', onglet: 'nav:salles', cible: 'salles',
      mots: 'salle capacité type ajouter conflit',
      html: `
        <p>La liste des salles de l'année active : <b>nom</b>, <b>type</b>, <b>capacité</b>. Elles se choisissent pour chaque type d'enseignement dans
        ${_aLien('matieres', 'Service › Matières')}, filtrent la ${_aLien('rep-annuelle', 'répartition')} et servent au ${_aUi('Contrôle')} des conflits de salle.</p>` },

    { id: 'parametres', rub: R, titre: 'Paramètres du site', chemin: '⚙ › Paramètres', onglet: 'nav:parametres', cible: 'parametres',
      mots: 'paramètres année active coefficients hetd accès aux onglets voir modifier profils réglage',
      html: () => `
        ${_aSuper(`<h3>Année universitaire active</h3>
        <p>L'année de travail de tous les onglets (sauf le Service, qui a son propre sélecteur). ${_aUi('Appliquer')} la change pour tout le monde.
        Voir ${_aLien('annees', 'les années')} et le pas-à-pas ${_aLien('ex-annee', 'changer d\'année')}.</p>
        <h3>Coefficients de conversion en HETD</h3>
        <p>Une heure de chaque type multipliée par son coefficient, pour le ${_aLien('bilan', 'Bilan Global')} et la colonne Heures des matières.
        Valeurs usuelles : CM 1,5 · TD 1 · TP 0,667 (2/3) · PT 1.</p>
        <h3>Accès aux onglets</h3>
        <p>Un tableau : les onglets en lignes, les profils en colonnes (Admin, Resp. FTP, Resp. ALT, Resp. stages, Resp. salons, Enseignant),
        avec pour chacun <b>Voir</b> (l'onglet s'affiche) et <b>Modif.</b> (on peut y enregistrer — contrôlé par le serveur).</p>
        <ul>
            <li>Fond jaune : fermé par défaut à ce profil ; « — » : sans objet.</li>
            <li>Un onglet dont tous les sous-onglets sont décochés disparaît — l'aide de cet onglet aussi.</li>
            <li>${_aUi('💾 Enregistrer les accès')} ; pris en compte à la prochaine connexion, ou au rechargement de la page.</li>
        </ul>
        <p>Le tableau des accès en vigueur est rappelé dans ${_aLien('sessions', 'Profils, sessions et droits')}.</p>`)}
        <h3>Sauvegarde complète du site</h3>
        <p>${_aUi('⤓ Télécharger la sauvegarde')} : voir ${_aLien('sauvegardes', 'Sauvegardes et restauration')}.</p>` },

    { id: 'sauvegardes', rub: R, titre: 'Sauvegardes et restauration', chemin: '⚙ › Paramètres', onglet: 'nav:parametres', cible: 'parametres',
      mots: 'sauvegarde backup zip restaurer restauration copie de sécurité avant-import automatique quotidienne',
      html: () => `
        <h3>La sauvegarde complète (.zip)</h3>
        <p>${_aOng('⚙ Paramètres')} → ${_aUi('⤓ Télécharger la sauvegarde')} : <b>toutes</b> les données du site en un fichier — bases de toutes les années
        (enseignants, matières, salles, emplois du temps, salons étudiants et leurs pièces jointes), promotions et effectifs (étudiants, notes, jury, tuteurs,
        photos), programmes, fichiers de notes et de contraintes, réglages et coefficients. Conservez-la <b>hors du serveur</b>.</p>
        ${_aSuper(`<p>${_aUi('⤒ Restaurer depuis un fichier…')} <b>écrase</b> les données actuelles par celles du fichier ; une copie de l'existant
        (« avant-import ») est mise de côté sur le serveur juste avant. La sauvegarde porte un inventaire de son contenu : après restauration, le site
        recompte ce qu'il a en base et signale tout écart.</p>`)}
        <h3>Les sauvegardes automatiques</h3>
        <p>Chaque jour, la base de chaque année modifiée est copiée automatiquement (les 5 plus récentes de chaque année sont gardées).${_aSuper(` ${_aOng('⚙ Journal')} les liste, avec
        ${_aUi('Créer une sauvegarde maintenant')}, ${_aUi('Restaurer')} et ${_aUi('Supprimer')}.`)}</p>
        ${_aWarn(`ces copies quotidiennes ne contiennent que la base <b>d'une année</b> (enseignants, matières, salles, emploi du temps, salons) : les promotions,
            les notes et les photos ne sont que dans la sauvegarde complète. Téléchargez-la régulièrement, et toujours avant une opération lourde
            (restauration, changement d'année, import massif).`)}` },

    { id: 'journal', rub: R, titre: 'Journal : sauvegardes et activité', chemin: '⚙ › Journal', onglet: 'nav:journal', cible: 'journal',
      mots: 'journal audit activité connexions échecs modifications traçabilité sauvegardes',
      html: `
        <p>Réservé au superadmin, en deux sous-onglets :</p>
        <ul>
            <li>${_aUi('Sauvegardes')} : les copies automatiques de la base de chaque année — les <b>5 dernières</b> de chaque année sont gardées,
                les plus anciennes sont effacées —, avec ${_aUi('Créer une sauvegarde maintenant')}, ${_aUi('Restaurer')} et ${_aUi('Supprimer')}
                (${_aLien('sauvegardes', 'détail')}).</li>
            <li>${_aUi('Activité')} : connexions, échecs et blocages, modifications (qui, quand, depuis quelle adresse, sur quel écran).
                La colonne ${_aUi('Compte')} donne l'auteur ; les lignes du <b>superadmin</b> (compte Admin) sont surlignées en violet. Filtres :
                ${_aUi('Auteur')} (Superadmin, ou Autres utilisateurs — sans le superadmin ; les blocages d'adresse IP et les tâches du serveur,
                sans auteur, y figurent), ${_aUi('Enseignant')} (tout l'historique d'un compte), ${_aUi('Type')} (Connexions, Échecs / blocages,
                Modifications), recherche (adresse IP, utilisateur, chemin…), nombre de lignes (200 à 2000), ${_aUi('Rafraîchir')}.</li>
        </ul>
        ${_aTip(`le filtre ${_aUi('Auteur')} cherche dans tout l'historique conservé (environ 6 Mo, archives comprises) : les 200 dernières lignes
            des autres utilisateurs restent visibles même après une longue séance de travail du superadmin.`)}` },

    { id: 'mon-compte', rub: R, titre: 'Mon Compte', chemin: '👤 Mon Compte', onglet: 'nav:mon-compte', cible: 'mon-compte',
      mots: 'mon compte coordonnées email téléphone employeur préférence de contact heures hors gim hetd privé public',
      html: `
        <p>L'onglet de chaque enseignant, pour l'année active :</p>
        <h3>Mes coordonnées</h3>
        <p>E-mail, téléphone, employeur et <b>préférence de contact</b> (texte libre, visible dans la liste des enseignants : « de préférence par mail, pas le mercredi »).
        Nom, corps et statut sont gérés par l'administration.</p>
        <h3>Heures hors GIM</h3>
        <p>Les heures (en HETD) faites dans un autre département ou établissement : intitulé, nombre d'HETD, ${_aUi('+ Ajouter')}. Elles s'ajoutent à votre
        ${_aLien('bilan', 'Bilan Global')} et au calcul de vos heures complémentaires.</p>
        <ul>
            <li><b>Privé</b> (par défaut) : visible par vous seul ;</li>
            <li><b>Public</b> : visible aussi par l'administration — jamais par les autres enseignants. ${_aUi('🔒')} / ${_aUi('👁')} basculent une ligne.</li>
        </ul>
        ${_aEx('déclarer des heures', `« Dépt GEII, IUT de Toulon » — 24 HETD — Public : l'administration les voit dans votre Bilan Global, vos collègues non.`)}` },

    { id: 'notifications', rub: R, titre: 'Notifications', chemin: '🔔 Notifications', onglet: 'nav:notifications', cible: 'notifications',
      mots: 'notifications cloche pastille non lues lues retirer supprimer sélection signalement saisie notes rappel contraintes fiches évaluation dépôt définitif provisoire mail',
      html: `
        <p>Ce que le site vous signale, à la place de mails. L'onglet est réservé aux connexions <b>avec mot de passe</b> ; la
        <b>pastille rouge</b> donne le nombre de notifications non lues (relue toutes les deux minutes).</p>
        <h3>Ce que vous recevez</h3>
        <ul>
            <li><b>Signalement</b> : un enseignant a signalé un problème sur une fiche étudiant. Pour la direction (droit de modifier
                la liste ${_aOng('Étudiants › À convoquer')}). La carte indique s'il est déjà <b>traité</b>.</li>
            <li><b>Commentaire</b> : un enseignant a écrit un commentaire sur une fiche étudiant. Pour l'administrateur et le
                <b>responsable FTP</b> ou le <b>responsable de l'alternance</b>, selon la sous-cohorte actuelle de l'étudiant.
                Un commentaire corrigé met à jour le texte de la notification sans la rendre non lue ; supprimé, il la retire.</li>
            <li><b>Saisie de notes</b> : des notes ajoutées, modifiées ou effacées dans ${_aOng('Saisie Notes')}, une colonne passée en
                définitif ou repassée en provisoire. Pour le <b>référent</b> de la matière et l'administration des Bulletins. Les
                enregistrements d'une même personne sur une matière en moins de 12 h se cumulent dans une seule notification.</li>
            <li><b>Rappel · contraintes</b> et <b>Rappel · notes à saisir</b> : envoyés par l'administration. Le rappel des contraintes
                indique « Contraintes déposées » dès que vous l'avez fait.</li>
            <li><b>Dépôt · fiche d'évaluation</b> : un tuteur universitaire a déposé la fiche d'un alternant dans ${_aOng('Alternance › Évaluation entreprise')}
                (dans les délais ou après la date limite). Pour l'administrateur, le responsable de l'alternance et le responsable FTP ;
                un nouveau dépôt du même semestre remplace la notification.</li>
        </ul>
        <p>On ne reçoit jamais la notification de ce qu'on a fait soi-même. Elles sont gardées 180 jours.</p>
        <h3>Les gérer</h3>
        <ul>
            <li>L'onglet s'ouvre sur les <b>non lues</b> ; la première liste choisit ${_aUi('Non lues')}, ${_aUi('Lues')} ou ${_aUi('Toutes')}
                (avec leur nombre), la seconde le type.</li>
            <li>${_aUi('Ouvrir')} affiche l'écran concerné (fiche de l'étudiant, Saisie Notes, Contraintes, Évaluation entreprise) et marque la notification comme lue ;
                ${_aUi('✓ Lue')} / ${_aUi('Non lue')} bascule une carte ; ${_aUi('🗑')} la retire de votre liste.</li>
            <li>Cochez plusieurs cartes (ou ${_aUi('Tout sélectionner')}, qui prend celles affichées) pour les ${_aUi('Marquer comme lues')},
                ${_aUi('Marquer comme non lues')} ou les ${_aUi('Retirer de ma liste')} d'un coup.</li>
            <li>${_aUi('Tout marquer comme lu')} vide la pastille ; ${_aUi('Retirer les lues')} fait le ménage de celles déjà lues.</li>
        </ul>
        <p>Retirer une notification ne la retire que de <b>votre</b> liste : les autres destinataires la gardent, et elle revient si
        l'événement se reproduit (nouvelle saisie de la même matière, nouveau dépôt, rappel renvoyé).</p>
        ${state.role !== 'admin' ? '' : `<h3>Envoyer un rappel</h3>
        <p>Le cadre ${_aUi('Envoyer un rappel')} (administration) prépare la liste des enseignants concernés pour l'année active :</p>
        <ul>
            <li>${_aUi('Contraintes d\'emploi du temps…')} : ceux qui ont au moins une séance et n'ont déposé ni texte ni fichier (aussi depuis
                ${_aOng('Service › Contraintes')}, pour l'année affichée) ;</li>
            <li>${_aUi('Notes à saisir…')} : ceux à qui il manque des notes dans les colonnes non définitives des semestres cochés
                (par défaut ceux en cours), avec le détail par colonne ;</li>
            <li>${_aUi('Fiches d\'évaluation…')} (administrateur, responsable de l'alternance) : les tuteurs universitaires dont des fiches
                d'alternants manquent dans ${_aOng('Alternance › Évaluation entreprise')} pour les semestres cochés, avec la date limite et la liste de
                leurs alternants ; le rappel affiche ensuite en direct combien de fiches restent à déposer (aussi depuis le récapitulatif d'Évaluation entreprise).</li>
        </ul>
        <p>Décochez ceux à ne pas relancer, ajoutez un message si besoin, puis ${_aUi('Envoyer')}. Renvoyer un rappel remplace le précédent
        (il redevient non lu). Un enseignant sans mot de passe ne le lira qu'une fois son mot de passe créé.</p>`}` },
    ];
}

function _aideExemples() {
    const R = 'exemples';
    // Chaque pas-à-pas ne garde que les étapes que la session peut faire (_aSi, _aSiModif)
    return [
    { id: 'ex-rentree', rub: R, titre: "Préparer la rentrée d'une nouvelle promotion", onglet: 'promo:effectif', pour: 'modifier',
      mots: 'rentrée septembre nouvelle promotion préparer effectif parcoursup groupes trombinoscope',
      html: () => `
        ${_aSteps([
            _aSiModif('promo:actions', `<b>Créer la promotion</b> — ${_aOng('Promotions › Actions')}, ${_aUi('+ Nouvelle promotion')}, année de rentrée 2027 → « 27-30 ».
             Les trois années universitaires qu'elle couvre sont créées au besoin, chacune à partir de l'année précédente. ${_aLien('promo-actions', 'Détail')}`),
            _aSiModif('promo:actions', `<b>La rattacher à son programme</b> — ${_aOng('Effectifs')}, liste ${_aUi('Programme')} en tête de page. ${_aLien('prog-vue', 'Détail')}`),
            `<b>Importer l'effectif</b> — section FTP puis section ALT, ${_aUi('Importer un effectif')} avec le PV ou l'export Apogée de rentrée. ${_aLien('promo-import', 'Détail')}`,
            `<b>Compléter avec ParcourSup</b> — ${_aUi('⤒ Importer ParcourSup')} : classement STI2D, puis hors STI2D, puis l'export CSV complet pour les dossiers ;
             les étudiants restés sans dossier se complètent sur leur fiche.`,
            _aSiModif('etu:liste',`<b>Les photos</b> — ${_aOng('Étudiants')}, ${_aUi('Importer un trombi (PDF)')} avec les trombinoscopes de la scolarité. ${_aLien('etu-trombi-import', 'Détail')}`),
            _aSiModif('promo:groupes', `<b>Les groupes</b> — ${_aOng('Groupes')} : nombre de groupes du S1, ${_aUi('⚙ Répartition automatique')}, ${_aUi('✓ Vérifier les règles')},
             ${_aUi('⤓ Télécharger')} pour les enseignants. ${_aLien('promo-groupes', 'Détail')}`),
            _aSiModif('promo:calendrier', `<b>Le calendrier</b> — ${_aOng('Calendrier')} : dates des semestres, vacances, stages, semaines en entreprise. ${_aLien('promo-calendrier', 'Détail')}`),
            `<b>Le trombinoscope</b> — ${_aOng('Effectifs')}, ${_aUi('⤓ Trombi (PDF)')}, à diffuser à l'équipe.`])}` },

    { id: 'ex-edt', rub: R, titre: "Construire l'emploi du temps d'un semestre", onglet: 'rep:annuelle', pour: 'modifier',
      mots: 'emploi du temps edt planning semestre préparer construire hyperplanning répartition',
      html: () => `
        ${_aSteps([
            _aSi(['promo:calendrier', 'promo:groupes'], `<b>Le cadre</b> — ${[
                _aSi('promo:calendrier', `${_aOng('Promotions › Calendrier')} (semaines de cours, vacances, stages, entreprise)`),
                _aSi('promo:groupes', `${_aOng('Promotions › Groupes')} (nombre de groupes, semestres mutualisés)`)].filter(Boolean).join(' et ')}.`),
            _aSi('svc:contraintes', `<b>Les contraintes</b> — les enseignants remplissent ${_aOng('Service › Contraintes')}, l'administration y règle les horaires de chaque promotion${
                _aSi('svc:contraintes-matiere', ` ; les contraintes de matière se notent dans ${_aOng('Contraintes › Matière')}`)}.`),
            _aSiModif('svc:matieres', `<b>Les matières</b> — ${_aOng('Service › Matières')} : pour chaque sous-matière, volumes, durée de séance, salle, enseignant (par groupe si besoin). ${_aLien('matieres', 'Détail')}`),
            `<b>La répartition annuelle</b> — choisissez les semestres, placez les heures semaine par semaine (clic : + 1 séance, clic droit : − 1) jusqu'à ce que chaque ${_aUi('Reste')} soit à zéro,
             en surveillant les taux horaires des promos. ${_aLien('rep-annuelle', 'Détail')}`,
            `<b>Contrôler</b> — ${_aUi('Contrôle')} (charge des enseignants, conflits de salle, ordonnancements, répartition souhaitée) ; corrigez, puis ${_aUi('Enregistrer')}.`,
            `<b>Diffuser</b> — ${_aUi('Export Excel')} de la répartition.`,
            _aSi('rep:jour', `<b>Semaine par semaine</b> — ${_aOng('Répartition journalière')} : pour chaque semaine et chaque cohorte, déposez les cours dans Hyperplanning, cochez
             ${_aUi('Posée à l\'EDT')}, puis ${_aUi('Optimisée')}. Le bandeau dit ce qu'il reste. ${_aLien('rep-jour', 'Détail')}`),
            _aSi('svc:comparaison', `<b>Vérifier</b> — ${_aOng('Service › Comparaison')} avec l'état récapitulatif d'Hyperplanning. ${_aLien('comparaison', 'Détail')}`)])}
        ${_aTip(`pour préparer l'année suivante pendant que l'année en cours tourne, choisissez-la dans la liste ${_aUi('Année')} du Service : rien ne change pour les autres.`)}` },

    { id: 'ex-notes', rub: R, titre: 'Saisir ses notes', onglet: ['nav:saisie', 'promo:saisie'],
      mots: 'saisir notes enseignant devoir ds tp moyenne définitif excel',
      html: () => `
        ${_aSteps([
            _aSi('nav:saisie', `Onglet ${_aOng('Saisie Notes')} : vos grilles de l'année s'affichent. Filtrez par matière ou par semestre ; repliez celles qui sont finies.`)
                || `${_aOng('Promotions › Saisie Notes')} : choisissez la promotion, la sous-cohorte et le semestre.`,
            `Tapez les notes (0 à 20, ou ABI pour une absence injustifiée) dans vos colonnes — ou ${_aUi('⤓ Modèle vide')}, remplissez sous Excel, ${_aUi('⤒ Importer')}.`,
            `Si vous êtes <b>référent</b> de la matière, réglez les pondérations des sous-matières (0 = exclue).`,
            `${_aUi('💾 Enregistrer')}. La moyenne pondérée part dans les Bulletins (matière en mode 🧮).`,
            `Quand vos notes sont finales, cochez <b>définitif</b> en tête de vos colonnes.`])}
        ${_aLien('promo-saisie', 'Tout sur la saisie des notes')}` },

    { id: 'ex-jury', rub: R, titre: 'Préparer et tenir un jury', onglet: 'promo:jury', pour: 'modifier',
      mots: 'jury préparer tenir fin d\'année semestre décisions devenir pv apogée',
      html: () => `
        ${_aSteps([
            _aSi('promo:notes', `<b>Les notes sont-elles complètes ?</b> — ${_aOng('Promotions › Bulletins')}, chaque semestre de l'année : bandeau « moyennes incomplètes », matières 📥/🧮 et écarts ⚠. ${_aLien('promo-bulletins', 'Détail')}`),
            _aSiModif('promo:notes', `<b>Les cas particuliers</b> — pénalités d'assiduité, bonus, VAQ, mobilités (MI), mentions ABI et N.`),
            _aSiModif('promo:notes', `${_aUi('💾 Enregistrer les notes')} ; au besoin, ${_aUi('Importer les notes')} d'Apogée en préservant les saisies définitives.`),
            `<b>Le jury</b> — ${_aOng('Jury')}, l'année et la sous-cohorte : vérifiez les codes d'UE, posez les ${_aUe('ADMJ')} et les ${_aDec('RED')} décidés, ${_aUi('💾 Enregistrer les décisions')}. ${_aLien('promo-jury', 'Détail')}`,
            _aSiModif('promo:devenir', `<b>Le devenir</b> — ${_aOng('Devenir')} : poursuite FTP/ALT, réinscription des redoublants, césures, départs ; arbitrage des UE des redoublants accueillis. ${_aLien('promo-devenir', 'Détail')}`),
            _aSi('promo:effectif', `<b>L'année suivante</b> — elle se compose seule : ${_aOng('Effectifs')}, année N+1${_aSiModif('promo:effectif', ' (ajustez si besoin)')}.`),
            _aSiModif('promo:notes', `<b>Pour Apogée</b> — ${_aUi('⬇ Exporter (.xlsx)')} dans les Bulletins.`)])}` },

    { id: 'ex-redoublant', rub: R, titre: "Suivre un redoublant d'une cohorte à l'autre", onglet: 'promo:devenir', pour: 'modifier',
      mots: 'redoublant redoublement red réinscription cohorte suivante meilleure note arbitrage',
      html: () => `
        ${_aSteps([
            `Au jury de l'année 2 de 25-28, l'étudiant est ajourné : le jury pose ${_aDec('RED')}.`,
            `${_aOng('Devenir')} de 25-28, année jugée 2 : « RED → FTP » (ou ALT). Il est réinscrit en <b>26-29, année 2</b> ; sa fiche au registre (identité, dossier, photo) le suit.`,
            _aSi('promo:effectif', `Dans 26-29, ${_aOng('Effectifs')} année 2 : il apparaît avec la pastille ${_aCode('redoublant', 'background:#ddd6fe')}.`),
            `Ses notes de l'année refaite s'ajoutent ; pour chaque UE, la <b>meilleure</b> des deux moyennes compte (repère ↺), sauf arbitrage contraire du jury
             dans le ${_aOng('Devenir')} de 26-29 (« redoublants accueillis » : auto, précédent, refaite).`])}` },

    { id: 'ex-tuteurs', rub: R, titre: 'Attribuer les tuteurs et suivre ses étudiants', onglet: ['nav:stages', 'nav:alternance'],
      mots: 'tuteur attribuer stage alternance entreprise suivre étudiants',
      html: () => `
        ${_aSteps([
            `${[_aSi('nav:stages', `${_aOng('Stages')} (stagiaires FTP 2<sup>e</sup>-3<sup>e</sup> année)`),
                _aSi('nav:alternance', `${_aOng('Alternance')} (alternants)`)].filter(Boolean).join(' ou ')} : choisissez l'année universitaire.`,
            `Cochez ${_aUi('À compléter seulement')} : il ne reste que les fiches incomplètes.`,
            `Un clic sur un étudiant : entreprise (choisie dans la liste si elle est connue), lieu, tuteur entreprise et ses coordonnées, mission.`,
            `Le responsable (ou l'administration) choisit le <b>tuteur universitaire</b> ; le sous-onglet ${_aUi('Statistiques')} montre la charge de chacun.`,
            `Un enseignant tuteur coche ${_aUi('Mes suivis')} pour retrouver ses étudiants et compléter leurs fiches.`])}
        ${_aLien('suivi-fiches', 'Tout sur les fiches de suivi')}` },

    { id: 'ex-service', rub: R, titre: 'Vérifier son service et donner ses contraintes', onglet: 'svc:repartition-enseignant',
      mots: 'vérifier mon service heures complémentaires contraintes enseignant hors gim',
      html: () => `
        ${_aSteps([
            `${_aOng('Service › Bilan Global')} : votre nom est présélectionné ; vérifiez chaque matière, le nombre de groupes et le total d'HETD.`,
            _aSi('nav:mon-compte', `Des heures dans un autre département ? Déclarez-les dans ${_aOng('👤 Mon Compte')} (privées ou visibles par l'administration).`),
            `Lisez vos heures complémentaires (titulaire dont le corps est renseigné).`,
            _aSi('svc:contraintes', `Pour l'an prochain : liste ${_aUi('Année')} du Service → année suivante, puis ${_aOng('Contraintes')} : texte et/ou fichier.`),
            `Une erreur dans votre service ? Signalez-la à l'administration ou au responsable FTP.`])}` },

    { id: 'ex-salon', rub: R, titre: "Organiser un salon, du calendrier au compte rendu", onglet: 'nav:salons', pour: 'gerer',
      mots: 'salon organiser préparer forum portes ouvertes stand inscrire enseignants étudiants compte rendu visiteurs',
      html: `
        ${_aSteps([
            `<b>Le calendrier</b> — ${_aOng('Salons')}, l'année universitaire, ${_aUi('+ Ajouter un salon')} : nom, type, lieu, date (ou « à préciser »), durée,
             horaires et enseignants souhaités par créneau. ${_aLien('salons-gerer', 'Détail')}`,
            `<b>Les enseignants</b> — les titulaires s'inscrivent eux-mêmes ; la mention ⚠ du calendrier dit où il en manque. Complétez depuis la fiche
             du salon (${_aUi('Modifier')}), parmi les titulaires.`,
            `<b>Les étudiants</b> — dans la même fiche, cherchez-les parmi les inscrits de l'année et ajoutez-les, avec leur créneau.`,
            `<b>Le compte rendu</b> — après le salon, ${_aUi('Rédiger')} (vous, ou un enseignant inscrit) : nombre de visiteurs, public rencontré, bilan,
             pièces jointes. ${_aLien('salons-cr', 'Détail')}`,
            `<b>Le bilan</b> — sous-onglet ${_aUi('Bilan')} : visiteurs, public, mobilisation, comptes rendus en retard, et la comparaison des années. ${_aLien('salons-bilan', 'Détail')}`])}` },

    { id: 'ex-acces', rub: R, titre: "Ouvrir l'accès d'un enseignant", onglet: 'nav:enseignants', pour: 'superadmin',
      mots: 'ouvrir accès enseignant mot de passe droits responsable admin',
      html: `
        ${_aSteps([
            `${_aOng('Enseignant')} → ${_aUi('Éditer')} sur sa ligne → ${_aUi('Autoriser la création du mot de passe')}.`,
            `Prévenez-le : sur l'écran de connexion, il tape son nom de famille, clique ${_aUi('Initialiser mon mot de passe')} et choisit son mot de passe.`,
            `S'il a des responsabilités, cochez-les (Formation FTP, Formation ALT, Stages, Salons) ; s'il administre, cochez <b>Droits d'administration</b>.`,
            `À sa prochaine connexion avec mot de passe, il choisit sa session (admin ou normale).`,
            `Pour affiner ce que chaque profil voit et modifie : ${_aOng('⚙ Paramètres › Accès aux onglets')}.`])}
        ${_aLien('enseignants-acces', 'Détail des accès')}` },

    { id: 'ex-annee', rub: R, titre: "Passer à une nouvelle année universitaire", onglet: 'nav:parametres', pour: 'superadmin',
      mots: 'nouvelle année universitaire basculer changer d\'année active septembre',
      html: `
        ${_aSteps([
            `<b>Sauvegarder</b> — ${_aOng('⚙ Paramètres')}, ${_aUi('⤓ Télécharger la sauvegarde')} complète.`,
            `<b>Préparer</b> — la base de la nouvelle année existe dès qu'une promotion la couvre (elle part d'une copie de l'année précédente : enseignants,
             matières, salles…). Préparez-la à l'avance depuis le Service (liste ${_aUi('Année')}) : enseignants arrivés ou partis, matières, volumes.`,
            `<b>Basculer</b> — le moment venu, ${_aOng('⚙ Paramètres')} → ${_aUi('Année universitaire active')} → ${_aUi('Appliquer')} : tout le site travaille sur la nouvelle année. Les mots de passe des enseignants suivent ; un nouvel arrivant est à autoriser (${_aLien('enseignants-acces', 'voir')}).`,
            `<b>Vérifier</b> — le sélecteur des promotions affiche la nouvelle année de chaque cohorte (BUT1, BUT2, BUT3, OLD).`])}` },
    ];
}

function _aideFaq() {
    const R = 'faq';
    // onglet : la question ne se pose qu'aux sessions qui ouvrent cet écran ; pour :
    // 'modifier' quand elle décrit un geste réservé à ceux qui peuvent y enregistrer
    const q = (id, titre, mots, html, onglet, pour) => ({ id: 'faq-' + id, rub: R, titre, mots, html,
                                                          onglet: onglet || null, pour: pour || null });
    return [
    q('onglet', 'Je ne vois pas un onglet', 'onglet absent manquant caché invisible',
        () => `<p>Les raisons possibles :</p>
        <ul>
            <li>votre <b>profil</b> ne l'ouvre pas (${_aLien('sessions', 'profils et droits')}) — ou vous êtes dans la mauvaise <b>session</b> :
                un enseignant administrateur doit passer en session admin ;</li>
            <li>le superadmin l'a fermé à votre profil.</li>
        </ul>`),
    q('mdp', "J'ai oublié mon mot de passe (ou le bouton « Initialiser » n'apparaît pas)", 'mot de passe oublié perdu initialiser bouton absent',
        `<p>Il n'y a pas de récupération par e-mail. Demandez à l'administration de <b>réinitialiser</b> votre mot de passe : en tapant votre nom sur l'écran de
        connexion, le bouton ${_aUi('Initialiser mon mot de passe')} apparaît alors. S'il n'apparaît pas, c'est que la création n'a pas été autorisée, ou qu'un
        mot de passe existe déjà : là encore, c'est l'administration qui débloque.</p>`),
    q('annee', 'Je ne vois pas les données attendues : quelle année est affichée ?', 'année mauvaise année données manquantes vide',
        () => {
            const ou = [
                _aSi('nav:service', `la liste ${_aUi('Année')} du ${_aOng('Service')} (propre au Service)`),
                _aSi('nav:promotions', `l'${_aUi('Année de la cohorte')} dans les ${_aOng('Promotions')}`),
                _aSi(['nav:stages', 'nav:alternance'], `l'${_aUi('Année universitaire')} du suivi des stages et de l'alternance`),
            ].filter(Boolean);
            return `<p>${ou.length ? `Vérifiez l'année affichée : ${ou.join(', ')} — le reste suit l'année active.`
                                   : `Le site affiche l'année universitaire active, réglée par le superadmin.`}
                ${_aLien('annees', 'Les années, en détail')}</p>`;
        }),
    q('disparu', "Un étudiant n'apparaît plus dans l'effectif", 'étudiant disparu absent effectif année suivante introuvable',
        () => `<p>Dans l'effectif d'une année, il manque normalement :</p>
        <ul>
            <li>les <b>ajournés</b> et <b>redoublants</b> de l'année précédente (${_aDec('AJ')} ${_aDec('RED')}) — ils restent visibles sur l'année qu'ils ont faite, et un redoublant
                est réinscrit dans la cohorte suivante par le ${_aLien('promo-devenir', 'Devenir')} ;</li>
            <li>les <b>abandons</b>, <b>césures</b>, <b>retraits</b> (⊘) et ceux qui entrent plus tard : ils sont dans « <b>Autres fiches de la cohorte</b> », en bas
                de l'effectif, avec la raison${_aSiModif('promo:effectif', ` et le bouton ${_aUi('↩')} pour réintégrer`)}.</li>
        </ul>
        ${_aSi('nav:etudiants', `<p>Pour retrouver quelqu'un sans savoir où il est : ${_aOng('Étudiants')}, recherche par nom ou n° Apogée.</p>`)}`, 'promo:effectif'),
    q('supprimer', 'Retirer ou supprimer un étudiant : lequel choisir ?', 'retirer supprimer étudiant fiche effacer abandon',
        `<ul>
            <li>Il <b>arrête</b> la formation : statut ${_aStatut('Abandon')} avec la semaine, ou ${_aUi('⊘')} (retiré à partir de l'année affichée). Ses notes passées restent.</li>
            <li>La fiche est une <b>erreur</b> (doublon, mauvais import) : ${_aUi('🗑')} — elle disparaît des trois années avec toutes ses notes, <b>sans retour</b>.</li>
        </ul>`, 'promo:effectif', 'modifier'),
    q('note-absente', "Ma moyenne n'arrive pas dans les Bulletins", 'moyenne pas reportée bulletins note matière importée calculée',
        `<p>Trois vérifications :</p>
        <ul>
            <li>avez-vous <b>enregistré</b> (${_aUi('💾 Enregistrer')}) ?</li>
            <li>toutes les sous-notes sont-elles saisies ? Tant qu'il en manque une, la moyenne n'est pas calculable ;</li>
            <li>la matière est-elle en mode <b>📥 importée</b> ? Après un import Apogée ou une saisie de l'administration, la moyenne de la saisie n'est plus reportée :
                demandez à l'administration de rebasculer la matière en <b>🧮 calculée</b>.</li>
        </ul>`, ['nav:saisie', 'promo:saisie']),
    q('notes-perdues', 'Mes notes ont disparu après rechargement', 'notes perdues disparues non enregistrées invalide',
        `<p>Les notes de la saisie ne s'enregistrent qu'avec ${_aUi('💾 Enregistrer')}. Une valeur qui n'est ni une note de 0 à 20, ni ABI, est refusée et signalée.
        En quittant une grille modifiée, le site propose toujours d'enregistrer (${_aLien('enregistrer', 'voir')}) — sauf si l'on ferme brutalement l'onglet du navigateur.</p>`,
        ['nav:saisie', 'promo:saisie']),
    q('incomplete', "Une moyenne d'UE est marquée « incomplète »", 'moyenne incomplète provisoire manquante bandeau',
        `<p>Elle est calculée alors que des notes manquent : elle est <b>provisoire</b>. Le bandeau des ${_aLien('promo-bulletins', 'Bulletins')} cite les matières
        absentes, les plus fréquentes d'abord. Une matière neutralisée (N) ou une UE validée par acquis (VAQ) ne comptent pas comme manquantes : leur mise hors calcul est voulue.</p>`, 'promo:notes'),
    q('orange', 'Pourquoi des semaines sont hachurées ou en couleur dans la répartition ?', 'orange turquoise hachuré semaine couleur vacances stage entreprise répartition',
        `<p>D'après le ${_aLien('promo-calendrier', 'calendrier')} de la promotion : hachurées, les <b>vacances</b> (aucun cours ne peut y être placé) ;
        turquoise, un <b>stage</b> des FTP ; orange, les ALT en <b>entreprise</b>.</p>`, 'rep:annuelle'),
    q('reste', 'Le « Reste » est en rouge', 'reste rouge total h module heures à placer',
        `<p>Les heures placées ne font pas encore le volume prévu (${_aUi('H. module')}) : il en manque, ou il y en a trop (reste négatif). Le reste compte toutes les semaines,
        même celles qu'un filtre (Impair / Pair) masque.</p>`, 'rep:annuelle'),
    q('erreur-rep', "J'ai fait une erreur dans la répartition", 'erreur annuler retour arrière abandonner répartition brouillon',
        `<p>Tant que ce n'est pas enregistré : ${_aUi('↶ Retour arrière')} (<kbd>Ctrl</kbd>+<kbd>Z</kbd>) clic par clic, ou ${_aUi('Abandonner')} pour revenir à la version enregistrée.
        Après enregistrement : corrigez les cases à la main, ou demandez au superadmin de restaurer une sauvegarde de l'année.</p>`, 'rep:annuelle', 'modifier'),
    q('ftp-alt', "Un étudiant passe de FTP en alternance (ou l'inverse)", 'passer ftp alt alternance changement sous-cohorte bascule',
        () => `<p>En cours de cursus : ${_aOng('Effectifs')}, l'année à partir de laquelle il change, bouton ${_aUi('⇄ ALT')} sur sa ligne — les années précédentes gardent leur sous-cohorte.
        ${_aSi('promo:devenir', `Après un jury : le ${_aLien('promo-devenir', 'Devenir')} (« poursuite en ALT »).`)}
        ${_aSi('nav:alternance', `Pensez ensuite à sa fiche dans ${_aOng('Alternance')}.`)}</p>`, 'promo:effectif', 'modifier'),
    q('mobilite', "Un étudiant part un semestre à l'étranger", 'mobilité internationale étranger semestre erasmus cégep équivalence',
        `<p>${_aOng('Effectifs')}, colonne <b>MI</b> : choisissez le semestre, puis l'établissement d'accueil. Ses UE de ce semestre sont validées par équivalence, sans note ;
        il reste dans l'effectif, et sa moyenne annuelle ne retient que l'autre semestre.</p>`, 'promo:effectif', 'modifier'),
    q('cesure', 'Un étudiant prend une césure', 'césure année blanche interruption reprise',
        `<p>La césure se décide dans le ${_aLien('promo-devenir', 'Devenir')}, après le jury de l'année qui la précède : il sort de l'effectif de l'année de césure et reprend cette année-là dans la
        cohorte suivante, dans la sous-cohorte choisie (section « Césures »). Le statut ${_aStatut('Césure')} ne se pose pas depuis les Effectifs.</p>`, 'promo:devenir'),
    q('photo', 'Une photo manque ou ne correspond pas', 'photo absente fausse mauvaise trombinoscope changer',
        `<p>Sur la fiche de l'étudiant : ${_aUi('Changer')} (ou ${_aUi('Ajouter')}) avec la bonne image, ou ${_aUi('✕')} pour la retirer. Lors d'un import de trombinoscope, vérifiez les lignes
        sur fond jaune avant d'associer : c'est là que se glissent les erreurs. ${_aLien('etu-trombi-import', 'Import des photos')}</p>`, 'etu:liste', 'modifier'),
    q('salon-inscription', "Je ne peux pas m'inscrire à un salon", 'salon inscription impossible bouton absent vacataire titulaire',
        `<p>Les salons sont réservés aux <b>enseignants titulaires</b> de l'année affichée : un vacataire les consulte sans s'y inscrire.
        Titulaire absent de la liste des enseignants de cette année (ou noté vacataire) : demandez à l'administration de corriger votre fiche.
        Vérifiez aussi l'${_aUi('Année universitaire')} choisie en haut de l'onglet. ${_aLien('salons-vue', 'Le calendrier des salons')}</p>`, 'nav:salons'),
    q('hors-gim', 'Qui voit mes heures hors GIM ?', 'heures hors gim confidentialité privé public',
        `<p>Une ligne <b>privée</b> : vous seul. Une ligne <b>publique</b> : vous et l'administration — jamais les autres enseignants. ${_aLien('mon-compte', 'Mon Compte')}</p>`,
        'nav:mon-compte'),
    q('grise', 'Les cases sont grisées, je ne peux rien modifier', 'grisé lecture seule consultation bloqué modifier impossible',
        `<p>Votre session consulte l'écran sans droit de modification (ou la colonne, la fiche, est celle d'un collègue). Les pastilles en tête de chaque section
        de l'aide disent qui peut modifier l'écran qu'elle décrit.</p>`),
    q('sauvegarde', 'Mes données sont-elles sauvegardées ?', 'sauvegarde perte données sécurité backup',
        `<p>La base de chaque année est copiée automatiquement chaque jour (5 copies gardées par année). La sauvegarde <b>complète</b> — la seule qui contienne aussi les promotions,
        les notes et les photos — se télécharge depuis ${_aOng('⚙ Paramètres')} : à faire régulièrement. ${_aLien('sauvegardes', 'Détail')}</p>`, 'nav:parametres'),
    ];
}

function _aideGlossaire() {
    const R = 'glossaire';
    const g = (id, titre, termes) => ({ id: 'glo-' + id, rub: R, titre, mots: 'glossaire définition sigle',
        html: `<dl>${termes.map(([t, d]) => `<dt>${t}</dt><dd>${d}</dd>`).join('')}</dl>` });
    return [
    g('formation', 'Formations et cohortes', [
        ['BUT', 'Bachelor universitaire de technologie, en trois ans (BUT1, BUT2, BUT3), six semestres S1 à S6.'],
        ['GIM', 'Génie Industriel et Maintenance, le département.'],
        ['Promotion, cohorte', 'Les étudiants entrés la même année, suivis sur trois ans ; nommée par ses années (26-29).'],
        ['Sous-cohorte', 'FTP ou ALT, à l\'intérieur d\'une promotion ; elle peut changer d\'une année à l\'autre.'],
        ['FTP', 'Formation à temps plein (formation initiale), avec des stages.'],
        ['ALT', 'Alternance (apprentissage) : périodes à l\'IUT et en entreprise.'],
        ['MUT', 'Mutualisé : enseignement commun à FTP et ALT.'],
        ['Année de la cohorte', 'Année d\'étude (1, 2 ou 3) d\'une promotion, qui correspond à une année universitaire.'],
        ['Année active', 'L\'année universitaire de travail du site, réglée par le superadmin.'],
        ['Registre', 'La liste des étudiants en tant que personnes (onglet Étudiants), une fiche par personne quelles que soient ses cohortes.'],
    ]),
    g('enseignement', 'Enseignement et service', [
        ['CM, TD, TP, PT', 'Cours magistral, travaux dirigés, travaux pratiques, projet tutoré.'],
        ['TP12, TP8', 'Travaux pratiques en groupes de 12 ou de 8 étudiants.'],
        ['Ressource', 'Matière d\'enseignement (code R1.01…).'],
        ['SAÉ', 'Situation d\'apprentissage et d\'évaluation, le projet du BUT (code SAE1.01…).'],
        ['Sous-matière', 'Une partie d\'une matière confiée à un enseignant ou évaluée à part (R1.03a, R1.03b…).'],
        ['Référent', 'L\'enseignant qui fixe les pondérations des sous-matières d\'une matière.'],
        ['HETD', 'Heure équivalent TD : l\'unité du service (CM × 1,5, TD × 1, TP × 2/3, PT × 1 par défaut).'],
        ['Service statutaire', '192 HETD pour un MCF, 384 HETD pour un PRAG, un PRCE ou un PLP.'],
        ['Heures complémentaires', 'HETD faites au-delà du service statutaire (titulaires).'],
        ['Heures hors GIM', 'Heures faites dans un autre département ou établissement, déclarées dans Mon Compte.'],
        ['PN', 'Programme national : la maquette officielle du BUT (matières, volumes, contenus).'],
        ['Taux horaire', 'Heures de cours d\'un étudiant d\'une promo dans une semaine.'],
        ['Posée, optimisée', 'Avancement d\'une semaine dans l\'emploi du temps : cours déposés, puis placement fait.'],
    ]),
    g('notes', 'Notes, UE et jury', [
        ['UE', 'Unité d\'enseignement : une compétence sur un semestre. Cinq compétences en GIM (UE1 à UE5).'],
        ['Moyenne annuelle d\'UE', 'Moyenne des deux semestres de la compétence sur l\'année : c\'est elle qui fait le code d\'UE.'],
        ['Acquise, compensée', 'Une UE de semestre est acquise à 10 ; compensée si la moyenne annuelle de sa compétence atteint 10.'],
        ['UE terminale', 'UE sans niveau l\'année suivante : elle doit être validée pour un passage AJAC.'],
        ['GIM1, GIM2, GIM3', 'Moyenne générale de l\'année (moyenne des moyennes annuelles d\'UE).'],
        [_aDec('ADM'), 'Admis.'],
        [_aDec('ADMJ'), 'Admis par décision du jury (aussi un code d\'UE).'],
        [_aDec('AJAC'), 'Ajourné mais autorisé à continuer (passage avec dettes).'],
        [_aDec('AJ'), 'Ajourné.'],
        [_aDec('RED'), 'Redoublant.'],
        [_aUe('CMP'), 'UE validée parce que validée à un niveau supérieur.'],
        ['ABI', 'Absence injustifiée : la note vaut 0.'],
        ['N', 'Matière neutralisée (faute d\'enseignant) : hors moyenne.'],
        ['VAQ', 'Validation par acquis d\'une UE : elle sort du calcul de l\'année pour ce semestre.'],
        ['MI', 'Mobilité internationale : semestre à l\'étranger, UE validées par équivalence.'],
        ['Bonus', 'Bonification (sport, art…) ajoutée à la moyenne annuelle de chaque UE, 0,5 point au plus.'],
        ['Pénalité d\'assiduité', 'Malus retiré de chaque UE du semestre au-delà de 8 h d\'absence injustifiée.'],
        ['Provisoire, définitif', 'État des notes d\'une colonne de saisie, choisi par son enseignant.'],
        ['🧮 calculée, 📥 importée', 'Origine de la note d\'une matière : moyenne de la saisie, ou note importée / saisie par l\'administration.'],
    ]),
    g('parcours', 'Statuts et parcours', [
        [_aStatut('Actif'), 'Suit la formation.'],
        [_aStatut('Abandon'), 'A quitté la formation (avec la semaine).'],
        [_aStatut('RED'), 'Redoublant, d\'après le jury.'],
        [_aStatut('Césure'), 'Interrompt sa formation une année, décidée dans le Devenir.'],
        ['Devenir', 'Ce que fait l\'étudiant après le jury : poursuite, redoublement, césure, autre formation, insertion, départ.'],
        ['Report du jury', 'Composition automatique de l\'effectif d\'une année à partir des décisions de l\'année précédente.'],
        ['Entrant', 'Étudiant entré directement en année 2 ou 3.'],
        ['Tuteur universitaire', 'L\'enseignant qui suit un stagiaire ou un alternant.'],
        ['Tuteur entreprise', 'Le correspondant de l\'étudiant dans l\'entreprise.'],
    ]),
    g('salons', 'Salons étudiants', [
        ['Salon, forum, portes ouvertes', 'Les événements où le département présente le BUT : salons d\'orientation, forums des lycées, journées portes ouvertes (JPO) de l\'IUT.'],
        ['Demi-journée', 'Un matin ou un après-midi de stand ; une présence à la journée en compte deux.'],
        ['Formation en cours', 'Ce que fait un visiteur aujourd\'hui (collège, lycée de telle voie, études supérieures…), relevé dans le compte rendu.'],
        ['PsyEN', 'Psychologue de l\'Éducation nationale, chargé de l\'orientation dans les collèges et les lycées.'],
    ]),
    g('outils', 'Outils et fichiers', [
        ['Apogée', 'Le logiciel de scolarité : n° Apogée de l\'étudiant, exports d\'effectif et de notes.'],
        ['ParcourSup', 'La plateforme de candidature : classement, dossier, note globale.'],
        ['eCandidat, ADIUT', 'Autres voies de candidature (eCandidat ; ADIUT pour les candidats étrangers). HP : hors procédure.'],
        ['PV de jury', 'Le procès-verbal (tableur) du jury, importable comme effectif ou comme notes.'],
        ['Hyperplanning', 'Le logiciel d\'emploi du temps de l\'IUT, comparé dans Service › Comparaison.'],
        ['Brouillon', 'Copie de travail de la répartition annuelle, enregistrée d\'un bloc.'],
        ['Trombinoscope', 'Les photos d\'une promotion, à l\'écran ou en PDF.'],
    ]),
    ];
}
