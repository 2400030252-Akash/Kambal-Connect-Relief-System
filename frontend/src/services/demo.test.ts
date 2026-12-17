import { describe, expect, it } from 'vitest'
import { analytics, need, sum } from './analytics'
import { freshState, transition } from './gateway'
import { extract, samples } from './request'
import { stateSchema, languages } from '../types/domain'

describe('Shared demo state', () => {
  it('balances stock, plans, receipts and current demand', () => {
    const s = freshState()
    expect(s.shelters.map(need)).toEqual([65, 55, 70, 40, 45, 35, 50, 30])
    expect(s.volunteers).toHaveLength(5)
    expect(analytics(s)).toMatchObject({
      available: 300,
      demand: 390,
      gap: 90,
      covered: 45,
      inProgress: 0,
      critical: expect.any(Array),
    })
    expect(analytics(s).critical).toHaveLength(3)
    for (const i of s.inventory.filter((i) => i.category === 'Blankets')) {
      const assignments = s.allocations.filter((a) => a.inventoryId === i.id)
      expect(
        sum(
          assignments.filter((a) => a.status === 'Planned'),
          (a) => a.quantity,
        ),
      ).toBe(i.onHand)
      expect(
        sum(
          assignments.filter((a) => a.status === 'Delivered'),
          (a) => a.quantity,
        ),
      ).toBe(i.delivered)
    }
  })
  it('preserves demand and impact until delivery and rejects duplicate claims', () => {
    const s = freshState()
    const id = s.allocations[0].id
    const claim = { type: 'claim', id, volunteerId: s.volunteers[0].id } as const
    const claimed = transition(s, claim)
    expect(analytics(claimed)).toMatchObject({
      available: 245,
      demand: 390,
      covered: 45,
      inProgress: 55,
      gap: 90,
    })
    expect(() => transition(claimed, { ...claim, volunteerId: s.volunteers[1].id })).toThrow()
    expect(() => transition(claimed, { ...claim, id: s.allocations[1].id })).toThrow()
    expect(() => transition(s, { ...claim, volunteerId: s.volunteers[3].id })).toThrow()
    expect(() =>
      transition(claimed, { type: 'inventory', data: { ...s.inventory[0], reserved: 0 } }),
    ).toThrow()
    expect(() =>
      transition(claimed, { type: 'shelter', data: { ...s.shelters[0], blankets: 99 } }),
    ).toThrow()
    const travelling = transition(claimed, { type: 'depart', id })
    expect(analytics(travelling).covered).toBe(45)
    const done = transition(travelling, { type: 'deliver', id })
    expect(analytics(done)).toMatchObject({
      available: 245,
      demand: 335,
      covered: 100,
      gap: 90,
      inProgress: 0,
    })
    expect(() => transition(done, { type: 'deliver', id })).toThrow()
    expect(done.shelters[0].blankets).toBe(95)
    expect(s.shelters[0].blankets).toBe(40)
  })
  it('cancels without reassignment', () => {
    const s = freshState()
    const id = s.allocations[0].id
    const claimed = transition(s, { type: 'claim', id, volunteerId: s.volunteers[0].id })
    const result = transition(claimed, { type: 'cancel', id })
    expect(result.deliveries[0].status).toBe('Cancelled')
    expect(result.allocations[0].status).toBe('Planned')
    expect(analytics(result)).toMatchObject({ available: 300, inProgress: 0, covered: 45 })
  })
  it('rejects invalid storage, shortages and bad overrides', () => {
    const s = freshState()
    for (const change of [
      { version: 10 },
      { inventory: [] },
      { shelters: [] },
      { volunteers: [] },
    ]) {
      expect(stateSchema.safeParse({ ...s, ...change }).success).toBe(false)
    }
    for (const [onHand, reserved] of [
      [1, 2],
      [-1, 0],
      [2.3, 0],
      [100, -1],
    ]) {
      expect(() =>
        transition(s, { type: 'inventory', data: { ...s.inventory[0], onHand, reserved } }),
      ).toThrow()
    }
    expect(() =>
      transition(s, {
        type: 'override',
        id: s.allocations[0].id,
        quantity: 80,
        inventoryId: s.inventory[0].id,
      }),
    ).toThrow()
  })
  it.each(languages)(
    'extracts the %s sample, updates the snapshot and avoids double counting',
    (language) => {
      const input = extract(samples[language], 'Auto Detect')!
      expect(input).toMatchObject({ people: 60, existing: 25, language })
      expect(input.items[0].quantity).toBe(35)
      expect(input.items.length).toBe(language === 'English' ? 2 : 1)
      const s = freshState()
      const data = {
        ...input,
        shelterId: s.shelters[0].id,
        location: s.shelters[0].location,
        notes: '',
      }
      const next = transition(s, { type: 'request', data })
      expect(analytics(next).demand).toBe(360)
      expect(analytics(transition(next, { type: 'request', data })).demand).toBe(360)
    },
  )
  it('does not infer unsupported messages', () => {
    expect(extract('please send 30 blankets', 'Auto Detect')).toBeNull()
    expect(extract(samples.Hindi, 'English')).toBeNull()
  })
})
