"""Solveur d'emploi du temps hebdomadaire — programmation linéaire en nombres entiers (PuLP).

Place, semaine par semaine, les heures de la répartition (`weekly_hours`) sur une
grille au pas de 30 min — lundi → vendredi de 8 h à 20 h, samedi de 8 h à 12 h 30,
soirées (après 18 h) et samedi pris en dernier —, puis attribue les salles.
Règles du département : jeudi après-midi (dès 12 h 30) libre pour les FTP, sauf la
semaine d'un jour férié ou d'un pont ; jours fériés et ponts fermés à tous les cours.
Ces jours se définissent par année (app_settings['jours_fermes'], écran « Jours
fériés et ponts ») ; tant que la liste n'est pas enregistrée, les jours fériés
légaux (fixes et mobiles, calculés) sont pris, sans pont.

La modélisation suit celle de flop! (https://framagit.org/flopedt/flopedt) : une
variable binaire « la séance e commence au créneau s », des contraintes dures, et
des préférences pondérées dans l'objectif. Le code est écrit pour GestionEDT :
aucune ligne de flop! (AGPL) n'est reprise, seule la méthode l'est.

Correspondance avec les contraintes de flop! :

  flop!                            ici
  -------------------------------  ---------------------------------------------------
  ScheduleAllCourses               chaque séance placée au plus une fois, forte
                                   pénalité si elle ne l'est pas (signalée en conflit)
  NoSimultaneousAssigneeCourses    un enseignant n'a qu'une séance à la fois
  ConsiderTutorsUnavailability     créneaux indisponibles exclus (teacher_availability)
  MinNonPreferredTutorsSlot        coût des créneaux de priorité > 1
  RespectTutorsMaxTimePerDay       teachers.max_hours_day d'heures de CM/TD par jour
  MinTutorsHalfDays                moins de demi-journées de présence (enseignants)
  TutorsLunchBreak                 pause déjeuner (enseignants)
  NoSimultaneousGroupCourses       pas de chevauchement pour un même groupe d'étudiants
  MinGroupsHalfDays                demi-journées regroupées (étudiants)
  GroupsLunchBreak                 pause déjeuner (étudiants)
  LimitSimultaneousRoomCourses     une salle, une séance ; « STD » = pool de N salles
  ConsiderRoomSorts                salle info fixe (123) préférée à la salle mobile
  ConsiderDependencies             CM avant TD avant TP d'une matière, au jour près
  CourseStartTimeConstraint        heures de début autorisées par durée de séance
  fixed courses / other depts      créneaux déjà posés des années non recalculées
  (règle du département)           espacement d'une matière pour les mêmes étudiants :
                                   pas deux séances le même jour, si possible pas deux
                                   jours de suite — idéal : 2 ou 3 jours d'écart
  (règle du département)           matinée finie à 12 h 30, reprise à 13 h 30 ; TP et PT
                                   dès 8 h seulement si la journée l'exige ; CM et TD le
                                   matin, dès 8 h s'il le faut (pas l'après-midi)
  (règle du département)           PT placés en dernier (resoudre_semaine)

Les poids des préférences (POIDS_DEFAUT) se règlent dans la fenêtre « Générer
l'EDT » (réglage du site « edt_poids », lu par app.py) ou dans la requête (poids).

Conventions de données (celles d'app.py) :
  * formation_type : 0 = FTP, 1 = ALT, 2 = MUT (FTP + ALT ensemble), 3 = autre.
  * Nombre de groupes d'une séance : même règle que `_group_multiplier` d'app.py
    (semestre mutualisé → groupes « promo », sauf TP distincts ; TP8/TP12).
  * TD et TP : une ligne weekly_hours par groupe (group_index) ; CM et PT : une
    seule ligne (groupe 1), rejouée pour chacun de leurs groupes.
  * Séances MUT : groupes mixtes FTP + ALT (chacun prend sa part des deux faces),
    sauf les TP mutualisés à TP communs (semestre mutualisé, TP non distincts),
    dont les `alt_groups` DERNIERS groupes sont les apprentis — même règle que
    /api/repartition (alt_group) dans app.py.
  * Deux groupes d'une même face se chevauchent si leurs parts de l'effectif se
    recouvrent : le groupe g sur n couvre [(g-1)/n, g/n[ (TD1 sur 2 = TP1+TP2 sur 4).
  * teacher_availability.day_of_week : 0 = lundi … 4 = vendredi ; priority 1 = le
    mieux ; available = 0 → indisponible. Dès qu'un enseignant a déclaré des
    créneaux disponibles, le reste de la semaine lui est fermé (« liste de dispos »).
    C'est sa semaine type ; une semaine particulière (teacher_availability_weeks,
    grille complète posée sur une ou plusieurs semaines, comme dans Hyperplanning)
    la remplace cette semaine-là (Donnees.dispos_de).
  * Salles : room_name « STD » = n'importe quelle salle banale (types standard, TD,
    Amphi) ; « 123 » = salle info fixe + salle info mobile, la mobile occupant en
    plus une salle banale ; autre nom = cette salle précise ; vide = pas de salle.

Résolution, semaine par semaine, en deux phases : (1) modèle réduit aux contraintes
dures, qui place le plus d'heures possible ; (2) modèle complet, ce niveau de
placement imposé, qui optimise les préférences en partant de la solution (1).
Une semaine qui a des PT est résolue deux fois (resoudre_semaine) : PT « muets »
(placés après tout le reste, sans préférence), puis CM / TD / TP imposés et PT seuls.
Environ 20 s par semaine chargée avec HiGHS ; une requête s'arrête à `temps_total`
(100 s, gunicorn coupe à 120 s) et renvoie les `semaines_restantes` à relancer.

Utilisation :
  * depuis Flask : POST /api/generate-timetable, corps JSON par ex.
        {"semaines": [46, 47], "annees": [1], "simulation": true}
    (voir lire_reglages pour tous les réglages) ;
  * en ligne de commande, sur une COPIE de base :
        python solveur_edt.py copie.db --semaines 46 47 [--ecrire]
"""

from __future__ import annotations

import json
import math
import re
import time
from collections import defaultdict
from dataclasses import dataclass, field, replace
from datetime import date, timedelta
from fractions import Fraction

try:
    import pulp
except ImportError:  # PuLP absent : app.py retombe sur l'ancien générateur
    pulp = None


JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']
FACES = {0: 'FTP', 1: 'ALT'}
RANG_TYPE = {'CM': 0, 'TD': 1, 'TP': 2}
TYPES_SALLE_BANALE = {'standard', 'td', 'amphi'}
NOMS_HORS_POOL = {'STD', 'SITE'}
SOLVEURS = ('HiGHS', 'PULP_CBC_CMD', 'COIN_CMD', 'GUROBI_CMD')

# Coûts par pas de 30 min, sauf demi-journées (par demi-journée) et ordre (par paire).
# Échelle inspirée de flop! : une séance non placée coûte bien plus que toute préférence.
POIDS_DEFAUT = {
    'non_place': 100.0,             # séance non placée (par 30 min)
    'pref_enseignant': 1.0,         # créneau non préféré (coût normalisé, moyenne 1)
    'demi_journee_enseignant': 3.0,
    'demi_journee_groupe': 1.0,
    'dejeuner': 4.0,                # par 30 min de pause déjeuner manquante
    'salle_info_mobile': 0.5,       # par 30 min passées en salle info mobile
    'ordre_cm_td_tp': 5.0,          # par paire inversée (TD un jour avant son CM, TP avant son TD)
    # Espacement d'une matière pour un même groupe d'étudiants (CM, TD et TP confondus)
    'matiere_meme_jour': 10.0,      # par séance en trop le même jour
    'matiere_lendemain': 3.0,       # par paire de jours consécutifs (lundi puis mardi)
    'matiere_ecart_long': 1.0,      # 4 jours ou plus sans elle entre deux séances (lundi puis vendredi)
    # 18 h → 20 h : possible mais à éviter (demande du 2026-12-03 ; 1 auparavant)
    'soir_samedi': 3.0,             # par 30 min de cours après 18 h ou le samedi (permis, mais en dernier)
    # Heures de la journée (demande du 2026-12-03) : CM et TD le matin ou en début d'après-midi,
    # TP de préférence après les CM / TD de la journée
    'cm_td_tard': 1.0,              # par 30 min de CM ou TD après reg.cm_td_fin (15 h)
    # Toujours favoriser les CM et TD le matin, dès 8 h (demande du 2026-12-11 : des CM finissaient
    # le soir alors que 8 h était libre) : par 30 min de CM ou TD l'après-midi (dès reg.fin_matinee,
    # 12 h 30) ET par partie d'effectif touchée — un CM de toute la promotion pèse autant que les
    # demi-journées et le calage du midi de tous ses groupes, que le matin ne doit plus perdre
    'cm_td_apres_midi': 3.0,
    'tp_avant_cm_td': 0.5,          # par 30 min : TP d'un groupe commencé avant la fin d'un de ses CM / TD du jour
    # Matinée finie à 12 h 30, reprise à 13 h 30 (demande du 2026-12-09) : un TP seul le matin
    # se place de 9 h 30 à 12 h 30 plutôt qu'à 8 h, et s'il reste de la place l'après-midi,
    # 9 h 30 → 12 h 30 puis l'après-midi plutôt que tout le matin dès 8 h et rien l'après-midi
    'cale_midi': 2.0,               # par demi-journée d'un groupe : matin qui ne finit pas à 12 h 30,
                                    # ou après-midi qui ne reprend pas à 13 h 30
    'matin_tot': 1.0,               # par 30 min de TP ou PT avant reg.matin_debut (9 h 30) ; les CM et
                                    # TD en sont exemptés depuis le 2026-12-11 (cm_td_apres_midi)
    # Préférences de placement des promotions par type de séance (Contraintes ›
    # Promotions, demande du 2026-12-04) : par 30 min, niveau 2 = 1, 3 = 2, 4 = 3
    'pref_promo': 1.0,
}
# Ancien nom → nouveau (requêtes ou réglages enregistrés avant le renommage)
POIDS_ALIAS = {'etalement': 'matiere_meme_jour'}
# Poids retirés, ignorés s'ils sont encore enregistrés : « enchainement » lisait
# course_sequences, qu'aucun écran ne remplit (retiré le 2026-12-04)
POIDS_RETIRES = {'enchainement'}

# Poids réglables dans la fenêtre « Optimiser l'EDT » : (clé, libellé, unité, explication).
# « non_place » n'y figure pas : le placement passe toujours avant les préférences
# (phase 1 du calcul, puis niveau imposé à la phase 2), son poids n'y change rien.
POIDS_INFOS = [
    ('matiere_meme_jour', 'Même matière deux fois le même jour', 'par séance en trop',
     "Pour un même groupe d'étudiants, CM, TD et TP confondus. Poids fort : c'est le minimum d'un jour d'écart."),
    ('matiere_lendemain', 'Même matière deux jours de suite', 'par paire de jours',
     "Lundi puis mardi, par exemple. L'idéal est 2 ou 3 jours d'écart."),
    ('matiere_ecart_long', 'Même matière à 4 jours ou plus d’écart', 'par écart',
     'Lundi puis vendredi, sans séance entre les deux.'),
    ('pref_enseignant', "Créneau non préféré d'un enseignant", 'par 30 min',
     'Créneaux de niveau 2 à 4 de sa grille de dispos (coût moyen 1).'),
    ('demi_journee_enseignant', "Demi-journée de présence d'un enseignant", 'par demi-journée',
     'Plus il est fort, plus les cours de chacun sont regroupés.'),
    ('demi_journee_groupe', "Demi-journée de présence d'un groupe", 'par demi-journée',
     'Idem pour les étudiants.'),
    ('dejeuner', 'Pause déjeuner manquante', 'par 30 min', "Moins d'une heure libre entre 12 h et 14 h."),
    ('ordre_cm_td_tp', 'Ordre CM → TD → TP non respecté', 'par paire', 'TD placé un jour avant son CM, TP avant son TD.'),
    ('salle_info_mobile', 'Salle info mobile plutôt que fixe', 'par 30 min', ''),
    ('soir_samedi', 'Cours après 18 h ou le samedi', 'par 30 min', 'Permis, mais à éviter : pris en dernier.'),
    ('cm_td_apres_midi', 'CM ou TD l’après-midi', 'par 30 min après 12 h 30 et par groupe',
     'Les CM et TD se placent le matin, dès 8 h s’il le faut. Compté pour chaque groupe d’étudiants '
     'de la séance : un CM de toute la promotion pèse plus que le confort de chacun de ses groupes.'),
    ('cm_td_tard', 'CM ou TD en fin d’après-midi', 'par 30 min après 15 h',
     'En plus du précédent : à défaut du matin, le début d’après-midi.'),
    ('tp_avant_cm_td', 'TP avant les CM / TD de la journée', 'par 30 min',
     'Pour un même groupe d’étudiants, les TP se placent de préférence après ses CM et TD du jour.'),
    ('cale_midi', 'Matinée finie avant 12 h 30 ou reprise après 13 h 30', 'par demi-journée',
     'Pour un même groupe d’étudiants : ses cours du matin finissent à 12 h 30 (un TP seul le matin '
     'de 9 h 30 à 12 h 30 plutôt qu’à 8 h), ceux de l’après-midi reprennent à 13 h 30.'),
    ('matin_tot', 'TP ou PT avant 9 h 30', 'par 30 min',
     'Commencer à 8 h seulement si la journée l’exige : 9 h 30 → 12 h 30 puis l’après-midi '
     'plutôt que tout le matin dès 8 h et rien l’après-midi. Pas pour les CM et TD, favorisés le matin.'),
    ('pref_promo', 'Créneau non préféré d’une promotion', 'par 30 min',
     'Grilles des CM, TD, TP et PT (Contraintes › Promotions) : « possible » 1, « si besoin » 2, '
     '« dernier recours » 3 ; « indisponible » est interdit.'),
]
POIDS_MAX = 1000.0


# ───────────────────────── outils ─────────────────────────

def solveur_disponible():
    """Nom du premier solveur PuLP utilisable, ou None."""
    if pulp is None:
        return None
    try:
        dispo = set(pulp.listSolvers(onlyAvailable=True))
    except Exception:
        return None
    return next((s for s in SOLVEURS if s in dispo), None)


def _minutes(hhmm):
    h, m = str(hhmm).strip().split(':')[:2]
    return int(h) * 60 + int(m)


def _hhmm(minutes):
    return f'{minutes // 60:02d}:{minutes % 60:02d}'


def _rows(db, sql, args=()):
    cur = db.execute(sql, args)
    noms = [c[0] for c in cur.description]
    return [dict(zip(noms, r)) for r in cur.fetchall()]


def _table_existe(db, nom):
    return db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (nom,)).fetchone() is not None


def _norm_type(tt):
    return (tt or '').upper().replace(' ', '')


def _par_groupe(tt):
    """TD et TP : une ligne de répartition par groupe (cf. app._placed_by_group)."""
    tt = _norm_type(tt)
    return tt.startswith('TP') or tt == 'TD'


def _nb_groupes(sg, mut, separes, sem, ft, tt, tp_type, demut=False):
    """Nombre de groupes d'une séance — même règle que app._group_multiplier (une matière
    démutualisée dans un semestre mutualisé, `demut`, garde les groupes de sa face ; de
    même les TD / TP distincts FTP / ALT, `separes` : {(semestre, 'TD' | 'TP')})."""
    tt = _norm_type(tt)
    if tt == 'CM':
        return 1
    if sem in mut and (sem, 'TP' if tt.startswith('TP') else tt) not in separes and not (demut and ft in (0, 1)):
        ft = 2
    groupes = sg.get((sem, ft))
    if not groupes:
        return 1
    if tt.startswith('TP'):
        tt = 'TP8' if _norm_type(tp_type) == 'TP8' else 'TP'
    return max(1, int(groupes.get(tt) or 1))


def _norm_salle(nom):
    nom = (nom or '').strip().upper()
    return (nom.lstrip('0') or nom) if nom.isdigit() else nom


# ───────────────────────── réglages ─────────────────────────

@dataclass
class Reglages:
    semaines: list
    debut: int = 8 * 60
    fin: int = 20 * 60           # lundi → vendredi, 8 h → 20 h
    pas: int = 30
    jours: list = field(default_factory=lambda: [0, 1, 2, 3, 4, 5])
    samedi_fin: int = 12 * 60 + 30   # samedi : le matin seulement, 8 h → 12 h 30
    soiree: int = 18 * 60            # au-delà : créneau permis mais pénalisé (poids soir_samedi)
    cm_td_fin: int = 15 * 60         # CM / TD au-delà : pénalisés (poids cm_td_tard) — matin ou début d'après-midi
    fin_matinee: int = 12 * 60 + 30  # fin souhaitée des cours du matin (poids cale_midi ; reprise : apres_midi)
    matin_debut: int = 9 * 60 + 30   # cours avant : pénalisés (poids matin_tot)
    jeudi_ftp_libre: int | None = 12 * 60 + 30   # jeudi après-midi libre pour les FTP à partir de…
    feries: bool = True              # jours fériés et ponts fermés ; leur semaine rouvre le jeudi après-midi
    annee_universitaire: str = ''    # « 2026-2027 » : dates des semaines (jours fériés)
    dejeuner: tuple | None = (12 * 60, 14 * 60, 60)   # (début, fin, minutes libres)
    temps_max: float = 20.0      # secondes par semaine (au-delà, gain constaté nul)
    temps_total: float = 100.0   # budget de la requête (gunicorn coupe à 120 s)
    ecart: float = 0.02          # écart relatif toléré à l'optimum
    dispos_exclusives: bool = True
    nb_salles_std: int | None = None
    salle_info: str = '123'
    capacite_info: int = 2
    annees: set | None = None
    debuts: set | None = None    # heures de début imposées (minutes) ; None = grille par durée
    grille_libre: bool = False   # True : début possible à chaque pas (modèle bien plus lourd)
    apres_midi: int = 13 * 60 + 30
    blocages: list = field(default_factory=list)
    simulation: bool = False
    solveur: str | None = None
    poids: dict = field(default_factory=lambda: dict(POIDS_DEFAUT))

    @property
    def nb_pas(self):
        return (self.fin - self.debut) // self.pas

    def debuts_pour(self, lon):
        """Pas de début autorisés pour une séance de `lon` pas (CourseStartTimeConstraint de flop!).

        Par défaut, les séances d'une même durée s'enchaînent depuis le début de la
        matinée, à rebours depuis la fin souhaitée de la matinée (12 h 30 : un TP de
        3 h peut aller de 9 h 30 à 12 h 30), depuis le début de l'après-midi, ou à
        rebours depuis la fin de journée ; une séance du matin finit au plus tard à
        l'heure qui laisse la pause déjeuner libre. Restreindre les débuts rend le
        modèle bien plus facile à résoudre qu'une grille où tout chevauche tout."""
        U, dur = self.nb_pas, lon * self.pas
        if self.debuts is not None:
            return {u for u in range(U - lon + 1) if self.debut + u * self.pas in self.debuts}
        if self.grille_libre:
            return set(range(U - lon + 1))
        fin_matin = self.dejeuner[0] + (self.dejeuner[1] - self.dejeuner[0] - self.dejeuner[2]) \
            if self.dejeuner else self.apres_midi
        minutes = set()
        m = self.debut
        while m + dur <= fin_matin:
            minutes.add(m)
            m += dur
        if self.fin_matinee <= fin_matin:
            m = self.fin_matinee - dur
            while m >= self.debut:
                minutes.add(m)
                m -= dur
        m = self.apres_midi
        while m + dur <= self.fin:
            minutes.add(m)
            m += dur
        m = self.fin - dur
        while m >= self.apres_midi:
            minutes.add(m)
            m -= dur
        if not minutes:              # séance très longue : à défaut, n'importe quel pas
            return set(range(U - lon + 1))
        return {(m - self.debut) // self.pas for m in minutes
                if (m - self.debut) % self.pas == 0 and 0 <= (m - self.debut) // self.pas <= U - lon}


def lire_poids(poids):
    """Poids valides {clé: float} d'après un dict (anciens noms acceptés) ; ValueError sinon."""
    if not isinstance(poids, dict):
        raise ValueError('poids : objet {nom: valeur} attendu')
    out = {}
    for cle, val in poids.items():
        cle = POIDS_ALIAS.get(cle, cle)
        if cle in POIDS_RETIRES:
            continue
        if cle not in POIDS_DEFAUT:
            raise ValueError(f'Poids inconnu : {cle}')
        try:
            v = float(val)
        except (TypeError, ValueError):
            raise ValueError(f'Poids {cle} : nombre attendu') from None
        if not (0 <= v <= POIDS_MAX):     # rejette aussi NaN
            raise ValueError(f'Poids {cle} : entre 0 et {POIDS_MAX:g}')
        out[cle] = v
    return out


def lire_reglages(data):
    """Construit les réglages depuis le JSON de la requête (clés FR, alias EN)."""
    data = data or {}
    g = lambda *cles, defaut=None: next((data[c] for c in cles if data.get(c) is not None), defaut)
    try:
        reg = Reglages(semaines=[int(w) for w in g('semaines', 'weeks', defaut=[])])
        reg.debut = _minutes(g('debut', 'day_start', defaut='08:00'))
        reg.fin = _minutes(g('fin', 'day_end', defaut='20:00'))
        reg.pas = int(g('pas', defaut=30))
        reg.jours = sorted({int(j) for j in g('jours', defaut=[0, 1, 2, 3, 4, 5])})
        reg.samedi_fin = _minutes(g('samedi_fin', defaut='12:30'))
        reg.soiree = _minutes(g('soiree', defaut='18:00'))
        reg.cm_td_fin = _minutes(g('cm_td_fin', defaut='15:00'))
        reg.fin_matinee = _minutes(g('fin_matinee', defaut='12:30'))
        reg.matin_debut = _minutes(g('matin_debut', defaut='09:30'))
        jeudi = data.get('jeudi_ftp_libre', '12:30')
        reg.jeudi_ftp_libre = None if jeudi in (None, False, '') else _minutes('12:30' if jeudi is True else jeudi)
        reg.feries = bool(g('feries', defaut=True))
        reg.annee_universitaire = str(g('annee_universitaire', defaut=''))
        dej = data.get('pause_dejeuner', 'defaut')
        if dej is None or dej is False:
            reg.dejeuner = None
        elif isinstance(dej, dict):
            reg.dejeuner = (_minutes(dej.get('debut', '12:00')), _minutes(dej.get('fin', '14:00')),
                            int(dej.get('libre', 60)))
        reg.temps_max = float(g('temps_max', defaut=20))
        reg.temps_total = float(g('temps_total', defaut=100))
        reg.ecart = float(g('ecart', defaut=0.02))
        reg.dispos_exclusives = bool(g('dispos_exclusives', defaut=True))
        if g('nb_salles_std') is not None:
            reg.nb_salles_std = int(g('nb_salles_std'))
        reg.salle_info = str(g('salle_info', defaut='123'))
        reg.capacite_info = int(g('capacite_info', defaut=2))
        if g('annees'):
            reg.annees = {int(a) for a in g('annees')}
        if g('debuts') == 'tous':
            reg.grille_libre = True
        elif g('debuts'):
            reg.debuts = {_minutes(h) for h in g('debuts')}
        reg.apres_midi = _minutes(g('apres_midi', defaut='13:30'))
        reg.blocages = list(g('blocages', defaut=[]))
        reg.simulation = bool(g('simulation', 'dry_run', defaut=False))
        reg.solveur = g('solveur')
        reg.poids.update(lire_poids(g('poids', defaut={}) or {}))
    except (TypeError, ValueError, AttributeError) as e:
        raise ValueError(f'Réglage invalide : {e}') from e
    if reg.pas not in (5, 10, 15, 20, 30, 60) or reg.fin <= reg.debut or (reg.fin - reg.debut) % reg.pas:
        raise ValueError('Grille horaire invalide (début, fin et pas en minutes)')
    if not reg.jours or not set(reg.jours) <= set(range(6)):
        raise ValueError('Jours invalides (0 = lundi … 5 = samedi)')
    if reg.solveur and reg.solveur not in SOLVEURS:
        raise ValueError(f'Solveur inconnu : {reg.solveur}')
    return reg


# ───────────────────────── données ─────────────────────────

@dataclass
class Evenement:
    """Une séance à placer dans la semaine (le « Course » de flop!)."""
    idx: int
    session_id: int
    course_id: int
    code: str
    type: str
    formation: int
    annee: int
    groupe: int
    nb_groupes: int
    rang: int               # k-ième séance de ce (session, groupe) dans la semaine
    lon: int                # durée en pas
    enseignant: int | None
    salle: tuple | None     # ('STD',) | ('INFO',) | ('R', room_id) | ('X', nom)
    public: tuple           # ((annee, face, part_min, part_max), …)
    semestre: str = ''
    # Cours gardé à sa place (timetable_slots.fige) : (jour, pas) imposé, et sa salle
    fixe: tuple | None = None
    salle_fixe: int | None = None
    origine: str | None = None      # 'hp' : repris d'Hyperplanning à l'import de son EDT ; 'manuel' : placé à la main
    hp_pos: tuple | None = None     # (jour, 'HH:MM') : sa place dans Hyperplanning (cours repris, même déplacé)
    # Cours figé hors de la grille du calcul (posé à 5 min près dans le Planning, repris
    # d'Hyperplanning) : (début, fin) en minutes, réécrits tels quels ; pour le calcul, il
    # occupe tous les pas qu'il touche (`lon` les couvre)
    exact: tuple | None = None
    duree_pas: float | None = None  # sa vraie durée, en pas (pas forcément entière)

    @property
    def charge(self):
        """Durée comptée dans les heures de la journée de l'enseignant, en pas : la vraie
        pour un cours figé hors grille (`lon` couvre tous les pas qu'il touche)."""
        return self.lon if self.duree_pas is None else self.duree_pas
    # Étudiants qui suivent la séance (inscriptions, d'après Promotions › Groupes), si les
    # listes le disent ; None : on ne sait pas, ses parts d'effectif (`public`) font foi
    etudiants: frozenset | None = None

    @property
    def libelle(self):
        g = f' gr{self.groupe}' if self.nb_groupes > 1 else ''
        return f'{self.code} {self.type}{g}'


class Donnees:
    """Tout ce qui ne dépend pas de la semaine, lu une fois."""

    def __init__(self, db, reg):
        self.reg = reg
        self.enseignants = {r['id']: r for r in _rows(db, 'SELECT id, name, max_hours_day, status FROM teachers')}
        self.salles = _rows(db, 'SELECT id, name, room_type FROM rooms')
        self.salle_par_nom = {_norm_salle(s['name']): s for s in self.salles}
        self.pool_std = [s for s in self.salles
                         if (s['room_type'] or '').strip().lower() in TYPES_SALLE_BANALE
                         and _norm_salle(s['name']) not in NOMS_HORS_POOL]
        ordre = {'td': 0, 'standard': 1, 'amphi': 2}
        self.pool_std.sort(key=lambda s: (ordre.get((s['room_type'] or '').strip().lower(), 3), s['name']))
        self.nb_std = reg.nb_salles_std if reg.nb_salles_std is not None else len(self.pool_std)
        self.id_pool_std = {s['id'] for s in self.pool_std}
        self.salle_info = self.salle_par_nom.get(_norm_salle(reg.salle_info))

        self.sg = {}
        if _table_existe(db, 'semester_groups'):
            for r in _rows(db, 'SELECT * FROM semester_groups'):
                self.sg[(r['semester_code'], r['formation_type'])] = {
                    'TD': r.get('td_groups'), 'TP': r.get('tp_groups'), 'TP8': r.get('tp8_groups'),
                    'PT': r.get('pt_groups'),
                    'ALT': r.get('alt_groups') if r.get('alt_groups') is not None else 1}
        # semestres mutualisés ; types distincts FTP / ALT (Promotions › Groupes) d'un semestre
        # mutualisé ou des matières mutualisées d'un autre : {(semestre, 'TD' | 'TP')}
        self.mut, self.separes = set(), set()
        self.faces_groupes = {}          # {séance: {groupe: faces de ses étudiants}}, cf. lire_listes
        # matières démutualisées dans un semestre mutualisé (courses.demutualisee) : groupes de leur face
        try:
            self.demut = {r['id'] for r in _rows(db, 'SELECT id FROM courses WHERE COALESCE(demutualisee, 0) = 1')}
        except Exception:                # base d'avant la colonne
            self.demut = set()
        for r in _rows(db, 'SELECT * FROM semesters'):
            if r.get('mutualized'):
                self.mut.add(r['code'])
            if r.get('tp_separate') is None or r.get('tp_separate'):
                self.separes.add((r['code'], 'TP'))
            if r.get('td_separate'):
                self.separes.add((r['code'], 'TD'))

        self.gt = defaultdict(dict)
        if _table_existe(db, 'course_group_teachers'):
            for r in _rows(db, 'SELECT course_session_id, group_index, teacher_id FROM course_group_teachers'):
                if r['teacher_id']:
                    self.gt[r['course_session_id']][r['group_index']] = r['teacher_id']

        lignes = defaultdict(list)
        if _table_existe(db, 'teacher_availability'):
            for r in _rows(db, 'SELECT * FROM teacher_availability'):
                lignes[r['teacher_id']].append(r)
        self.dispos = {tid: self._dispos(lignes.get(tid, [])) for tid in self.enseignants}
        # Semaines particulières (grille complète de la semaine, qui remplace la
        # semaine type) : lues ici, converties à la demande (dispos_de)
        self.grilles_semaine = {}
        if _table_existe(db, 'teacher_availability_weeks'):
            self.grilles_semaine = {(r['teacher_id'], r['week_number']): r['grille'] for r in _rows(
                db, 'SELECT teacher_id, week_number, grille FROM teacher_availability_weeks')
                if r['teacher_id'] in self.enseignants}
        self._dispos_sem = {}
        # Indisponibilités importées d'Hyperplanning (même format de grille) : l'import les
        # peint en rouge dans la grille de l'enseignant, et c'est cette grille qui compte
        # (une zone repeinte depuis par l'enseignant ou l'administration n'est plus fermée).
        # Gardées pour mémoire seulement (depuis le 2026-12-04)
        self.grilles_hp = {}
        if _table_existe(db, 'teacher_availability_hp'):
            self.grilles_hp = {(r['teacher_id'], r['week_number']): r['grille'] for r in _rows(
                db, 'SELECT teacher_id, week_number, grille FROM teacher_availability_hp')
                if r['teacher_id'] in self.enseignants and '0' in (r['grille'] or '')}
        # Cours d'Hyperplanning que l'appli ne place pas (autres départements, cours GIM
        # sans séance correspondante…), lus dans son export iCal : ils occupent leurs
        # enseignants cette semaine-là — {(enseignant, semaine): [(jour, début, fin)]}. Les
        # lignes d'un cours repris dans l'EDT (nature 'repris' / 'matiere') ne bloquent
        # rien : c'est le cours de l'EDT qui compte.
        self.occupe_hp = defaultdict(list)
        if _table_existe(db, 'teacher_busy_hp'):
            cols = {r[1] for r in db.execute('PRAGMA table_info(teacher_busy_hp)').fetchall()}
            ou = " WHERE COALESCE(nature, '') NOT IN ('repris', 'matiere')" if 'nature' in cols else ''
            for r in _rows(db, 'SELECT teacher_id, week_number, day_of_week, start_time, end_time '
                               'FROM teacher_busy_hp' + ou):
                if r['teacher_id'] in self.enseignants:
                    self.occupe_hp[(r['teacher_id'], r['week_number'])].append(
                        (int(r['day_of_week']), _minutes(r['start_time']), _minutes(r['end_time'])))

        debut_annee = 36
        if _table_existe(db, 'app_settings'):
            r = db.execute("SELECT value FROM app_settings WHERE key='academic_start_week'").fetchone()
            if r and str(r[0]).isdigit():
                debut_annee = int(r[0])
        self.debut_annee = debut_annee
        # Année universitaire (dates des semaines) : réglage, sinon nom du fichier de base
        self.annee_univ = reg.annee_universitaire
        if not re.match(r'^\d{4}-\d{4}$', self.annee_univ or ''):
            fichier = next((r[2] for r in db.execute('PRAGMA database_list').fetchall() if r[1] == 'main'), '') or ''
            m = re.search(r'(\d{4})-(\d{4})', fichier.replace('\\', '/').rsplit('/', 1)[-1])
            self.annee_univ = m.group(0) if m else ''
        # Jours fériés et ponts de l'année : {date: libellé}, ou None (liste pas encore définie)
        liste = lire_jours_fermes(db)
        self.jours_fermes = None if liste is None else {
            date.fromisoformat(j['date']): j['libelle'] or ('pont' if j['type'] == 'pont' else 'férié')
            for j in liste}
        self.vacances = lire_vacances(db)      # semaines de vacances : aucun cours ne s'y place

        # Contraintes des promotions (Service › Contraintes › Promotions) :
        # {(année, face): {'bornes': (début, fin) | None, 'dejeuner': (début, fin, libre) | None
        # si la promotion n'en a pas, absent = réglage du calcul}} et grilles de préférence
        # par type de séance {(année, face, type, semaine | 0): grille}
        self.timing = {}
        if _table_existe(db, 'promo_timing'):
            for r in _rows(db, 'SELECT * FROM promo_timing'):
                t = {}
                if r.get('debut') or r.get('fin'):
                    t['bornes'] = (_minutes(r.get('debut') or '08:00'), _minutes(r.get('fin') or '20:00'))
                if any(r.get(k) is not None for k in ('dej_debut', 'dej_fin', 'dej_libre')):
                    libre = 60 if r.get('dej_libre') is None else int(r['dej_libre'])
                    t['dejeuner'] = (_minutes(r.get('dej_debut') or '12:00'), _minutes(r.get('dej_fin') or '14:00'),
                                     libre) if libre > 0 else None
                self.timing[(int(r['year_group']), str(r['formation']).upper())] = t
        self.grilles_promo = {}
        if _table_existe(db, 'promo_timing_grilles'):
            self.grilles_promo = {(int(r['year_group']), str(r['formation']).upper(), str(r['type']).upper(),
                                   int(r['week_number'])): r['grille']
                                  for r in _rows(db, 'SELECT * FROM promo_timing_grilles')}
        self._pref_promo = {}

    def en_vacances(self, public, semaine):
        """Promotions du public en vacances cette semaine : ['BUT1 FTP', …]."""
        return [f'BUT{an} {face}' for an, face in sorted({(p[0], p[1]) for p in public}, key=str)
                if semaine in self.vacances.get((an, face), ())]

    def pref_promo(self, an, face, tt, semaine):
        """(créneaux interdits, coût par créneau) d'un type de séance pour la promotion
        cette semaine : sa grille propre s'il y en a une, sinon sa semaine type, et les
        horaires de la promotion (rien avant le début ni après la fin des cours). Coût par
        pas : niveau − 1 (préféré 0, possible 1, si besoin 2, dernier recours 3)."""
        tt = 'TP' if _norm_type(tt).startswith('TP') else _norm_type(tt)
        cle = (an, face, tt, semaine)
        if cle in self._pref_promo:
            return self._pref_promo[cle]
        reg = self.reg
        interdit, cout = set(), {}
        bornes = (self.timing.get((an, face)) or {}).get('bornes')
        if bornes:
            for d in reg.jours:
                for u in range(reg.nb_pas):
                    m = reg.debut + u * reg.pas
                    if m < bornes[0] or m + reg.pas > bornes[1]:
                        interdit.add((d, u))
        g = self.grilles_promo.get((an, face, tt, semaine)) or self.grilles_promo.get((an, face, tt, 0))
        if g:
            for d in reg.jours:
                for u in range(reg.nb_pas):
                    m0, m1 = reg.debut + u * reg.pas, reg.debut + (u + 1) * reg.pas
                    # demi-heures de la grille que touche le pas : la plus contrainte compte
                    niv = [g[d * GRILLE_U + k] for k in range(GRILLE_U)
                           if GRILLE_DEBUT + k * GRILLE_PAS < m1 and GRILLE_DEBUT + (k + 1) * GRILLE_PAS > m0
                           and d * GRILLE_U + k < len(g) and g[d * GRILLE_U + k] in '01234']
                    if '0' in niv:
                        interdit.add((d, u))
                    elif niv and max(niv) > '1':
                        cout[(d, u)] = float(int(max(niv)) - 1)
        self._pref_promo[cle] = (interdit, cout)
        return interdit, cout

    def dejeuner_promo(self, an, face):
        """Pause repas de la promotion (début, fin, minutes libres), None sans pause, ou
        le réglage du calcul si elle n'en a pas défini."""
        t = self.timing.get((an, face)) or {}
        return t['dejeuner'] if 'dejeuner' in t else self.reg.dejeuner

    def _dispos(self, lignes):
        """(créneaux interdits, coût par créneau, dispos saisies ?) d'un enseignant.

        Coût normalisé comme dans flop! : 0 sur les créneaux de meilleure priorité,
        1 en moyenne sur les autres (une priorité plus mauvaise coûte davantage)."""
        reg = self.reg
        if not lignes:
            return set(), {}, False
        lis = [(int(l['day_of_week']), _minutes(l['start_time']), _minutes(l['end_time']),
                int(l['available'] if l['available'] is not None else 1),
                int(l['priority'] or 1)) for l in lignes]
        indispo = [l for l in lis if not l[3]]
        dispo = [l for l in lis if l[3]]
        exclusif = reg.dispos_exclusives and bool(dispo)
        pire = max((l[4] for l in dispo), default=1)
        interdit, prio = set(), {}
        for d in reg.jours:
            for u in range(reg.nb_pas):
                t0 = reg.debut + u * reg.pas
                t1 = t0 + reg.pas
                if any(j == d and s < t1 and e > t0 for j, s, e, _, _ in indispo):
                    interdit.add((d, u))
                    continue
                touche = [l for l in dispo if l[0] == d and l[1] < t1 and l[2] > t0]
                fin_couverte = t0
                for _, s, e, _, _ in sorted(touche, key=lambda l: l[1]):
                    if s <= fin_couverte:
                        fin_couverte = max(fin_couverte, e)
                if fin_couverte >= t1:
                    prio[(d, u)] = max(l[4] for l in touche)
                elif exclusif:
                    interdit.add((d, u))
                else:
                    prio[(d, u)] = pire + 1
        cout = {}
        if prio:
            meilleure = min(prio.values())
            autres = [p for p in prio.values() if p > meilleure]
            if autres:
                moyenne = sum(autres) / len(autres)
                cout = {k: (p - meilleure) / (moyenne - meilleure) for k, p in prio.items() if p > meilleure}
        return interdit, cout, True

    def dispos_de(self, tid, semaine):
        """(créneaux interdits, coût par créneau, dispos saisies ?) de l'enseignant
        pour cette semaine : sa grille propre s'il en a une, sinon sa semaine type (les
        indisponibilités importées d'Hyperplanning y sont peintes en rouge, modifiables) ;
        ses cours d'Hyperplanning que l'appli ne place pas (iCal) s'y ajoutent."""
        cle = (tid, semaine)
        if cle in self._dispos_sem:
            return self._dispos_sem[cle]
        g = self.grilles_semaine.get(cle)
        res = self.dispos[tid] if g is None else self._dispos(lignes_grille(g))
        occupe = self.occupe_hp.get(cle)
        if occupe:
            reg = self.reg
            ferme = {(d, u) for d in reg.jours for u in range(reg.nb_pas)
                     if any(j == d and s < reg.debut + (u + 1) * reg.pas and f > reg.debut + u * reg.pas
                            for j, s, f in occupe)}
            res = (res[0] | ferme, res[1], res[2])
        self._dispos_sem[cle] = res
        return res

    def a_des_dispos(self, tid):
        """Semaine type ou au moins une semaine particulière saisie."""
        return self.dispos[tid][2] or any(t == tid for t, _ in self.grilles_semaine)

    def salle_de(self, nom):
        n = _norm_salle(nom)
        if not n or n == 'SITE':
            return None
        if n == 'STD':
            return ('STD',) if self.nb_std else None
        if self.salle_info and n == _norm_salle(self.salle_info['name']):
            return ('INFO',)
        s = self.salle_par_nom.get(n)
        return ('R', s['id']) if s else ('X', n)

    def lire_listes(self, etudiants):
        """Faces (FTP, ALT) des étudiants de chaque groupe d'après Promotions › Groupes
        (`etudiants` : {'seances': {(séance, groupe): inscriptions}, 'faces': {inscription:
        face}}) : un TD mutualisé sans alternant n'est alors que FTP (cf. `public`)."""
        faces = (etudiants or {}).get('faces') or {}
        self.faces_groupes = defaultdict(dict)
        for (sid, g), ids in ((etudiants or {}).get('seances') or {}).items():
            if g:
                self.faces_groupes[sid][g] = {faces.get(i) for i in ids} & {'FTP', 'ALT'}

    def _public_listes(self, annee, sid, g, n):
        """Public du groupe g d'une séance mutualisée à n groupes d'après les listes : les
        faces qu'il compte, chacune répartie entre les seuls groupes qui en ont. None si un
        des groupes n'a pas sa liste."""
        fg = self.faces_groupes.get(sid) or {}
        if n < 2 or not all(fg.get(k) for k in range(1, n + 1)):
            return None
        out = []
        for face in ('FTP', 'ALT'):
            avec = [k for k in range(1, n + 1) if face in fg[k]]
            if g in avec:
                j = avec.index(g)
                out.append((annee, face, Fraction(j, len(avec)), Fraction(j + 1, len(avec))))
        return tuple(out)

    def public(self, annee, ft, g, n, sem, tt='', sid=None):
        """Part de l'effectif concernée : ((annee, face, min, max), …). `sid` : la séance,
        pour lire ses groupes dans les listes d'étudiants (`lire_listes`)."""
        part = (Fraction(g - 1, n), Fraction(g, n))
        if ft in FACES:
            return ((annee, FACES[ft], *part),)
        if ft == 2:
            # TP mutualisé à TP communs (semestre mutualisé, ou matière mutualisée d'un autre
            # semestre) : les apprentis occupent les DERNIERS groupes
            # (cf. app.py, /api/repartition : is_common_mut / alt_group)
            if _norm_type(tt).startswith('TP') and (sem, 'TP') not in self.separes and n > 1:
                k_alt = max(0, min(int((self.sg.get((sem, 2)) or {}).get('ALT') or 0), n))
                n_ftp = n - k_alt
                if g <= n_ftp:
                    return ((annee, 'FTP', Fraction(g - 1, n_ftp), Fraction(g, n_ftp)),)
                j = g - n_ftp
                return ((annee, 'ALT', Fraction(j - 1, k_alt), Fraction(j, k_alt)),)
            # CM / TD / PT mutualisés (et TP MUT distincts) : les faces que les listes d'étudiants
            # donnent à ce groupe, sinon groupes mixtes FTP + ALT
            p = self._public_listes(annee, sid, g, n) if sid is not None else None
            if p:
                return p
            return ((annee, 'FTP', *part), (annee, 'ALT', *part))
        return ((annee, f'AUTRE{ft}', Fraction(0), Fraction(1)),)


# Grille d'une semaine particulière (teacher_availability_weeks, cf. app.py _DSP_*) :
# 6 jours × 24 demi-heures depuis 8 h, un caractère par demi-heure ('0' indisponible,
# '1' … '4' niveau de préférence, '.' fermé — samedi après-midi).
GRILLE_DEBUT, GRILLE_PAS, GRILLE_U = 8 * 60, 30, 24


def lignes_grille(g):
    """Grille → lignes au format de teacher_availability (demi-heures voisines de même
    niveau fusionnées), pour Donnees._dispos."""
    out = []
    for j in range(len(g) // GRILLE_U):
        u = 0
        while u < GRILLE_U:
            c = g[j * GRILLE_U + u]
            v = u + 1
            while v < GRILLE_U and g[j * GRILLE_U + v] == c:
                v += 1
            if c in '01234':
                out.append({'day_of_week': j, 'start_time': _hhmm(GRILLE_DEBUT + u * GRILLE_PAS),
                            'end_time': _hhmm(GRILLE_DEBUT + v * GRILLE_PAS),
                            'available': 0 if c == '0' else 1, 'priority': int(c) or 1})
            u = v
    return out


def _filtre_annees(reg, alias='s'):
    if not reg.annees:
        return '', ()
    return f' AND {alias}.year_group IN ({",".join("?" * len(reg.annees))})', tuple(sorted(reg.annees))


# Lignes DS / AaR d'une matière (app.py, _LIGNES_AAR) : le calcul ne les place pas — les DS
# se posent dans Hyperplanning ; ceux qui sont posés restent à leur place (cours_figes)
TYPES_HORS_CALCUL = ('DS', 'AAR')


def evenements_semaine(db, don, semaine, avert, hors_calcul=False):
    """Découpe la répartition d'une semaine en séances à placer ; les lignes DS / AaR
    seulement avec hors_calcul (Comparaison : ce que la répartition prévoit)."""
    reg = don.reg
    filtre, args = _filtre_annees(reg)
    lignes = _rows(db, f'''
        SELECT cs.id AS sid, cs.course_id, cs.teacher_id, cs.formation_type, cs.teaching_type,
               cs.slot_duration, cs.room_name, c.code, c.tp_type, s.code AS sem, s.year_group,
               wh.group_index, wh.hours
        FROM weekly_hours wh
        JOIN course_sessions cs ON cs.id = wh.course_session_id
        JOIN courses c ON c.id = cs.course_id
        JOIN semesters s ON s.id = c.semester_id
        WHERE wh.week_number = ? AND wh.hours > 0{filtre}
          AND NOT (c.name LIKE 'AaR%' OR c.name LIKE 'Aide à la réussite%')   -- hors répartition (app.py)
        ORDER BY cs.id, wh.group_index''', (semaine, *args))
    evts = []
    for r in lignes:
        tt = _norm_type(r['teaching_type'])
        if tt in TYPES_HORS_CALCUL and not hors_calcul:
            continue
        ft = r['formation_type'] if r['formation_type'] is not None else 0
        n = _nb_groupes(don.sg, don.mut, don.separes, r['sem'], ft, tt, r['tp_type'], r['course_id'] in don.demut)
        gi = int(r['group_index'] or 1)
        if _par_groupe(tt):
            if gi > n:
                # groupe au-delà de ceux que le semestre déclare (Promotions › Groupes) : la
                # Répartition Calendaire ne l'affiche plus, ses heures ne comptent pas (ex. le
                # groupe des apprentis resté sur la séance FTP quand les TP sont devenus distincts)
                avert.append(f'S{semaine} · {r["code"]} {tt} gr{gi} : groupe que le semestre ne déclare plus '
                             f'({n} groupe{"s" if n > 1 else ""}), heures ignorées')
                continue
            groupes = [gi]
        elif gi != 1:
            continue          # CM / PT : seul le groupe 1 porte le placement
        else:
            groupes = range(1, n + 1)
        duree = float(r['slot_duration'] or 1.5)
        heures = float(r['hours'])
        nb = int(math.floor(heures / duree + 1e-6))
        durees = [duree] * nb
        reste = round(heures - nb * duree, 4)
        if reste * 60 >= reg.pas - 1e-6:
            durees.append(reste)
        for g in groupes:
            nn = max(n, g)
            ens = don.gt.get(r['sid'], {}).get(g, r['teacher_id'])
            if ens is not None and ens not in don.enseignants:
                ens = None
            for k, h in enumerate(durees):
                lon = round(h * 60 / reg.pas)
                if lon <= 0:
                    continue
                if abs(lon * reg.pas - h * 60) > 1:
                    avert.append(f'S{semaine} · {r["code"]} {tt} : {h} h arrondi à {lon * reg.pas} min')
                if lon > reg.nb_pas:
                    avert.append(f'S{semaine} · {r["code"]} {tt} : séance de {h} h plus longue que la journée')
                    continue
                evts.append(Evenement(
                    idx=len(evts), session_id=r['sid'], course_id=r['course_id'], code=r['code'], type=tt,
                    formation=ft, annee=r['year_group'], groupe=g, nb_groupes=nn, rang=k, lon=lon,
                    enseignant=ens, salle=don.salle_de(r['room_name']),
                    public=don.public(r['year_group'], ft, g, nn, r['sem'], tt, r['sid']), semestre=r['sem']))
    return evts


def catalogue_seances(db, don):
    """Toutes les séances de l'année, sans regarder la Répartition Calendaire : une par
    (séance, groupe), avec l'enseignant du groupe, la durée de séance, le public — les
    mêmes que celles que `evenements_semaine` découpe semaine par semaine (groupes
    déclarés seulement, aide à la réussite exclue). Sert à reprendre l'EDT
    d'Hyperplanning tel qu'il est (app.py, import iCal), et à garder à sa place un
    cours figé que la répartition de sa semaine ne prévoit pas (`appliquer_figes`).
    -> {(séance, groupe): Evenement} (rang 0, lon = durée de séance)."""
    reg = don.reg
    lignes = _rows(db, '''
        SELECT cs.id AS sid, cs.course_id, cs.teacher_id, cs.formation_type, cs.teaching_type,
               cs.slot_duration, cs.room_name, c.code, c.tp_type, s.code AS sem, s.year_group
        FROM course_sessions cs
        JOIN courses c ON c.id = cs.course_id
        JOIN semesters s ON s.id = c.semester_id
        WHERE (cs.nb_sessions > 0 OR cs.total_hours > 0 OR UPPER(cs.teaching_type) IN ('DS', 'AAR'))
          AND NOT (c.name LIKE 'AaR%' OR c.name LIKE 'Aide à la réussite%')
        ORDER BY cs.id''')
    out = {}
    for r in lignes:
        tt = _norm_type(r['teaching_type'])
        if not tt:
            continue
        ft = r['formation_type'] if r['formation_type'] is not None else 0
        n = _nb_groupes(don.sg, don.mut, don.separes, r['sem'], ft, tt, r['tp_type'], r['course_id'] in don.demut)
        lon = max(1, round(float(r['slot_duration'] or 1.5) * 60 / reg.pas))
        for g in range(1, n + 1):
            ens = don.gt.get(r['sid'], {}).get(g, r['teacher_id'])
            if ens is not None and ens not in don.enseignants:
                ens = None
            out[(r['sid'], g)] = Evenement(
                idx=len(out), session_id=r['sid'], course_id=r['course_id'], code=r['code'], type=tt,
                formation=ft, annee=r['year_group'], groupe=g, nb_groupes=n, rang=0, lon=lon,
                enseignant=ens, salle=don.salle_de(r['room_name']),
                public=don.public(r['year_group'], ft, g, n, r['sem'], tt, r['sid']), semestre=r['sem'])
    return out


def cours_figes(db, reg, semaine):
    """Cours de la semaine gardés à leur place (timetable_slots.fige = 1), pour les
    années recalculées : posés par un calcul précédent et figés, par exemple à l'import
    des indisponibilités d'Hyperplanning, pour ne plus bouger. Les DS / AaR posés le sont
    toujours, figés ou non : le calcul ne les place pas (TYPES_HORS_CALCUL)."""
    cols = [r[1] for r in db.execute('PRAGMA table_info(timetable_slots)').fetchall()]
    if 'fige' not in cols:
        return []
    filtre, args = _filtre_annees(reg)
    origine = 'ts.origine' if 'origine' in cols else 'NULL'
    hp = 'ts.hp_jour, ts.hp_debut' if 'hp_jour' in cols else 'NULL AS hp_jour, NULL AS hp_debut'
    return _rows(db, f'''
        SELECT ts.id, ts.course_session_id, ts.group_index, ts.day_of_week, ts.start_time, ts.end_time,
               ts.room_id, ts.teacher_id, c.code, {origine} AS origine, {hp}
        FROM timetable_slots ts
        JOIN course_sessions cs ON cs.id = ts.course_session_id
        JOIN courses c ON c.id = cs.course_id
        JOIN semesters s ON s.id = c.semester_id
        WHERE ts.week_number = ? AND (ts.fige = 1 OR UPPER(cs.teaching_type) IN ('DS', 'AAR')){filtre}
        ORDER BY ts.day_of_week, ts.start_time''', (semaine, *args))


def appliquer_figes(evts, figes, reg, semaine, avert, catalogue=None, enseignants=None):
    """Rattache chaque cours figé à une séance de la répartition de la semaine (même
    séance, même groupe, de préférence même durée) : elle garde son jour, son heure et
    sa salle. Un cours figé que la répartition de la semaine ne prévoit pas (cours
    d'Hyperplanning repris tel quel, répartition modifiée depuis) est gardé quand même,
    en séance en plus, si la séance existe encore (`catalogue`, cf. `catalogue_seances`) ;
    sinon, il est signalé et le nouveau calcul ne le garde pas. Son enseignant est celui
    du cours figé (`enseignants` : ceux de l'année) — un cours d'Hyperplanning défini dans
    le Planning comme la séance d'un autre enseignant reste à celui qui le fait."""
    libres = defaultdict(list)
    for e in evts:
        libres[(e.session_id, e.groupe)].append(e)
    for f in figes:
        t0, t1 = _minutes(f['start_time']), _minutes(f['end_time'])
        u, reste = divmod(t0 - reg.debut, reg.pas)
        lon = max(1, round((t1 - t0) / reg.pas))
        # hors de la grille du calcul (début ou durée) : gardé à son heure exacte, en
        # occupant tous les pas qu'il touche
        exact = (t0, t1) if t1 > t0 and (reste or (t1 - t0) % reg.pas) else None
        couvre = (-(-(t1 - reg.debut) // reg.pas) - u) if exact else lon
        reste = 0
        cle = (f['course_session_id'], int(f['group_index'] or 1))
        cands = libres.get(cle, [])
        e = next((e for e in cands if e.lon == lon), cands[0] if cands else None)
        quand = f'{JOURS[int(f["day_of_week"])]} {f["start_time"][:5]}' if 0 <= int(f['day_of_week']) < 6 else ''
        if not (reste or u < 0) and e is None and catalogue and cle in catalogue:
            # séance en plus de la répartition de la semaine : gardée à sa place
            e = replace(catalogue[cle], idx=len(evts), rang=100 + len(evts), lon=lon)
            evts.append(e)
            if e.type not in TYPES_HORS_CALCUL:       # un DS posé est toujours gardé, sans le dire
                avert.append(f'S{semaine} · {f["code"]} ({quand}) : cours figé que la répartition ne prévoit pas '
                             'cette semaine, gardé à sa place')
            cands = [e]
        if reste or u < 0:
            avert.append(f'S{semaine} · {f["code"]} ({quand}) : cours figé qui commence avant le début de la '
                         f'grille du calcul ({_hhmm(reg.debut)}), pas gardé')
            continue
        if e is None:
            avert.append(f'S{semaine} · {f["code"]} ({quand}) : cours figé sans séance correspondante dans la '
                         'répartition, pas gardé')
            continue
        cands.remove(e)
        e.fixe = (int(f['day_of_week']), int(u))
        if exact:
            e.lon, e.exact, e.duree_pas = couvre, exact, (exact[1] - exact[0]) / reg.pas
        e.salle_fixe = f['room_id']
        e.origine = f.get('origine')
        if f.get('hp_jour') is not None:
            e.hp_pos = (int(f['hp_jour']), str(f.get('hp_debut') or '')[:5])
        if enseignants is not None and f.get('teacher_id') in enseignants:
            e.enseignant = f['teacher_id']


def occupations_fixes(db, don, semaine):
    """Créneaux déjà posés des années qu'on ne recalcule pas (les « fixed courses » de flop!)."""
    reg = don.reg
    if not reg.annees:
        return []
    pl = ','.join('?' * len(reg.annees))
    return _rows(db, f'''
        SELECT ts.day_of_week, ts.start_time, ts.end_time, ts.teacher_id, ts.room_id, cs.room_name
        FROM timetable_slots ts
        JOIN course_sessions cs ON cs.id = ts.course_session_id
        JOIN courses c ON c.id = cs.course_id
        JOIN semesters s ON s.id = c.semester_id
        WHERE ts.week_number = ? AND s.year_group NOT IN ({pl})''', (semaine, *sorted(reg.annees)))


def publics_creneaux(db, creneaux, don=None):
    """Ajoute à chaque créneau enregistré (course_session_id, group_index) ses publics :
    [[année, 'FTP'|'ALT'], …] — mêmes règles de groupes que le solveur (un TP mutualisé
    à TP communs n'est que FTP ou qu'ALT selon son groupe ; un TD mutualisé aussi, d'après
    les listes d'étudiants lues par `don`). Sert à la vue Planning."""
    don = don or Donnees(db, lire_reglages({}))
    info = {r['sid']: r for r in _rows(db, '''
        SELECT cs.id AS sid, cs.course_id, cs.teaching_type, cs.formation_type, c.tp_type, s.code AS sem, s.year_group
        FROM course_sessions cs JOIN courses c ON c.id = cs.course_id JOIN semesters s ON s.id = c.semester_id''')}
    for c in creneaux:
        r = info.get(c.get('course_session_id'))
        if not r:
            c['publics'] = []
            continue
        tt = _norm_type(r['teaching_type'])
        ft = r['formation_type'] if r['formation_type'] is not None else 0
        g = int(c.get('group_index') or 1)
        n = max(_nb_groupes(don.sg, don.mut, don.separes, r['sem'], ft, tt, r['tp_type'], r['course_id'] in don.demut), g)
        c['publics'] = sorted({(a, f) for a, f, _, _ in don.public(r['year_group'], ft, g, n, r['sem'], tt, r['sid'])})
    return creneaux


# ───────────────────────── modèle d'une semaine ─────────────────────────

def _annees_listes(evts):
    """Années d'étude dont TOUTES les séances de la semaine ont leur liste d'étudiants
    (Promotions › Groupes) : leurs conflits se calculent étudiant par étudiant. Une seule
    séance sans liste, et l'année reste aux parts d'effectif (groupes emboîtés) : mêler
    les deux laisserait passer des chevauchements."""
    oui, non = set(), set()
    for e in evts:
        (oui if e.etudiants else non).add(e.annee)
    return oui - non


def _atomes(evts):
    """Parties d'effectif indivisibles : {frozenset(idx des séances qui la touchent)}.

    Année à listes d'étudiants (`_annees_listes`) : un atome par ensemble de séances que
    suit au moins un étudiant (TD_1 et TP12_3 ne se gênent que s'ils ont un étudiant en
    commun). Autres années : les parts d'effectif de `public` (un TP est inclus dans son TD)."""
    listes = _annees_listes(evts)
    atomes = {}
    for an in sorted(listes):
        suivies = defaultdict(set)
        for e in evts:
            if e.annee == an:
                for s in e.etudiants:
                    suivies[s].add(e.idx)
        for s, idxs in sorted(suivies.items()):
            atomes.setdefault(frozenset(idxs), (an, 'LISTE', None, None))
    bornes = defaultdict(set)
    for e in evts:
        if e.annee in listes:
            continue
        for an, face, lo, hi in e.public:
            bornes[(an, face)].update((lo, hi))
    for (an, face), bs in bornes.items():
        bs = sorted(bs)
        for lo, hi in zip(bs, bs[1:]):
            membres = frozenset(e.idx for e in evts for a2, f2, l2, h2 in e.public
                                if a2 == an and f2 == face and l2 < hi and h2 > lo)
            if membres:
                atomes.setdefault(membres, (an, face, lo, hi))
    return atomes


def _espacement_matieres(evts, maximaux):
    """Séances d'une même matière qu'un même groupe d'étudiants suit dans la semaine.

    Pour chaque partie d'effectif indivisible (atome maximal) et chaque matière
    (course_id : CM, TD et TP confondus), l'ensemble de ses séances qui touchent
    cette partie ; seuls les ensembles d'au moins deux séances et non inclus dans
    un autre de la même matière comptent (sinon un même écart serait payé
    plusieurs fois). Ex. : {CM, TD1, TP1} pour les étudiants du TP1."""
    par_mat = defaultdict(set)
    for a in maximaux:
        groupes = defaultdict(set)
        for i in a:
            groupes[evts[i].course_id].add(i)
        for c, s in groupes.items():
            if len(s) > 1:
                par_mat[c].add(frozenset(s))
    return [s for c in sorted(par_mat) for s in sorted(par_mat[c], key=sorted)
            if not any(s < t for t in par_mat[c])]


def bilan_espacement(evts, espacement, jours_de):
    """Écarts constatés dans un placement {idx: jour} : (même jour, jours consécutifs,
    4 jours ou plus), et le détail des cas « même jour » et « lendemain »."""
    mj = ld = lg = 0
    cas = []
    for ens in espacement:
        jours = sorted(jours_de[i] for i in ens if i in jours_de)
        if len(jours) < 2:
            continue
        e0 = evts[min(ens)]
        fin = max((evts[i] for i in ens), key=lambda e: e.nb_groupes)   # le groupe le plus petit
        qui = ', '.join(sorted({f'{a}A {f}' for i in ens for a, f, _, _ in evts[i].public})) \
            + (f' gr{fin.groupe} de {fin.type}' if fin.nb_groupes > 1 else '')
        uniques = sorted(set(jours))
        for d in uniques:
            if jours.count(d) > 1:
                mj += jours.count(d) - 1
                cas.append(('meme_jour', e0.code, qui, JOURS[d]))
        for d, d2 in zip(uniques, uniques[1:]):
            if d2 - d == 1:
                ld += 1
                cas.append(('lendemain', e0.code, qui, f'{JOURS[d]} et {JOURS[d2]}'))
            elif d2 - d >= 4:
                lg += 1
    return mj, ld, lg, cas


def _paques(an):
    """Dimanche de Pâques (algorithme de Meeus, Jones et Butcher, calendrier grégorien)."""
    a, (b, c) = an % 19, divmod(an, 100)
    d, e = divmod(b, 4)
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    ll = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * ll) // 451
    mois, jour = divmod(h + ll - 7 * m + 114, 31)
    return date(an, mois, jour + 1)


def jours_feries(an):
    """Jours fériés nationaux de l'année civile `an` : {date: libellé}."""
    p = _paques(an)
    return {date(an, 1, 1): "Jour de l'an", p + timedelta(days=1): 'Lundi de Pâques',
            date(an, 5, 1): 'Fête du Travail', date(an, 5, 8): 'Victoire 1945',
            p + timedelta(days=39): 'Ascension', p + timedelta(days=50): 'Lundi de Pentecôte',
            date(an, 7, 14): 'Fête nationale', date(an, 8, 15): 'Assomption',
            date(an, 11, 1): 'Toussaint', date(an, 11, 11): 'Armistice', date(an, 12, 25): 'Noël'}


CLE_JOURS_FERMES = 'jours_fermes'   # app_settings de la base de l'année : liste JSON
TYPES_JOUR_FERME = {'ferie': 'Férié', 'pont': 'Pont'}


def lire_jours_fermes(db):
    """Jours fériés et ponts enregistrés pour l'année : [{date, type, libelle}], ou None
    tant que la liste n'a jamais été enregistrée (liste vide = aucun jour fermé)."""
    if not _table_existe(db, 'app_settings'):
        return None
    r = db.execute('SELECT value FROM app_settings WHERE key = ?', (CLE_JOURS_FERMES,)).fetchone()
    if not r:
        return None
    try:
        brut = json.loads(r[0])
    except (TypeError, ValueError):
        return None
    out = []
    for j in brut if isinstance(brut, list) else []:
        try:
            d = date.fromisoformat(str(j.get('date')))
        except (AttributeError, ValueError):
            continue
        out.append({'date': d.isoformat(), 'type': j.get('type') if j.get('type') in TYPES_JOUR_FERME else 'ferie',
                    'libelle': str(j.get('libelle') or '')})
    return out


def lire_vacances(db):
    """Semaines de vacances du Calendrier (Promotions › Calendrier), où aucun cours ne se place :
    {'etab': semaines, (année d'étude, 'FTP' | 'ALT'): semaines}.
    'etab' : vacances du département, aucune promotion n'a cours (une au moins est en vacances,
    les autres en stage ou en entreprise ; une promotion sans calendrier saisi ne compte pas).
    Les FTP ont en plus leurs propres semaines de vacances ; les alternants n'ont que celles
    du département (le reste du temps hors de l'IUT, ils sont en entreprise)."""
    cal = defaultdict(set)
    if _table_existe(db, 'special_calendar'):
        for r in db.execute('SELECT week_number, week_type FROM special_calendar'):
            cal[r[1]].add(int(r[0]))
    vac = {a: cal[f'vacation_ftp_y{a}'] for a in (1, 2, 3)}
    absences = [x for a in (1, 2, 3) for x in (vac[a] | cal[f'stage_ftp_y{a}'], cal[f'company_alt_y{a}']) if x]
    etab = {w for w in set().union(*vac.values()) if all(w in x for x in absences)}
    out = {'etab': etab}
    for a in (1, 2, 3):
        out[(a, 'FTP')] = vac[a] | etab
        out[(a, 'ALT')] = set(etab)
    return out


def feries_legaux_periode(debut, fin):
    """Jours fériés légaux du `debut` au `fin` (dates), hors dimanches : [{date, type, libelle}]."""
    out = []
    for an in range(debut.year, fin.year + 1):
        for d, lib in sorted(jours_feries(an).items()):
            if debut <= d <= fin and d.weekday() != 6:
                out.append({'date': d.isoformat(), 'type': 'ferie', 'libelle': lib})
    return out


def dates_semaine(semaine, annee_univ, debut_annee):
    """Dates du lundi au samedi de la semaine ISO `semaine` de l'année « 2026-2027 », ou None."""
    m = re.match(r'^(\d{4})-(\d{4})$', annee_univ or '')
    if not m:
        return None
    an = int(m.group(1)) if semaine >= debut_annee else int(m.group(2))
    try:
        return [date.fromisocalendar(an, semaine, j + 1) for j in range(6)]
    except ValueError:
        return None


def calendrier_semaine(don, semaine):
    """Créneaux fermés de la semaine (samedi après-midi, jours fériés et ponts) et ces jours.

    Jours fermés : la liste de l'année (don.jours_fermes), ou à défaut les jours
    fériés légaux. Retour : (fermés {(jour, pas)}, jour fermé du lundi au vendredi ?,
    ["mercredi 11/11 (Armistice)", …], [jours fermés 0-5])."""
    reg = don.reg
    feries = {}
    dates = dates_semaine(semaine, don.annee_univ, don.debut_annee) if reg.feries else None
    for d, jd in enumerate(dates or []):
        lib = (jours_feries(jd.year) if don.jours_fermes is None else don.jours_fermes).get(jd)
        if lib and d in reg.jours:
            feries[d] = f'{JOURS[d]} {jd:%d/%m} ({lib})'
    ferme = set()
    for d in reg.jours:
        for u in range(reg.nb_pas):
            if d in feries or (d == 5 and reg.debut + (u + 1) * reg.pas > reg.samedi_fin):
                ferme.add((d, u))
    return ferme, any(d <= 4 for d in feries), list(feries.values()), sorted(feries)


def _blocages_unites(reg, cle_public, ferie_semaine=False):
    """Créneaux interdits aux étudiants de (année, face) : {(jour, pas)}.

    Règle du département : le jeudi après-midi est libre pour les FTP
    (reg.jeudi_ftp_libre), sauf la semaine d'un jour férié ou d'un pont, qui le rouvre.
    Autres blocages : blocages = [{"jour": 3, "debut": "13:30", "fin": "18:00",
    "annee": 1, "formation": "FTP", "sauf_ferie": true}, …] (annee, formation et
    sauf_ferie facultatifs : sans eux, le blocage vaut pour tous, toujours)."""
    an, face = cle_public
    out = set()
    regles = list(reg.blocages)
    if reg.jeudi_ftp_libre is not None:
        regles.append({'jour': 3, 'debut': _hhmm(reg.jeudi_ftp_libre), 'formation': 'FTP', 'sauf_ferie': True})
    for b in regles:
        if b.get('sauf_ferie') and ferie_semaine:
            continue
        if b.get('annee') not in (None, '') and int(b['annee']) != an:
            continue
        if (str(b.get('formation') or '').upper() or face) != face:
            continue
        j = int(b.get('jour', -1))
        t0, t1 = _minutes(b.get('debut', '00:00')), _minutes(b.get('fin', '23:59'))
        for u in range(reg.nb_pas):
            m = reg.debut + u * reg.pas
            if m < t1 and m + reg.pas > t0:
                out.add((j, u))
    return out


if pulp is not None:
    class _HiGHSDepart(pulp.HiGHS):
        """HiGHS avec solution de départ : PuLP 2.9 ne la transmet pas à l'API highspy.

        On ne donne que les binaires ; HiGHS recalcule le reste (« solving LP for
        user-supplied values of discrete variables »)."""

        def __init__(self, depart=None, **kw):
            super().__init__(**kw)
            self.depart = depart or {}

        def callSolver(self, lp):
            if self.depart:
                cols = [(v.index, float(self.depart[v.name])) for v in lp.variables() if v.name in self.depart]
                if cols:
                    idx, val = zip(*cols)
                    lp.solverModel.setSolution(len(idx), list(idx), list(val))
            lp.solverModel.run()


def _solveur(nom, temps, ecart, depart=None, x=None, ecart_abs=None):
    """Instance du solveur PuLP, avec solution de départ si fournie."""
    opts = {'msg': False, 'timeLimit': temps, 'gapRel': ecart}
    if ecart_abs is not None:
        opts['gapAbs'] = ecart_abs
    if nom == 'HiGHS':
        return _HiGHSDepart(depart=depart, **opts)
    if depart and x:
        for v in x.values():
            v.setInitialValue(depart.get(v.name, 0))
        return getattr(pulp, nom)(warmStart=True, **opts)
    return getattr(pulp, nom)(**opts)


def _statut(prob, statut):
    """Libellé du résultat (PuLP annonce « Optimal » même quand le temps limite coupe)."""
    sol = getattr(prob, 'sol_status', None)
    return {1: 'optimal', 2: 'meilleure solution trouvée dans le temps imparti', 0: 'aucune solution trouvée',
            -1: 'infaisable', -2: 'non borné'}.get(sol, pulp.LpStatus.get(statut, str(statut)))


def _est_pt_libre(e):
    """PT (projet tutoré) à placer : passe après les autres séances (resoudre_semaine)."""
    return e.type.startswith('PT') and not e.fixe


# Coûts que le calcul ne compte pas pour un cours figé (constants pour lui) : le second
# temps de resoudre_semaine fige les CM / TD / TP, ils sont donc repris du premier
CATS_HORS_FIGES = ('cm_td_apres_midi', 'cm_td_tard', 'matin_tot', 'pref_promo')


def resoudre_semaine(semaine, evts, don, fixes, temps, nom_solveur, avert, calendrier=None):
    """Résout une semaine, les PT en dernier (demande du 2026-12-11 : un PT peut être mal
    placé, un CM / TD / TP non). Retourne (placements, non placés, infos).

    Premier temps : toutes les séances, mais les PT y sont « muets » — ils ne passent
    qu'après les autres pour la place (aucun CM / TD / TP n'est laissé dehors pour un PT ;
    à CM / TD / TP égaux, le plus d'heures de PT) et ne comptent dans aucune préférence :
    CM, TD et TP se placent comme si les PT pouvaient aller n'importe où. Second temps :
    CM, TD et TP imposés à leur place (figés pour le calcul), les PT replacés au mieux
    dans ce qui reste, avec toutes les règles (dispos, pause déjeuner, demi-journées…), en
    partant de leur place du premier temps. Semaine sans PT (ou sans rien d'autre) : un
    seul calcul."""
    pts = frozenset(e.idx for e in evts if _est_pt_libre(e))
    if not pts or len(pts) == len(evts):
        return _resoudre_semaine(semaine, evts, don, fixes, temps, nom_solveur, avert, calendrier)
    t0 = time.monotonic()
    calendrier = calendrier or calendrier_semaine(don, semaine)
    pl1, np1, inf1 = _resoudre_semaine(semaine, evts, don, fixes, max(5.0, temps * 0.85),
                                       nom_solveur, avert, calendrier, muets=pts)
    if pl1 is None:
        inf1['duree_s'] = round(time.monotonic() - t0, 1)
        return pl1, np1, inf1
    gardes = [(e, d, u) for e, d, u in pl1 if e.idx not in pts]
    place_pt = {e.idx: (d, u) for e, d, u in pl1 if e.idx in pts}
    # _resoudre_semaine lit evts[e.idx] : le second calcul est renuméroté (src : séance d'origine)
    src = [e for e, _, _ in gardes] + [e for e in evts if e.idx in pts]
    second = [e if e.fixe else replace(e, fixe=(d, u)) for e, d, u in gardes] + src[len(gardes):]
    second = [replace(e, idx=k) for k, e in enumerate(second)]
    indice = {k: place_pt[e.idx] for k, e in enumerate(src) if e.idx in place_pt}
    avert2 = []                           # les avertissements des PT sont déjà donnés au premier temps
    pl2, np2, inf2 = _resoudre_semaine(semaine, second, don, fixes, max(3.0, temps - (time.monotonic() - t0)),
                                       nom_solveur, avert2, calendrier, indice=indice,
                                       imposes=frozenset(range(len(gardes))))
    avert.extend(a for a in avert2 if a not in avert)
    if pl2 is None or len(pl2) < len(pl1):   # second temps moins bon : le premier reste
        placements, non_places, infos = list(pl1), list(np1), dict(inf1)
    else:
        placements = [(src[e.idx], d, u) for e, d, u in pl2]
        non_places = [e for e in np1 if e.idx not in pts] + [src[e.idx] for e in np2]
        infos = dict(inf2)
        # coûts que le second calcul ne compte pas pour les CM / TD / TP qu'il a figés
        pen = dict(inf2.get('penalites') or {})
        for cat in CATS_HORS_FIGES:
            val = round(pen.get(cat, 0) + (inf1.get('penalites') or {}).get(cat, 0), 1)
            if val:
                pen[cat] = val
        infos['penalites'] = pen
        infos['cout_preferences'] = round(sum(pen.values()), 1)
    placements.sort(key=lambda p: p[0].idx)
    non_places.sort(key=lambda e: e.idx)
    st1, st2 = inf1.get('statut'), inf2.get('statut')
    infos.update({
        'statut': st1 if pl2 is None or st2 == st1 else f'{st1} ; PT : {st2}',
        'duree_s': round(time.monotonic() - t0, 1),
        'variables': inf1.get('variables', 0) + inf2.get('variables', 0),
        'contraintes': inf1.get('contraintes', 0) + inf2.get('contraintes', 0),
        'voisinages_calcules': inf1.get('voisinages_calcules', 0) + inf2.get('voisinages_calcules', 0),
        'pt_en_dernier': {'pt': len(pts), 'non_places': sum(1 for e in non_places if e.idx in pts)}})
    return placements, non_places, infos


def _resoudre_semaine(semaine, evts, don, fixes, temps, nom_solveur, avert, calendrier=None,
                      muets=frozenset(), indice=None, imposes=frozenset()):
    """Construit et résout le PLNE d'une semaine. Retourne (placements, non placés, infos).

    muets : idx des séances placées en dernier (après toutes les autres) et qui ne comptent
    dans aucune préférence ; indice : {idx: (jour, pas)}, placement connu essayé comme
    solution de départ ; imposes : idx des séances (figées) qui doivent être placées.

    calendrier = calendrier_semaine(don, semaine) : créneaux fermés à tous (samedi
    après-midi, jours fériés et ponts) et présence d'un tel jour dans la semaine."""
    reg, P = don.reg, don.reg.poids
    U, J = reg.nb_pas, reg.jours
    ferme, ferie_semaine = (calendrier or calendrier_semaine(don, semaine))[:2]
    rang_jour = {d: i for i, d in enumerate(J)}
    M = len(J) * U + 1

    # Occupations déjà fixées (autres années) : enseignants et salles
    ens_occupe, salle_reduite = set(), defaultdict(int)
    for f in fixes:
        d, t0, t1 = int(f['day_of_week']), _minutes(f['start_time']), _minutes(f['end_time'])
        for u in range(U):
            m = reg.debut + u * reg.pas
            if m < t1 and m + reg.pas > t0:
                if f['teacher_id']:
                    ens_occupe.add((f['teacher_id'], d, u))
                cle = don.salle_de(f['room_name'])
                if cle:
                    salle_reduite[(cle, d, u)] += 1
                    if cle[0] == 'R' and cle[1] in don.id_pool_std:
                        salle_reduite[(('STD',), d, u)] += 1

    bloque = {}
    for e in evts:
        for an, face, _, _ in e.public:
            if (an, face) not in bloque:
                bloque[(an, face)] = _blocages_unites(reg, (an, face), ferie_semaine)

    # Débuts possibles de chaque séance (fermetures et indisponibilités exclues d'emblée)
    debuts = {}
    for e in evts:
        bl = set().union(*(bloque[(an, f)] for an, f, _, _ in e.public))
        if e.fixe:
            # Cours figé : sa place seulement. Ses dispos (indisponibilités importées
            # comprises) ne comptent pas — on a choisi de le garder ; les jours fermés,
            # les blocages des étudiants et les cours des autres années, si.
            d, u = e.fixe
            couvre = [(d, v) for v in range(u, u + e.lon)]
            pris = e.enseignant and any((e.enseignant, d, v) in ens_occupe for v in range(u, u + e.lon))
            if d in J and u + e.lon <= U and not any(c in bl or c in ferme for c in couvre) and not pris:
                debuts[e.idx] = [(d, u)]
            else:
                debuts[e.idx] = []
                avert.append(f'S{semaine} · {e.libelle} ({JOURS[d] if 0 <= d < 6 else "?"} '
                             f'{_hhmm(reg.debut + u * reg.pas)}) : cours figé qui ne peut plus rester à sa place '
                             f'({"enseignant pris par une autre année" if pris else "jour fermé ou créneau bloqué"})')
            continue
        vac = don.en_vacances(e.public, semaine)
        if vac:
            debuts[e.idx] = []
            avert.append(f'S{semaine} · {e.libelle} : non placé, semaine de vacances ({", ".join(vac)} ; '
                         'Promotions › Calendrier)')
            continue
        interdit = don.dispos_de(e.enseignant, semaine)[0] if e.enseignant else set()
        # horaires et créneaux « indisponible » de sa promotion pour ce type de séance
        promo = set().union(*(don.pref_promo(an, f, e.type, semaine)[0]
                              for an, f, _, _ in e.public if f in ('FTP', 'ALT')))
        poss, sans_promo = [], 0
        autorises = sorted(reg.debuts_pour(e.lon))
        for d in J:
            for u in autorises:
                couvre = [(d, v) for v in range(u, u + e.lon)]
                if any(c in interdit or c in bl or c in ferme for c in couvre):
                    continue
                if e.enseignant and any((e.enseignant, d, v) in ens_occupe for v in range(u, u + e.lon)):
                    continue
                sans_promo += 1
                if any(c in promo for c in couvre):
                    continue
                poss.append((d, u))
        debuts[e.idx] = poss
        if not poss:
            avert.append(f'S{semaine} · {e.libelle} : aucun créneau compatible '
                         + ('avec les horaires et préférences de sa promotion (Contraintes › Promotions)'
                            if sans_promo else 'avec les dispos'))

    # Structures indépendantes du modèle
    atomes = _atomes(evts)
    maximaux = [a for a in atomes if not any(a < b for b in atomes)]
    atomes_de = defaultdict(list)
    for k, a in enumerate(maximaux):
        for i in a:
            atomes_de[i].append(k)
    par_ens = defaultdict(list)
    for e in evts:
        if e.enseignant:
            par_ens[e.enseignant].append(e)
    par_atome = {k: [evts[i] for i in a] for k, a in enumerate(maximaux)}
    # Chaînes de séances interchangeables (même séance, même groupe), ordonnées pour
    # casser les symétries ; un cours figé n'en fait pas partie (sa place est imposée)
    chaines = defaultdict(list)
    for e in evts:
        if not e.fixe:
            chaines[(e.session_id, e.groupe)].append(e)
    seuls_figes = [[e] for e in evts if e.fixe]
    for es in chaines.values():
        es.sort(key=lambda e: e.rang)
    espacement = _espacement_matieres(evts, maximaux)
    coupure = (reg.dejeuner[0] + reg.dejeuner[1]) // 2 if reg.dejeuner else 13 * 60
    b = max(0, min(U, math.ceil((coupure - reg.debut) / reg.pas)))
    # Bords du midi (poids cale_midi) : dernier pas du matin (12 h → 12 h 30) et premier pas de
    # l'après-midi (13 h 30 → 14 h) ; une séance qui commence au plus tard à 12 h est « du matin »
    w_fm = (reg.fin_matinee - reg.debut) // reg.pas - 1
    w_pm = (reg.apres_midi - reg.debut) // reg.pas
    bords_midi = (w_fm, w_pm) if 0 <= w_fm < w_pm < U else None

    # Préférences de placement des promotions (Contraintes) : coûts par pas de
    # chaque séance non figée, une table par promotion qu'elle touche (la pire compte)
    couts_promo = {}
    for e in evts:
        if not e.fixe:
            cs = [don.pref_promo(an, f, e.type, semaine)[1] for an, f, _, _ in e.public if f in ('FTP', 'ALT')]
            couts_promo[e.idx] = [c for c in cs if c]

    def cout_promo(e, d, u):
        cs = couts_promo.get(e.idx)
        return sum(max(c.get((d, w), 0.0) for c in cs) for w in range(u, u + e.lon)) if cs else 0.0

    def cout_cm_td(e, u):
        """(après-midi, fin d'après-midi) d'un CM / TD commencé au pas u : 30 min après
        reg.fin_matinee (12 h 30) × parties d'effectif touchées × poids cm_td_apres_midi,
        30 min après reg.cm_td_fin (15 h) × poids cm_td_tard ; (0, 0) pour un autre type."""
        if e.type not in ('CM', 'TD'):
            return 0.0, 0.0
        heures = [reg.debut + w * reg.pas for w in range(u, u + e.lon)]
        am = sum(1 for m in heures if m >= reg.fin_matinee)
        tard = sum(1 for m in heures if m >= reg.cm_td_fin)
        return (P.get('cm_td_apres_midi', 0) * am * max(1, len(atomes_de[e.idx])),
                P.get('cm_td_tard', 0) * tard)

    def dejeuner_atome(k):
        """Pause repas des étudiants d'un atome : celle de leur promotion (Contraintes)."""
        an, face = atomes[maximaux[k]][:2]
        if face in ('FTP', 'ALT'):
            return don.dejeuner_promo(an, face)
        communs = set.intersection(*({(a, f) for a, f, _, _ in e.public} for e in par_atome[k]))
        communs = {c for c in communs if c[1] in ('FTP', 'ALT')}
        return don.dejeuner_promo(*communs.pop()) if len(communs) == 1 else reg.dejeuner

    def se_croisent(e1, e2):
        # un étudiant en commun d'après les listes de groupes, sinon parts d'effectif qui se recouvrent
        if e1.etudiants and e2.etudiants:
            return not e1.etudiants.isdisjoint(e2.etudiants)
        return any(a1 == a2 and f1 == f2 and l1 < h2 and l2 < h1
                   for a1, f1, l1, h1 in e1.public for a2, f2, l2, h2 in e2.public)

    eps = 1.0 / (1 + sum(e.lon for e in evts if e.idx in muets))

    def construire(souple):
        """PLNE de la semaine : contraintes dures seules (souple=False) ou avec préférences."""
        prob = pulp.LpProblem(f'EDT_S{semaine}', pulp.LpMinimize)
        x = {(e.idx, d, u): pulp.LpVariable(f'x_{e.idx}_{d}_{u}', cat='Binary')
             for e in evts for d, u in debuts[e.idx]}
        vars_de = defaultdict(list)
        for (i, d, u), v in x.items():
            vars_de[i].append((d, u, v))
        place = {e.idx: pulp.lpSum(v for _, _, v in vars_de[e.idx]) for e in evts}
        cout = defaultdict(list)    # catégorie -> termes de l'objectif

        # ScheduleAllCourses : au plus une fois, non placé = forte pénalité
        for e in evts:
            if vars_de[e.idx]:
                if e.idx in imposes:          # placée à coup sûr (second temps de resoudre_semaine)
                    prob += place[e.idx] == 1, f'imposee_{e.idx}'
                    continue
                prob += place[e.idx] <= 1, f'une_fois_{e.idx}'
                # un cours figé pèse bien plus : il n'est jamais sacrifié tant que sa place est possible ;
                # une séance muette (PT) bien moins : toutes ensemble, elles pèsent moins que 30 min
                # d'une autre séance, qui n'est donc jamais laissée dehors pour elles
                cout['placement'].append(-P['non_place'] * e.lon * (100 if e.fixe else eps if e.idx in muets else 1)
                                         * place[e.idx])

        # Occupation par ressource : (ressource, jour, pas) -> variables
        occ = defaultdict(list)
        for e in evts:
            cles = [('A', k) for k in atomes_de[e.idx]]
            if e.enseignant:
                cles.append(('E', e.enseignant))
            # un cours figé occupe SA salle (celle d'Hyperplanning ou du calcul d'avant), pas
            # la salle par défaut de sa séance : sinon deux cours figés dans des salles
            # différentes se gêneraient pour une salle qu'aucun des deux n'occupe
            salle = ('R', e.salle_fixe) if e.fixe and e.salle_fixe else e.salle
            if salle:
                cles.append(('S', salle))
                if salle[0] == 'R' and salle[1] in don.id_pool_std:
                    cles.append(('S', ('STD',)))
            for d, u, v in vars_de[e.idx]:
                for w in range(u, u + e.lon):
                    for c in cles:
                        occ[(c, d, w)].append(v)

        mobile = {}
        for (c, d, w), vs in occ.items():
            if c[0] in ('A', 'E'):
                # NoSimultaneousGroupCourses / NoSimultaneousAssigneeCourses
                if len(vs) > 1:
                    prob += pulp.lpSum(vs) <= 1
            elif c[1] == ('INFO',):
                cap = reg.capacite_info - salle_reduite[(c[1], d, w)]
                prob += pulp.lpSum(vs) <= max(cap, 0)
                if len(vs) > 1 and cap > 1:
                    # ConsiderRoomSorts : la salle mobile ne sert qu'en second, dans une salle banale
                    mobile[(d, w)] = m = pulp.LpVariable(f'mobile_{d}_{w}', lowBound=0)
                    prob += m >= pulp.lpSum(vs) - 1
                    if souple:
                        cout['salle_info_mobile'].append(P['salle_info_mobile'] * m)
        for (c, d, w), vs in occ.items():
            if c[0] != 'S' or c[1] == ('INFO',):
                continue
            cap = (don.nb_std if c[1] == ('STD',) else 1) - salle_reduite[(c[1], d, w)]
            extra = [mobile[(d, w)]] if c[1] == ('STD',) and (d, w) in mobile else []
            if len(vs) + len(extra) > cap:   # LimitSimultaneousRoomCourses
                prob += pulp.lpSum(vs + extra) <= max(cap, 0)
        for (d, w), m in mobile.items():
            if (('S', ('STD',)), d, w) not in occ and don.nb_std:
                prob += m <= max(don.nb_std - salle_reduite[(('STD',), d, w)], 0)

        # RespectTutorsMaxTimePerDay (heures de CM/TD, règle du département)
        for tid, es in par_ens.items():
            max_pas = int(float(don.enseignants[tid].get('max_hours_day') or 6) * 60 // reg.pas)
            cmtd = [e for e in es if e.type in ('CM', 'TD')]
            if sum(e.charge for e in cmtd) <= max_pas:
                continue
            for d in J:
                termes = [e.charge * v for e in cmtd for dd, _, v in vars_de[e.idx] if dd == d]
                if termes:
                    prob += pulp.lpSum(termes) <= max_pas, f'max_jour_{tid}_{d}'

        # Séances d'un même groupe interchangeables : on les ordonne (casse les symétries)
        def debut_expr(e):
            return pulp.LpAffineExpression([(v, rang_jour[d] * U + u) for d, u, v in vars_de[e.idx]])

        def fin_expr(e):
            return pulp.LpAffineExpression([(v, rang_jour[d] * U + u + e.lon) for d, u, v in vars_de[e.idx]])

        for es in chaines.values():
            for e1, e2 in zip(es, es[1:]):
                if vars_de[e1.idx] and vars_de[e2.idx]:
                    prob += place[e1.idx] >= place[e2.idx]
                    # les deux placées : e2 après e1 ; seule e1 placée : rien (forme serrée en LP)
                    prob += debut_expr(e2) >= fin_expr(e1) - M * (place[e1.idx] - place[e2.idx])

        if not souple:
            return prob, x, vars_de, cout

        # Séances « muettes » (les PT au premier temps de resoudre_semaine) : elles prennent
        # leur place (contraintes dures ci-dessus) mais ne comptent dans aucune préférence
        evp = [e for e in evts if e.idx not in muets]
        ens_p = {t: l for t, es in par_ens.items() if (l := [e for e in es if e.idx not in muets])}
        atome_p = {k: l for k, es in par_atome.items() if (l := [e for e in es if e.idx not in muets])}

        # MinNonPreferredTutorsSlot
        for tid, es in ens_p.items():
            c_ens = don.dispos_de(tid, semaine)[1]
            if not c_ens:
                continue
            for e in es:
                for d, u, v in vars_de[e.idx]:
                    k = sum(c_ens.get((d, w), 0.0) for w in range(u, u + e.lon))
                    if k:
                        cout['pref_enseignant'].append(P['pref_enseignant'] * k * v)

        # Préférences de placement des promotions par type de séance (Contraintes)
        if P.get('pref_promo'):
            for e in evp:
                if not couts_promo.get(e.idx):
                    continue
                for d, u, v in vars_de[e.idx]:
                    k = cout_promo(e, d, u)
                    if k:
                        cout['pref_promo'].append(P['pref_promo'] * k * v)

        # Soirées (après reg.soiree) et samedi : permis, mais pris en dernier
        if P['soir_samedi']:
            for e in evp:
                for d, u, v in vars_de[e.idx]:
                    n = e.lon if d == 5 else sum(1 for w in range(u, u + e.lon)
                                                 if reg.debut + w * reg.pas >= reg.soiree)
                    if n:
                        cout['soir_samedi'].append(P['soir_samedi'] * n * v)

        # CM et TD le matin, dès 8 h (demande du 2026-12-11) : chaque 30 min l'après-midi coûte,
        # pour chaque partie d'effectif touchée ; puis, à défaut du matin, le début d'après-midi :
        # chaque 30 min au-delà de reg.cm_td_fin (15 h) coûte encore (demande du 2026-12-03)
        for e in evp:
            if e.type not in ('CM', 'TD') or e.fixe:
                continue
            for d, u, v in vars_de[e.idx]:
                am, tard = cout_cm_td(e, u)
                if am:
                    cout['cm_td_apres_midi'].append(am * v)
                if tard:
                    cout['cm_td_tard'].append(tard * v)

        # TP de préférence après les CM / TD de la journée, pour un même groupe d'étudiants :
        # pour chaque partie d'effectif et chaque jour, fin du dernier CM / TD (L) et début du
        # premier TP (F) ; chaque 30 min de L au-delà de F coûte (TP commencé avant la fin d'un
        # CM / TD du même jour). Sans TP ou sans CM / TD ce jour-là : rien.
        if P.get('tp_avant_cm_td'):
            for k, membres in atome_p.items():
                cmtd = [e for e in membres if e.type in ('CM', 'TD')]
                tps = [e for e in membres if e.type.startswith('TP')]
                if not cmtd or not tps:
                    continue
                for d in J:
                    ec = [(e, [(u, v) for dd, u, v in vars_de[e.idx] if dd == d]) for e in cmtd]
                    et = [(e, [(u, v) for dd, u, v in vars_de[e.idx] if dd == d]) for e in tps]
                    ec = [(e, l) for e, l in ec if l]
                    et = [(e, l) for e, l in et if l]
                    if not ec or not et:
                        continue
                    fin_cmtd = pulp.LpVariable(f'fcmtd_{k}_{d}', lowBound=0, upBound=U)
                    deb_tp = pulp.LpVariable(f'dtp_{k}_{d}', lowBound=0, upBound=U)
                    avance = pulp.LpVariable(f'tpav_{k}_{d}', lowBound=0)
                    for e, l in ec:
                        prob += fin_cmtd >= pulp.lpSum((u + e.lon) * v for u, v in l)
                    for e, l in et:      # TP pas ce jour-là : la contrainte ne dit rien (début « en fin de journée »)
                        prob += deb_tp <= pulp.lpSum(u * v for u, v in l) + U * (1 - pulp.lpSum(v for _, v in l))
                    prob += avance >= fin_cmtd - deb_tp
                    cout['tp_avant_cm_td'].append(P['tp_avant_cm_td'] * avance)

        # Matinée finie à 12 h 30, reprise à 13 h 30 (demande du 2026-12-09) : pour chaque partie
        # d'effectif et chaque jour, des cours le matin alors que sa dernière demi-heure (12 h →
        # 12 h 30) reste libre coûtent une fois ; de même l'après-midi si sa première demi-heure
        # (13 h 30 → 14 h) reste libre. a ≥ chaque séance placée de ce côté (présence), puis
        # h ≥ a − (bord occupé) : le bord ne l'est qu'une fois au plus (pas de chevauchement),
        # h vaut donc 0 s'il l'est, 1 sinon. La somme du bord n'est écrite qu'une fois (modèle
        # creux : sinon les voisinages du calcul n'aboutissent plus en 20 s, vu sur S14).
        if P.get('cale_midi') and bords_midi:
            for k, membres in atome_p.items():
                for d in J:
                    for cote, bord in zip(('cmA', 'cmP'), bords_midi):
                        du_cote = [[v for dd, u, v in vars_de[e.idx] if dd == d and (u <= w_fm) == (cote == 'cmA')]
                                   for e in membres]
                        du_cote = [vs for vs in du_cote if vs]
                        if not du_cote:
                            continue
                        occupe = pulp.lpSum(v for e in membres for dd, u, v in vars_de[e.idx]
                                            if dd == d and u <= bord < u + e.lon)
                        if len(du_cote) == 1:
                            present = pulp.lpSum(du_cote[0])
                        else:
                            present = pulp.LpVariable(f'{cote}a_{k}_{d}', lowBound=0, upBound=1)
                            for vs in du_cote:
                                prob += present >= pulp.lpSum(vs)
                        h = pulp.LpVariable(f'{cote}_{k}_{d}', lowBound=0, upBound=1)
                        prob += h >= present - occupe
                        cout['cale_midi'].append(P['cale_midi'] * h)

        # TP et PT avant 9 h 30 : chaque 30 min coûte — 8 h seulement si la journée l'exige ;
        # pas les CM et TD, favorisés le matin dès 8 h (demande du 2026-12-11)
        if P.get('matin_tot'):
            for e in evp:
                if e.fixe or e.type in ('CM', 'TD'):
                    continue
                for d, u, v in vars_de[e.idx]:
                    n = sum(1 for w in range(u, u + e.lon) if reg.debut + w * reg.pas < reg.matin_debut)
                    if n:
                        cout['matin_tot'].append(P['matin_tot'] * n * v)

        # Demi-journées de présence (MinTutorsHalfDays / MinGroupsHalfDays)
        def demis(e, u):
            return [h for h, ok in ((0, u < b), (1, u + e.lon > b)) if ok]

        def demi_journees(groupes, cat, prefixe):
            poids = P[cat]
            for cle, es in groupes.items():
                if len(es) < 2 or not poids:
                    continue
                hd = {}
                for e in es:
                    par_demi = defaultdict(list)
                    for d, u, v in vars_de[e.idx]:
                        for h in demis(e, u):
                            par_demi[(d, h)].append(v)
                    for dh, vs in par_demi.items():
                        if dh not in hd:
                            hd[dh] = pulp.LpVariable(f'{prefixe}_{cle}_{dh[0]}_{dh[1]}', lowBound=0, upBound=1)
                            cout[cat].append(poids * hd[dh])
                        prob.addConstraint(hd[dh] >= pulp.lpSum(vs))

        demi_journees(ens_p, 'demi_journee_enseignant', 'hdE')
        demi_journees(atome_p, 'demi_journee_groupe', 'hdG')

        # Pause déjeuner (TutorsLunchBreak / GroupsLunchBreak) : celle du calcul pour les
        # enseignants, celle de leur promotion pour les étudiants (Contraintes)
        def fenetre(dej):
            if not dej:
                return None
            w0 = max(0, (dej[0] - reg.debut) // reg.pas)
            w1 = min(U, math.ceil((dej[1] - reg.debut) / reg.pas))
            libre = math.ceil(dej[2] / reg.pas)
            return (w0, w1, libre) if w1 > w0 and libre > 0 else None

        if P['dejeuner']:
            pauses = [('dejE', cle, es, fenetre(reg.dejeuner)) for cle, es in ens_p.items()]
            pauses += [('dejG', k, es, fenetre(dejeuner_atome(k))) for k, es in atome_p.items()]
            for prefixe, cle, es, fen in pauses:
                if not fen:
                    continue
                w0, w1, libre = fen
                tolere = (w1 - w0) - libre
                if sum(e.lon for e in es) <= tolere:
                    continue
                for d in J:
                    termes = []
                    for e in es:
                        for dd, u, v in vars_de[e.idx]:
                            n = len(set(range(u, u + e.lon)) & set(range(w0, w1)))
                            if dd == d and n:
                                termes.append(n * v)
                    if termes:
                        s = pulp.LpVariable(f'{prefixe}_{cle}_{d}', lowBound=0)
                        prob += pulp.lpSum(termes) <= tolere + s
                        cout['dejeuner'].append(P['dejeuner'] * s)

        # Espacement d'une matière pour un même groupe d'étudiants (CM, TD, TP confondus) :
        # pas deux séances le même jour (s), si possible pas deux jours de suite (l),
        # ni 4 jours ou plus sans elle entre deux séances (lg) — idéal : 2 ou 3 jours.
        # z[d] = la matière a cours ce jour-là (exact : borné par le haut et par le bas).
        p_mj, p_ld, p_lg = P['matiere_meme_jour'], P['matiere_lendemain'], P['matiere_ecart_long']
        for n, ens in enumerate(espacement):
            es = [evts[i] for i in sorted(ens) if vars_de[i] and i not in muets]
            if len(es) < 2:
                continue
            z = {}
            for d in J:
                par_seance = [[v for dd, _, v in vars_de[e.idx] if dd == d] for e in es]
                par_seance = [vs for vs in par_seance if vs]
                if not par_seance:
                    continue
                termes = [v for vs in par_seance for v in vs]
                if p_mj and len(par_seance) > 1:
                    s = pulp.LpVariable(f'mj_{n}_{d}', lowBound=0)
                    prob += pulp.lpSum(termes) <= 1 + s
                    cout['matiere_meme_jour'].append(p_mj * s)
                if p_ld or p_lg:
                    z[d] = pulp.LpVariable(f'zm_{n}_{d}', lowBound=0, upBound=1)
                    for vs in par_seance:
                        prob += z[d] >= pulp.lpSum(vs)
                    prob += z[d] <= pulp.lpSum(termes)
            jours_z = sorted(z)
            for i, d in enumerate(jours_z):
                for d2 in jours_z[i + 1:]:
                    entre = [z[j] for j in jours_z if d < j < d2]
                    if d2 - d == 1 and p_ld:
                        lv = pulp.LpVariable(f'ld_{n}_{d}', lowBound=0)
                        prob += lv >= z[d] + z[d2] - 1
                        cout['matiere_lendemain'].append(p_ld * lv)
                    elif d2 - d >= 4 and p_lg:
                        gv = pulp.LpVariable(f'lg_{n}_{d}_{d2}', lowBound=0)
                        prob += gv >= z[d] + z[d2] - 1 - pulp.lpSum(entre)
                        cout['matiere_ecart_long'].append(p_lg * gv)

        def precede(avant, apres, cat, nom):
            """ConsiderDependencies (souple, au jour près) : `apres` ne tombe pas un jour avant `avant`.

            Forme indexée par jour (serrée en relaxation linéaire) : apres placée le
            jour d ⇒ avant placée un jour ≤ d, sauf violation payée une fois."""
            poids = P[cat]
            if not (vars_de[avant.idx] and vars_de[apres.idx]) or not poids:
                return
            viol = pulp.LpVariable(f'{nom}_{avant.idx}_{apres.idx}', lowBound=0, upBound=1)
            cumul = []
            for d in J:
                cumul += [v for dd, _, v in vars_de[avant.idx] if dd == d]
                z = [v for dd, _, v in vars_de[apres.idx] if dd == d]
                if z:
                    prob.addConstraint(pulp.lpSum(z) <= pulp.lpSum(cumul) + 1 - place[avant.idx] + viol)
            cout[cat].append(poids * viol)

        dernier = {k: es[-1] for k, es in chaines.items()}
        premier = {k: es[0] for k, es in chaines.items()}
        rang = {k: RANG_TYPE.get(premier[k].type[:2]) for k in chaines}
        par_matiere = defaultdict(list)
        for k in chaines:
            par_matiere[premier[k].course_id].append(k)
        for cles in par_matiere.values():
            for k2 in cles:
                if not rang[k2]:
                    continue          # CM (rang 0) ou PT/autre (None) : rien avant
                avant = [k1 for k1 in cles if rang[k1] is not None and rang[k1] < rang[k2]
                         and se_croisent(dernier[k1], premier[k2])]
                if avant:             # seulement le type immédiatement précédent (CM→TD, TD→TP)
                    r = max(rang[k1] for k1 in avant)
                    for k1 in avant:
                        if rang[k1] == r:
                            precede(dernier[k1], premier[k2], 'ordre_cm_td_tp', 'ordre')
        return prob, x, vars_de, cout

    def cles_de(e):
        cles = [('A', k) for k in atomes_de[e.idx]]
        if e.enseignant:
            cles.append(('E', e.enseignant))
        salle = ('R', e.salle_fixe) if e.fixe and e.salle_fixe else e.salle   # comme construire()
        if salle:
            cles.append(('S', salle))
            if salle[0] == 'R' and salle[1] in don.id_pool_std:
                cles.append(('S', ('STD',)))
        return cles

    def glouton():
        """Placement glouton qui respecte les mêmes contraintes dures que le PLNE.

        Sert de solution de départ : le solveur ne peut alors jamais faire moins
        bien. Chaînes les plus contraintes d'abord ; chaque séance va au créneau
        possible qui espace le mieux sa matière pour ses groupes (pas le même jour,
        puis pas la veille ni le lendemain), puis le moins chargé pour ses groupes
        et son enseignant ce jour-là."""
        occ, charge, cmtd = defaultdict(int), defaultdict(int), defaultdict(int)
        matj = defaultdict(int)    # (atome, matière, jour) -> séances déjà posées
        cap_std = lambda d, w: don.nb_std - salle_reduite[(('STD',), d, w)]   # noqa: E731
        choisi = {}
        # les cours figés (une seule place possible) passent en premier, les séances muettes (PT) en dernier
        ordre = sorted(list(chaines.values()) + seuls_figes,
                       key=lambda es: (not es[0].fixe, es[0].idx in muets, min(len(debuts[e.idx]) for e in es),
                                       -sum(e.lon for e in es)))
        for es in ordre:
            fin_prec = 0
            for e in es:
                if fin_prec is None:
                    break                       # séance précédente non placée
                cles = cles_de(e)
                max_pas = (int(float(don.enseignants[e.enseignant].get('max_hours_day') or 6) * 60 // reg.pas)
                           if e.enseignant and e.type in ('CM', 'TD') else None)
                meilleur = None
                for d, u in debuts[e.idx]:
                    if rang_jour[d] * U + u < fin_prec:
                        continue
                    if max_pas is not None and cmtd[(e.enseignant, d)] + e.charge > max_pas:
                        continue
                    ok = True
                    for w in range(u, u + e.lon):
                        for c in cles:
                            n = occ[(c, d, w)] + 1
                            if c[0] in ('A', 'E'):
                                cap = 1
                            elif c[1] == ('INFO',):
                                cap = reg.capacite_info - salle_reduite[(c[1], d, w)]
                                if n > 1 and don.nb_std and occ[(('S', ('STD',)), d, w)] + n - 1 > cap_std(d, w):
                                    ok = False
                            elif c[1] == ('STD',):
                                cap = cap_std(d, w) - max(0, occ[(('S', ('INFO',)), d, w)] - 1)
                            else:
                                cap = 1 - salle_reduite[(c[1], d, w)]
                            if n > cap:
                                ok = False
                            if not ok:
                                break
                        if not ok:
                            break
                    if ok:
                        ats = atomes_de[e.idx]
                        meme = max((matj[(k, e.course_id, d)] for k in ats), default=0)
                        voisin = max((matj[(k, e.course_id, d - 1)] + matj[(k, e.course_id, d + 1)]
                                      for k in ats), default=0)
                        # heures de la journée : soirée à éviter, CM / TD le matin, TP plutôt l'après-midi
                        heures = [reg.debut + w * reg.pas for w in range(u, u + e.lon)]
                        tard = (P['soir_samedi'] * (e.lon if d == 5 else sum(1 for m in heures if m >= reg.soiree))
                                + sum(cout_cm_td(e, u))
                                + P.get('pref_promo', 0) * cout_promo(e, d, u)
                                + (P.get('matin_tot', 0) * sum(1 for m in heures if m < reg.matin_debut)
                                   if e.type not in ('CM', 'TD') else 0))
                        # matinée finie à 12 h 30, reprise à 13 h 30 : la séance ne touche pas le
                        # bord de son côté et un de ses groupes l'a encore libre
                        if P.get('cale_midi') and bords_midi:
                            bord = w_fm if u <= w_fm else w_pm
                            if not u <= bord < u + e.lon and any(occ[(('A', k), d, bord)] == 0 for k in ats):
                                tard += P['cale_midi']
                        score = (meme, voisin, tard, max(charge[(c, d)] for c in cles) if cles else 0,
                                 -u if e.type.startswith('TP') else u)
                        if meilleur is None or score < meilleur[0]:
                            meilleur = (score, d, u)
                if meilleur is None:
                    fin_prec = None
                    continue
                _, d, u = meilleur
                choisi[e.idx] = (d, u)
                for w in range(u, u + e.lon):
                    for c in cles:
                        occ[(c, d, w)] += 1
                for c in cles:
                    charge[(c, d)] += e.lon
                for k in atomes_de[e.idx]:
                    matj[(k, e.course_id, d)] += 1
                if max_pas is not None:
                    cmtd[(e.enseignant, d)] += e.charge
                fin_prec = rang_jour[d] * U + u + e.lon
        return {f'x_{e.idx}_{d}_{u}': 1 if choisi.get(e.idx) == (d, u) else 0
                for e in evts for d, u in debuts[e.idx]}

    def niveau_de(prob_obj, sol):
        return sum(coef * sol.get(v.name, 0) for v, coef in prob_obj.items())

    # Voisinages de l'amélioration : les séances d'une année d'étude, puis d'une
    # promotion (année × FTP/ALT) ; un voisinage qui couvre presque toute la semaine
    # (calcul d'une seule année) est remplacé par ses promotions.
    voisinages = []
    for a in sorted({e.annee for e in evts}):
        voisinages.append(frozenset(e.idx for e in evts if e.annee == a))
    for a, f in sorted({(a, f) for e in evts for a, f, _, _ in e.public}):
        voisinages.append(frozenset(e.idx for e in evts if any(a2 == a and f2 == f for a2, f2, _, _ in e.public)))
    voisinages = [v for i, v in enumerate(voisinages)
                  if v and v not in voisinages[:i] and (len(v) <= 0.7 * len(evts) or len(evts) <= 40)]
    if not voisinages:
        voisinages = [frozenset(e.idx for e in evts)]

    def ameliorer(prob2, x2, depart, fin):
        """Optimise les préférences par voisinages (« fix-and-optimize »).

        Le modèle complet est trop gros pour que HiGHS améliore la solution de départ
        dans le temps imparti (constaté : la relaxation de la racine prend tout le
        temps, aucune heuristique ne tourne). On libère donc un voisinage à la fois —
        les séances d'une année ou d'une promotion —, tout le reste figé à la
        solution courante, et on garde le résultat s'il ne coûte pas plus. Le niveau
        de placement reste imposé (contrainte niveau_placement).
        Retourne (statut du dernier calcul retenu, nombre de calculs) ; statut None
        si rien n'a pu être évalué."""
        par_evt = defaultdict(list)
        for (i, _, _), v in x2.items():
            par_evt[i].append(v)
        courant, valeur, statut, n = dict(depart), None, None, 0

        def resoudre(libres, limite):
            for i, vs in par_evt.items():
                for v in vs:
                    if i in libres:
                        v.lowBound, v.upBound = 0, 1
                    else:
                        v.lowBound = v.upBound = courant.get(v.name, 0)
            st = prob2.solve(_solveur(nom_solveur, limite, reg.ecart, courant, x2))
            if any(v.varValue is None for v in x2.values()):
                return st, None, None
            return st, {v.name: round(v.varValue) for v in x2.values()}, pulp.value(prob2.objective) or 0.0

        # Évaluation du départ (tout figé : un simple calcul linéaire)
        st, sol, val = resoudre(frozenset(), max(2.0, fin - time.monotonic()))
        if sol is None:
            return None, 0
        courant, valeur, statut = sol, val, st
        sans_gain = 0
        k = 0
        while sans_gain < len(voisinages):
            reste = fin - time.monotonic()
            if reste < 1.5:
                break
            libres = voisinages[k % len(voisinages)]
            k += 1
            st, sol, val = resoudre(libres, min(reste - 0.3, max(3.0, reste / 3)))
            n += 1
            if sol is not None and val <= valeur + 1e-6:
                sans_gain = 0 if val < valeur - 1e-6 else sans_gain + 1
                courant, valeur, statut = sol, val, st
            else:
                sans_gain += 1
                # valeurs du solveur incohérentes avec la solution courante : on la rétablit
                st, sol, val = resoudre(frozenset(), 5.0)
                if sol is None:
                    break
        for vs in par_evt.values():
            for v in vs:
                v.lowBound, v.upBound = 0, 1
                v.varValue = courant.get(v.name, 0)
        return statut, n

    # Résolution en deux phases, chacune partant d'une solution connue.
    # Phase 1 : modèle allégé (contraintes dures seules), placer le plus d'heures
    #   possible, en partant du placement glouton.
    # Phase 2 : modèle complet, en partant de la phase 1 ; son niveau de placement
    #   devient une contrainte et l'objectif ne garde que les préférences (l'écart
    #   toléré porte alors sur elles seules).
    # Sans solution de départ, HiGHS peut passer tout son temps en coupes sans rien
    # trouver de bon (constaté sur S37 et S51 2026-2027).
    t0 = time.monotonic()
    depart = glouton()
    prob, x, vars_de, cout = construire(False)
    obj1 = pulp.lpSum(cout['placement'])
    if indice:
        # placement connu (les PT du premier temps de resoudre_semaine), cours figés à leur
        # place : il devient le départ s'il place plus que le glouton
        connu = {f'x_{e.idx}_{d}_{u}' for e in evts
                 for d, u in ([e.fixe] if e.fixe else [indice[e.idx]] if e.idx in indice else [])
                 if (d, u) in debuts[e.idx]}
        connu = {v.name: 1 if v.name in connu else 0 for v in x.values()}
        if niveau_de(obj1, connu) < niveau_de(obj1, depart) - 1e-6:
            depart = connu
    prob.setObjective(obj1)
    statut = prob.solve(_solveur(nom_solveur, max(3.0, temps * 0.5), min(reg.ecart, 0.001)))
    sol1 = {v.name: round(v.varValue) for v in x.values() if v.varValue is not None}
    # À placement égal, le glouton reste le départ : lui tient compte de l'espacement
    # des matières et de la charge des journées, la phase 1 de rien d'autre que le placement
    if sol1 and niveau_de(obj1, sol1) < niveau_de(obj1, depart) - 1e-6:
        depart = sol1
    else:                                      # solveur pire que le glouton : on garde le glouton
        for v in x.values():
            v.varValue = depart.get(v.name, 0)
    tours = 0
    if temps - (time.monotonic() - t0) > 3:
        prob2, x2, vars_de2, cout2 = construire(True)
        obj2 = pulp.lpSum(cout2['placement'])
        if cout2['placement']:            # rien à placer (tout est imposé) : pas de niveau à tenir
            prob2 += obj2 <= niveau_de(obj2, depart) + 1e-6, 'niveau_placement'
        prob2.setObjective(pulp.lpSum(t for cat, termes in cout2.items() if cat != 'placement' for t in termes))
        statut2, tours = ameliorer(prob2, x2, depart, t0 + temps)
        if statut2 is not None:
            prob, x, vars_de, cout, statut = prob2, x2, vars_de2, cout2, statut2
    duree = round(time.monotonic() - t0, 1)

    placements, non_places = [], []
    if not any(v.varValue is not None for v in x.values()) and x:
        return None, list(evts), {'statut': _statut(prob, statut), 'duree_s': duree,
                                  'variables': len(x), 'contraintes': len(prob.constraints)}
    for e in evts:
        choix = next(((d, u) for d, u, v in vars_de[e.idx] if (v.varValue or 0) > 0.5), None)
        if choix:
            placements.append((e, choix[0], choix[1]))
        else:
            non_places.append(e)
    penalites = {}
    for cat, termes in cout.items():
        if cat != 'placement':
            val = round(sum(pulp.value(t) or 0 for t in termes), 1)
            if val:
                penalites[cat] = val
    mj, ld, lg, cas = bilan_espacement(evts, espacement, {e.idx: d for e, d, _ in placements})
    infos = {'statut': _statut(prob, statut), 'duree_s': duree,
             'variables': len(x), 'contraintes': len(prob.constraints),
             'cout_preferences': round(sum(penalites.values()), 1), 'penalites': penalites,
             'voisinages_calcules': tours,
             'espacement': {'meme_jour': mj, 'lendemain': ld, 'ecart_long': lg,
                            'cas': [{'type': t, 'matiere': m, 'public': p, 'jours': j} for t, m, p, j in cas[:60]]}}
    return placements, non_places, infos


# ───────────────────────── salles concrètes ─────────────────────────

def attribuer_salles(don, placements, fixes, semaine, avert):
    """Salle précise de chaque séance placée : (e, jour, pas) -> room_id ou None."""
    reg = don.reg
    occupe = defaultdict(list)    # room_id -> [(jour, début, fin)] en pas depuis reg.debut
    for f in fixes:
        if f['room_id']:
            occupe[f['room_id']].append((int(f['day_of_week']),
                                         (_minutes(f['start_time']) - reg.debut) / reg.pas,
                                         (_minutes(f['end_time']) - reg.debut) / reg.pas))

    def libre(rid, d, u, lon):
        return all(not (dd == d and u < f and s < u + lon) for dd, s, f in occupe[rid])

    def prendre(rid, d, u, lon):
        occupe[rid].append((d, u, u + lon))

    salle = {}
    tri = sorted(placements, key=lambda p: (p[1], p[2], -p[0].lon))
    for e, d, u in tri:                                  # cours figés : leur salle d'avant
        if e.fixe and e.salle_fixe and libre(e.salle_fixe, d, u, e.lon):
            salle[e.idx] = e.salle_fixe
            prendre(e.salle_fixe, d, u, e.lon)
    for e, d, u in tri:                                  # salles précises d'abord
        if e.idx in salle:
            continue
        if e.salle and e.salle[0] == 'R':
            salle[e.idx] = e.salle[1]
            prendre(e.salle[1], d, u, e.lon)
    besoin_std = []
    for e, d, u in tri:
        if e.idx in salle or not e.salle or e.salle[0] in ('R', 'X'):
            continue
        if e.salle == ('INFO',):
            fixe = don.salle_info['id'] if don.salle_info else None
            if fixe and libre(fixe, d, u, e.lon):
                salle[e.idx] = fixe
                prendre(fixe, d, u, e.lon)
                continue
            avert.append(f'S{semaine} · {e.libelle} ({JOURS[d]} {_hhmm(reg.debut + u * reg.pas)}) '
                         f': salle info mobile, dans une salle banale')
        besoin_std.append((e, d, u))
    dernier_lieu = {}                                    # LimitMoves : garder la même salle
    for e, d, u in besoin_std:
        pref = [dernier_lieu.get(('E', e.enseignant, d)), dernier_lieu.get(('P', e.public, d))]
        candidates = [r for r in pref if r] + [s['id'] for s in don.pool_std]
        rid = next((r for r in candidates if libre(r, d, u, e.lon)), None)
        if rid is None:
            avert.append(f'S{semaine} · {e.libelle} : plus de salle banale libre, salle à choisir')
        else:
            prendre(rid, d, u, e.lon)
            dernier_lieu[('E', e.enseignant, d)] = dernier_lieu[('P', e.public, d)] = rid
        salle[e.idx] = rid
    return salle


# ───────────────────────── orchestration ─────────────────────────

def _charges(semaine, evts, reg, faces=None):
    """Heures prévues par partie d'effectif (contrôle ALT ≤ 40 h, FTP 25–30 h) ; année à
    listes d'étudiants : étudiant par étudiant (`faces` : FTP / ALT de chaque inscription)."""
    out = []
    atomes = _atomes(evts)
    pire = {}
    for membres, (an, face, _, _) in atomes.items():
        if face == 'LISTE':
            continue
        h = sum(evts[i].lon for i in membres) * reg.pas / 60
        pire[(an, face)] = max(pire.get((an, face), 0), h)
    for an in _annees_listes(evts):
        par_etu = defaultdict(int)
        for e in evts:
            if e.annee == an:
                for s in e.etudiants:
                    par_etu[s] += e.lon
        for s, lon in par_etu.items():
            face = (faces or {}).get(s)
            if face in ('FTP', 'ALT'):
                pire[(an, face)] = max(pire.get((an, face), 0), lon * reg.pas / 60)
    for (an, face), h in sorted(pire.items()):
        if face == 'ALT' and h > 40:
            alerte = 'plus de 40 h'
        elif face == 'FTP' and not 25 <= h <= 30:
            alerte = 'hors cible 25–30 h'
        else:
            alerte = None
        out.append({'semaine': semaine, 'annee': an, 'formation': face, 'heures': h, 'alerte': alerte})
    return out


def _ordre_semaines(semaines, debut_annee):
    return sorted(set(semaines), key=lambda w: (w < debut_annee, w))


def _ecrire(db, semaines_ok, resultats, reg):
    cols = [r[1] for r in db.execute('PRAGMA table_info(timetable_slots)').fetchall()]
    if 'group_index' not in cols:       # migrations additives, faites à la première écriture
        db.execute('ALTER TABLE timetable_slots ADD COLUMN group_index INTEGER')
    if 'fige' not in cols:
        db.execute('ALTER TABLE timetable_slots ADD COLUMN fige INTEGER DEFAULT 0')
    if 'origine' not in cols:
        db.execute('ALTER TABLE timetable_slots ADD COLUMN origine TEXT')
    for col in ('hp_jour INTEGER', 'hp_debut TEXT'):
        if col.split()[0] not in cols:
            db.execute(f'ALTER TABLE timetable_slots ADD COLUMN {col}')
    filtre, args = _filtre_annees(reg)
    for w in semaines_ok:
        if reg.annees:
            db.execute(f'''DELETE FROM timetable_slots WHERE week_number = ? AND course_session_id IN (
                               SELECT cs.id FROM course_sessions cs JOIN courses c ON c.id = cs.course_id
                               JOIN semesters s ON s.id = c.semester_id WHERE 1=1{filtre})''', (w, *args))
        else:
            db.execute('DELETE FROM timetable_slots WHERE week_number = ?', (w,))
    n = 0
    for c in resultats:
        db.execute('''INSERT INTO timetable_slots
                          (course_session_id, week_number, day_of_week, start_time, end_time,
                           room_id, teacher_id, formation_type, group_index, fige, origine, hp_jour, hp_debut)
                      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)''',
                   (c['course_session_id'], c['week_number'], c['day_of_week'], c['start_time'],
                    c['end_time'], c['room_id'], c['teacher_id'], c['formation_type'], c['group_index'],
                    1 if c.get('fige') else 0, c.get('origine'), c.get('hp_jour'), c.get('hp_debut')))
        n += 1
    return n


def _poser_etudiants(evts, etudiants):
    """Étudiants de chaque séance, d'après les listes de groupes (`etudiants['seances']` :
    {(séance, groupe): frozenset d'inscriptions}, calculé par app.py)."""
    seances = (etudiants or {}).get('seances') or {}
    for e in evts:
        e.etudiants = seances.get((e.session_id, e.groupe)) or None


def generer(db, data, etudiants=None):
    """Point d'entrée : résout les semaines demandées et écrit timetable_slots.

    `etudiants` (facultatif) : {'seances': {(séance, groupe): frozenset(inscriptions)},
    'faces': {inscription: 'FTP' | 'ALT'}}, d'après Promotions › Groupes. Une année d'étude
    dont toutes les séances de la semaine ont leur liste voit ses conflits calculés
    étudiant par étudiant ; sinon, groupes emboîtés (`public`)."""
    reg = lire_reglages(data)
    nom_solveur = reg.solveur or solveur_disponible()
    if not nom_solveur:
        raise RuntimeError('Aucun solveur PuLP disponible : pip install "pulp>=2.9,<3" (highspy en option)')
    t_debut = time.monotonic()
    avert = []
    don = Donnees(db, reg)
    don.lire_listes(etudiants)
    semaines = reg.semaines or [r[0] for r in db.execute(
        'SELECT DISTINCT week_number FROM weekly_hours WHERE hours > 0')]
    semaines = _ordre_semaines(semaines, don.debut_annee)

    sans_dispo = sorted({don.enseignants[t]['name'] for t in don.dispos if not don.a_des_dispos(t)})
    if sans_dispo:
        avert.append(f'{len(sans_dispo)} enseignant(s) sans dispos saisies, supposés toujours disponibles : '
                     + ', '.join(sans_dispo[:12]) + (' …' if len(sans_dispo) > 12 else ''))
    if reg.feries and don.jours_fermes is None:
        avert.append(f'Jours fériés et ponts {don.annee_univ or "de l’année"} pas encore enregistrés : jours fériés '
                     'légaux pris, sans pont (Répartition journalière › Jours fériés et ponts)')

    rapport, conflits, charges, creneaux, ok, restantes = [], [], [], [], [], []
    noms_cours = {r[0]: r[1] for r in db.execute('SELECT id, name FROM courses')}
    catalogue = catalogue_seances(db, don)
    faces = (etudiants or {}).get('faces') or {}
    sem_listes, sem_repli = set(), set()       # semestres calculés avec / sans les listes de groupes
    for w in semaines:
        restant = reg.temps_total - (time.monotonic() - t_debut)
        if restant < 8:
            restantes.append(w)
            continue
        evts = evenements_semaine(db, don, w, avert)
        _poser_etudiants(evts, etudiants)
        charges_w = _charges(w, evts, reg, faces) if evts else []        # charge prévue par la répartition
        # cours figés (repris d'Hyperplanning…), même ceux que la répartition ne prévoit pas
        appliquer_figes(evts, cours_figes(db, reg, w), reg, w, avert, catalogue, don.enseignants)
        _poser_etudiants(evts, etudiants)
        if etudiants is not None:
            listes = _annees_listes(evts)
            for e in evts:
                (sem_listes if e.annee in listes else sem_repli).add(e.semestre)
        if not evts:
            ok.append(w)
            rapport.append({'semaine': w, 'statut': 'vide', 'seances': 0})
            continue
        charges.extend(charges_w)
        fixes = occupations_fixes(db, don, w)
        cal = calendrier_semaine(don, w)
        ferme, ferie_semaine, feries, jours_fermes = cal
        if feries:
            rouvert = ferie_semaine and reg.jeudi_ftp_libre is not None and 3 not in jours_fermes
            avert.append(f'S{w} · {"jour fermé" if len(feries) == 1 else "jours fermés"} : {", ".join(feries)} — '
                         f'aucun cours {"ce jour-là" if len(feries) == 1 else "ces jours-là"}'
                         + (', jeudi après-midi ouvert aux FTP' if rouvert else ''))
        # Contrôle préalable (pré-analyse de flop!) : assez de dispos pour ses heures ?
        ouverts = {(d, u) for d in reg.jours for u in range(reg.nb_pas)} - ferme
        for tid in {e.enseignant for e in evts if e.enseignant and not e.fixe}:
            besoin = sum(e.lon for e in evts if e.enseignant == tid and not e.fixe)
            offre = len(ouverts - don.dispos_de(tid, w)[0])
            if offre < besoin:
                avert.append(f'S{w} · {don.enseignants[tid]["name"]} : {besoin * reg.pas / 60:g} h à placer '
                             f'pour {offre * reg.pas / 60:g} h de dispos')
        placements, non_places, infos = resoudre_semaine(
            w, evts, don, fixes, max(5.0, min(reg.temps_max, restant - 5)), nom_solveur, avert, cal)
        infos.update({'semaine': w, 'seances': len(evts)})
        if feries:
            infos['feries'] = feries
            infos['jours_fermes'] = jours_fermes
        if placements is None:
            infos['statut_edt'] = 'sans solution dans le temps imparti'
            rapport.append(infos)
            continue
        salles = attribuer_salles(don, placements, fixes, w, avert)
        ok.append(w)
        nom_salle = {s['id']: s['name'] for s in don.salles}
        nom_ens = lambda t: don.enseignants[t]['name'] if t in don.enseignants else None   # noqa: E731
        for e, d, u in placements:
            debut = reg.debut + u * reg.pas
            fin = debut + e.lon * reg.pas
            if e.exact and e.fixe == (d, u):          # cours figé hors grille : son heure exacte
                debut, fin = e.exact
            rid = salles.get(e.idx)
            creneaux.append({
                'course_session_id': e.session_id, 'week_number': w, 'day_of_week': d,
                'start_time': _hhmm(debut), 'end_time': _hhmm(fin),
                'room_id': rid, 'teacher_id': e.enseignant, 'formation_type': e.formation,
                # groupe noté seulement quand la séance en a plusieurs (sinon NULL)
                'group_index': e.groupe if e.nb_groupes > 1 else None,
                # mêmes champs que GET /api/timetable/week (affichage de l'aperçu)
                'libelle': e.libelle, 'course_code': e.code, 'teaching_type': e.type,
                'form_type': e.formation, 'year_group': e.annee, 'semester_code': e.semestre,
                'sem_mut': 1 if e.semestre in don.mut else 0,
                'teacher_name': nom_ens(e.enseignant), 'room_name': nom_salle.get(rid),
                'course_name': noms_cours.get(e.course_id),
                # promotions concernées (vue Planning) : [[année, 'FTP'|'ALT'], …]
                'publics': sorted({(a, f) for a, f, _, _ in e.public}),
                # cours gardé à sa place : il le reste au prochain calcul (et garde son origine)
                'fige': 1 if e.fixe else 0, 'origine': e.origine if e.fixe else None,
                'hp_jour': e.hp_pos[0] if e.fixe and e.hp_pos else None,
                'hp_debut': e.hp_pos[1] if e.fixe and e.hp_pos else None})
        for e in non_places:
            conflits.append({'week': w, 'session_id': e.session_id, 'course': e.code, 'type': e.type,
                             'group': e.groupe if e.nb_groupes > 1 else None, 'teacher_id': e.enseignant,
                             'teacher_name': nom_ens(e.enseignant), 'year_group': e.annee,
                             'form_type': e.formation,
                             'hours': (e.exact[1] - e.exact[0]) / 60 if e.exact else e.lon * reg.pas / 60,
                             'reason': ('Cours figé : sa place n\'est plus possible' if e.fixe
                                        else 'Semaine de vacances' if don.en_vacances(e.public, w)
                                        else 'PT placé en dernier : plus de créneau compatible (enseignant, '
                                             'groupe ou salle) une fois les CM, TD et TP placés'
                                        if _est_pt_libre(e) and infos.get('pt_en_dernier')
                                        else 'Aucun créneau compatible (enseignant, groupe ou salle)')})
        infos.update({'places': len(placements), 'non_places': len(non_places),
                      'figes': sum(1 for e, _, _ in placements if e.fixe)})
        rapport.append(infos)

    if etudiants is not None and (sem_listes or sem_repli):
        tri = lambda s: sorted(x for x in s if x)    # noqa: E731
        repli = tri(sem_repli - sem_listes)
        avert.insert(0, 'Conflits d\'étudiants ' + (
            f'd\'après les listes de groupes (Promotions › Groupes) : {", ".join(tri(sem_listes))}' if sem_listes
            else 'd\'après l\'emboîtement des groupes : aucune liste de groupes complète')
            + (f' ; sans liste complète (groupes emboîtés, un TP dans son TD) : {", ".join(repli)}'
               if sem_listes and repli else ''))
    ecrits = 0
    if not reg.simulation and ok:
        ecrits = _ecrire(db, ok, creneaux, reg)
        db.commit()
    res = {
        'moteur': 'pulp', 'solveur': nom_solveur, 'simulation': reg.simulation,
        'generated_slots': ecrits if not reg.simulation else len(creneaux),
        'weeks_processed': len(ok), 'conflicts': conflits[:200], 'nb_conflits': len(conflits),
        'semaines_ecrites': [] if reg.simulation else list(ok),
        'semaines': rapport, 'semaines_restantes': restantes,
        'charges': [c for c in charges if c['alerte']], 'avertissements': avert[:300],
        'duree_s': round(time.monotonic() - t_debut, 1),
        'listes_groupes': {'semestres': sorted(x for x in sem_listes if x),
                           'repli': sorted(x for x in sem_repli - sem_listes if x)},
    }
    if reg.simulation:
        res['creneaux'] = creneaux
    return res


if __name__ == '__main__':   # essai en ligne de commande, sur une copie de base
    import argparse
    import sqlite3

    ap = argparse.ArgumentParser(description="Solveur d'EDT GestionEDT (PuLP)")
    ap.add_argument('base')
    ap.add_argument('--semaines', type=int, nargs='*', default=[])
    ap.add_argument('--annees', type=int, nargs='*')
    ap.add_argument('--temps', type=float, default=20)
    ap.add_argument('--total', type=float, default=1e9)
    ap.add_argument('--solveur')
    ap.add_argument('--ecrire', action='store_true', help='écrit timetable_slots (sinon simulation)')
    ap.add_argument('--json', action='store_true')
    a = ap.parse_args()
    con = sqlite3.connect(a.base)
    con.row_factory = sqlite3.Row
    r = generer(con, {'semaines': a.semaines, 'annees': a.annees, 'temps_max': a.temps,
                      'temps_total': a.total, 'simulation': not a.ecrire, 'solveur': a.solveur})
    if a.json:
        print(json.dumps(r, ensure_ascii=False, indent=1, default=str))
    else:
        for s in r['semaines']:
            print(s)
        print('conflits :', r['nb_conflits'])
        for c in r['conflicts'][:20]:
            print('  ', c)
        print('charges hors cible :', len(r['charges']))
        for m in r['avertissements'][:30]:
            print('  !', m)
        print('durée totale', r['duree_s'], 's ; solveur', r['solveur'])
