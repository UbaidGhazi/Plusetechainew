import { Fragment } from 'react'
import { cx } from '../../lib/cx.js'
import { Reveal } from './Reveal.jsx'

/**
 * Numbered points down the page, left, right, left (all left on phones): each writes itself in as the
 * visitor scrolls to it. Used by /growthos and /assistants.
 * items: { title, id?, text?, more? (anything else below the title) }; start: the first number; dark: on the navy night.
 */
export function ZigzagList({ items, start = 1, dark = false, className }) {
  return (
    <ol start={start} className={cx('grid list-none gap-24 md:gap-40', className)}>
      {items.map((f, i) => (
        <Reveal as="li" margin="0px 0px -25% 0px" id={f.id} key={f.title} className={cx('scroll-mt-28 md:w-[34rem]', i % 2 && 'md:ml-auto')}>
          <h3 className={cx('flex gap-2.5 text-[1.5rem] leading-[1.15] font-medium tracking-[-0.025em] md:gap-5 md:text-[2.75rem]', dark ? 'text-white' : 'text-navy')}>
            <span aria-hidden="true" className={cx('gw-word', dark ? 'text-blue-300' : 'text-blue')}>{start + i}.</span>
            <span><Words text={f.title} from={1} /></span>
          </h3>
          {f.text && (
            <p className={cx('mt-3 max-w-[20rem] text-[17px] leading-[1.6] md:mt-5 md:max-w-none md:text-xl', dark ? 'text-white/75' : 'text-text')}>
              <Words text={f.text} from={5} step={0.6} />
            </p>
          )}
          {f.more}
        </Reveal>
      ))}
    </ol>
  )
}

/** Text that comes in word by word once its block is revealed (.gw-word); from: words before it; step: under 1 is quicker. */
export function Words({ text, from, step = 1 }) {
  return text.split(' ').map((w, i) => (
    <Fragment key={i}>
      <span className="gw-word" style={{ '--w': from + i * step }}>{w}</span>{' '}
    </Fragment>
  ))
}
