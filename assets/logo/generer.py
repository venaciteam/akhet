"""Images de marque d'Akhet, à partir d'une seule description du logo.

Recette commune des applis Venacity : carré arrondi plein cadre (rayon 22 %),
dégradé vertical d'une seule teinte, symbole blanc avec un seul élément plein
et le reste pâle.

    python assets/logo/generer.py
        fichiers du logo choisi (PNG, .ico pour Windows, .icns pour le Mac)
    python assets/logo/generer.py --apercu [autres icônes…]
        planche des variantes (apercu.png), avec les autres icônes en référence

Logo choisi : C3, le disque prune. Un disque pâle que l'eau
pleine remplit : la crue, et la jauge du quota.
"""

import math
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFont

ICI = Path(__file__).resolve().parent
SURECHANTILLONNAGE = 8

TEINTES = {
    "Faïence": ((92, 226, 208), (10, 138, 146)),
    "Terre cuite": ((244, 140, 112), (178, 58, 48)),
    "Prune": ((214, 134, 232), (122, 48, 150)),
}
CHOIX = ("C", "Prune")
BLANC = (255, 255, 255)


def fond(g, haut, bas):
    image = Image.new("RGBA", (g, g))
    trace = ImageDraw.Draw(image)
    for y in range(g):
        t = y / g
        trace.line([(0, y), (g, y)], fill=tuple(round(a + (b - a) * t) for a, b in zip(haut, bas)) + (255,))
    masque = Image.new("L", (g, g), 0)
    ImageDraw.Draw(masque).rounded_rectangle([0, 0, g - 1, g - 1], radius=round(g * 0.22), fill=255)
    sortie = Image.new("RGBA", (g, g), (0, 0, 0, 0))
    sortie.paste(image, (0, 0), masque)
    return sortie, masque


def onde(x, y0, amplitude, longueur, phase=0.0):
    return y0 + amplitude * math.sin(2 * math.pi * (x / longueur + phase))


def ruban(d, u, y0, amplitude, longueur, epaisseur, alpha, phase=0.0, x0=212, x1=812):
    """Ligne ondulée à bouts ronds, tracée par disques pour un bord net."""
    r = epaisseur / 2
    n = 900
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        y = onde(x, y0, amplitude, longueur, phase)
        d.ellipse([(x - r) * u, (y - r) * u, (x + r) * u, (y + r) * u], fill=BLANC + (alpha,))


def ondes(d, u, petit, masque):
    """A. Les ondes : l'eau monte, la ligne du bas est pleine."""
    if petit:
        ruban(d, u, 350, 52, 560, 112, 120, x0=236, x1=788)
        ruban(d, u, 640, 52, 560, 150, 255, x0=236, x1=788)
    else:
        ruban(d, u, 300, 42, 400, 62, 95, x0=232, x1=792)
        ruban(d, u, 480, 42, 400, 78, 165, x0=232, x1=792)
        ruban(d, u, 690, 42, 400, 116, 255, x0=232, x1=792)


def jauge(d, u, petit, masque):
    """B. La jauge : l'arc du compteur, une onde pleine au creux."""
    c, r = 512, 316
    e = 118 if petit else 82
    boite = [(c - r - e / 2) * u, (c - r - e / 2) * u, (c + r + e / 2) * u, (c + r + e / 2) * u]
    d.arc(boite, 130, 410, fill=BLANC + (95,), width=round(e * u))
    d.arc(boite, 130, 300, fill=BLANC + (255,), width=round(e * u))
    for angle, alpha in ((130, 255), (300, 255), (410, 95)):
        a = math.radians(angle)
        x, y = c + r * math.cos(a), c + r * math.sin(a)
        d.ellipse([(x - e / 2) * u, (y - e / 2) * u, (x + e / 2) * u, (y + e / 2) * u], fill=BLANC + (alpha,))
    if petit:
        d.ellipse([(c - 92) * u, (c - 92) * u, (c + 92) * u, (c + 92) * u], fill=BLANC + (255,))
    else:
        ruban(d, u, 512, 34, 276, 62, 255, x0=374, x1=650)


def disque(d, u, petit, masque):
    """C. Le disque : un soleil pâle que l'eau pleine remplit, comme une jauge."""
    c, r = 512, 344 if petit else 322
    haut = 520
    amplitude, longueur = (50, 620) if petit else (38, 430)
    d.ellipse([(c - r) * u, (c - r) * u, (c + r) * u, (c + r) * u], fill=BLANC + (95,))
    g = round(1024 * u)
    eau = Image.new("L", (g, g), 0)
    points = [(x * u, onde(x - c, haut, amplitude, longueur) * u) for x in range(0, 1025, 4)]
    ImageDraw.Draw(eau).polygon(points + [(g, g), (0, g)], fill=255)
    rond = Image.new("L", (g, g), 0)
    ImageDraw.Draw(rond).ellipse([(c - r) * u, (c - r) * u, (c + r) * u, (c + r) * u], fill=255)
    d._image.paste(Image.new("RGBA", (g, g), BLANC + (255,)), (0, 0), ImageChops.multiply(eau, rond))


MOTIFS = {"A": ("Les ondes", ondes), "B": ("La jauge", jauge), "C": ("Le disque", disque)}


def icone(taille, motif=CHOIX[0], teinte=CHOIX[1]):
    g = taille * SURECHANTILLONNAGE
    image, masque = fond(g, *TEINTES[teinte])
    calque = Image.new("RGBA", (g, g), (0, 0, 0, 0))
    # Chaque passe est composée à part : deux formes pâles ne s'additionnent pas.
    MOTIFS[motif][1](ImageDraw.Draw(calque), g / 1024, taille <= 32, masque)
    vide = Image.new("RGBA", (g, g), (0, 0, 0, 0))
    image = Image.alpha_composite(image, Image.composite(calque, vide, masque))
    return image.resize((taille, taille), Image.LANCZOS)


def avec_marge(taille):
    """Grille du Dock de macOS : marge de 100/1024 autour du carré."""
    marge = round(taille * 100 / 1024)
    image = Image.new("RGBA", (taille, taille), (0, 0, 0, 0))
    image.alpha_composite(icone(taille - 2 * marge), (marge, marge))
    return image


def fichiers():
    icone(512).save(ICI / "akhet-512.png", optimize=True)
    icone(256).save(ICI / "akhet-256.png", optimize=True)
    tailles = [16, 20, 24, 32, 40, 48, 64, 128, 256]
    images = [icone(t) for t in tailles]
    images[-1].save(ICI / "akhet.ico", sizes=[(t, t) for t in tailles], append_images=images[:-1])
    avec_marge(1024).save(ICI / "akhet.icns", append_images=[avec_marge(t) for t in (32, 64, 128, 256, 512)])


def police(corps, gras=False):
    for nom in (["segoeuib.ttf", "Arial Bold.ttf"] if gras else ["segoeui.ttf", "Arial.ttf"]):
        try:
            return ImageFont.truetype(nom, corps)
        except OSError:
            pass
    return ImageFont.load_default()


def apercu(references):
    marge, colonne, ligne = 48, 470, 268
    largeur = marge * 2 + 150 + colonne * len(TEINTES)
    hauteur = 100 + ligne * len(MOTIFS) + (210 if references else 0) + marge
    planche = Image.new("RGBA", (largeur, hauteur), (24, 25, 30, 255))
    d = ImageDraw.Draw(planche)
    for j, teinte in enumerate(TEINTES):
        d.text((marge + 150 + j * colonne, 40), f"{j + 1}. {teinte}", font=police(26, True), fill=(235, 235, 240))
    for i, (cle, (nom, _)) in enumerate(MOTIFS.items()):
        y = 100 + i * ligne
        d.text((marge, y + 70), cle, font=police(54, True), fill=(235, 235, 240))
        d.text((marge, y + 140), nom, font=police(20), fill=(170, 172, 182))
        for j, teinte in enumerate(TEINTES):
            x = marge + 150 + j * colonne
            planche.alpha_composite(icone(200, cle, teinte), (x, y + 14))
            x += 224
            for t in (64, 32, 16):
                planche.alpha_composite(icone(t, cle, teinte), (x, y + 14 + (200 - t) // 2))
                x += t + 22
    if references:
        y = 100 + ligne * len(MOTIFS) + 10
        d.text((marge, y), "Les autres applis, pour comparer", font=police(20), fill=(170, 172, 182))
        x = marge
        for chemin in references:
            image = Image.open(chemin).convert("RGBA").resize((112, 112), Image.LANCZOS)
            planche.alpha_composite(image, (x, y + 44))
            x += 112 + 28
    planche.convert("RGB").save(ICI / "apercu.png")


if __name__ == "__main__":
    if "--apercu" in sys.argv:
        apercu([Path(a) for a in sys.argv[sys.argv.index("--apercu") + 1:]])
    else:
        fichiers()
