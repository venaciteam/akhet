/**
 * Mod d'Akhet : note la part utilisée de l'abonnement Claude dans
 * `~/.claude/usage-snapshot.json`, que lisent l'appli Mac, l'appli Windows et
 * le plugin Stream Deck.
 *
 * Claude Code donne ces chiffres à la fin de chaque tour, et quand une fenêtre
 * bouge d'un point entier. Rien d'autre n'est lu ni écrit : ni conversation, ni
 * identifiant.
 */

import type { Register, SessionRateLimit } from 'claude-code'

const borner = (valeur: number) => Math.max(0, Math.min(100, valeur))

function fenetre(limite: SessionRateLimit | undefined) {
  if (limite === undefined || !Number.isFinite(limite.percentUsed)) return null

  const reset = limite.resetsAt === undefined ? NaN : Date.parse(limite.resetsAt)

  return {
    usedPercent: Math.round(borner(limite.percentUsed)),
    // Des entiers en pratique, alors que Claude Code annonce « au plus une
    // décimale » : la prévision en profitera si elle vient.
    precisePercent: borner(limite.percentUsed),
    resetAt: Number.isFinite(reset) ? reset : null,
  }
}

export const register: Register = on => {
  on('session.measure', async ($, e, next) => {
    const suite = await next(e)

    const cinqHeures = fenetre(e.rateLimits.find(l => l.kind === 'five_hour'))
    const septJours = fenetre(e.rateLimits.find(l => l.kind === 'seven_day'))
    // Sans mesure, le dernier relevé valable reste en place.
    if (!cinqHeures && !septJours) return suite

    const dossier = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
    if (dossier === undefined) return suite

    // Écrit même à pourcentage égal : la date prouve qu'une réponse est arrivée.
    await $.fs.write(
      `${dossier}/.claude/usage-snapshot.json`,
      JSON.stringify({
        capturedAt: await $.clock.now(),
        source: 'mod',
        five_hour: cinqHeures,
        seven_day: septJours,
      }),
    )

    return suite
  })
}
