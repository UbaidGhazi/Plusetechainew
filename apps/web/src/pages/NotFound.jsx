import { Link } from 'react-router'

export default function NotFound() {
  return (
    <section>
      <h1 className='text-2xl font-semibold'>Page not found</h1>
      <p className='mt-2 text-gray-600'>This page does not exist or has moved.</p>
      <Link to='/subscriptions' className='mt-4 inline-block underline'>Go to subscriptions</Link>
    </section>
  )
}
