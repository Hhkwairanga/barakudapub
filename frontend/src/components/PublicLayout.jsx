import React from 'react'
import { Link } from 'react-router-dom'
import { Icon } from './ui'

export function PublicHeader({ right }) {
  return (
    <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link to="/" className="shrink-0" aria-label="Barakuda Pub home">
          <img src="/logo.png" alt="Barakuda Pub" className="h-10 w-auto rounded" />
        </Link>
        <nav className="hidden items-center gap-6 text-sm font-medium md:flex" aria-label="Main">
          <a href="/#menu" className="hover:text-ember">Menu</a>
          <Link to="/track" className="hover:text-ember">Track order</Link>
          <a href="/#visit" className="hover:text-ember">Find us</a>
        </nav>
        <div className="flex items-center gap-2">{right}</div>
      </div>
    </header>
  )
}

export function PublicFooter() {
  return (
    <footer id="visit" className="border-t border-line bg-ink text-paper">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-3">
        <div>
          <p className="eyebrow !text-ember">Your table is waiting</p>
          <h2 className="mt-3 font-serif text-3xl">Come for the food. <em className="text-[#e8a48d]">Stay for the company.</em></h2>
        </div>
        <div className="space-y-3 text-sm text-paper/80">
          <p className="flex gap-2"><Icon name="pin" className="size-4 shrink-0 mt-0.5" />National Stadium Abuja, behind Lawn Tennis Court</p>
          <p className="flex gap-2"><Icon name="phone" className="size-4 shrink-0 mt-0.5" /><a href="tel:08034179350" className="hover:text-white">0803 417 9350</a> &middot; <a href="tel:08034424069" className="hover:text-white">0803 442 4069</a></p>
          <a className="btn-ember btn-sm mt-2" href="https://www.google.com/maps/search/?api=1&query=Barakuda+Pub+National+Stadium+Abuja" target="_blank" rel="noreferrer">Get directions</a>
        </div>
        <div className="text-sm text-paper/60 md:text-right">
          <p>&copy; {new Date().getFullYear()} Barakuda Pub. All rights reserved.</p>
          <p className="mt-2">Designed &amp; developed by <a href="https://home.sahabs.tech" target="_blank" rel="noreferrer" className="underline hover:text-white">Sahab Technology Integrated Limited</a></p>
          <Link to="/staff" className="mt-4 inline-block text-xs text-paper/40 hover:text-paper/80">Staff sign in</Link>
        </div>
      </div>
    </footer>
  )
}
