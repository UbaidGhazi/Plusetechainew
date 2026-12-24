import { useId, useMemo, useState } from 'react'
import { cx } from '../../lib/cx.js'
import { Button } from './Button.jsx'
import { Skeleton } from './Skeleton.jsx'
import { EmptyState, ErrorState } from './States.jsx'

/**
 * Sortable, filterable, paginated table that becomes cards when there is no room for its columns.
 *
 * columns: [{ key, header, render?(row), sortable?, sortValue?(row), className? }]
 * filter:  { label, placeholder?, match(row, query) }  (omit for no filter box)
 * getRowClassName(row): extra classes for a row or card, e.g. a tint for new rows.
 *
 * Client-side by default. To let the server do the work, pass the controlled props:
 * sort + onSortChange, page + onPageChange + totalRows, filterValue + onFilterChange.
 */
export function DataTable({
  caption,
  columns,
  rows = [],
  getRowKey = (row) => row.id,
  getRowClassName = () => '',
  filter,
  pageSize = 10,
  loading = false,
  error = null,
  empty = { title: 'Nothing here yet' },
  sort: sortProp,
  onSortChange,
  page: pageProp,
  onPageChange,
  totalRows,
  filterValue: filterProp,
  onFilterChange,
}) {
  const filterId = useId()
  const [localSort, setLocalSort] = useState(null)
  const [localPage, setLocalPage] = useState(1)
  const [localFilter, setLocalFilter] = useState('')

  const serverSort = onSortChange != null
  const serverPage = onPageChange != null
  const serverFilter = onFilterChange != null
  const sort = serverSort ? sortProp : localSort
  const query = serverFilter ? (filterProp ?? '') : localFilter

  const view = useMemo(() => {
    let out = rows
    if (filter && !serverFilter && query.trim()) {
      const q = query.trim().toLowerCase()
      out = out.filter((row) => filter.match(row, q))
    }
    if (sort && !serverSort) {
      const col = columns.find((c) => c.key === sort.key)
      const value = col?.sortValue ?? ((row) => row[sort.key])
      const dir = sort.direction === 'desc' ? -1 : 1
      out = [...out].sort((a, b) => {
        const va = value(a)
        const vb = value(b)
        if (va == null) return 1
        if (vb == null) return -1
        return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * dir
      })
    }
    return out
  }, [rows, filter, serverFilter, query, sort, serverSort, columns])

  const total = serverPage ? (totalRows ?? rows.length) : view.length
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(serverPage ? (pageProp ?? 1) : localPage, pageCount)
  const pageRows = serverPage ? view : view.slice((page - 1) * pageSize, page * pageSize)
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1
  const last = Math.min(page * pageSize, total)

  const setPage = (p) => (serverPage ? onPageChange(p) : setLocalPage(p))
  const many = columns.length > 6
  const pages = !error && !loading && total > 0 && (
    <nav aria-label={`${caption} pages`} className={cx('flex flex-wrap items-center justify-between gap-3 pt-4', many ? '@min-[60rem]:border-t @min-[60rem]:border-line-3 @min-[60rem]:px-5 @min-[60rem]:py-3' : '@min-[42rem]:border-t @min-[42rem]:border-line-3 @min-[42rem]:px-5 @min-[42rem]:py-3')}>
      <p aria-live="polite" className="text-sm text-text-2">
        {first}–{last} of {total}
      </p>
      <div className="flex items-center gap-2">
        <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          Previous
        </Button>
        <span className="text-sm text-text-2">
          Page {page} of {pageCount}
        </span>
        <Button variant="secondary" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>
          Next
        </Button>
      </div>
    </nav>
  )


  function toggleSort(key) {
    const next = sort?.key === key && sort.direction === 'asc' ? { key, direction: 'desc' } : { key, direction: 'asc' }
    if (serverSort) onSortChange(next)
    else setLocalSort(next)
    setPage(1)
  }

  function changeFilter(value) {
    if (serverFilter) onFilterChange(value)
    else setLocalFilter(value)
    setPage(1)
  }

  const ariaSort = (key) =>
    sort?.key === key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'

  let body
  if (error) {
    body = <ErrorState title={error.title} message={error.message} action={error.action} />
  } else if (loading) {
    body = (
      <div aria-busy="true" className="space-y-3 rounded-card border border-line-2 p-4">
        <span className="sr-only">Loading {caption}</span>
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-8 w-full" />
        ))}
      </div>
    )
  } else if (pageRows.length === 0) {
    body = query.trim()
      ? <EmptyState title="No matches" message={`Nothing matches “${query.trim()}”.`} action={{ label: 'Clear search', onClick: () => changeFilter('') }} />
      : <EmptyState {...empty} />
  } else {
    body = (
      <div className={cx('table-card', many && 'table-card-wide')}>
        {/* Table: when the space for it (not the window) is wide enough */}
        <div className={cx('hidden overflow-x-auto', many ? '@min-[60rem]:block' : '@min-[42rem]:block')}>
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">{caption}</caption>
            <thead className="bg-soft-2 text-[13px] text-text-2">
              <tr>
                {columns.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={col.sortable ? ariaSort(col.key) : undefined}
                    className={cx('px-3 py-3 font-semibold whitespace-nowrap first:pl-5 last:pr-5', col.className)}
                  >
                    {col.sortable ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className="a-colors -mx-2 inline-flex min-h-11 items-center gap-1 rounded-control px-2 hover:text-text focus-visible:outline-2 focus-visible:outline-blue"
                      >
                        {col.header}
                        <SortIcon direction={sort?.key === col.key ? sort.direction : null} />
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row) => (
                <tr key={getRowKey(row)} className={cx('a-colors border-t border-line-3 hover:bg-soft', getRowClassName(row))}>
                  {columns.map((col) => (
                    <td key={col.key} className={cx('px-3 py-3.5 text-text first:pl-5 last:pr-5', col.className)}>
                      {col.render ? col.render(row) : row[col.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Cards: narrower than that, two side by side when they fit */}
        <ul aria-label={caption} className={cx('grid gap-3 @min-[40rem]:grid-cols-2', many ? '@min-[60rem]:hidden' : '@min-[42rem]:hidden')}>
          {pageRows.map((row) => (
            <li key={getRowKey(row)} className={cx('table-item rounded-[14px] border-[0.5px] border-line-2 bg-page p-4 shadow-[0_10px_28px_-20px_rgb(60_50_120/0.3)]', getRowClassName(row))}>
              <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-3 gap-y-2 text-sm">
                {columns.map((col) => (
                  <div key={col.key} className="contents">
                    <dt className="text-text-2">{col.header}</dt>
                    <dd className="min-w-0 break-words text-text">{col.render ? col.render(row) : row[col.key]}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
        {pages}
      </div>
    )
  }

  return (
    <div className="@container space-y-4">
      {filter && (
        <div className="max-w-sm">
          <label htmlFor={filterId} className="mb-1 block text-sm font-medium">
            {filter.label}
          </label>
          <input
            id={filterId}
            type="search"
            value={query}
            placeholder={filter.placeholder}
            onChange={(e) => changeFilter(e.target.value)}
            className="a-colors h-11 w-full rounded-control border border-input-line bg-page px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue"
          />
        </div>
      )}

      {body}

    </div>
  )
}

function SortIcon({ direction }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4">
      <path d="M5 6l3-3 3 3" fill="none" stroke="currentColor" strokeWidth="1.5" opacity={direction === 'desc' ? 0.3 : 1} />
      <path d="M5 10l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" opacity={direction === 'asc' ? 0.3 : 1} />
    </svg>
  )
}
