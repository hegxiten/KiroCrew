import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

import PendingDecisionCard from '../components/PendingDecisionCard'
import { api, ApiError } from '../api/client'

/**
 * The "Waiting on you" card for a buried [OPTIONS:] decision.
 *
 * The backend suite (test_slot_pending_decision.py) pins WHEN the payload is
 * raised; these tests pin what the card DOES with it — the chip semantics
 * (composer fill vs Quick Send), and the dismiss round-trip's three exits
 * (confirmed, stale-404, retryable failure). The mount gating (question card
 * owns the band) lives at the call sites and is asserted by inspection there:
 * this component is deliberately store-free, everything arrives as props.
 */

const DECISION = {
  options: ['Retry again', 'Check mainline', 'Stop'],
  excerpt: 'CTR failed twice on flaky suites — how should I proceed?',
  ts: '2026-09-11T10:00:00',
}

const renderCard = (over: Partial<Parameters<typeof PendingDecisionCard>[0]> = {}) => {
  const onPick = vi.fn()
  const onSendDirect = vi.fn()
  render(
    <PendingDecisionCard
      slotKey="chat-1"
      decision={DECISION}
      onPick={onPick}
      onSendDirect={onSendDirect}
      {...over}
    />,
  )
  return { onPick, onSendDirect }
}

beforeEach(() => vi.restoreAllMocks())

describe('rendering', () => {
  it('shows the excerpt and every option as a chip', () => {
    renderCard()
    expect(screen.getByTestId('pending-decision-card')).toBeInTheDocument()
    expect(screen.getByText(DECISION.excerpt)).toBeInTheDocument()
    const chips = screen.getAllByTestId('pending-decision-option')
    expect(chips.map((c) => c.textContent)).toEqual(DECISION.options)
  })

  it('renders nothing for an empty option list', () => {
    render(
      <PendingDecisionCard slotKey="chat-1" decision={{ options: [], ts: 't' }} onPick={vi.fn()} />,
    )
    expect(screen.queryByTestId('pending-decision-card')).toBeNull()
  })
})

describe('chip semantics', () => {
  it('fills the composer on a plain click (Quick Send off)', () => {
    const { onPick, onSendDirect } = renderCard({ quickSend: false })
    fireEvent.click(screen.getByText('Retry again'))
    expect(onPick).toHaveBeenCalledWith('Retry again')
    expect(onSendDirect).not.toHaveBeenCalled()
  })

  it('sends immediately with Quick Send on', () => {
    const { onPick, onSendDirect } = renderCard({ quickSend: true })
    fireEvent.click(screen.getByText('Stop'))
    expect(onSendDirect).toHaveBeenCalledWith('Stop')
    expect(onPick).not.toHaveBeenCalled()
  })

  it('shift-click always fills the composer, mirroring FollowUpBar', () => {
    const { onPick, onSendDirect } = renderCard({ quickSend: true })
    fireEvent.click(screen.getByText('Stop'), { shiftKey: true })
    expect(onPick).toHaveBeenCalledWith('Stop')
    expect(onSendDirect).not.toHaveBeenCalled()
  })

  it('degrades Quick Send to composer fill when no direct sender exists', () => {
    const onPick = vi.fn()
    render(
      <PendingDecisionCard slotKey="chat-1" decision={DECISION} onPick={onPick} quickSend />,
    )
    fireEvent.click(screen.getByText('Stop'))
    expect(onPick).toHaveBeenCalledWith('Stop')
  })
})

describe('dismiss round-trip', () => {
  it('names the decision by ts and hides only on confirmation', async () => {
    const dismiss = vi.spyOn(api, 'dismissPendingDecision').mockResolvedValue({ ok: true } as never)
    renderCard()
    fireEvent.click(screen.getByTestId('pending-decision-dismiss'))
    expect(dismiss).toHaveBeenCalledWith('chat-1', DECISION.ts)
    await waitFor(() => expect(screen.queryByTestId('pending-decision-card')).toBeNull())
  })

  it('treats a 404 as stale and takes the card away', async () => {
    vi.spyOn(api, 'dismissPendingDecision').mockRejectedValue(new ApiError(404, 'gone'))
    renderCard()
    fireEvent.click(screen.getByTestId('pending-decision-dismiss'))
    await waitFor(() => expect(screen.queryByTestId('pending-decision-card')).toBeNull())
  })

  it('keeps the card AND says why on a retryable failure', async () => {
    vi.spyOn(api, 'dismissPendingDecision').mockRejectedValue(new ApiError(503, 'offline'))
    renderCard()
    fireEvent.click(screen.getByTestId('pending-decision-dismiss'))
    await waitFor(() => expect(screen.getByTestId('pending-decision-dismiss-error')).toBeInTheDocument())
    expect(screen.getByTestId('pending-decision-card')).toBeInTheDocument()
  })
})
