// `claude plugin test mod`
import type { SessionMeasureInput } from 'claude-code'
import { expect, test } from 'claude-code/testing'

const CONTEXT = { percent: 9 } as unknown as SessionMeasureInput['context']

const mesure = (
  rateLimits: SessionMeasureInput['rateLimits'],
  changed: SessionMeasureInput['changed'] = ['rateLimits'],
): SessionMeasureInput => ({ context: CONTEXT, rateLimits, changed })

type Corps = Extract<Parameters<typeof test>[1], (...args: any) => any>

/** Le moteur sous le mod : il répond à l'appel et garde ce qui est écrit. */
function moteur(on: Parameters<Corps>[1]) {
  const ecrits: { path: string; text: string }[] = []

  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('env.get', (_, e) => (e.name === 'USERPROFILE' ? { value: 'C:\\Users\\test' } : { value: undefined }))
  on('clock.now', () => ({ value: 1000 }))
  on('fs.write', (_, e) => {
    ecrits.push({ path: e.path, text: e.text })
    return { value: undefined }
  })

  return ecrits
}

test('une mesure écrit le relevé au format commun', async ($, on) => {
  const ecrits = moteur(on)

  await $.session.measure(
    mesure([
      { kind: 'five_hour', percentUsed: 4.4, resetsAt: '2026-11-01T20:09:59.000Z' },
      { kind: 'seven_day', percentUsed: 34.5 },
    ]),
  )

  expect(ecrits).toHaveLength(1)
  expect(ecrits[0]?.path).toBe('C:\\Users\\test\\.claude\\usage-snapshot.json')
  expect(JSON.parse(ecrits[0]?.text ?? '')).toEqual({
    capturedAt: 1000,
    source: 'mod',
    five_hour: { usedPercent: 4, precisePercent: 4.4, resetAt: Date.parse('2026-11-01T20:09:59.000Z') },
    seven_day: { usedPercent: 35, precisePercent: 34.5, resetAt: null },
  })
})

test('une fenêtre absente reste nulle', async ($, on) => {
  const ecrits = moteur(on)

  await $.session.measure(mesure([{ kind: 'seven_day', percentUsed: 34 }]))

  expect(JSON.parse(ecrits[0]?.text ?? '').five_hour).toBe(null)
})

test('sans limite mesurée, le dernier relevé est conservé', async ($, on) => {
  const ecrits = moteur(on)

  await $.session.measure(mesure([]))
  await $.session.measure(mesure([{ kind: 'spend_limit', percentUsed: 12 }]))

  expect(ecrits).toHaveLength(0)
})

test('une réponse sans changement de limite redate quand même le relevé', async ($, on) => {
  const ecrits = moteur(on)

  await $.session.measure(mesure([{ kind: 'seven_day', percentUsed: 34 }], ['context']))

  expect(ecrits).toHaveLength(1)
})
