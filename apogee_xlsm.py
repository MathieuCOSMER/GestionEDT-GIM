"""Remplissage du fichier officiel d'Apogée (classeur « imp_exp » à macros).

Le classeur exporté par Apogée porte ses macros et six boutons (Importer, Exporter,
Contrôle…) dont la scolarité se sert pour renvoyer les notes. openpyxl ne sait pas
réécrire ces boutons : un classeur enregistré par lui les perd. Les notes sont donc
posées directement dans le XML de la feuille ; tout le reste du fichier (macros,
boutons, protection, styles) est recopié octet pour octet."""
import io
import posixpath
import re
import zipfile
from xml.etree import ElementTree
from xml.sax.saxutils import escape

_NS_MAIN = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
_NS_REL = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
_NS_PKG = '{http://schemas.openxmlformats.org/package/2006/relationships}'

_ROW_RE = re.compile(r'<row\b([^>]*?)(?:/>|>(.*?)</row>)', re.S)
_CELL_RE = re.compile(r'<c\b([^>]*?)(?:/>|>(.*?)</c>)', re.S)
_REF_RE = re.compile(r'\br="([A-Z]*)(\d+)"')
_TYPE_RE = re.compile(r'\s+t="[^"]*"')


def lettres(col):
    """Lettres d'une colonne : 1 -> 'A', 27 -> 'AA'."""
    out = ''
    while col:
        col, r = divmod(col - 1, 26)
        out = chr(65 + r) + out
    return out


def _numero(lettres_col):
    n = 0
    for ch in lettres_col:
        n = n * 26 + ord(ch) - 64
    return n


def _partie_feuille(z, titre):
    """Chemin, dans le classeur, du XML de la feuille nommée `titre`."""
    rid = next((s.get(_NS_REL + 'id') for s in
                ElementTree.fromstring(z.read('xl/workbook.xml')).iter(_NS_MAIN + 'sheet')
                if s.get('name') == titre), None)
    cible = next((r.get('Target') for r in
                  ElementTree.fromstring(z.read('xl/_rels/workbook.xml.rels')).iter(_NS_PKG + 'Relationship')
                  if r.get('Id') == rid), None) if rid else None
    if not cible:
        raise ValueError(f'Feuille « {titre} » introuvable dans le classeur')
    return cible.lstrip('/') if cible.startswith('/') else posixpath.normpath(posixpath.join('xl', cible))


def _cellule(attrs, valeur):
    """XML d'une cellule : ses attributs d'origine (dont le style), sa nouvelle valeur."""
    attrs = _TYPE_RE.sub('', attrs.rstrip())
    if isinstance(valeur, str):
        return f'<c{attrs} t="inlineStr"><is><t>{escape(valeur)}</t></is></c>'
    return f'<c{attrs}><v>{valeur!r}</v></c>'


def _ligne(numero, contenu, valeurs):
    """Contenu d'une ligne après écriture de `valeurs` {colonne: valeur}."""
    cellules = {}
    for m in _CELL_RE.finditer(contenu or ''):
        ref = _REF_RE.search(m.group(1))
        if not ref or not ref.group(1):
            raise ValueError(f'Ligne {numero} : cellule sans référence')
        cellules[_numero(ref.group(1))] = (m.group(1), m.group(0))
    for col, val in valeurs.items():
        attrs = cellules[col][0] if col in cellules else f' r="{lettres(col)}{numero}"'
        cellules[col] = (attrs, _cellule(attrs, val))
    return ''.join(xml for _, (_, xml) in sorted(cellules.items()))


def remplir(data, feuille, valeurs):
    """Le classeur `data` (octets) avec les `valeurs` {(ligne, colonne): nombre ou texte}
    posées dans la feuille `feuille`. Les autres cases ne changent pas. ValueError si une
    ligne attendue n'existe pas dans la feuille : mieux vaut aucun fichier qu'un fichier
    où il manque des notes sans le dire."""
    par_ligne = {}
    for (ligne, col), val in valeurs.items():
        par_ligne.setdefault(ligne, {})[col] = val
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        partie = _partie_feuille(z, feuille)
        xml = z.read(partie).decode('utf-8')
        reste = set(par_ligne)

        def ecrire(m):
            ref = _REF_RE.search(m.group(1))
            ligne = int(ref.group(2)) if ref else None
            if ligne not in reste:
                return m.group(0)
            reste.discard(ligne)
            return f'<row{m.group(1)}>{_ligne(ligne, m.group(2), par_ligne[ligne])}</row>'

        xml = _ROW_RE.sub(ecrire, xml)
        if reste:
            raise ValueError('Ligne(s) introuvable(s) dans la feuille : '
                             + ', '.join(str(r) for r in sorted(reste)))
        out = io.BytesIO()
        with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as dest:
            for info in z.infolist():
                dest.writestr(info, xml.encode('utf-8') if info.filename == partie else z.read(info))
    return out.getvalue()
