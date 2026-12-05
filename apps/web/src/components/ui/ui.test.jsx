import { describe, it, expect, vi, afterEach } from 'vitest'
import { useState } from 'react'
import { render, screen, within, act, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  Button,
  ConfirmDialog,
  DataTable,
  ErrorState,
  EmptyState,
  Field,
  StatusBadge,
  STATUSES,
  ToastProvider,
  TOAST_MS,
  UsageMeter,
  usageLevel,
  useToast,
} from './index.js'

afterEach(() => vi.useRealTimers())

describe('Button', () => {
  it('is disabled and busy while loading', async () => {
    const onClick = vi.fn()
    render(<Button loading onClick={onClick}>Save</Button>)
    const btn = screen.getByRole('button', { name: 'Save' })
    expect(btn).toBeDisabled()
    expect(btn).toHaveAttribute('aria-busy', 'true')
    await userEvent.click(btn)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('defaults to type="button" and activates by keyboard', async () => {
    const onClick = vi.fn()
    render(<Button onClick={onClick}>Go</Button>)
    const btn = screen.getByRole('button', { name: 'Go' })
    expect(btn).toHaveAttribute('type', 'button')
    await userEvent.tab()
    expect(btn).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard(' ')
    expect(onClick).toHaveBeenCalledTimes(2)
  })
})

describe('Field', () => {
  it('links label, help and error to the control', () => {
    render(<Field id="email" label="Email" help="We reply within a day." error="Enter an email" />)
    const input = screen.getByLabelText('Email')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAccessibleDescription('We reply within a day. Enter an email')
  })

  it('has no error state when valid', () => {
    render(<Field id="name" label="Name" />)
    const input = screen.getByLabelText('Name')
    expect(input).not.toHaveAttribute('aria-invalid')
    expect(input).not.toHaveAttribute('aria-describedby')
  })

  it('renders a select and a textarea', () => {
    render(
      <>
        <Field id="s" label="Status" as="select" defaultValue="Booked">
          <option>New</option>
          <option>Booked</option>
        </Field>
        <Field id="t" label="Note" as="textarea" />
      </>,
    )
    expect(screen.getByLabelText('Status')).toHaveValue('Booked')
    expect(screen.getByLabelText('Note').tagName).toBe('TEXTAREA')
  })

  it('marks required fields in the label', () => {
    render(<Field id="r" label="Phone" required />)
    expect(screen.getByLabelText(/Phone/)).toBeRequired()
    expect(screen.getByText('(required)')).toBeInTheDocument()
  })

  it('applies the shake class when an error appears', () => {
    const { rerender } = render(<Field id="e" label="Email" />)
    expect(screen.getByLabelText('Email')).not.toHaveClass('a-error')
    rerender(<Field id="e" label="Email" error="Required" />)
    expect(screen.getByLabelText('Email')).toHaveClass('a-error')
  })
})

describe('StatusBadge', () => {
  it.each(STATUSES)('always shows the text label "%s"', (status) => {
    render(<StatusBadge status={status} />)
    expect(screen.getByText(status)).toBeInTheDocument()
  })
})

describe('UsageMeter', () => {
  it('computes levels at the 80% and cap thresholds', () => {
    expect(usageLevel(79, 100)).toBe('ok')
    expect(usageLevel(80, 100)).toBe('warn')
    expect(usageLevel(99, 100)).toBe('warn')
    expect(usageLevel(100, 100)).toBe('cap')
    expect(usageLevel(120, 100)).toBe('cap')
    expect(usageLevel(0, 0)).toBe('ok')
  })

  it('exposes values to assistive tech', () => {
    render(<UsageMeter label="Phone minutes" used={80} limit={100} unit="min" />)
    const meter = screen.getByRole('meter', { name: 'Phone minutes' })
    expect(meter).toHaveAttribute('aria-valuenow', '80')
    expect(meter).toHaveAttribute('aria-valuemax', '100')
    expect(meter).toHaveAttribute('aria-valuetext', '80 of 100 min, 80% used')
    expect(screen.getByText('80% used')).toBeInTheDocument()
  })

  it('shows Limit reached at the cap and clamps the value', () => {
    render(<UsageMeter label="Chat" used={1200} limit={1000} />)
    expect(screen.getByText('Limit reached')).toBeInTheDocument()
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '1000')
  })

  it('shows no warning below 80%', () => {
    render(<UsageMeter label="Chat" used={300} limit={1000} />)
    expect(screen.queryByText('80% used')).not.toBeInTheDocument()
    expect(screen.queryByText('Limit reached')).not.toBeInTheDocument()
  })
})

const ROWS = Array.from({ length: 12 }, (_, i) => ({
  id: `L-${100 + i}`,
  name: ['Cara', 'Abe', 'Bo'][i % 3] + ` ${i}`,
  score: (i * 7) % 12,
}))
const COLS = [
  { key: 'id', header: 'ID' },
  { key: 'name', header: 'Name', sortable: true },
  { key: 'score', header: 'Score', sortable: true },
]
const FILTER = { label: 'Search', match: (row, q) => row.name.toLowerCase().includes(q) }

const table = () => screen.getByRole('table', { name: 'Leads' })
const bodyCells = (col) =>
  within(table())
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[col].textContent)

describe('DataTable', () => {
  it('sorts by keyboard and reports aria-sort', async () => {
    render(<DataTable caption="Leads" columns={COLS} rows={ROWS} pageSize={50} />)
    const header = within(table()).getByRole('columnheader', { name: /Score/ })
    expect(header).toHaveAttribute('aria-sort', 'none')

    within(header).getByRole('button').focus()
    await userEvent.keyboard('{Enter}')
    expect(header).toHaveAttribute('aria-sort', 'ascending')
    const asc = bodyCells(2).map(Number)
    expect(asc).toEqual([...asc].sort((a, b) => a - b))

    await userEvent.keyboard('{Enter}')
    expect(header).toHaveAttribute('aria-sort', 'descending')
    const desc = bodyCells(2).map(Number)
    expect(desc).toEqual([...desc].sort((a, b) => b - a))
  })

  it('paginates with Previous and Next', async () => {
    render(<DataTable caption="Leads" columns={COLS} rows={ROWS} pageSize={5} />)
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument()
    expect(screen.getByText('1–5 of 12')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()

    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText('Page 3 of 3')).toBeInTheDocument()
    expect(screen.getByText('11–12 of 12')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    expect(bodyCells(0)).toEqual(['L-110', 'L-111'])
  })

  it('filters, returns to page 1, and offers to clear when nothing matches', async () => {
    render(<DataTable caption="Leads" columns={COLS} rows={ROWS} pageSize={2} filter={FILTER} />)
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    await userEvent.type(screen.getByLabelText('Search'), 'abe')
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()
    expect(bodyCells(1).every((n) => n.startsWith('Abe'))).toBe(true)

    await userEvent.clear(screen.getByLabelText('Search'))
    await userEvent.type(screen.getByLabelText('Search'), 'zzz')
    expect(screen.getByText('No matches')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(screen.getByLabelText('Search')).toHaveValue('')
    expect(table()).toBeInTheDocument()
  })

  it('renders mobile cards with the same data', () => {
    render(<DataTable caption="Leads" columns={COLS} rows={ROWS.slice(0, 2)} />)
    const cards = within(screen.getByRole('list', { name: 'Leads' })).getAllByRole('listitem')
    expect(cards).toHaveLength(2)
    expect(within(cards[0]).getByText('L-100')).toBeInTheDocument()
  })

  it('shows loading, empty and error states', async () => {
    const retry = vi.fn()
    const { rerender, container } = render(<DataTable caption="Leads" columns={COLS} loading />)
    expect(container.querySelector('[aria-busy="true"]')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()

    rerender(<DataTable caption="Leads" columns={COLS} rows={[]} empty={{ title: 'No leads yet' }} />)
    expect(screen.getByText('No leads yet')).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()

    rerender(
      <DataTable caption="Leads" columns={COLS} error={{ message: 'Failed', action: { label: 'Try again', onClick: retry } }} />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Failed')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retry).toHaveBeenCalled()
  })

  it('leaves sorting and paging to the server when controlled', async () => {
    const onSortChange = vi.fn()
    const onPageChange = vi.fn()
    render(
      <DataTable
        caption="Leads"
        columns={COLS}
        rows={ROWS.slice(0, 5)}
        pageSize={5}
        totalRows={40}
        page={2}
        onPageChange={onPageChange}
        sort={null}
        onSortChange={onSortChange}
      />,
    )
    expect(screen.getByText('Page 2 of 8')).toBeInTheDocument()
    expect(screen.getByText('6–10 of 40')).toBeInTheDocument()
    await userEvent.click(within(table()).getByRole('button', { name: /Name/ }))
    expect(onSortChange).toHaveBeenCalledWith({ key: 'name', direction: 'asc' })
    expect(onPageChange).toHaveBeenCalledWith(1)
    expect(bodyCells(0)).toEqual(ROWS.slice(0, 5).map((r) => r.id)) // not re-sorted locally
  })
})

function DialogHarness({ onConfirm }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Suspend tenant</Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Suspend Northside?"
        description="Staff lose access until you restore it."
        confirmLabel="Suspend"
        onConfirm={onConfirm}
      />
    </>
  )
}

describe('ConfirmDialog', () => {
  it('traps focus, closes on Escape and returns focus to the trigger', async () => {
    render(<DialogHarness />)
    const trigger = screen.getByRole('button', { name: 'Suspend tenant' })
    trigger.focus()
    await userEvent.keyboard('{Enter}')

    const dialog = screen.getByRole('dialog', { name: 'Suspend Northside?' })
    expect(dialog).toHaveAccessibleDescription('Staff lose access until you restore it.')
    expect(dialog).toContainElement(document.activeElement)

    await userEvent.tab()
    await userEvent.tab()
    await userEvent.tab()
    expect(dialog).toContainElement(document.activeElement)

    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() => expect(trigger).toHaveFocus())
  })

  it('shows a spinner during an async confirm, then closes', async () => {
    let resolve
    const onConfirm = vi.fn(() => new Promise((r) => (resolve = r)))
    render(<DialogHarness onConfirm={onConfirm} />)
    await userEvent.click(screen.getByRole('button', { name: 'Suspend tenant' }))
    await userEvent.click(screen.getByRole('button', { name: 'Suspend' }))

    expect(screen.getByRole('button', { name: 'Suspend' })).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    await act(async () => resolve())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('stays open when the confirm action fails', async () => {
    render(<DialogHarness onConfirm={() => Promise.reject(new Error('nope'))} />)
    await userEvent.click(screen.getByRole('button', { name: 'Suspend tenant' }))
    await userEvent.click(screen.getByRole('button', { name: 'Suspend' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Suspend' })).not.toBeDisabled()
  })
})

function ToastHarness() {
  const toast = useToast()
  return <button onClick={() => toast({ variant: 'success', title: 'Lead saved' })}>Save</button>
}

describe('Toast', () => {
  const setup = () =>
    render(
      <ToastProvider>
        <ToastHarness />
      </ToastProvider>,
    )

  it('announces in a status region and dismisses after 5 s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    setup()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(within(screen.getByRole('status')).getByText('Lead saved')).toBeInTheDocument()

    act(() => vi.advanceTimersByTime(TOAST_MS - 100))
    expect(screen.getByText('Lead saved')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(200))
    expect(screen.queryByText('Lead saved')).not.toBeInTheDocument()
  })

  it('pauses while hovered so it can be read', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    setup()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await user.hover(screen.getByText('Lead saved'))
    act(() => vi.advanceTimersByTime(TOAST_MS * 3))
    expect(screen.getByText('Lead saved')).toBeInTheDocument()
    await user.unhover(screen.getByText('Lead saved'))
    act(() => vi.advanceTimersByTime(TOAST_MS))
    expect(screen.queryByText('Lead saved')).not.toBeInTheDocument()
  })

  it('can be dismissed by keyboard', async () => {
    setup()
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    screen.getByRole('button', { name: 'Dismiss notification' }).focus()
    await userEvent.keyboard('{Enter}')
    expect(screen.queryByText('Lead saved')).not.toBeInTheDocument()
  })
})

describe('EmptyState and ErrorState', () => {
  it('render a message and one action', async () => {
    const onClick = vi.fn()
    render(
      <>
        <EmptyState title="No leads" message="They appear here." action={{ label: 'Add lead', onClick }} />
        <ErrorState message="Could not load." />
      </>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Add lead' }))
    expect(onClick).toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrongCould not load.')
  })
})
